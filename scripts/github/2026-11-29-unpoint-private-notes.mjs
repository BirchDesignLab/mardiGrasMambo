// One-off, 11-29-26: the repo went public, and issue text still pointed at planning notes that are
// not in it (`private/docs/...`). Rewrites each such pointer, in issue bodies and comments, to say
// the notes are kept outside this repo. Safe to run again: text with no pointer is left alone.
//
// Usage: node scripts/github/2026-11-29-unpoint-private-notes.mjs <owner/repo> [--dry]
import { execFileSync } from "node:child_process";

const [repo, flag] = process.argv.slice(2);
if (!repo) {
  console.error("usage: node scripts/github/2026-11-29-unpoint-private-notes.mjs <owner/repo> [--dry]");
  process.exit(1);
}
const dry = flag === "--dry";
const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 1 << 28 });
const api = (path) => JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/${path}`])).flat();

const NOTES = "the planning notes (kept outside this repo)";
const reword = (text) => text
  .replace(/\(`private[\/][^`]*`\)/g, "(see the planning notes, kept outside this repo)")
  .replace(/`private[\/][^`]*`/g, NOTES)
  .replace(/\bprivate[\/]docs[\/][\w./-]+/g, NOTES);

let changed = 0;
const patch = (path, was, label) => {
  const next = reword(was ?? "");
  if (next === (was ?? "")) return;
  changed++;
  console.log(label);
  if (!dry) gh(["api", "-X", "PATCH", `repos/${repo}/${path}`, "--input", "-"], JSON.stringify({ body: next }));
};

for (const i of api("issues?state=all&per_page=100")) patch(`issues/${i.number}`, i.body, `${i.pull_request ? "pull" : "issue"} ${i.number}`);
for (const c of api("issues/comments?per_page=100")) patch(`issues/comments/${c.id}`, c.body, `comment ${c.id}`);
console.log(`${changed} ${dry ? "would change" : "changed"}`);
