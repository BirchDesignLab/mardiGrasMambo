// CI: puts the pull request's page preview address in one comment, edited in place on each push.
// Reads the saved output of `wrangler versions upload --preview-alias pr-<number>` from the file
// named by UPLOAD_LOG. Needs GH_TOKEN, REPO (owner/name), PR (number) and SHA.
//   node scripts/ci/preview-comment.mjs     (DRY_RUN=1 prints the comment instead)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const MARKER = "<!-- mambo-preview -->";

// The address after "Version Preview Alias URL:", only an https workers.dev one; null when absent.
export function findPreviewUrl(stdout) {
  const m = /^\s*Version Preview Alias URL:\s*(\S+)\s*$/m.exec(String(stdout ?? ""));
  if (!m) return null;
  try {
    const url = new URL(m[1]);
    return url.protocol === "https:" && url.hostname.endsWith(".workers.dev") ? m[1] : null;
  } catch {
    return null;
  }
}

export function previewComment({ url, sha, pr }) {
  return [
    MARKER,
    "# Page preview",
    "",
    `**${url}**`,
    "",
    `Pull request #${pr} at commit \`${String(sha ?? "").slice(0, 7)}\`, built with every flag on.`,
    "",
    "This preview talks to no backend: sightings, parking and the form are off in previews.",
    "",
    "<sub>Updated on every push. The address stays the same for this pull request.</sub>",
  ].join("\n");
}

// The workflow's own comments come from this account (the built-in token); anyone else's are left alone.
const BOT_LOGIN = "github-actions[bot]";

// Edits the workflow's pull request comment that starts with marker, or posts one. Shared with pr-comment.mjs.
export function upsertMarkedComment(marker, body, { gh, env = process.env }) {
  for (const name of ["GH_TOKEN", "REPO", "PR"]) if (!env[name]) throw new Error(`${name} is not set`);
  const mine = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${env.REPO}/issues/${env.PR}/comments`]))
    .flat().find((c) => c.user?.login === BOT_LOGIN && c.body?.startsWith(marker));
  const payload = JSON.stringify({ body });
  if (mine) gh(["api", "-X", "PATCH", `repos/${env.REPO}/issues/comments/${mine.id}`, "--input", "-"], payload);
  else gh(["api", "-X", "POST", `repos/${env.REPO}/issues/${env.PR}/comments`, "--input", "-"], payload);
  return mine ? `Updated comment ${mine.id}` : "Posted a new comment";
}

export const postPreviewComment = (body, deps) => upsertMarkedComment(MARKER, body, deps);

const runGh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const env = process.env;
  try {
    if (!env.UPLOAD_LOG) throw new Error("UPLOAD_LOG is not set (the saved versions upload output)");
    const url = findPreviewUrl(readFileSync(env.UPLOAD_LOG, "utf8"));
    if (!url) {
      throw new Error("no preview alias address in the versions upload output; the account's workers.dev subdomain may have previews turned off");
    }
    const body = previewComment({ url, sha: env.SHA, pr: env.PR });
    console.log(env.DRY_RUN ? body : postPreviewComment(body, { gh: runGh, env }));
  } catch (err) {
    console.error(`preview-comment: ${String(err.stderr || err.message).trim()}`);
    process.exit(1);
  }
}
