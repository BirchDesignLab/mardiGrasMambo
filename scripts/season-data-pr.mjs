// The weekly season data run: reads the published schedules, applies the agreement rules
// (lib/agree.mjs) to the season under way and later ones, writes data/parades.json, rebuilds
// worker/src/parades.json, runs the data checker, and writes the body of the pull request that
// carries the changes (lib/season-pr.mjs). Opens nothing when only `checked` moved (apart from the
// monthly refresh), and writes one line per real change to data/ledger/<season>.jsonl. Never adds
// a parade: names that match none are listed in the body for a person to say yes or no. The
// Season data workflow runs it weekly.
//
// Usage:
//   node scripts/season-data-pr.mjs                     write the changes, print the body
//   node scripts/season-data-pr.mjs --dry-run           print the body and ledger lines, leave every file as it was
//   node scripts/season-data-pr.mjs --body <file>       also write the body to a file
//   node scripts/season-data-pr.mjs --from parsed.json  use a saved `parse-sources.mjs --json`
//   node scripts/season-data-pr.mjs --today 2027-03-01  pretend it is another day (picks the season)
//
// Prints `changed=true` or `changed=false` last, and writes the same to GITHUB_OUTPUT when set.
// Exits 1 when the data checker refuses the result. A source that cannot be read is reported in
// the body and the run carries on.
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SOURCES } from "../lib/parsers/index.mjs";
import { buildIndex, checkAliases, matchCandidates } from "../lib/parsers/match.mjs";
import { readSources } from "../lib/read-sources.mjs";
import { agree } from "../lib/agree.mjs";
import { seedParades } from "../lib/seed.mjs";
import { checkData } from "../lib/check-data.mjs";
import { editData } from "../lib/data-edit.mjs";
import { currentSeasonYear } from "../lib/view-model.mjs";
import { keepSeasonsFrom, dataChanges, confirmedCount, newParadeCandidates, prBody, shouldOpen, ledgerLines, MONTHLY_REFRESH } from "../lib/season-pr.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const root = new URL("../", import.meta.url);
const dataFile = new URL("data/parades.json", root);
const workerFile = new URL("worker/src/parades.json", root);
const readText = (u) => readFileSync(u, "utf8");

const dryRun = flag("--dry-run");
const bodyFile = value("--body");
const from = value("--from");
const today = value("--today") ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail(`bad day: ${JSON.stringify(today)} (use YYYY-MM-DD)`);

const rawBefore = readText(dataFile);
const workerBefore = readText(workerFile);
const crlf = rawBefore.includes("\r\n");
const text = rawBefore.replace(/\r\n/g, "\n");
const before = JSON.parse(text);
const aliases = JSON.parse(readText(new URL("data/aliases.json", root))).aliases;
const table = JSON.parse(readText(new URL("data/seed.json", root)));
const year = currentSeasonYear(before, today);

const aliasProblems = checkAliases(aliases, before);
if (aliasProblems.length) fail(aliasProblems.join("\n"));

// The reading: fresh, or a saved one (matched again below either way).
let read;
let results;
if (from) {
  const saved = JSON.parse(readText(from));
  read = saved.read;
  results = saved.sources;
  for (const r of results) {
    const s = SOURCES.find((x) => x.id === r.id);
    r.projected = r.projected ?? !!s?.projected;
    r.seed = r.seed ?? s?.seed ?? null;
  }
} else {
  read = today;
  results = await readSources({ sources: SOURCES, data: before, aliases, today, log: (l) => console.error(l) });
}
results = keepSeasonsFrom(results, year);
for (const r of results) {
  if (r.state !== "read") continue;
  const fixed = r.candidates.map(({ match, ...c }) => ({ ...c, name: table.names?.[c.name] ?? c.name }));
  Object.assign(r, matchCandidates(fixed, before, aliases));
}
const unread = results.filter((r) => r.state !== "read").map((r) => ({ id: r.id, state: r.state, why: r.why }));

