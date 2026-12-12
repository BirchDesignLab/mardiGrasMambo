import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepIssue, parseKeepArgs } from "../scripts/ops/keep-issue.mjs";
import { checkDrift, checkUptime, readSite, runWatch } from "../scripts/ops/watch-live.mjs";

// keep-issue: a fake gh that records its calls and answers from a table.
function fakeGh(answers = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args.join(" "));
    const key = Object.keys(answers).find((k) => args.join(" ").startsWith(k));
    return key ? answers[key] : "";
  };
  return { gh, calls };
}
const readFile = (path) => ({ "body.md": "- the lines\n" })[path];
const env = { GH_TOKEN: "secret-token", REPO: "owner/name" };
const open = { label: "uptime", title: "Live is down", mode: "open", bodyFile: "body.md" };

test("--open with no open issue creates the missing label, then the issue", () => {
  const { gh, calls } = fakeGh({ "issue list": "[]", "label list": "[]" });
  keepIssue(open, { gh, readFile, env });
  assert.deepEqual(calls, [
    "issue list --repo owner/name --label uptime --state open --json number --limit 100",
    "label list --repo owner/name --search uptime --json name --limit 100",
    "label create uptime --repo owner/name",
    "issue create --repo owner/name --title Live is down --body-file body.md --label uptime",
  ]);
});

test("--open leaves an existing label alone", () => {
  const { gh, calls } = fakeGh({ "issue list": "[]", "label list": '[{"name":"uptime"},{"name":"uptime-old"}]' });
  keepIssue(open, { gh, readFile, env });
  assert.ok(!calls.some((c) => c.startsWith("label create")));
  assert.ok(calls.some((c) => c.startsWith("issue create")));
});

test("--open with an open issue edits its body and title instead of opening another", () => {
  const { gh, calls } = fakeGh({ "issue list": '[{"number":7}]' });
  keepIssue(open, { gh, readFile, env });
  assert.deepEqual(calls.slice(1), ["issue edit 7 --repo owner/name --title Live is down --body-file body.md"]);
});

test("--close comments and closes the open issue", () => {
  const { gh, calls } = fakeGh({ "issue list": '[{"number":7}]' });
  keepIssue({ label: "uptime", title: "Live is down", mode: "close", comment: "healthy again" }, { gh, readFile, env });
  assert.deepEqual(calls.slice(1), ["issue close 7 --repo owner/name --comment healthy again"]);
});

test("--close with none open does nothing", () => {
  const { gh, calls } = fakeGh({ "issue list": "[]" });
  keepIssue({ label: "uptime", title: "t", mode: "close", comment: "x" }, { gh, readFile, env });
  assert.equal(calls.length, 1);
});

test("--note comments on the open issue and leaves its body alone", () => {
  const { gh, calls } = fakeGh({ "issue list": '[{"number":7}]' });
  keepIssue({ label: "deploy-failed", title: "Deploy failed", mode: "note", bodyFile: "body.md" }, { gh, readFile, env });
  assert.deepEqual(calls.slice(1), ["issue comment 7 --repo owner/name --body-file body.md"]);
});

test("--note with none open opens one, as --open does", () => {
  const { gh, calls } = fakeGh({ "issue list": "[]", "label list": "[]" });
  keepIssue({ label: "deploy-failed", title: "Deploy failed", mode: "note", bodyFile: "body.md" }, { gh, readFile, env });
  assert.deepEqual(calls.slice(1), [
    "label list --repo owner/name --search deploy-failed --json name --limit 100",
    "label create deploy-failed --repo owner/name",
    "issue create --repo owner/name --title Deploy failed --body-file body.md --label deploy-failed",
  ]);
});

