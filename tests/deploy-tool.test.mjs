import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { wranglerPath, runWrangler, MISSING_INSTALL } from "../scripts/deploy/wrangler.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));

test("wranglerPath points into the pinned install under tools/deploy", () => {
  assert.equal(wranglerPath("/r"), join("/r", "tools", "deploy", "node_modules", "wrangler", "bin", "wrangler.js"));
});

test("a missing install says how to fix it and does not spawn", () => {
  let spawned = false;
  const spawn = () => ((spawned = true), { status: 0 });
  assert.equal(MISSING_INSTALL, "run: npm ci --prefix tools/deploy");
  assert.throws(() => runWrangler(["--version"], { root: "/r", exists: () => false, spawn }), { message: MISSING_INSTALL });
  assert.equal(spawned, false);
});

test("runWrangler runs node on the pinned wrangler with the arguments, in the repo root", () => {
  const calls = [];
  const spawn = (cmd, args, opts) => (calls.push({ cmd, args, opts }), { status: 0, stdout: "" });
  const r = runWrangler(["versions", "list"], { root: "/r", exists: () => true, spawn });
  assert.deepEqual(r, { status: 0, stdout: "" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args, [wranglerPath("/r"), "versions", "list"]);
  assert.equal(calls[0].opts.cwd, "/r");
  assert.equal(calls[0].opts.stdio, "inherit");
});

test("capture returns stdout as text and passes stderr through", () => {
  const calls = [];
  const spawn = (cmd, args, opts) => (calls.push(opts), { status: 3, stdout: "out" });
  const r = runWrangler(["x"], { capture: true, root: "/r", exists: () => true, spawn });
  assert.deepEqual(r, { status: 3, stdout: "out" });
  assert.deepEqual(calls[0].stdio, ["inherit", "pipe", "inherit"]);
  assert.equal(calls[0].encoding, "utf8");
});

test("a wrangler killed by a signal reports a failing status", () => {
  const spawn = () => ({ status: null, signal: "SIGKILL", stdout: null });
  assert.deepEqual(runWrangler([], { root: "/r", exists: () => true, spawn }), { status: 1, stdout: "" });
});

test("the deploy tool package pins wrangler exactly and has no scripts", () => {
  const pkg = JSON.parse(readFileSync(join(repo, "tools", "deploy", "package.json"), "utf8"));
  assert.match(pkg.dependencies.wrangler, /^\d+\.\d+\.\d+$/);
  assert.equal(Object.keys(pkg.dependencies).length, 1);
  assert.equal(pkg.scripts, undefined);
  assert.equal(pkg.private, true);
});
