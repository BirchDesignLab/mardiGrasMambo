// The source watcher: reads every source page in the data, compares it with the last run,
// and reports which pages changed, which dates and times on them differ from the data for the
// coming season, and which pages could not be read. Facts only; the pages' own text is not copied.
// The logic is in lib/source-watch.mjs.
//
// Usage:
//   node scripts/watch-sources.mjs [--year 2027] [--no-save]
//     Prints the report as Markdown. The last run's reading is kept in .cache/source-watch/.
//   node scripts/watch-sources.mjs --github
//     Keeps one issue (label source-watch) up to date, with the last run's reading in a hidden
//     comment in its body. Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
//   node scripts/watch-sources.mjs --daily [--github] [--today 2027-02-01] [--body <file>] [--notes <file>] [--dry-run]
//     What the daily workflow runs. Out of season (lib/source-health.mjs inSeason) it does nothing
//     but on a Monday, when it runs the watch as above. In season it runs the watch, keeps the
//     reading (the issue, or the local file), and writes data/watch.json from the notes
//     (lib/source-watch.mjs watchNotes); the pull request's body is printed and written to --body.
//     --notes names the open pull request's data/watch.json, whose notes the run builds on and is
//     compared with in place of main's; a missing or unreadable file falls back to main's.
//     Prints `changed=true` or `changed=false` last (whether the notes changed) and writes it to
//     GITHUB_OUTPUT; the workflow opens or updates the pull request. --dry-run writes nothing: no
//     data/watch.json, no reading kept, no issue written.
//
// Pages are read one at a time, with a timeout each. Commits nothing; only --daily writes a data file.
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { weekdayOf } from "../lib/calendars/dates.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { formatJson } from "../lib/format-data.mjs";
import { upcomingSeason } from "../lib/occurrences.mjs";
import { inSeason } from "../lib/source-health.mjs";
import { buildRun, reportMarkdown, changeComment, readSnapshot, normaliseText, hashText, watchNotes, watchBody, baseNotes } from "../lib/source-watch.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const today = value("--today") ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
  console.error(`bad day: ${JSON.stringify(today)} (use YYYY-MM-DD)`);
  process.exit(1);
}
const yearArg = value("--year");
if (yearArg !== undefined && !/^\d{4}$/.test(yearArg)) {
  console.error(`bad year: ${JSON.stringify(yearArg)} (use four digits, for example 2027)`);
  process.exit(1);
}
const season = yearArg ?? upcomingSeason(today, "carnival");
const github = flag("--github");
const dryRun = flag("--dry-run");

const USER_AGENT = "MardiGrasMambo-source-watch/1 (+https://github.com/BirchDesignLab/mardiGrasMambo)";
const TIMEOUT_MS = 25000;
const MAX_BYTES = 15 * 1024 * 1024;

async function readPage(url) {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8" },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return { ok: false, error: "too large" };
    const isText = /text\/html|text\/plain|xhtml|xml/.test(type) || (!type && !/\.pdf$/i.test(url));
    if (!isText) return { ok: true, kind: "binary", hash: hashText(bytes), contentType: type };
    return { ok: true, kind: "text", text: normaliseText(bytes.toString("utf8")) };
  } catch (e) {
    const c = e?.cause?.code;
    const why = e?.name === "TimeoutError" ? "timed out" : c === "ENOTFOUND" || c === "EAI_AGAIN" ? "address not found (DNS)" : c ? `network error (${c})` : `could not read (${e?.name ?? "error"})`;
    return { ok: false, error: why };
  }
}

async function readAll() {
  const pages = {};
  const ids = Object.keys(data.sources);
  for (const [i, id] of ids.entries()) {
    pages[id] = await readPage(data.sources[id].url);
    console.error(`${i + 1}/${ids.length} ${id}: ${pages[id].ok ? pages[id].kind : pages[id].error}`);
  }
  return pages;
}

// ---------------------------------------------------------------- GitHub mode

const LABEL = "source-watch";
const TITLE = "Source watch: what changed on the parades' pages";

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

