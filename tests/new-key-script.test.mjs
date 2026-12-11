import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const script = new URL("../scripts/admin/new-key.mjs", import.meta.url);

test("new-key prints the database command through the pinned wrapper, never npx", () => {
  const r = spawnSync(process.execPath, [script.pathname.replace(/^\/([A-Za-z]:)/, "$1"), "Test device", "qa"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /node scripts\/deploy\/wrangler\.mjs d1 execute /);
  assert.doesNotMatch(r.stdout, /npx/);
});

test("new-key header points at the pinned login and the install step, never npx", () => {
  const src = readFileSync(script, "utf8");
  assert.match(src, /node scripts\/deploy\/wrangler\.mjs login/);
  assert.match(src, /npm ci --prefix tools\/deploy/);
  assert.doesNotMatch(src, /npx/);
});
