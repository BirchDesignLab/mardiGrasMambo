// The weekly season data run: reads the published schedules, applies the agreement rules
// (lib/agree.mjs) to the season under way and later ones, writes the model files
// (lib/data-files.mjs), rebuilds worker/src/rules.json, appends the season ledger lines
// lib/runs-edit.mjs gives, runs the data checker, and writes the body of the pull request that
// carries the changes (lib/season-pr.mjs). Writes and opens nothing when only `checked` moved
// (apart from the refresh: every scheduled run in season, the first of the month out of it); a moved `checked` leaves no ledger line. Never adds a series:
// names that match none are listed in the body for a person to say yes or no. The Season data
// workflow runs it on Mondays, Wednesdays and Fridays. Every run also states each source's health
// (lib/source-health.mjs), measured on the readings before older seasons are dropped. A tourism
// list that only repeats the computed dates (lib/echo.mjs) is treated like a projected list: its
// dates are not written and do not move `checked`, its names still match and seed, and its times
// are listed in the body. A run no parser covered is rechecked when a page it cites still names its
// date for this season (lib/season-recheck.mjs, the source watcher's matcher); the body lists the runs
// not rechecked (page refused, no date found) with their days since check. A source whose address changes every season has a finder
// (lib/find-pages.mjs): its index page is read each run and the links that look like the new
// season's page are proposed in the body and the health issue, for a person to set by hand; a
// finder that cannot read its index is a `finder-failed` flag, never a failed run.
//
// Usage:
//   node scripts/season-data-pr.mjs                     write the changes, print the body
//   node scripts/season-data-pr.mjs --dry-run           print the body and ledger lines, leave every file as it was
//   node scripts/season-data-pr.mjs --body <file>       also write the body to a file
//   node scripts/season-data-pr.mjs --from parsed.json  use a saved `parse-sources.mjs --json`
//   node scripts/season-data-pr.mjs --today 2027-03-01  pretend it is another day (picks the season)
//   node scripts/season-data-pr.mjs --no-finders        do not read the finders' index pages (offline runs)
//   node scripts/season-data-pr.mjs --no-pages          do not read the pages no parser covers (offline runs)
//   node scripts/season-data-pr.mjs --github            also keep the health issue (label season-data) up to
//                                                       date, the last run's health in a hidden comment in its
//                                                       body; needs GITHUB_TOKEN and GITHUB_REPOSITORY
//
// Without --github, the last run's health is kept in .cache/season-data/health.json. With --github, an
// issues API that fails is one line on stderr and the run carries on: the issue never stops the PR.
//
// The result is written and checked in a scratch copy of data/ first, so a refused result or a
// dry run leaves the checkout untouched. Prints `changed=true` or `changed=false` last, and writes
// the same to GITHUB_OUTPUT when set. Just before it prints `health=fail` when, in season, a source
// fails or reads nothing (`health=ok` otherwise), and writes `health` and `health_failing` (the
// ids) to GITHUB_OUTPUT too; a red health leaves the exit code alone, the workflow's last step
// fails the run. Exits 1 when the data checker refuses the result. A source that cannot be read
// is reported in the body and the run carries on.
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCES } from "../lib/parsers/index.mjs";
import { buildIndex, checkAliases, matchCandidates } from "../lib/parsers/match.mjs";
import { fetchPage, readSources } from "../lib/read-sources.mjs";
import { findProposals, readIndexPages } from "../lib/find-pages.mjs";
import { agree } from "../lib/agree.mjs";
import { seedParades } from "../lib/seed.mjs";
import { checkData } from "../lib/check-data.mjs";
import { flat, readModel, writeModel } from "../lib/data-files.mjs";
import { currentSeason } from "../lib/occurrences.mjs";
import { appendLedger, ledgerText } from "../lib/runs-edit.mjs";
import { RULES_FILE, rulesStale, rulesText as rulesFor, writeRules } from "../lib/rules-file.mjs";
import { refreshFacts, keepSeasonsFrom, dataChanges, confirmedCount, newParadeCandidates, prBody, shouldOpen, SEASON_REFRESH } from "../lib/season-pr.mjs";
import { pagesToRead, recheckByPages, recheckTargets } from "../lib/season-recheck.mjs";
import { readPage } from "../lib/read-watch-page.mjs";
import { echoEnded, echoSources, echoTimes, markEchoes } from "../lib/echo.mjs";
import { findHealthIssue, healthOf, healthMarkdown, healthSnapshot, isHealthSnapshot, keepHealthIssue, loud, writeHealthSnapshot } from "../lib/source-health.mjs";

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
const root = fileURLToPath(new URL("../", import.meta.url));
const readText = (p) => readFileSync(p, "utf8");

