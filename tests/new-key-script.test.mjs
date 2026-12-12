import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { KEY_PATTERN } from "../lib/admin.mjs";

const script = fileURLToPath(new URL("../scripts/admin/new-key.mjs", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
const base = mkdtempSync(join(tmpdir(), "new-key-"));
after(() => rmSync(base, { recursive: true, force: true }));

const expires = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
const good = (out) => ["--name", "Test device", "--preset", "qa", "--expires", expires, "--out", out];

test("new-key writes the key, the QR and the workflow inputs outside the repo, and never prints the key", () => {
  const out = join(base, "ok");
  const r = run(...good(out));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(out).sort(), ["add-key.txt", "key-qr.svg", "key.txt"]);
  const key = readFileSync(join(out, "key.txt"), "utf8").trim();
  assert.match(key, KEY_PATTERN);
  assert.equal(r.stdout.includes(key), false);
  assert.equal(r.stderr.includes(key), false);
  assert.equal(readFileSync(join(out, "add-key.txt"), "utf8").includes(key), false);
  assert.match(r.stdout, /Start Actions, Add admin key, Run workflow, and paste these\./);
  assert.match(r.stdout, /never a person's/);
  assert.match(r.stdout, /capabilities: notes:write\n/);
});

test("new-key refuses an --out inside the repo and writes nothing", () => {
  const inside = join(repo, "ci-out", "key-refused-test");
  const r = run(...good(inside));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /inside the repo/);
  assert.equal(existsSync(inside), false);
});

test("new-key refuses the float preset, and a folder that already holds a key", () => {
  const out = join(base, "float");
  const float = run("--name", "Test device", "--preset", "float", "--expires", expires, "--out", out);
  assert.equal(float.status, 1);
  assert.match(float.stderr, /owner, status, qa/);
  assert.equal(existsSync(out), false);
  const again = join(base, "twice");
  assert.equal(run(...good(again)).status, 0);
  const second = run(...good(again));
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already holds key files/);
});

test("new-key needs every flag and sends nothing anywhere", () => {
  assert.equal(run("--name", "Test device", "--preset", "qa", "--expires", expires).status, 1, "no --out");
  assert.equal(run("--name", "Test device", "--preset", "qa", "--out", join(base, "no-date")).status, 1, "no --expires");
  const src = readFileSync(script, "utf8");
  assert.doesNotMatch(src, /npx|fetch\(|https?\.request/);
});
