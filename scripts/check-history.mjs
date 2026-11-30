// Checks what a public reader can reach beyond the current files: every commit on every branch
// (who wrote it, its message, every line it added). A repo made public shows all of it.
// Looks for: names and addresses on commits that are not the no-reply kind, email addresses,
// local file paths, em dashes in messages, and anything matching a private word list
// (one regular expression per line; lines starting with # are skipped).
//
// Usage: node scripts/check-history.mjs [word list file] [--range <revisions>]
// --range checks only those commits (for example main..HEAD, or HEAD) instead of every branch.
// Exits 1 when anything is found.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const at = args.indexOf("--range");
const range = at >= 0 ? args.splice(at, 2)[1] : "--all";
const [listFile] = args;
const patterns = listFile
  ? readFileSync(listFile, "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((p) => new RegExp(p, "i"))
  : [];

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30 });

const EM_DASH = String.fromCharCode(0x2014);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g;
// Addresses that say nothing about anyone.
const SAFE_EMAIL = /noreply|no-reply|@example\.|@users\.noreply\.github\.com$/i;
const LOCAL_PATH = /[A-Za-z]:\\(Users|git)\\|\/(Users|home)\/[a-z]/;
// Outside code and data, not ours to reword.
const SKIP_FILE = /^(dist\/|data\/routes\/|\.cache\/)|\.(pmtiles|pbf|png|jpg|ico|woff2?)$/;

let hits = 0;
const seen = new Set();
const hit = (msg) => { if (!seen.has(msg)) { seen.add(msg); hits++; console.log(msg); } };
const badEmails = (text) => (text.match(EMAIL) ?? []).filter((e) => !SAFE_EMAIL.test(e));

// 1. Who is on each commit.
const SEP = "\x1f";
const people = git("log", range, `--format=%h${SEP}%an${SEP}%ae${SEP}%cn${SEP}%ce`).split("\n").filter(Boolean);
for (const line of people) {
  const [sha, an, ae, cn, ce] = line.split(SEP);
  for (const [role, name, email] of [["author", an, ae], ["committer", cn, ce]]) {
    if (!SAFE_EMAIL.test(email)) hit(`${sha}: ${role} address is not a no-reply address (the name beside it shows too)`);
    else if (patterns.some((re) => re.test(name))) hit(`${sha}: ${role} name matches the word list`);
  }
}

// 2. Messages.
for (const block of git("log", range, `--format=%h${SEP}%B%x1e`).split("\x1e")) {
  const [sha, body = ""] = block.trim().split(SEP);
  if (!sha) continue;
  if (body.includes(EM_DASH)) hit(`${sha}: em dash in the message`);
  if (badEmails(body).length) hit(`${sha}: email address in the message`);
  if (LOCAL_PATH.test(body)) hit(`${sha}: local path in the message`);
  if (patterns.some((re) => re.test(body))) hit(`${sha}: message matches the word list`);
}

// 3. Every line a commit added.
let sha = "";
let file = "";
for (const line of git("log", range, "-p", "--no-color", "--format=\x1e%h").split("\n")) {
  if (line.startsWith("\x1e")) { sha = line.slice(1); continue; }
  if (line.startsWith("+++ ")) { file = line.slice(6); continue; }
  if (!line.startsWith("+") || SKIP_FILE.test(file)) continue;
  if (badEmails(line).length) hit(`${sha} ${file}: email address`);
  if (LOCAL_PATH.test(line)) hit(`${sha} ${file}: local path`);
  if (patterns.some((re) => re.test(line))) hit(`${sha} ${file}: matches the word list`);
}

console.log(`${people.length} commits checked, ${hits} found`);
process.exit(hits ? 1 : 0);