const dryRun = flag("--dry-run");
const github = flag("--github");
const bodyFile = value("--body");
const from = value("--from");
const finders = !flag("--no-finders");
const pageMatch = !flag("--no-pages");
const today = value("--today") ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail(`bad day: ${JSON.stringify(today)} (use YYYY-MM-DD)`);

const before = readModel(root);
const data = flat(before);
const aliases = JSON.parse(readText(join(root, "data/aliases.json"))).aliases;
const table = JSON.parse(readText(join(root, "data/seed.json")));
const year = currentSeason(data.events, today);

const aliasProblems = checkAliases(aliases, data);
if (aliasProblems.length) fail(aliasProblems.join("\n"));

// ---------------------------------------------------------------- the health issue

const LABEL = "season-data";
const TITLE = "Season data: source health";
const USER_AGENT = "MardiGrasMambo-season-data/1 (+https://github.com/BirchDesignLab/mardiGrasMambo)";
const HEALTH_FILE = join(root, ".cache/season-data/health.json");

async function gh(path, { method = "GET", body } = {}) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = "https://api.github.com" } = process.env;
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": USER_AGENT,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === "GET") return null;
  if (!res.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

let issue = null;
let issueKnown = false;
let previous = null;
const warn = (line) => console.error(line);
if (github) {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) fail("--github needs GITHUB_TOKEN and GITHUB_REPOSITORY");
  if (dryRun) console.error("--github with --dry-run: the health issue is read, not written.");
  ({ ok: issueKnown, issue, previous } = await findHealthIssue(gh, { label: LABEL, title: TITLE, warn }));
} else if (existsSync(HEALTH_FILE)) {
  try {
    const saved = JSON.parse(readText(HEALTH_FILE));
    previous = isHealthSnapshot(saved) ? saved : null;
  } catch {
    previous = null;
  }
}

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
// Each finder reads with the parsers' fetch; one that fails is a flag in its health row.
const found = finders ? findProposals(SOURCES, await readIndexPages(SOURCES, fetchPage), { year }) : [];
const finderFailed = Object.fromEntries(found.filter((f) => f.failed).map((f) => [f.id, { failed: f.failed }]));
const proposals = found.flatMap((f) => (f.proposals ?? []).map((url) => ({ id: f.id, url })));
// Health sees every season, so it is built from the reading as it came, once the echoes are known.
const asRead = results;
results = keepSeasonsFrom(results, year);
for (const r of results) {
  if (r.state !== "read") continue;
  const fixed = r.candidates.map(({ match, ...c }) => ({ ...c, name: table.names?.[c.name] ?? c.name }));
  Object.assign(r, matchCandidates(fixed, data, aliases));
}
// A tourism list that only repeats the computed dates is read like a projected one: names and
// times still count, its dates do not.
const echoes = echoSources(results, data.events, { year });
const ended = echoEnded(results, data.events, { year, previous, echoes });
results = markEchoes(results, echoes);
const health = healthOf(asRead, { year, previous, echoes, finders: finderFailed });
const failing = loud(health, today);
// The body lists the proposals in their own section; the issue carries them under the table.
const healthText = healthMarkdown(health, { today, loud: failing });
const issueText = healthMarkdown(health, { today, loud: failing, proposals });
const unread = results.filter((r) => r.state !== "read").map((r) => ({ id: r.id, state: r.state, why: r.why }));

const outcome = agree({ model: before, results, read, at: new Date().toISOString(), by: BY });
outcome.unmatched = outcome.unmatched.filter((u) => !(table.skip ?? []).includes(u.name));
// What seeding would do, for the list in the body only: nothing it adds is written.
const seeded = seedParades({ model: before, results, seed: table, aliases, read });
const candidates = newParadeCandidates({
  unmatched: outcome.unmatched,
  seeded,
  seededData: seeded.model,
  projected: SOURCES.filter((s) => s.projected).map((s) => s.id),
  index: buildIndex(data, aliases),
  regionOf: Object.fromEntries(results.map((r) => [r.id, r.region])),
  distinct: table.distinct,
});

