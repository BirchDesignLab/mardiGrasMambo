import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LIVE_SCHEMA,
  PRODUCTION_CONFIG,
  REHEARSAL_CONFIG,
  cleanupOnlyPlan,
  findWorkersDevUrl,
  maskIds,
  names,
  parseJsonOutput,
  plan,
  run,
  spawnTool,
} from "../scripts/deploy/rehearse.mjs";
import { workflowProblems } from "../scripts/ci/workflows.mjs";

const S = "4242";
const N = names(S);
const PAGE = `https://${N.page}.example.workers.dev`;
const BACKEND = `https://${N.backend}.example.workers.dev`;
const ALIAS = `https://pr-0-${N.page}.example.workers.dev`;
const D1_ID = "0a1b2c3d-0000-4000-8000-00000000d1d1";
const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
const json = (v) => JSON.stringify(v, null, 2);
const result = (rows) => json([{ results: rows, success: true, meta: { duration: 0.2 } }]);

// A pretend account. Smoke tests pass only when both scratch Workers serve the asked commit, so a
// deploy, a rollback or a missing step changes the outcome as it would on the real account.
// Outputs are synthetic, in the shapes wrangler 4.173.1 prints (wrangler-dist/cli.js).
function fakeAccount({ fail = () => false, fetchStatus = [200], aliasHeaders = true, markZeros = 0 } = {}) {
  const state = { built: null, builtPreview: false, page: null, backend: null, uploaded: null, versions: {}, applied: 0, markZeros, now: T0 };
  const calls = [];
  const reports = [];
  const saved = {};
  const removed = [];
  const slept = [];
  const out = (code, stdout = "") => ({ code, stdout, stderr: code ? "pretend failure" : "" });
  const deployed = (name, n) => `Uploaded ${name} (1.00 sec)\nDeployed ${name} triggers (0.50 sec)\n  https://${name}.example.workers.dev\nCurrent Version ID: v-${name}-${n}\n`;
  let deploys = 0;

  const wrangler = (args, opts = {}) => {
    calls.push({ tool: "wrangler", args, env: opts.env });
    if (fail("wrangler", args)) return out(1);
    const a = args.join(" ");
    const cmd = (i) => args[args.indexOf("--command") + 1] ?? "";
    if (a.startsWith("d1 create")) return out(0, `Successfully created DB '${args[2]}'\n`);
    if (a.startsWith("d1 info")) return out(0, json({ uuid: D1_ID, name: args[2], num_tables: 0, database_size: 12288 }));
    if (a.startsWith("d1 migrations apply")) return out(0, state.applied++ ? "No migrations to apply!\n" : "Migrations to be applied: 0001_init.sql\n");
    if (a.startsWith("d1 time-travel info")) return out(0, json({ bookmark: "b-info" }));
    if (a.startsWith("d1 time-travel restore")) return out(0, json({ bookmark: "00000001-00000002-00004c6d-8e61117bf38d7adb71b934ebbf891683", previous_bookmark: "b0" }));
    if (a.startsWith("d1 execute") && args.includes("--file")) return out(0, result([{ "Total queries executed": 9 }]));
    if (a.startsWith("d1 execute")) {
      const sql = cmd();
      if (sql.includes("sqlite_master")) return out(0, result([{ type: "table", name: "notes", tbl_name: "notes", sql: "CREATE TABLE notes (id TEXT)" }]));
      if (sql.includes("FROM d1_migrations")) return out(0, result([{ name: "0001_init.sql" }]));
      if (sql.includes("COUNT(*)") && sql.includes("rehearsal-adopt")) return out(0, result([{ n: 1 }]));
      if (sql.includes("COUNT(*)") && sql.includes("rehearsal-mark-")) return out(0, result([{ n: state.markZeros-- > 0 ? 0 : 3 }]));
      return out(0, result([]));
    }
    if (a.startsWith("deploy") && args.includes("--name")) {
      state.page = state.built;
      return out(0, deployed(N.page, ++deploys));
    }
    if (a.startsWith("deploy")) {
      state.backend = args[args.indexOf("--var") + 1].replace("COMMIT:", "");
      return out(0, deployed(N.backend, ++deploys));
    }
    if (a.startsWith("versions upload")) state.uploaded = { commit: state.built, preview: state.builtPreview };
    if (a.startsWith("versions upload")) return out(0, `Uploaded ${N.page} (1.00 sec)\nWorker Version ID: v-up\nVersion Preview URL: https://v-up-${N.page}.example.workers.dev\nVersion Preview Alias URL: ${ALIAS}\n`);
    if (a.startsWith("delete") || a.startsWith("d1 delete")) return out(0, "Deleted\n");
    return out(1, `fake account: unknown wrangler call ${a}`);
  };

  const node = (args, opts = {}) => {
    calls.push({ tool: "node", args, env: opts.env });
    if (fail("node", args)) return out(1);
    const [script, ...rest] = args;
    const opt = (k) => rest[rest.indexOf(k) + 1];
    if (script === "scripts/build-site.mjs") {
      state.built = opts.env.MAMBO_COMMIT;
      state.builtPreview = rest[0] === "--preview" && Number(rest[1]) > 0;
      return out(0);
    }
    if (script === "scripts/deploy/versions.mjs" && rest[0] === "current") {
      const which = opt("--name") === N.page ? "page" : "backend";
      state.versions[which] = state[which];
      return out(0, `version-of-${which}-${state[which]}\n`);
    }
    if (script === "scripts/deploy/versions.mjs" && rest[0] === "rollback") {
      const which = opt("--name") === N.page ? "page" : "backend";
      state[which] = opt("--to").replace(`version-of-${which}-`, "");
      return out(0);
    }
    if (script === "scripts/deploy/smoke.mjs") {
      const want = opt("--commit");
      return out(state.page === want && state.backend === want ? 0 : 1);
    }
    return out(0);
  };

  // The alias serves the last uploaded build: its build.json, and the preview's noindex header on /.
  let fetches = 0;
  const fetch = async (url) => {
    calls.push({ tool: "fetch", url });
    const up = state.uploaded ?? {};
    const headers = new Headers(up.preview && aliasHeaders ? { "x-robots-tag": "noindex" } : {});
    const body = { version: "v", commit: up.commit ?? null, ...(up.preview && { preview: { pr: 1 } }) };
    return { status: fetchStatus[Math.min(fetches++, fetchStatus.length - 1)], headers, json: async () => body };
  };
  const deps = {
    wrangler,
    node,
    fetch,
    sleep: async (ms) => {
      slept.push(ms);
      state.now += ms;
    },
    now: () => state.now,
    writeFile: (path, text) => {
      saved[path] = text;
    },
    removeFile: (path) => removed.push(path),
    writeReport: (text) => reports.push(text),
  };
  return { deps, calls, reports, saved, removed, slept, state };
}

