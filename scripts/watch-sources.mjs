// The source watcher: reads every source page in the data, compares it with the last run,
// and reports which pages changed, which dates and times on them differ from the data for the
// coming season, and which pages could not be read. Facts only; the pages' own text is not copied.
// The logic is in lib/source-watch.mjs.
//
// Usage:
//   node scripts/watch-sources.mjs [--year 2027] [--no-save]
//     Prints the report as Markdown. The last run's reading is kept in .cache/source-watch/.
//   node scripts/watch-sources.mjs --github
//     What the weekly workflow runs: keeps one issue (label source-watch) up to date, with the last
//     run's reading in a hidden comment in its body. Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
//
// Pages are read one at a time, with a timeout each. Commits nothing; changes no data.
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { upcomingSeason } from "../lib/occurrences.mjs";
import { buildRun, reportMarkdown, changeComment, readSnapshot, normaliseText, hashText } from "../lib/source-watch.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const today = new Date().toISOString().slice(0, 10);
const yearArg = value("--year");
if (yearArg !== undefined && !/^\d{4}$/.test(yearArg)) {
  console.error(`bad year: ${JSON.stringify(yearArg)} (use four digits, for example 2027)`);
  process.exit(1);
}
const season = yearArg ?? upcomingSeason(today, "carnival");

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

async function runGithub() {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) {
    console.error("--github needs GITHUB_TOKEN and GITHUB_REPOSITORY");
    process.exit(1);
  }
  const open = (await gh(`/issues?labels=${LABEL}&state=open&per_page=10`)) ?? [];
  const issue = open.filter((i) => !i.pull_request).sort((a, b) => a.number - b.number)[0] ?? null;
  const previous = issue ? readSnapshot(issue.body) : null;
  const run = buildRun(data, season, await readAll(), previous);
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

// ---------------------------------------------------------------- local mode

async function runLocal() {
  const dir = new URL("../.cache/source-watch/", import.meta.url);
  const file = new URL("snapshot.json", dir);
  let previous = null;
  if (existsSync(file)) {
    try {
      previous = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      previous = null;
    }
  }
  const run = buildRun(data, season, await readAll(), previous);
  process.stdout.write(reportMarkdown(run, { today }));
  if (!flag("--no-save")) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(run.snapshot, null, 1) + "\n");
  }
}

await (flag("--github") ? runGithub() : runLocal());