// The second robot reading: a run no parser moved is rechecked when a page it cites still names its
// date for this season (the source watcher's matcher). A run the agreement rules changed or held is
// left to them. Only `checked` moves; the pages read are never copied.
const WATCH_AGENT = "MardiGrasMambo-season-data/1 (+https://github.com/BirchDesignLab/mardiGrasMambo)";
const base = outcome.changes.length ? outcome.model : before;
const touched = new Set([...outcome.changes, ...outcome.held].map((c) => `${c.id}|${c.season}`));
let rechecked = { model: base, moved: [], notRechecked: null };
if (pageMatch) {
  const targets = recheckTargets(base, year, { read: today, skip: touched, projected: results.filter((r) => r.projected).flatMap((r) => [r.url, ...(r.candidates ?? []).map((c) => c.pageUrl)].filter(Boolean)) });
  const baseSources = flat(base).sources;
  const pages = {};
  const ids = pagesToRead(targets);
  // A few pages at a time, each with its own timeout; one that fails is a line in the body, never a failed run.
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(async (id) => (pages[id] = await readPage(baseSources[id].url, WATCH_AGENT))));
    console.error(`pages ${Math.min(i + 4, ids.length)}/${ids.length}`);
  }
  // A page that timed out or dropped is read once more after the others; a refusal is not.
  const again = ids.filter((id) => pages[id]?.ok === false && /^(timed out|network error)/.test(pages[id].error));
  for (const id of again) pages[id] = await readPage(baseSources[id].url, WATCH_AGENT);
  if (again.length) console.error(`pages read again: ${again.length}`);
  rechecked = recheckByPages({ model: base, season: year, read: today, pages, targets, at: new Date().toISOString(), by: BY });
}
const after = rechecked.model;
const rulesText = rulesFor(root, flat(after));
const rulesChanged = rulesStale(root, rulesText);

// Writes the result under `dir` (the scratch copy, then the checkout); returns the paths changed.
function write(dir) {
  const changed = writeModel(dir, after);
  if (rulesChanged) {
    writeRules(dir, rulesText);
    changed.push(RULES_FILE);
  }
  for (const [season, lines] of Object.entries(outcome.lines)) {
    appendLedger(dir, season, lines);
    changed.push(`data/ledger/${season}.jsonl`);
  }
  return changed;
}

// The health is kept on every run, whether or not a pull request opens, and before a refusal exits.
async function keepHealth() {
  if (dryRun) return;
  if (github) {
    if (issueKnown) await keepHealthIssue(gh, { issue, body: `${issueText}\n${writeHealthSnapshot(health, today)}\n`, label: LABEL, title: TITLE, warn });
    else warn("Health issue not written: it could not be read, and a second one would be opened.");
  } else {
    mkdirSync(join(root, ".cache/season-data"), { recursive: true });
    writeFileSync(HEALTH_FILE, `${JSON.stringify(healthSnapshot(health, today), null, 1)}\n`);
  }
}

const changes = dataChanges(before, after);
const { open, why } = shouldOpen({ changes, today, refresh: SEASON_REFRESH });
const scratch = join(tmpdir(), `mambo-data-change-${process.pid}`);
let changed = [];
let refused = null;
if (open) {
  try {
    if (outcome.changes.length) {
      const problems = checkData(outcome.model);
      if (problems.length) throw new Error(`the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
    }
    rmSync(scratch, { recursive: true, force: true });
    cpSync(join(root, "data"), join(scratch, "data"), { recursive: true });
    mkdirSync(join(scratch, "worker/src"), { recursive: true });
    cpSync(join(root, RULES_FILE), join(scratch, RULES_FILE));
    changed = write(scratch);
    const checked = spawnSync(process.execPath, [join(root, "scripts/check-data.mjs"), "--root", scratch], { encoding: "utf8" });
    if (checked.status !== 0) throw new Error(`npm run check failed:\n${checked.stdout}${checked.stderr}`);
  } catch (e) {
    refused = e;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (refused) {
    await keepHealth();
    fail(`Not written: ${refused.message}`);
  }
  if (!dryRun) {
    write(root);
    // The README's and how-it-works' numbers, after the data they come from is written.
    await refreshFacts({
      changed: changed.length > 0, keepHealth,
      run: (script, ...rest) => spawnSync(process.execPath, [join(root, script), ...rest], { cwd: root, stdio: "inherit" }).status,
    }).catch((error) => fail(`Data written, public numbers not refreshed: ${error.message}`));
  }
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
  health: healthText,
  echoEnded: ended,
  echoTimes: echoTimes(results, data.events),
  proposals,
  viaPage: rechecked.moved,
  notRechecked: rechecked.notRechecked,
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
const healthState = failing.length ? "fail" : "ok";
console.log(`\n${isChanged ? `Files${dryRun ? " that would change" : " changed"}: ${changed.join(", ")}\n` : ""}health=${healthState}\nchanged=${isChanged}${dryRun ? " (dry run: nothing written)" : ""}`);
// Written before the health issue, so an issues API that fails cannot cost the pull request.
if (process.env.GITHUB_OUTPUT && !dryRun) appendFileSync(process.env.GITHUB_OUTPUT, `health=${healthState}\nhealth_failing=${failing.map((r) => r.id).join(",")}\nchanged=${isChanged}\n`);

await keepHealth();