const wranglerLines = (calls) => calls.filter((c) => c.tool === "wrangler").map((c) => c.args.join(" "));
const nodeLines = (calls) => calls.filter((c) => c.tool === "node").map((c) => c.args.join(" "));

test("names: the scratch names from the shared table, nothing else", () => {
  assert.deepEqual(names("123"), { page: "mambo-rehearsal-page-123", backend: "mambo-rehearsal-backend-123", db: "mambo-rehearsal-123" });
  assert.throws(() => plan(""), /suffix/);
  assert.throws(() => plan("12 3"), /suffix/);
  assert.throws(() => plan("A1"), /suffix/);
});

test("plan: the steps in order, cleanup last", () => {
  assert.deepEqual(plan(S).map((s) => s.id), ["schema", "database", "page", "migrations", "backend", "rollback", "alias", "restore", "cleanup"]);
  assert.ok(plan(S).every((s) => s.what && Array.isArray(s.commands) && s.commands.length));
  assert.equal(plan(S).at(-1).cleanup, true);
});

test("run: the whole rehearsal, every wrangler call in order", async () => {
  const acct = fakeAccount();
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, true, res.report);
  const R = REHEARSAL_CONFIG;
  const P = "wrangler.preview.jsonc";
  assert.deepEqual(wranglerLines(acct.calls), [
    `d1 execute DB --remote --json --config ${PRODUCTION_CONFIG} --command SELECT type, name, tbl_name, sql FROM sqlite_master`,
    `d1 create ${N.db} --config ${P}`,
    `d1 info ${N.db} --json --config ${P}`,
    `deploy --config ${P} --name ${N.page}`,
    `d1 execute DB --remote --yes --config ${R} --file worker/migrations/0001_init.sql`,
    `d1 execute DB --remote --config ${R} --command INSERT INTO notes (id, key_id, kind, at, received, text, fields) VALUES ('rehearsal-adopt', 'rehearsal', 'rehearsal', 0, 0, 'rehearsal', '{}')`,
    `d1 migrations apply DB --remote --config ${R} --force`,
    `d1 execute DB --remote --json --config ${R} --command SELECT name FROM d1_migrations`,
    `d1 execute DB --remote --json --config ${R} --command SELECT COUNT(*) AS n FROM notes WHERE id = 'rehearsal-adopt'`,
    `d1 migrations apply DB --remote --config ${R} --force`,
    `deploy --config ${R} --var COMMIT:first-${S}`,
    `deploy --config ${P} --name ${N.page}`,
    `deploy --config ${R} --var COMMIT:second-${S}`,
    `versions upload --config ${P} --name ${N.page} --preview-alias pr-0`,
    `d1 execute DB --remote --config ${R} --command INSERT INTO notes (id, key_id, kind, at, received, text, fields) VALUES ('rehearsal-mark-1', 'rehearsal', 'rehearsal', 0, 0, 'rehearsal', '{}'), ('rehearsal-mark-2', 'rehearsal', 'rehearsal', 0, 0, 'rehearsal', '{}'), ('rehearsal-mark-3', 'rehearsal', 'rehearsal', 0, 0, 'rehearsal', '{}')`,
    `d1 execute DB --remote --config ${R} --command DELETE FROM notes WHERE id LIKE 'rehearsal-mark-%'`,
    `d1 time-travel info DB --timestamp=2026-12-10T12:00:10.000Z --json --config ${R}`,
    `d1 time-travel restore DB --timestamp=2026-12-10T12:00:10.000Z --json --config ${R}`,
    `d1 execute DB --remote --json --config ${R} --command SELECT COUNT(*) AS n FROM notes WHERE id LIKE 'rehearsal-mark-%'`,
    `delete --name ${N.backend} --config ${P}`,
    `delete --name ${N.page} --config ${P}`,
    `d1 delete ${N.db} -y --config ${P}`,
  ]);
  assert.deepEqual(acct.removed, [R]);
  assert.deepEqual(res.results.map((r) => r.status), Array(9).fill("ok"));
});