async function readIssue() {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) {
    console.error("--github needs GITHUB_TOKEN and GITHUB_REPOSITORY");
    process.exit(1);
  }
  const open = (await gh(`/issues?labels=${LABEL}&state=open&per_page=10`)) ?? [];
  const issue = open.filter((i) => !i.pull_request).sort((a, b) => a.number - b.number)[0] ?? null;
  return { issue, previous: issue ? readSnapshot(issue.body) : null };
}

async function keepIssue(issue, run) {
  const body = reportMarkdown(run, { today, withSnapshot: true });
  let number;
  if (issue) {
    await gh(`/issues/${issue.number}`, { method: "PATCH", body: { body } });
    number = issue.number;
  } else {
    if (!(await gh(`/labels/${LABEL}`))) {
      await gh("/labels", { method: "POST", body: { name: LABEL, color: "c5def5", description: "The weekly source watcher's report" } });
    }
    number = (await gh("/issues", { method: "POST", body: { title: TITLE, body, labels: [LABEL] } })).number;
  }
  const comment = changeComment(run, today);
  if (comment) await gh(`/issues/${number}/comments`, { method: "POST", body: { body: comment } });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, reportMarkdown(run, { today }));
  console.log(`issue #${number} ${issue ? "updated" : "opened"}${comment ? ", change comment posted" : ""}`);
}

async function runGithub() {
  const { issue, previous } = await readIssue();
  await keepIssue(issue, buildRun(data, season, await readAll(), previous));
}

// ---------------------------------------------------------------- local mode

const SNAPSHOT_DIR = new URL("../.cache/source-watch/", import.meta.url);
const SNAPSHOT_FILE = new URL("snapshot.json", SNAPSHOT_DIR);

function readLocalSnapshot() {
  if (!existsSync(SNAPSHOT_FILE)) return null;
  try {
    return JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8"));
  } catch {
    return null;
  }
}

function keepLocalSnapshot(run) {
  if (flag("--no-save")) return;
  mkdirSync(SNAPSHOT_DIR, { recursive: true });
  writeFileSync(SNAPSHOT_FILE, JSON.stringify(run.snapshot, null, 1) + "\n");
}

async function runLocal() {
  const run = buildRun(data, season, await readAll(), readLocalSnapshot());
  process.stdout.write(reportMarkdown(run, { today }));
  keepLocalSnapshot(run);
}

// ---------------------------------------------------------------- daily mode

const WATCH_FILE = new URL("../data/watch.json", import.meta.url);

function readPending() {
  const path = value("--notes");
  if (!path || !existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function sayChanged(changed) {
  console.log(`changed=${changed}${dryRun ? " (dry run: nothing written)" : ""}`);
  if (process.env.GITHUB_OUTPUT && !dryRun) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}

async function runDaily() {
  if (!inSeason(today)) {
    const monday = weekdayOf(today) === "mon";
    if (monday && !dryRun) await (github ? runGithub() : runLocal());
    else console.log(`${today} is out of season${monday ? "" : " and not a Monday"}: no watch run, no notes.`);
    return sayChanged(false);
  }
  const { issue, previous } = github ? await readIssue() : { issue: null, previous: readLocalSnapshot() };
  const pages = await readAll();
  const run = buildRun(data, season, pages, previous);
  if (!dryRun) await (github ? keepIssue(issue, run) : keepLocalSnapshot(run));
  const base = baseNotes(JSON.parse(readFileSync(WATCH_FILE, "utf8")), readPending());
  const notes = watchNotes({ snapshot: previous, run, events: data.events, today, pages, notes: base });
  // Only the notes count: a new `generated` alone opens no pull request.
  const changed = JSON.stringify(notes) !== JSON.stringify(base);
  const body = watchBody(notes, { data, today });
  if (value("--body")) writeFileSync(value("--body"), body);
  if (changed) {
    const text = formatJson({ version: 1, generated: new Date().toISOString(), notes });
    if (!dryRun) writeFileSync(WATCH_FILE, text);
    console.log(`data/watch.json${dryRun ? ", as it would be written" : ""}:\n${text}`);
  } else {
    console.log("The notes did not change.\n");
  }
  console.log(`Pull request body:\n${body}`);
  sayChanged(changed);
}

await (flag("--daily") ? runDaily() : github ? runGithub() : runLocal());
