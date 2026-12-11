import { test } from "node:test";
import assert from "node:assert/strict";
import { MARKER, findPreviewUrl, previewComment, postPreviewComment, upsertMarkedComment } from "../scripts/ci/preview-comment.mjs";

// Synthetic, in the shape `wrangler versions upload` prints (wrangler 4.173.1, wrangler-dist/cli.js,
// uploadWorkerVersion): plain logger lines; the two preview lines appear only when the account's
// workers.dev subdomain has previews on, the alias line only with --preview-alias.
const UPLOAD = [
  "Total Upload: 812.40 KiB / gzip: 201.33 KiB",
  "Uploaded mardi-gras-mambo-preview (3.21 sec)",
  "Worker Version ID: 1a2b3c4d-0000-4000-8000-000000000000",
  "Version Preview URL: https://1a2b3c4d-mardi-gras-mambo-preview.example.workers.dev",
  "Version Preview Alias URL: https://pr-42-mardi-gras-mambo-preview.example.workers.dev",
  "",
].join("\n");

test("findPreviewUrl takes the alias address, not the version address", () => {
  assert.equal(findPreviewUrl(UPLOAD), "https://pr-42-mardi-gras-mambo-preview.example.workers.dev");
  assert.equal(findPreviewUrl(UPLOAD.replaceAll("\n", "\r\n")), "https://pr-42-mardi-gras-mambo-preview.example.workers.dev");
});

test("findPreviewUrl is null without an alias line or with an address off workers.dev", () => {
  assert.equal(findPreviewUrl(UPLOAD.split("\n").filter((l) => !l.includes("Alias")).join("\n")), null);
  assert.equal(findPreviewUrl("Uploaded mardi-gras-mambo-preview (1.00 sec)\nWorker Version ID: x\n"), null);
  assert.equal(findPreviewUrl("Version Preview Alias URL: http://pr-1-x.example.workers.dev"), null);
  assert.equal(findPreviewUrl("Version Preview Alias URL: https://pr-1.evil.example"), null);
  assert.equal(findPreviewUrl("Version Preview Alias URL: https://pr-1.workers.dev.evil.example"), null);
  assert.equal(findPreviewUrl(""), null);
});

test("previewComment starts with the marker and names the address, commit, flags and no backend", () => {
  const body = previewComment({ url: "https://pr-42-mardi-gras-mambo-preview.example.workers.dev", sha: "0123456789abcdef0123456789abcdef01234567", pr: "42" });
  assert.ok(body.startsWith(`${MARKER}\n`));
  assert.equal(MARKER, "<!-- mambo-preview -->");
  assert.ok(body.includes("https://pr-42-mardi-gras-mambo-preview.example.workers.dev"));
  assert.ok(body.includes("0123456"));
  assert.ok(body.includes("every flag on"));
  assert.ok(body.includes("talks to no backend: sightings, parking and the form are off in previews"));
  assert.ok(!body.includes("\u2014"));
});

const BOT = { login: "github-actions[bot]" };
// Comments are the workflow's own unless a test gives another author.
function fakeGh(comments) {
  comments = comments.map((c) => ({ user: BOT, ...c }));
  const calls = [];
  const gh = (args, input) => {
    calls.push({ args, input });
    if (args.includes("--paginate")) return JSON.stringify([comments]);
    return "{}";
  };
  return { gh, calls };
}
const env = { GH_TOKEN: "t", REPO: "o/r", PR: "42" };

test("postPreviewComment edits the comment that carries the marker", () => {
  const { gh, calls } = fakeGh([{ id: 7, body: "other" }, { id: 9, body: `${MARKER}\nold` }]);
  assert.equal(postPreviewComment("new body", { gh, env }), "Updated comment 9");
  assert.deepEqual(calls[0].args, ["api", "--paginate", "--slurp", "repos/o/r/issues/42/comments"]);
  assert.deepEqual(calls[1].args, ["api", "-X", "PATCH", "repos/o/r/issues/comments/9", "--input", "-"]);
  assert.deepEqual(JSON.parse(calls[1].input), { body: "new body" });
  assert.equal(calls.length, 2);
});

test("postPreviewComment posts a new comment when none carries the marker", () => {
  const { gh, calls } = fakeGh([{ id: 7, body: "<!-- mambo-ci -->\nchecks" }]);
  assert.equal(postPreviewComment("new body", { gh, env }), "Posted a new comment");
  assert.deepEqual(calls[1].args, ["api", "-X", "POST", "repos/o/r/issues/42/comments", "--input", "-"]);
});

test("postPreviewComment refuses without GH_TOKEN, REPO or PR", () => {
  const { gh, calls } = fakeGh([]);
  for (const missing of ["GH_TOKEN", "REPO", "PR"]) {
    assert.throws(() => postPreviewComment("b", { gh, env: { ...env, [missing]: "" } }), new RegExp(missing));
  }
  assert.equal(calls.length, 0);
});

test("upsertMarkedComment finds the comment by the marker it is given (shared with pr-comment.mjs)", () => {
  const ci = "<!-- mambo-ci -->";
  const { gh, calls } = fakeGh([{ id: 5, body: `${MARKER}\npreview` }, { id: 8, body: `${ci}\nchecks` }]);
  assert.equal(upsertMarkedComment(ci, "new", { gh, env }), "Updated comment 8");
  assert.deepEqual(calls[1].args, ["api", "-X", "PATCH", "repos/o/r/issues/comments/8", "--input", "-"]);
});

test("upsertMarkedComment never edits someone else's comment that starts with the marker", () => {
  const { gh, calls } = fakeGh([{ id: 3, body: `${MARKER}\nnot ours`, user: { login: "someone" } }]);
  assert.equal(upsertMarkedComment(MARKER, "new", { gh, env }), "Posted a new comment");
  assert.deepEqual(calls[1].args, ["api", "-X", "POST", "repos/o/r/issues/42/comments", "--input", "-"]);
});