test("run: node scripts get the earlier results (database id, addresses, versions)", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  assert.deepEqual(nodeLines(acct.calls), [
    `scripts/deploy/worker-config.mjs --out ${PRODUCTION_CONFIG} --force`,
    `scripts/deploy/schema-diff.mjs --live ${LIVE_SCHEMA} --migrations worker/migrations`,
    "scripts/build-site.mjs",
    `scripts/deploy/worker-config.mjs --rehearsal ${S} --page-origin ${PAGE} --out ${REHEARSAL_CONFIG} --force`,
    `scripts/deploy/smoke.mjs --page ${PAGE} --api ${BACKEND} --commit first-${S}`,
    `scripts/deploy/versions.mjs current --name ${N.page}`,
    `scripts/deploy/versions.mjs current --name ${N.backend}`,
    "scripts/build-site.mjs",
    `scripts/deploy/smoke.mjs --page ${PAGE} --api ${BACKEND} --commit second-${S}`,
    `scripts/deploy/versions.mjs rollback --name ${N.page} --to version-of-page-first-${S} --message rehearsal rollback`,
    `scripts/deploy/versions.mjs rollback --name ${N.backend} --to version-of-backend-first-${S} --message rehearsal rollback`,
    `scripts/deploy/smoke.mjs --page ${PAGE} --api ${BACKEND} --commit first-${S}`,
    "scripts/build-site.mjs --preview 1",
  ]);
  const env = acct.calls.filter((c) => c.tool === "node" && c.env).map((c) => c.env);
  assert.deepEqual(env, [
    { MAMBO_COMMIT: `first-${S}` },
    { MAMBO_REHEARSAL_D1_ID: D1_ID },
    { MAMBO_COMMIT: `second-${S}` },
    { MAMBO_COMMIT: `preview-${S}` },
  ]);
});

