import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reportName } from "../scripts/ci/report-name.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the phone check writes report-phone unless REPORT names another", () => {
  assert.equal(reportName({}), "phone");
  assert.equal(reportName({ REPORT: "" }), "phone");
  assert.equal(reportName({ REPORT: "flags" }), "flags");
});

test("a report name that is not a plain word is refused", () => {
  for (const bad of ["../x", "a/b", "a b", "x.md"]) assert.throws(() => reportName({ REPORT: bad }), /REPORT/);
});

test("the pull request comment lists the flags and migrations checks", () => {
  const env = { ...process.env, DRY_RUN: "1", RUN_URL: "https://example.test/run", SHA: "abcdef0123", RESULT_FLAGS: "success", RESULT_MIGRATIONS: "failure" };
  const out = execFileSync(process.execPath, ["scripts/ci/pr-comment.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /\| 🟢 pass \| Every flag on \|/);
  assert.match(out, /\| 🔴 \*\*fail\*\* \| Database migrations \|/);
  assert.match(out, /1 of 10 checks failing/);
});

test("the pull request comment gives each offline drill build its own result", () => {
  const env = { ...process.env, DRY_RUN: "1", RUN_URL: "https://example.test/run", SHA: "abcdef0123", RESULT_OFFLINE_DRILL: "success", RESULT_OFFLINE_DRILL_FLAGS: "failure" };
  const out = execFileSync(process.execPath, ["scripts/ci/pr-comment.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /\| 🟢 pass \| Offline drill \|/);
  assert.match(out, /\| 🔴 \*\*fail\*\* \| Offline drill, every flag on \|/);
});