test("the keeper needs REPO and GH_TOKEN and never echoes the token", () => {
  assert.throws(() => keepIssue(open, { gh: fakeGh().gh, readFile, env: { GH_TOKEN: "secret-token" } }), /REPO/);
  assert.throws(
    () => keepIssue(open, { gh: fakeGh().gh, readFile, env: { GH_TOKEN: "secret-token" } }),
    (err) => !err.message.includes("secret-token"),
  );
  assert.throws(() => keepIssue(open, { gh: fakeGh().gh, readFile, env: { REPO: "o/n" } }), /GH_TOKEN/);
});

test("arguments: one of --open or --close, with what each needs", () => {
  assert.deepEqual(parseKeepArgs(["--label", "drift", "--title", "T", "--open", "--body-file", "b.md"]), {
    label: "drift", title: "T", mode: "open", bodyFile: "b.md", comment: undefined,
  });
  assert.equal(parseKeepArgs(["--label", "drift", "--title", "T", "--close", "--comment", "ok"]).mode, "close");
  assert.throws(() => parseKeepArgs(["--label", "drift", "--title", "T", "--open"]), /--body-file/);
  assert.throws(() => parseKeepArgs(["--label", "drift", "--title", "T", "--close"]), /--comment/);
  assert.throws(() => parseKeepArgs(["--title", "T", "--open", "--body-file", "b"]), /--label/);
  assert.equal(parseKeepArgs(["--label", "drift", "--title", "T", "--note", "--body-file", "b.md"]).mode, "note");
  assert.throws(() => parseKeepArgs(["--label", "drift", "--title", "T", "--note"]), /--note needs --body-file/);
  assert.throws(() => parseKeepArgs(["--label", "l", "--title", "T", "--open", "--close"]), /one of/);
  assert.throws(() => parseKeepArgs(["--label", "l", "--title", "T", "--open", "--note", "--body-file", "b"]), /one of/);
  assert.throws(() => parseKeepArgs(["--label", "l", "--title", "T", "--nope"]), /unknown/);
});

// watch-live: a fake fetch keyed by URL, a fake clock, a fake sleep.
const site = { name: "Mardi Gras Mambo", origin: "https://mardigrasmambo.app", live: "https://api.mardigrasmambo.app" };

test("the uptime check reads the page's name, address and backend from data/edition.json", () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-watch-"));
  try {
    mkdirSync(join(dir, "data"));
    writeFileSync(join(dir, "data", "edition.json"), JSON.stringify({ name: "Elsewhere", origin: "https://e.example", live: null }));
    assert.deepEqual(readSite(dir), { name: "Elsewhere", origin: "https://e.example", live: null });
    const real = readSite();
    assert.deepEqual(real, JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8")));
    assert.equal(real.name, "Mardi Gras Mambo");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const PAGE = "https://mardigrasmambo.app/";
const BUILD = "https://mardigrasmambo.app/build.json";
const HEALTH = "https://api.mardigrasmambo.app/v1/health";

function reply(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  };
}
// An entry may be an array of replies, used in turn (the last one repeats).
function fakeFetch(table) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const entry = table[url];
    const next = Array.isArray(entry) ? (entry.length > 1 ? entry.shift() : entry[0]) : entry;
    if (next instanceof Error) throw next;
    return next ?? reply(404, "");
  };
  return { fetch, calls };
}
const healthy = () => ({
  [PAGE]: reply(200, "<title>Mardi Gras Mambo</title>"),
  [BUILD]: reply(200, { version: "1", commit: SHA }),
  [HEALTH]: reply(200, { ok: true, commit: SHA }),
});
function sleeper() {
  const waits = [];
  return { sleep: async (ms) => void waits.push(ms), waits };
}

test("uptime: all three addresses answer, so ok, a line each, only GETs, no wait", async () => {
  const { fetch, calls } = fakeFetch(healthy());
  const { sleep, waits } = sleeper();
  const result = await checkUptime({ fetch, sleep, site });
  assert.equal(result.ok, true);
  assert.equal(result.lines.length, 3);
  assert.deepEqual(waits, []);
  assert.deepEqual(calls.map((c) => c.url), [PAGE, BUILD, HEALTH]);
  assert.ok(calls.every((c) => !c.init?.method || c.init.method === "GET"));
});

