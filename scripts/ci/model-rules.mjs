// CI: the rules the data model depends on.
//   1. Nothing reads a series' `seasons` (or the legacy `years`) except through lib/occurrences.mjs,
//      so every answer to "when" comes from one place.
//   2. A route history file that exists on main is never deleted: a replaced line is kept.
//   3. No tracked code names the old single-file data (the parade file and the site file), except the
//      one-off records and the one reader of old trees listed below.
//   node scripts/ci/model-rules.mjs [--repo <dir>]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// A property read or a quoted index. The lookbehind keeps a spread of a local (`...seasons`) out.
const READ = /(?<!\.)(\.|\?\.)(seasons|years)\b|\[\s*["'`](seasons|years)["'`]\s*\]/;
const SCANNED = /^(lib|site|worker|scripts|tests)\/.*\.(mjs|js)$/;
const ALLOWED = [
  /^lib\/occurrences\.mjs$/,
  /^lib\/check-data\.mjs$/,
  /^scripts\/(migrations|data-fixes|research)\//,
  /^tests\/(occurrences|check-data|migration)\.test\.mjs$/,
  /^tests\/fixtures\//,
  // Snapshots old git trees, whose data is the legacy `years` shape (permanent, like the migrations).
  /^scripts\/ci\/equivalence\/adapter-legacy\.mjs$/,
];
// Rule 3: the old files. A mention is the name anywhere in a line, comments included.
const OLD_FILES = /parades\.json|data\/site\.json/;
const OLD_FILES_ALLOWED = [
  /^scripts\/(migrations|data-fixes|research|fixtures|github)\//,
  /^tests\/fixtures\//,
  /^tests\/migration\.test\.mjs$/,
  // Reads the old trees it is asked to compare, by design (permanent, one file).
  /^scripts\/ci\/equivalence\/adapter-legacy\.mjs$/,
];
const HISTORY = "data/routes/history/";

export const isAllowed = (file) => ALLOWED.some((re) => re.test(file));
export const isOldFilesAllowed = (file) => OLD_FILES_ALLOWED.some((re) => re.test(file));

// The 1-based line numbers naming an old data file.
export function findOldFiles(text) {
  const lines = [];
  text.split("\n").forEach((line, i) => { if (OLD_FILES.test(line)) lines.push(i + 1); });
  return lines;
}

// "file:line" for each mention in the scanned files that rule 3 does not allow.
export function scanOldFiles(files, readFile) {
  const hits = [];
  for (const file of files) {
    if (!SCANNED.test(file) || isOldFilesAllowed(file)) continue;
    for (const line of findOldFiles(readFile(file))) hits.push(`${file}:${line}`);
  }
  return hits;
}

// The 1-based line numbers holding a read.
export function findReads(text) {
  const lines = [];
  text.split("\n").forEach((line, i) => { if (READ.test(line)) lines.push(i + 1); });
  return lines;
}

// "file:line" for each read in the scanned, not allowed files; `readFile(path)` gives a file's text.
export function scanFiles(files, readFile) {
  const hits = [];
  for (const file of files) {
    if (!SCANNED.test(file) || isAllowed(file)) continue;
    for (const line of findReads(readFile(file))) hits.push(`${file}:${line}`);
  }
  return hits;
}

export const lostHistory = (before, after) => {
  const kept = new Set(after);
  return before.filter((f) => f.startsWith(HISTORY) && !kept.has(f));
};

const lines = (text) => text.split("\n").filter(Boolean);

export function check(repo, log = console.log) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  const problems = [];
  const files = lines(git("ls-files")).filter((f) => existsSync(join(repo, f)));
  const hits = scanFiles(files, (f) => readFileSync(join(repo, f), "utf8"));
  for (const hit of hits) problems.push(`${hit}: reads seasons or years directly; use lib/occurrences.mjs`);
  log(`${files.filter((f) => SCANNED.test(f) && !isAllowed(f)).length} files read for direct seasons and years reads, ${hits.length} found`);
  const old = scanOldFiles(files, (f) => readFileSync(join(repo, f), "utf8"));
  for (const hit of old) problems.push(`${hit}: names an old data file; the data is in data/edition.json and data/regions/`);
  log(`${files.filter((f) => SCANNED.test(f) && !isOldFilesAllowed(f)).length} files read for old data file names, ${old.length} found`);

  const inCI = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
  const mergeBase = () => {
    git("rev-parse", "--verify", "-q", "origin/main");
    return git("merge-base", "origin/main", "HEAD").trim();
  };
  let base = null;
  try { base = mergeBase(); } catch { /* no origin/main here */ }
  if (base === null && inCI) {
    // A CI checkout is shallow and holds no origin/main: fetch it, with the history the merge base needs.
    try {
      const shallow = git("rev-parse", "--is-shallow-repository").trim() === "true";
      git("fetch", "-q", "--no-tags", ...(shallow ? ["--unshallow"] : []), "origin", "main:refs/remotes/origin/main");
      base = mergeBase();
    } catch { /* fetch failed */ }
  }
  if (base === null && inCI) {
    problems.push("route history check could not run: origin/main is not available");
  } else if (base === null) {
    log("route history check skipped: origin/main is not available");
  } else {
    const lost = lostHistory(lines(git("ls-tree", "-r", "--name-only", base, "--", HISTORY)), lines(git("ls-tree", "-r", "--name-only", "HEAD", "--", HISTORY)));
    for (const f of lost) problems.push(`${f}: a route history file that exists on main is missing`);
    log(`route history: ${lost.length} files missing since main`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf("--repo");
  const repo = i > 0 ? resolve(process.argv[i + 1]) : fileURLToPath(new URL("../../", import.meta.url));
  const problems = check(repo);
  for (const p of problems) console.error(p);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