test("run: the production schema read is saved for schema-diff; the alias address is fetched", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  assert.match(acct.saved[LIVE_SCHEMA], /sqlite_master|CREATE TABLE notes/);
  assert.deepEqual(acct.calls.filter((c) => c.tool === "fetch").map((c) => c.url), [`${ALIAS}/build.json`, `${ALIAS}/`]);
});

test("run: the alias step builds a preview before the upload", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  const alias = acct.calls.slice(acct.calls.findIndex((c) => c.tool === "node" && c.args.includes("--preview")));
  assert.deepEqual(
    alias.slice(0, 2).map((c) => [c.tool, c.args?.slice(0, 2).join(" ")]),
    [["node", "scripts/build-site.mjs --preview"], ["wrangler", "versions upload"]],
  );
});

test("run: the alias step fails when build.json has no preview, or / lacks X-Robots-Tag: noindex", async () => {
  const plain = fakeAccount();
  const node = plain.deps.node;
  // The build ignores --preview: a live build goes up on the alias.
  plain.deps.node = (args, opts) => node(args[0] === "scripts/build-site.mjs" ? [args[0]] : args, opts);
  const a = (await run(plan(S), plain.deps)).results.find((r) => r.id === "alias");
  assert.equal(a.status, "FAIL");
  assert.match(a.detail, /preview/);
  const noHeader = fakeAccount({ aliasHeaders: false });
  const b = (await run(plan(S), noHeader.deps)).results.find((r) => r.id === "alias");
  assert.equal(b.status, "FAIL");
  assert.match(b.detail, /X-Robots-Tag/);
});

test("run: the noindex check reads the header case-insensitively", async () => {
  const acct = fakeAccount();
  const fetch = acct.deps.fetch;
  acct.deps.fetch = async (url) => {
    const res = await fetch(url);
    return url.endsWith("/build.json") ? res : { ...res, headers: new Headers({ "X-ROBOTS-TAG": "NoIndex" }) };
  };
  const res = await run(plan(S), acct.deps);
  assert.equal(res.results.find((r) => r.id === "alias").status, "ok", res.report);
});

test("run: the restore count polls until the rows are back", async () => {
  const acct = fakeAccount({ markZeros: 2 });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, true, res.report);
  assert.deepEqual(acct.slept, [10_000, 10_000, 4_000, 4_000]);
  assert.equal(wranglerLines(acct.calls).filter((l) => l.includes("COUNT(*) AS n FROM notes WHERE id LIKE")).length, 3);
});

test("run: the restore count still 0 after polling fails the step", async () => {
  const acct = fakeAccount({ markZeros: 99 });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  assert.equal(wranglerLines(acct.calls).filter((l) => l.includes("COUNT(*) AS n FROM notes WHERE id LIKE")).length, 8);
});

test("run: restore drill waits 10 seconds either side of the recorded time", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  assert.deepEqual(acct.slept, [10_000, 10_000]);
  const restore = wranglerLines(acct.calls).find((l) => l.startsWith("d1 time-travel"));
  assert.ok(restore.includes(`--timestamp=${new Date(T0 + 10_000).toISOString()}`));
});