test("uptime: a failure is retried once after 60 seconds, and a recovery counts as ok", async () => {
  const table = healthy();
  table[BUILD] = [reply(503, "down"), reply(200, { version: "1" })];
  const { fetch, calls } = fakeFetch(table);
  const { sleep, waits } = sleeper();
  const result = await checkUptime({ fetch, sleep, site });
  assert.deepEqual(waits, [60000]);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 4, "only the failed address is asked again");
});

test("uptime: a failure that survives the retry counts, and the line says what was wrong", async () => {
  const table = healthy();
  table[HEALTH] = reply(200, { ok: false });
  table[PAGE] = new Error("connect timeout");
  const { fetch } = fakeFetch(table);
  const { sleep, waits } = sleeper();
  const result = await checkUptime({ fetch, sleep, site });
  assert.equal(result.ok, false);
  assert.deepEqual(waits, [60000]);
  const text = result.lines.join("\n");
  assert.match(text, /connect timeout/);
  assert.match(text, /ok: true/);
  assert.equal(result.lines.filter((l) => /FAIL/.test(l)).length, 2);
});

test("uptime: the page must carry its name, build.json a version, health ok: true", async () => {
  for (const [url, bad] of [
    [PAGE, reply(200, "<title>Some parking page</title>")],
    [BUILD, reply(200, { commit: SHA })],
    [BUILD, reply(200, "not json")],
    [HEALTH, reply(500, { ok: true })],
  ]) {
    const { fetch } = fakeFetch({ ...healthy(), [url]: bad });
    const result = await checkUptime({ fetch, sleep: sleeper().sleep, site });
    assert.equal(result.ok, false, url);
  }
});

// A hung site: this fetch never answers, it only gives up when its signal aborts.
const hanging = (calls = []) => (url, init) =>
  new Promise((_, reject) => {
    calls.push({ url, init });
    init?.signal?.addEventListener("abort", () => reject(init.signal.reason));
  });

// AbortSignal.timeout's timer is unref'd, so while a test waits on a hung fetch nothing else
// keeps the event loop alive and node can end the run early. A real socket holds it open.
async function whileHeldOpen(work) {
  const hold = setInterval(() => {}, 1000);
  try {
    return await work();
  } finally {
    clearInterval(hold);
  }
}

test("uptime: every request carries an abort signal, so a hung site fails the line instead of the job", async () => {
  const { fetch, calls } = fakeFetch(healthy());
  await checkUptime({ fetch, sleep: sleeper().sleep, site });
  assert.ok(calls.length > 0 && calls.every((c) => c.init?.signal instanceof AbortSignal));
});

test("uptime: a fetch that never answers is aborted after the timeout and reported as a FAIL line", async () => {
  const calls = [];
  const { sleep, waits } = sleeper();
  const result = await whileHeldOpen(() => checkUptime({ fetch: hanging(calls), sleep, site, timeoutMs: 20 }));
  assert.equal(result.ok, false);
  assert.deepEqual(waits, [60000]);
  assert.equal(calls.length, 6, "each address is asked, then asked again");
  assert.equal(result.lines.filter((l) => /FAIL/.test(l)).length, 3);
});

// drift
const NOW = Date.parse("2026-12-10T12:00:00Z");
const minutesAgo = (n) => new Date(NOW - n * 60000).toISOString();
function driftDeps({ table = healthy(), runs = [], ciRuns = [], head = SHA, deployEnabled = "true" } = {}) {
  const { fetch } = fakeFetch(table);
  const ghCalls = [];
  return {
    ghCalls,
    deps: {
      fetch,
      site,
      now: () => NOW,
      git: (args) => (args.join(" ") === "rev-parse HEAD" ? `${head}\n` : ""),
      gh: (args) => (ghCalls.push(args.join(" ")), JSON.stringify(args.includes("ci.yml") ? ciRuns : runs)),
      env: { DEPLOY_ENABLED: deployEnabled },
    },
  };
}
const drifting = (result) => result.lines.filter((l) => /but main is/.test(l)).join("\n");
const behind = (url) => ({ ...healthy(), [url]: reply(200, { ok: true, version: "1", commit: OLD }) });

