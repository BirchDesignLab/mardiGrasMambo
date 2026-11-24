// One-off, 11-24-26: the planning notes moved from `docs/` to the developer's private notes folder
// (`private/docs/`, gitignored). Rewrites `docs/` to `private/docs/` in every issue body that has it.
// Safe to run again: bodies already pointing at `private/docs/` are left alone.
//
// Usage: node scripts/github/repoint-issue-notes.mjs <owner/repo>
import { execFileSync } from "node:child_process";

const [repo] = process.argv.slice(2);
if (!repo) {
  console.error("usage: node scripts/github/repoint-issue-notes.mjs <owner/repo>");
  process.exit(1);
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
const OLD = /(?<![\w/.-])docs\//g;

const issues = JSON.parse(gh("issue", "list", "-R", repo, "--state", "all", "--limit", "500", "--json", "number,body"));
for (const { number, body } of issues) {
  const next = body.replace(OLD, "private/docs/");
  if (next === body) continue;
  gh("issue", "edit", String(number), "-R", repo, "-b", next);
  console.log(`#${number}`);
}