test("run: a failure stops the rehearsal, cleanup still deletes what was made", async () => {
  const acct = fakeAccount({ fail: (tool, args) => tool === "wrangler" && args[0] === "d1" && args[1] === "migrations" });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  assert.deepEqual(res.results.map((r) => r.status), ["ok", "ok", "ok", "FAIL", "not run", "not run", "not run", "not run", "ok"]);
  const lines = wranglerLines(acct.calls);
  assert.ok(!lines.some((l) => l.startsWith(`deploy --config ${REHEARSAL_CONFIG}`)), "no backend deploy after the failure");
  // The backend was never deployed, so it is not deleted.
  assert.deepEqual(lines.slice(-2), [`delete --name ${N.page} --config wrangler.preview.jsonc`, `d1 delete ${N.db} -y --config wrangler.preview.jsonc`]);
  assert.deepEqual(acct.removed, [REHEARSAL_CONFIG]);
  assert.equal(acct.reports.length, 1);
  assert.match(acct.reports[0], /FAIL/);
});

test("run: a failed create still gets its delete", async () => {
  const acct = fakeAccount({ fail: (tool, args) => tool === "wrangler" && args[0] === "d1" && args[1] === "create" });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  assert.deepEqual(wranglerLines(acct.calls).slice(-1), [`d1 delete ${N.db} -y --config wrangler.preview.jsonc`]);
  assert.deepEqual(acct.removed, []);
});

test("run: a schema difference stops before anything is made, so cleanup deletes nothing", async () => {
  const acct = fakeAccount({ fail: (tool, args) => tool === "node" && args[0] === "scripts/deploy/schema-diff.mjs" });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  assert.equal(wranglerLines(acct.calls).length, 1);
  assert.equal(res.results[0].status, "FAIL");
  assert.equal(res.results.at(-1).status, "ok");
});

test("run: --keep skips cleanup, after success and after failure", async () => {
  for (const fail of [() => false, (tool, args) => tool === "wrangler" && args[0] === "versions"]) {
    const acct = fakeAccount({ fail });
    const res = await run(plan(S), { ...acct.deps, keep: true });
    assert.ok(!wranglerLines(acct.calls).some((l) => /^(d1 )?delete /.test(l)));
    assert.deepEqual(acct.removed, []);
    assert.match(res.results.at(-1).status, /skipped/);
    assert.match(acct.reports[0], /--keep/);
  }
});

test("run: cleanup keeps going when one delete fails, and the run fails", async () => {
  const acct = fakeAccount({ fail: (tool, args) => tool === "wrangler" && args[0] === "delete" && args[2] === N.backend });
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  assert.deepEqual(res.results.slice(0, 8).map((r) => r.status), Array(8).fill("ok"));
  assert.equal(res.results.at(-1).status, "FAIL");
  assert.deepEqual(wranglerLines(acct.calls).slice(-3), [
    `delete --name ${N.backend} --config wrangler.preview.jsonc`,
    `delete --name ${N.page} --config wrangler.preview.jsonc`,
    `d1 delete ${N.db} -y --config wrangler.preview.jsonc`,
  ]);
  assert.deepEqual(acct.removed, [REHEARSAL_CONFIG]);
  assert.match(res.results.at(-1).detail, new RegExp(N.backend));
});

test("run: rollback stops before rolling back when the second deploy is not served", async () => {
  const acct = fakeAccount();
  const node = acct.deps.node;
  // The second build never lands, so the page keeps serving the first commit.
  acct.deps.node = (args, opts) => (args[0] === "scripts/build-site.mjs" && opts.env.MAMBO_COMMIT.startsWith("second-") ? { code: 0, stdout: "", stderr: "" } : node(args, opts));
  const res = await run(plan(S), acct.deps);
  assert.equal(res.ok, false);
  const rollback = res.results.find((r) => r.id === "rollback");
  assert.equal(rollback.status, "FAIL");
  assert.match(rollback.detail, new RegExp(`--commit second-${S}`));
  assert.ok(!nodeLines(acct.calls).some((l) => l.includes("versions.mjs rollback")));
});