test("drift: page and backend at main's head is not drift", async () => {
  const result = await checkDrift(driftDeps().deps);
  assert.equal(result.ok, true);
});

test("drift: a stale page is drift naming the page, and gh is asked for the latest Deploy run on main", async () => {
  const { deps, ghCalls } = driftDeps({ table: behind(BUILD), runs: [{ status: "completed", updatedAt: minutesAgo(90), headSha: SHA }] });
  const result = await checkDrift(deps);
  assert.equal(result.ok, false);
  assert.match(drifting(result), /page/);
  assert.doesNotMatch(drifting(result), /backend/);
  assert.deepEqual(ghCalls, [
    "run list --workflow deploy.yml --branch main --limit 1 --json status,updatedAt,headSha",
    "run list --workflow ci.yml --branch main --limit 1 --json status,headSha",
  ]);
});

test("drift: a stale backend is drift naming the backend", async () => {
  const result = await checkDrift(driftDeps({ table: behind(HEALTH) }).deps);
  assert.equal(result.ok, false);
  assert.match(drifting(result), /backend/);
  assert.doesNotMatch(drifting(result), /page/);
});

test("drift: not drift while a Deploy run on main is running, or finished under 20 minutes ago", async () => {
  for (const status of ["queued", "in_progress", "waiting", "requested", "pending"]) {
    const runs = [{ status, updatedAt: minutesAgo(300), headSha: SHA }];
    assert.equal((await checkDrift(driftDeps({ table: behind(HEALTH), runs }).deps)).ok, true, status);
  }
  const recent = [{ status: "completed", updatedAt: minutesAgo(19), headSha: SHA }];
  assert.equal((await checkDrift(driftDeps({ table: behind(HEALTH), runs: recent }).deps)).ok, true);
  const old = [{ status: "completed", updatedAt: minutesAgo(21), headSha: SHA }];
  assert.equal((await checkDrift(driftDeps({ table: behind(HEALTH), runs: old }).deps)).ok, false);
});

test("drift: not drift while CI is running on main's tip, or its green Deploy awaits approval; no run at all is drift", async () => {
  const table = behind(HEALTH);
  const running = [{ status: "in_progress", headSha: SHA }];
  assert.equal((await checkDrift(driftDeps({ table, ciRuns: running }).deps)).ok, true);
  const queued = [{ status: "queued", headSha: SHA }];
  assert.equal((await checkDrift(driftDeps({ table, ciRuns: queued }).deps)).ok, true);
  const waiting = [{ status: "waiting", updatedAt: minutesAgo(300), headSha: SHA }];
  const green = [{ status: "completed", headSha: SHA }];
  assert.equal((await checkDrift(driftDeps({ table, runs: waiting, ciRuns: green }).deps)).ok, true);
  assert.equal((await checkDrift(driftDeps({ table }).deps)).ok, false);
  const other = [{ status: "in_progress", headSha: OLD }];
  assert.equal((await checkDrift(driftDeps({ table, ciRuns: other }).deps)).ok, false);
});

test("drift: a live build with no commit was deployed by hand, and that is drift", async () => {
  const table = healthy();
  table[BUILD] = reply(200, { version: "1" });
  const result = await checkDrift(driftDeps({ table }).deps);
  assert.equal(result.ok, false);
  assert.match(result.lines.join("\n"), /live was deployed by hand before the pipeline/);
});

