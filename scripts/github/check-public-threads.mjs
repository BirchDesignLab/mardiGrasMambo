// Checks what a public repo shows besides code: every issue, pull request, comment and review
// comment. Looks for email addresses, local file paths, pointers at notes a reader cannot open,
// em dashes, and anything matching a private word list (one regular expression per line).
// Needs the gh CLI, signed in.
//
// Usage: node scripts/github/check-public-threads.mjs <owner/repo> [word list file]
// Exits 1 when anything is found.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [repo, listFile] = process.argv.slice(2);
if (!repo) {
  console.error("usage: node scripts/github/check-public-threads.mjs <owner/repo> [word list file]");
  process.exit(1);
}
const patterns = listFile
  ? readFileSync(listFile, "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((p) => new RegExp(p, "i"))
  : [];

const api = (path) =>
  JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", `repos/${repo}/${path}`], { encoding: "utf8", maxBuffer: 1 << 28 })).flat();

const tail = (url) => url.split("/").slice(-2).join("/");
const items = [
  ...api("issues?state=all&per_page=100").map((i) => ({ id: `${i.pull_request ? "pull" : "issue"} ${i.number}`, text: `${i.title}\n${i.body ?? ""}` })),
  ...api("issues/comments?per_page=100").map((c) => ({ id: `comment ${tail(c.html_url)}`, text: c.body ?? "" })),
  ...api("pulls/comments?per_page=100").map((c) => ({ id: `review comment ${tail(c.html_url)}`, text: c.body ?? "" })),
];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g;
const checks = [
  ["email address", (t) => (t.match(EMAIL) ?? []).some((e) => !/noreply|no-reply|@example\./i.test(e))],
  ["local path", (t) => /[A-Za-z]:\\(Users|git)\\|\/(Users|home)\/[a-z]/.test(t)],
  ["points at private notes", (t) => /\bprivate[\\/]|(^|[\s`(])docs\/[\w-]+/.test(t)],
  ["em dash", (t) => t.includes(String.fromCharCode(0x2014))],
  ["matches the word list", (t) => patterns.some((re) => re.test(t))],
];

let hits = 0;
for (const [name, test] of checks) {
  const found = items.filter((it) => test(it.text)).map((it) => it.id);
  if (!found.length) continue;
  hits += found.length;
  console.log(`${name} (${found.length}): ${found.join(", ")}`);
}
console.log(`${items.length} items checked, ${hits} found`);
process.exit(hits ? 1 : 0);