test("run: rollback fails when the first version is not served again after it", async () => {
  const acct = fakeAccount();
  const node = acct.deps.node;
  acct.deps.node = (args, opts) => (args[0] === "scripts/deploy/versions.mjs" && args[1] === "rollback" ? { code: 0, stdout: "", stderr: "" } : node(args, opts));
  const res = await run(plan(S), acct.deps);
  assert.equal(res.results.find((r) => r.id === "rollback").status, "FAIL");
});

test("run: every smoke test must pass, with its retries (no --tries 1, nothing expected to fail)", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  const smokes = nodeLines(acct.calls).filter((l) => l.startsWith("scripts/deploy/smoke.mjs"));
  assert.deepEqual(smokes.map((l) => l.split("--commit ")[1]), [`first-${S}`, `second-${S}`, `first-${S}`]);
  assert.ok(plan(S).every((step) => step.commands.every((c) => !c.expect)));
});

test("cleanupOnlyPlan: deletes both Workers and the database by name, whatever was made", async () => {
  const steps = cleanupOnlyPlan(S);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].cleanup, true);
  const acct = fakeAccount();
  const res = await run(steps, acct.deps);
  assert.equal(res.ok, true, res.report);
  assert.deepEqual(wranglerLines(acct.calls), [
    `delete --name ${N.backend} --config wrangler.preview.jsonc`,
    `delete --name ${N.page} --config wrangler.preview.jsonc`,
    `d1 delete ${N.db} -y --config wrangler.preview.jsonc`,
  ]);
  assert.deepEqual(acct.removed, [REHEARSAL_CONFIG]);
  assert.throws(() => cleanupOnlyPlan("A b"), /suffix/);
});

test("cleanupOnlyPlan: a name already gone is fine, any other failure is not", async () => {
  const gone = fakeAccount();
  gone.deps.wrangler = (args) => ({ code: 1, stdout: "", stderr: `X [ERROR] ${args[0] === "d1" ? "Couldn't find DB with name" : "This Worker does not exist on your account"} [code: 10007]` });
  const res = await run(cleanupOnlyPlan(S), gone.deps);
  assert.equal(res.ok, true, res.report);
  const broken = fakeAccount({ fail: (tool, args) => tool === "wrangler" && args[0] === "delete" && args[2] === N.page });
  const bad = await run(cleanupOnlyPlan(S), broken.deps);
  assert.equal(bad.ok, false);
  assert.equal(wranglerLines(broken.calls).length, 3, "keeps going past the failed delete");
});

test("spawnTool: the job log shows env names only and masks ids in the command and its output", () => {
  const logged = [];
  const seen = [];
  const spawn = (cmd, args, opts) => {
    seen.push({ args, env: opts.env.MAMBO_REHEARSAL_D1_ID, timeout: opts.timeout });
    return { status: 0, stdout: `{"uuid":"${D1_ID}"}\n`, stderr: `warn ${D1_ID}\n` };
  };
  const tool = spawnTool(["scripts/deploy/wrangler.mjs"], { spawn, log: (t) => logged.push(t), write: (t) => logged.push(t), timeout: 1234 });
  const res = tool(["versions", "rollback", "--to", D1_ID], { env: { MAMBO_REHEARSAL_D1_ID: D1_ID } });
  assert.equal(res.code, 0);
  assert.ok(res.stdout.includes(D1_ID), "the caller still gets the raw output");
  assert.equal(seen[0].env, D1_ID, "the child still gets the value");
  assert.equal(seen[0].timeout, 1234);
  const log = logged.join("\n");
  assert.ok(!log.includes(D1_ID), log);
  assert.match(log, /MAMBO_REHEARSAL_D1_ID/);
  assert.match(log, /<id>/);
});

