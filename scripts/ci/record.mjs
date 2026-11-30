// CI: the public record. A public repo shows more than its files: every commit says who wrote it,
// and every issue and comment can be read. This check reads all of it.
//
// 1. New commits (the ones this pull request adds): an author or committer address that is not a
//    no-reply address, an email address or local path in a message or an added line. Fails.
// 2. The whole history: the same, as a warning. A merge made in the hosting site's web page can
//    put a real address on a commit after the pull request passed.
// 3. Issues, pull requests and comments: the same, as a warning (anyone can post one).
//
// Env: NEW_RANGE (revisions this change adds; empty on a push), WHOLE (what to read for the whole
// history; default HEAD), REPO and GH_TOKEN (for the threads; skipped without them).
// Runs locally too: node scripts/ci/record.mjs
import { spawnSync, execFileSync } from "node:child_process";
import { publish } from "./publish.mjs";

const { NEW_RANGE = "", WHOLE = "HEAD", REPO = "", GH_TOKEN = "" } = process.env;
const run = (args) => {
  const r = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  const lines = (r.stdout ?? "").trim().split("\n").filter(Boolean);
  const last = lines.pop() ?? "";
  const m = /^(\d+) \w+ checked, (\d+) found/.exec(last);
  return m ? { checked: +m[1], found: +m[2], hits: lines } : { error: (r.stderr || last || "no output").trim().split("\n")[0] };
};
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();

const fresh = NEW_RANGE ? run(["scripts/check-history.mjs", "--range", NEW_RANGE]) : null;
const whole = run(["scripts/check-history.mjs", "--range", WHOLE]);
const threads = REPO && GH_TOKEN ? run(["scripts/github/check-public-threads.mjs", REPO]) : null;

const writers = new Set(git("log", WHOLE, "--format=%an").split("\n")).size;
const first = git("log", WHOLE, "--reverse", "--format=%as").split("\n")[0];

const rows = [];
const row = (label, r, unit, failing) => {
  if (!r) return rows.push(`| skipped | ${label} | not run here | |`);
  if (r.error) return rows.push(`| ${failing ? "**fail**" : "warn"} | ${label} | could not run: ${r.error} | |`);
  const state = r.found === 0 ? "pass" : failing ? "**fail**" : "warn";
  rows.push(`| ${state} | ${label} | ${r.checked} ${unit} read | ${r.found === 0 ? "nothing found" : `${r.found} found`} |`);
};
row("Commits this change adds", fresh, "commits", true);
row("The whole history", whole, "commits", false);
row("Issues, pull requests and comments", threads, "items", false);

const failed = !!fresh && (fresh.error || fresh.found > 0);
const warned = [whole, threads].filter((r) => r && (r.error || r.found > 0)).length;
const headline = failed
  ? `**This change adds ${fresh.error ? "commits that could not be read" : `${fresh.found} thing${fresh.found === 1 ? "" : "s"} a public repo should not carry`}.**`
  : warned
    ? `Nothing new to worry about; **${warned} older finding${warned === 1 ? "" : "s"}** below.`
    : `Every commit carries a no-reply address, and no message, added line, issue or comment holds an email address or a local path.`;

const detail = (title, r) => (r?.found ? [`<details><summary>${title} (${r.found})</summary>`, "", ...r.hits.slice(0, 40).map((h) => `- ${h}`), "", "</details>", ""] : []);

publish("record", [
  "## Public record",
  "",
  headline,
  "",
  "| | What | Read | Result |",
  "|---|---|---|---|",
  ...rows,
  "",
  `${whole.checked ?? "?"} commits since ${first}, written under ${writers} name${writers === 1 ? "" : "s"}. A finding names the commit or the item, never the text that matched.`,
  "",
  ...detail("In the commits this change adds", fresh),
  ...detail("In the whole history", whole),
  ...detail("In issues, pull requests and comments", threads),
].join("\n"));

process.exit(failed ? 1 : 0);