const outcome = agree({ data: before, results, read });
outcome.unmatched = outcome.unmatched.filter((u) => !(table.skip ?? []).includes(u.name));
// What seeding would do, for the list in the body only: nothing it adds is written.
const seeded = seedParades({ data: before, results, seed: table, aliases });
const candidates = newParadeCandidates({ unmatched: outcome.unmatched, seeded, seededData: seeded.data, projected: SOURCES.filter((s) => s.projected).map((s) => s.id), index: buildIndex(before, aliases), regionOf: Object.fromEntries(results.map((r) => [r.id, r.region])) });

const restore = () => {
  writeFileSync(dataFile, rawBefore);
  writeFileSync(workerFile, workerBefore);
};
// Line ends do not count: a Windows checkout may hold CRLF where the builder writes LF.
const same = (a, b) => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
const node = (script, extra = []) => spawnSync(process.execPath, [fileURLToPath(new URL(script, root)), ...extra], { encoding: "utf8" });

let after = before;
try {
  if (outcome.changes.length) {
    const problems = checkData(outcome.data);
    if (problems.length) throw new Error(`the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
    const paradeIds = [...new Set(outcome.changes.map((c) => c.id))];
    const out = editData(text, outcome.data, { paradeIds, sourceIds: outcome.addedSources });
    writeFileSync(dataFile, crlf ? out.replace(/\n/g, "\r\n") : out);
    after = JSON.parse(out);
  }
  const built = node("scripts/build-worker-data.mjs");
  if (built.status !== 0) throw new Error(`build-worker-data failed:\n${built.stderr}`);
  // Only line ends differ: keep the file as it was.
  if (same(readText(workerFile), workerBefore)) writeFileSync(workerFile, workerBefore);
  const checked = node("scripts/check-data.mjs");
  if (checked.status !== 0) throw new Error(`npm run check failed:\n${checked.stdout}${checked.stderr}`);
} catch (e) {
  restore();
  fail(`Not written: ${e.message}`);
}

const changes = dataChanges(before, after);
const { open, why } = shouldOpen({ changes, today, refresh: MONTHLY_REFRESH });
if (!open) restore();
const workerChanged = !same(readText(workerFile), workerBefore);
// Seeding is off, so towns cannot change here; drive times are still flagged if they ever do.
const towns = (d) => new Set(d.parades.map((p) => `${p.region}|${p.city}`));
const townsBefore = towns(before);
const townsChanged = [...towns(after)].filter((t) => !townsBefore.has(t)).map((t) => t.split("|")[1]);

const body = prBody({
  read,
  year,
  changes,
  confirmed: confirmedCount(after, year),
  why,
  held: outcome.held,
  ambiguous: outcome.ambiguous,
  candidates,
  unread,
  townsChanged,
  workerChanged,
});
if (dryRun) restore();
if (bodyFile) writeFileSync(bodyFile, body);
if (!open) console.log(changes.entries.length ? "Nothing to propose: only checked dates moved.\n" : "Nothing to propose: nothing changed.\n");
process.stdout.write(body);

if (open && why === "changes") {
  const bySeason = ledgerLines(changes, { at: new Date().toISOString(), by: "season-data-pr" });
  for (const [season, lines] of Object.entries(bySeason)) {
    const file = new URL(`data/ledger/${season}.jsonl`, root);
    const text = lines.map((l) => JSON.stringify(l) + "\n").join("");
    console.log(`\nLedger, data/ledger/${season}.jsonl${dryRun ? " (dry run: not written)" : ""}:\n${text.trimEnd()}`);
    if (!dryRun) {
      mkdirSync(new URL("data/ledger/", root), { recursive: true });
      appendFileSync(file, text);
    }
  }
}
console.log(`\nchanged=${open}${dryRun ? " (dry run: nothing written)" : ""}`);
if (process.env.GITHUB_OUTPUT && !dryRun) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${open}\n`);