test("run: the alias is asked again while it is not 200 yet, and fails after the last try", async () => {
  const late = fakeAccount({ fetchStatus: [404, 404, 200] });
  assert.equal((await run(plan(S), late.deps)).ok, true);
  assert.equal(late.calls.filter((c) => c.tool === "fetch").length, 4, "three for build.json, one for /");
  const never = fakeAccount({ fetchStatus: [404] });
  const res = await run(plan(S), never.deps);
  assert.equal(res.results.find((r) => r.id === "alias").status, "FAIL");
  assert.equal(never.calls.filter((c) => c.tool === "fetch").length, 6);
});

test("run: no step names the production Workers; only the schema read uses the production config", async () => {
  const acct = fakeAccount();
  await run(plan(S), acct.deps);
  for (const c of acct.calls) {
    const text = JSON.stringify(c);
    assert.ok(!text.includes("mardi-gras-mambo"), `production name in ${text}`);
  }
  const wr = acct.calls.filter((c) => c.tool === "wrangler");
  // Every wrangler call names its config, so none falls back to the production wrangler.jsonc.
  for (const c of wr) assert.ok(c.args.includes("--config"), `no --config: ${c.args.join(" ")}`);
  const prod = wr.filter((c) => c.args.includes(PRODUCTION_CONFIG) || c.args.includes("wrangler.jsonc"));
  assert.deepEqual(prod.map((c) => c.args.join(" ")), [`d1 execute DB --remote --json --config ${PRODUCTION_CONFIG} --command SELECT type, name, tbl_name, sql FROM sqlite_master`]);
  const prodNode = acct.calls.filter((c) => c.tool === "node" && c.args.includes(PRODUCTION_CONFIG));
  assert.deepEqual(prodNode.map((c) => c.args[0]), ["scripts/deploy/worker-config.mjs"]);
});

test("run: the report has a line per step and the unverified raw outputs, ids masked", async () => {
  const acct = fakeAccount();
  const res = await run(plan(S), acct.deps);
  const [report] = acct.reports;
  assert.equal(report, res.report);
  for (const step of plan(S)) assert.ok(report.includes(step.what), step.what);
  assert.match(report, /d1 info/);
  assert.match(report, /FROM d1_migrations/);
  assert.match(report, /time-travel restore/);
  assert.match(report, /"previous_bookmark"/);
  assert.ok(!report.includes(D1_ID), "the database id is masked");
  assert.ok(!report.includes("8e61117bf38d7adb71b934ebbf891683"));
  assert.ok(!report.includes("\u2014"));
});

test("run: a failing command's output tail goes into the report, masked", async () => {
  const acct = fakeAccount({ fail: (tool, args) => tool === "wrangler" && args[0] === "d1" && args[1] === "info" });
  const res = await run(plan(S), acct.deps);
  assert.match(res.results[1].detail, /exited 1/);
  assert.match(acct.reports[0], /pretend failure/);
});

test("run: a d1 info without a uuid fails the step", async () => {
  const acct = fakeAccount();
  const wrangler = acct.deps.wrangler;
  acct.deps.wrangler = (args, opts) => (args[1] === "info" ? { code: 0, stdout: "{}", stderr: "" } : wrangler(args, opts));
  const res = await run(plan(S), acct.deps);
  assert.equal(res.results[1].status, "FAIL");
  assert.match(res.results[1].detail, /uuid/);
});

test("findWorkersDevUrl takes the workers.dev line for that Worker only", () => {
  const out = `Uploaded x (1 sec)\nDeployed ${N.page} triggers (0.5 sec)\n  https://${N.page}.sub.workers.dev\nCurrent Version ID: abc\n`;
  assert.equal(findWorkersDevUrl(out, N.page), `https://${N.page}.sub.workers.dev`);
  assert.equal(findWorkersDevUrl(out.replaceAll("\n", "\r\n"), N.page), `https://${N.page}.sub.workers.dev`);
  assert.equal(findWorkersDevUrl(out, N.backend), null);
  assert.equal(findWorkersDevUrl(`  https://${N.page}.evil.example\n`, N.page), null);
  assert.equal(findWorkersDevUrl("", N.page), null);
});

