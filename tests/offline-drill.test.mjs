import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { drillPlan, runDrill } from "../scripts/ci/offline-drill.mjs";

const root = join("/repo");
const base = { env: { PATH: "/bin", REPORT: "phone" }, root, cwd: root, node: "/usr/bin/node" };

test("the drill is the phone check on the repo's dist/, filed as report-offline", () => {
  const plan = drillPlan([], base);
  assert.equal(plan.command, "/usr/bin/node");
  assert.deepEqual(plan.args, ["scripts/ci/phone.mjs"]);
  assert.equal(plan.cwd, root);
  assert.equal(plan.env.REPORT, "offline");
  assert.equal(plan.env.PATH, "/bin");
});

test("--dist naming the repo's dist/ is accepted, however it is written", () => {
  for (const argv of [["--dist", "dist"], ["--dist=dist"], ["--dist", join(root, "dist")], ["--dist", "./dist/"]]) {
    assert.deepEqual(drillPlan(argv, base).args, ["scripts/ci/phone.mjs"], argv.join(" "));
  }
  assert.equal(drillPlan(["--dist", "../dist"], { ...base, cwd: join(root, "scripts") }).cwd, root);
});

test("--dist naming any other folder stops rather than test the wrong build", () => {
  for (const argv of [["--dist", "other"], ["--dist=/tmp/dist"], ["--dist", "dist/sub"]]) {
    assert.throws(() => drillPlan(argv, base), /only the repo's dist\//, argv.join(" "));
  }
});

test("a missing --dist value or an unknown argument stops", () => {
  assert.throws(() => drillPlan(["--dist"], base), /--dist needs a folder/);
  assert.throws(() => drillPlan(["--before", "old"], base), /unknown argument: --before/);
});

function fakeSpawn(finish) {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    queueMicrotask(() => finish(child));
    return child;
  };
  return { spawn, calls };
}

test("runDrill spawns the plan with the console attached and passes the exit code through", async () => {
  const plan = drillPlan([], base);
  for (const code of [0, 3]) {
    const { spawn, calls } = fakeSpawn((child) => child.emit("exit", code, null));
    assert.equal(await runDrill(plan, { spawn }), code);
    assert.deepEqual(calls, [{ command: plan.command, args: plan.args, options: { cwd: plan.cwd, env: plan.env, stdio: "inherit" } }]);
  }
});

test("runDrill reports 1 when the check is killed, and rejects when it cannot start", async () => {
  const killed = fakeSpawn((child) => child.emit("exit", null, "SIGKILL"));
  assert.equal(await runDrill(drillPlan([], base), { spawn: killed.spawn }), 1);
  const broken = fakeSpawn((child) => child.emit("error", new Error("ENOENT")));
  await assert.rejects(runDrill(drillPlan([], base), { spawn: broken.spawn }), /ENOENT/);
});
