// The weekly season data run: reads the published schedules, applies the agreement rules
// (lib/agree.mjs) to the season under way and later ones, writes the model files
// (lib/data-files.mjs), rebuilds worker/src/rules.json, appends the season ledger lines
// lib/runs-edit.mjs gives, runs the data checker, and writes the body of the pull request that
// carries the changes (lib/season-pr.mjs). Writes and opens nothing when only `checked` moved
// (apart from the monthly refresh); a moved `checked` leaves no ledger line. Never adds a series:
// names that match none are listed in the body for a person to say yes or no. The Season data
// workflow runs it weekly.
//
// Usage:
//   node scripts/season-data-pr.mjs                     write the changes, print the body
//   node scripts/season-data-pr.mjs --dry-run           print the body and ledger lines, leave every file as it was
//   node scripts/season-data-pr.mjs --body <file>       also write the body to a file
//   node scripts/season-data-pr.mjs --from parsed.json  use a saved `parse-sources.mjs --json`
//   node scripts/season-data-pr.mjs --today 2027-03-01  pretend it is another day (picks the season)
//
// The result is written and checked in a scratch copy of data/ first, so a refused result or a
// dry run leaves the checkout untouched. Prints `changed=true` or `changed=false` last, and writes
// the same to GITHUB_OUTPUT when set. Exits 1 when the data checker refuses the result. A source
// that cannot be read is reported in the body and the run carries on.
import { appendFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCES } from "../lib/parsers/index.mjs";
import { buildIndex, checkAliases, matchCandidates } from "../lib/parsers/match.mjs";
import { readSources } from "../lib/read-sources.mjs";
import { agree } from "../lib/agree.mjs";
import { seedParades } from "../lib/seed.mjs";
import { checkData } from "../lib/check-data.mjs";
import { flat, readModel, writeModel } from "../lib/data-files.mjs";
import { currentSeason } from "../lib/occurrences.mjs";
import { appendLedger, ledgerText } from "../lib/runs-edit.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";
import { keepSeasonsFrom, dataChanges, confirmedCount, newParadeCandidates, prBody, shouldOpen, MONTHLY_REFRESH } from "../lib/season-pr.mjs";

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

const BY = "season-data-pr";
const RULES = "worker/src/rules.json";
const root = fileURLToPath(new URL("../", import.meta.url));
const readText = (p) => readFileSync(p, "utf8");

const dryRun = flag("--dry-run");
const bodyFile = value("--body");
const from = value("--from");
const today = value("--today") ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail(`bad day: ${JSON.stringify(today)} (use YYYY-MM-DD)`);

const before = readModel(root);
const data = flat(before);
const aliases = JSON.parse(readText(join(root, "data/aliases.json"))).aliases;
const table = JSON.parse(readText(join(root, "data/seed.json")));
const year = currentSeason(data.events, today);

const aliasProblems = checkAliases(aliases, data);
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
    r.publisher = r.publisher ?? s?.publisher ?? null;
  }
} else {
  read = today;
  results = await readSources({ sources: SOURCES, data, aliases, today, log: (l) => console.error(l) });
}
results = keepSeasonsFrom(results, year);
for (const r of results) {
  if (r.state !== "read") continue;
  const fixed = r.candidates.map(({ match, ...c }) => ({ ...c, name: table.names?.[c.name] ?? c.name }));
  Object.assign(r, matchCandidates(fixed, data, aliases));
}
const unread = results.filter((r) => r.state !== "read").map((r) => ({ id: r.id, state: r.state, why: r.why }));

const outcome = agree({ model: before, results, read, at: new Date().toISOString(), by: BY });
outcome.unmatched = outcome.unmatched.filter((u) => !(table.skip ?? []).includes(u.name));
// What seeding would do, for the list in the body only: nothing it adds is written.
const seeded = seedParades({ model: before, results, seed: table, aliases, read });
const candidates = newParadeCandidates({ unmatched: outcome.unmatched, seeded, seededData: seeded.model, projected: SOURCES.filter((s) => s.projected).map((s) => s.id), index: buildIndex(data, aliases), regionOf: Object.fromEntries(results.map((r) => [r.id, r.region])) });

const after = outcome.changes.length ? outcome.model : before;
// Line ends do not count: a Windows checkout may hold CRLF where the writers write LF.
const same = (a, b) => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
const routeFiles = Object.fromEntries(readdirSync(join(root, "data/routes")).filter((n) => n.endsWith(".geojson"))
  .map((n) => [n.slice(0, -".geojson".length), JSON.parse(readText(join(root, "data/routes", n)))]));
const rulesText = `${JSON.stringify(buildWorkerRules(flat(after), routeFiles), null, 2)}\n`;
const rulesChanged = !same(rulesText, readText(join(root, RULES)));

// Writes the result under `dir` (the scratch copy, then the checkout); returns the paths changed.
function write(dir) {
  const changed = writeModel(dir, after);
  if (rulesChanged) {
    writeFileSync(join(dir, RULES), rulesText);
    changed.push(RULES);
  }
  for (const [season, lines] of Object.entries(outcome.lines)) {
    appendLedger(dir, season, lines);
    changed.push(`data/ledger/${season}.jsonl`);
  }
  return changed;
}

const changes = dataChanges(before, after);
const { open, why } = shouldOpen({ changes, today, refresh: MONTHLY_REFRESH });
const scratch = join(tmpdir(), `mambo-data-change-${process.pid}`);
let changed = [];
if (open) {
  try {
    if (outcome.changes.length) {
      const problems = checkData(outcome.model);
      if (problems.length) throw new Error(`the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
    }
    rmSync(scratch, { recursive: true, force: true });
    cpSync(join(root, "data"), join(scratch, "data"), { recursive: true });
    mkdirSync(join(scratch, "worker/src"), { recursive: true });
    cpSync(join(root, RULES), join(scratch, RULES));
    changed = write(scratch);
    const checked = spawnSync(process.execPath, [join(root, "scripts/check-data.mjs"), "--root", scratch], { encoding: "utf8" });
    if (checked.status !== 0) throw new Error(`npm run check failed:\n${checked.stdout}${checked.stderr}`);
  } catch (e) {
    fail(`Not written: ${e.message}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (!dryRun) write(root);
}

// Seeding is off, so towns cannot change here; drive times are still flagged if they ever do.
const towns = (m) => new Set(flat(m).events.map((s) => `${s.region}|${s.place}`));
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
  workerChanged: rulesChanged,
});
if (bodyFile) writeFileSync(bodyFile, body);
if (!open) console.log(changes.entries.length ? "Nothing to propose: only checked dates moved.\n" : "Nothing to propose: nothing changed.\n");
process.stdout.write(body);
if (open) {
  for (const [season, lines] of Object.entries(outcome.lines)) {
    if (lines.length) console.log(`\nLedger, data/ledger/${season}.jsonl${dryRun ? " (dry run: not written)" : ""}:\n${ledgerText(lines).trimEnd()}`);
  }
}
const isChanged = changed.length > 0;
console.log(`\n${isChanged ? `Files${dryRun ? " that would change" : " changed"}: ${changed.join(", ")}\n` : ""}changed=${isChanged}${dryRun ? " (dry run: nothing written)" : ""}`);
if (process.env.GITHUB_OUTPUT && !dryRun) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${isChanged}\n`);