test("parseJsonOutput reads the JSON even with lines around it; maskIds hides uuids and 32-hex", () => {
  assert.deepEqual(parseJsonOutput('[{"a":1}]'), [{ a: 1 }]);
  assert.deepEqual(parseJsonOutput('note\n{"uuid":"x"}\n'), { uuid: "x" });
  assert.equal(parseJsonOutput("no json"), null);
  assert.equal(maskIds(`id ${D1_ID} and 0123456789abcdef0123456789abcdef.`), "id <id> and <id>.");
});

test("rehearse.yml: started by hand only, one at a time, production environment, read only", () => {
  const text = readFileSync(new URL("../.github/workflows/rehearse.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.deepEqual(workflowProblems(".github/workflows/rehearse.yml", text), []);
  assert.match(text, /^on:\n  workflow_dispatch:\n    inputs:\n      keep:\n/m);
  assert.ok(!/^\s+(push|pull_request|schedule):/m.test(text));
  assert.match(text, /keep:[\s\S]*?type: boolean/);
  assert.match(text, /^permissions: \{\}$/m);
  assert.match(text, /^concurrency:\n  group: rehearsal\n  cancel-in-progress: false$/m);
  assert.match(text, /^    environment: production$/m);
  assert.match(text, /^    permissions:\n      contents: read\n    steps:/m);
  assert.equal((text.match(/^\s+[a-z-]+: (read|write)$/gm) ?? []).length, 1);
  assert.match(text, /npm ci --prefix tools\/deploy --ignore-scripts/);
  assert.match(text, /node scripts\/fetch-map\.mjs\s*$/m);
  assert.ok(!text.includes("--optional"));
  assert.match(text, /key: map-\$\{\{ hashFiles\('data\/map-files\.json'\) \}\}/);
  for (const name of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_D1_DATABASE_ID", "CLOUDFLARE_KV_NAMESPACE_ID"]) {
    assert.ok(text.includes(`for name in CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_D1_DATABASE_ID CLOUDFLARE_KV_NAMESPACE_ID; do`));
    assert.ok(text.includes(`${name}: \${{ secrets.${name} }}`), name);
  }
  assert.match(text, /node scripts\/deploy\/rehearse\.mjs --keep/);
  // Cancel or timeout kills the node process; a last step deletes the scratch names whatever happened.
  const job = Number(/^    timeout-minutes: (\d+)$/m.exec(text)[1]);
  const rehearse = text.slice(text.indexOf("      - name: Rehearse\n"));
  const step = Number(/^        timeout-minutes: (\d+)$/m.exec(rehearse)[1]);
  assert.ok(step < job, `the Rehearse step's timeout (${step}) is below the job's (${job})`);
  const cleanup = text.slice(text.indexOf("      - name: Clean up the scratch names"));
  assert.ok(cleanup.length < text.length);
  assert.match(cleanup, /^        if: always\(\) && steps\.secrets\.outputs\.ok == 'true' && inputs\.keep != true/m);
  assert.match(cleanup, /node scripts\/deploy\/rehearse\.mjs --cleanup-only\s*$/m);
  assert.ok(step + Number(/^        timeout-minutes: (\d+)$/m.exec(cleanup)[1]) < job, "cleanup fits in the job after a Rehearse timeout");
  assert.match(text, /persist-credentials: false/);
  let runIndent = -1;
  for (const line of text.split("\n")) {
    const indent = line.length - line.trimStart().length;
    if (runIndent >= 0 && line.trim() && indent <= runIndent) runIndent = -1;
    const isRun = /^\s*run:/.test(line);
    if (isRun) runIndent = indent;
    if (isRun || runIndent >= 0) assert.ok(!line.includes("${{"), `expression in run text: ${line.trim()}`);
  }
});