test("drift: with DEPLOY_ENABLED not true the body says deploys are off", async () => {
  for (const deployEnabled of [null, "false", ""]) {
    const result = await checkDrift(driftDeps({ table: behind(HEALTH), deployEnabled }).deps);
    assert.equal(result.ok, false);
    assert.match(result.lines.join("\n"), /deploys are off/i);
  }
  const on = await checkDrift(driftDeps({ table: behind(HEALTH) }).deps);
  assert.doesNotMatch(on.lines.join("\n"), /deploys are off/i);
});

test("drift: an address that cannot be read is left to the uptime check, not called drift", async () => {
  const table = healthy();
  table[HEALTH] = new Error("timeout");
  const result = await checkDrift(driftDeps({ table }).deps);
  assert.equal(result.ok, true);
  assert.match(result.lines.join("\n"), /timeout/);
});

test("drift: every request carries an abort signal, and a hung address is not checked rather than a hang", async () => {
  const { deps } = driftDeps();
  const calls = [];
  const result = await whileHeldOpen(() => checkDrift({ ...deps, fetch: hanging(calls), timeoutMs: 20 }));
  assert.ok(calls.length === 2 && calls.every((c) => c.init?.signal instanceof AbortSignal));
  assert.equal(result.ok, true);
  assert.equal(result.lines.filter((l) => /not checked/.test(l)).length, 2);
});

// the runner: file, summary, exit code
function fileFake() {
  const written = {};
  return {
    written,
    mkdir: () => {},
    log: () => {},
    writeFile: (path, text) => void (written[path] = text),
    appendFile: (path, text) => void (written[path] = (written[path] ?? "") + text),
  };
}

test("runWatch writes the lines to ci-out/watch-<mode>.md, appends the summary, exits 1 on failure", async () => {
  const io = fileFake();
  const { fetch } = fakeFetch({ ...healthy(), [HEALTH]: reply(503, "") });
  const code = await runWatch("uptime", { fetch, sleep: sleeper().sleep, site, env: { GITHUB_STEP_SUMMARY: "summary.md" }, ...io });
  assert.equal(code, 1);
  assert.match(io.written["ci-out/watch-uptime.md"], /health/);
  assert.match(io.written["summary.md"], /health/);
});

test("runWatch exits 0 when all is well, and skips the summary when GITHUB_STEP_SUMMARY is unset", async () => {
  const io = fileFake();
  const { fetch } = fakeFetch(healthy());
  const code = await runWatch("uptime", { fetch, sleep: sleeper().sleep, site, env: {}, ...io });
  assert.equal(code, 0);
  assert.deepEqual(Object.keys(io.written), ["ci-out/watch-uptime.md"]);
});

test("runWatch refuses an unknown mode", async () => {
  await assert.rejects(runWatch("weekly", { site, env: {}, ...fileFake() }), /uptime|drift/);
});

test("watch-live.yml: every 30 minutes, each job runs its mode then keeps its issue, no expressions in run text", () => {
  const text = readFileSync(new URL("../.github/workflows/watch-live.yml", import.meta.url), "utf8");
  assert.match(text, /cron:\s*"\*\/30 \* \* \* \*"/);
  assert.match(text, /workflow_dispatch:/);
  for (const mode of ["uptime", "drift"]) {
    assert.match(text, new RegExp(`node scripts/ops/watch-live\\.mjs ${mode}`));
    assert.match(text, new RegExp(`keep-issue\\.mjs --label ${mode} `));
  }
  let runIndent = -1;
  for (const line of text.split("\n")) {
    const indent = line.length - line.trimStart().length;
    if (runIndent >= 0 && line.trim() && indent <= runIndent) runIndent = -1;
    const isRun = /^\s*run:/.test(line);
    if (isRun) runIndent = indent;
    if (isRun || runIndent >= 0) assert.ok(!line.includes("${{"), `expression in run text: ${line.trim()}`);
  }
});
