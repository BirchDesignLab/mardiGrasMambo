import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { makeHandler, purgeOld } from "../worker/src/v1/index.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
import { acceptReading } from "../worker/src/v1/live.mjs";
import worker from "../worker/src/index.mjs";
import { CALLS, ERRORS } from "../lib/wire.mjs";

const ORIGIN = "https://parade.example.test";
const ENV = { ALLOWED_ORIGIN: ORIGIN };
const RULES = { timeZone: "America/Chicago", box: null, groups: {}, was: {}, events: {} };
const ask = (path, init = {}) => new Request(`https://worker.example.test${path}`, init);

function make(over = {}) {
  const store = memoryStore();
  const logged = [];
  const handler = makeHandler({ storeFor: () => store, cache: null, rules: RULES, now: () => 1000, log: (l) => logged.push(l), ...over });
  return { handler, store, logged };
}

test("an unknown path under /v1/ is 404 route, with CORS for the page's origin", async () => {
  const { handler } = make();
  for (const path of ["/v1/x", "/v1", "/v1/", "/v1/live/extra", "/v1/admin/flags"]) {
    const res = await handler(ask(path), ENV, {});
    assert.equal(res.status, 404, path);
    assert.deepEqual(await res.json(), { ok: false, error: "route" }, path);
    assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN, path);
  }
});

test("a trailing slash on a known path still reaches it", async () => {
  const seen = [];
  const { handler } = make({ slots: { health: async (request) => (seen.push(new URL(request.url).pathname), new Response("ok")) } });
  assert.equal((await handler(ask("/v1/health/"), ENV, {})).status, 200);
  assert.deepEqual(seen, ["/v1/health/"]);
});

test("OPTIONS answers 204 with a max age of 7200 and the methods and headers that path allows", async () => {
  const { handler } = make();
  const pre = (path) => handler(ask(path, { method: "OPTIONS" }), ENV, {});
  const sighting = await pre("/v1/sighting");
  assert.equal(sighting.status, 204);
  assert.equal(sighting.headers.get("access-control-max-age"), "7200");
  assert.equal(sighting.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(sighting.headers.get("access-control-allow-methods"), "POST, OPTIONS");
  assert.equal(sighting.headers.get("access-control-allow-headers"), "content-type");
  assert.equal(await sighting.text(), "");
  const live = await pre("/v1/live");
  assert.equal(live.headers.get("access-control-allow-methods"), "GET, OPTIONS");
  const notes = await pre("/v1/admin/notes");
  assert.equal(notes.headers.get("access-control-allow-methods"), "POST, GET, OPTIONS");
  assert.equal(notes.headers.get("access-control-allow-headers"), "authorization, content-type");
  const note = await pre("/v1/admin/notes/0123");
  assert.equal(note.headers.get("access-control-allow-methods"), "PATCH, OPTIONS");
  const photo = await pre("/v1/admin/notes/0123/photo");
  assert.equal(photo.headers.get("access-control-allow-methods"), "PUT, GET, DELETE, OPTIONS");
  assert.equal((await pre("/v1/x")).status, 404);
});

test("every call in the wire has a preflight that lists its method", async () => {
  const { handler } = make();
  for (const call of Object.values(CALLS)) {
    const path = call.path.replace(/<[a-z]+>/g, "abc");
    const res = await handler(ask(path, { method: "OPTIONS" }), ENV, {});
    assert.equal(res.status, 204, call.path);
    assert.ok(res.headers.get("access-control-allow-methods").split(", ").includes(call.method), call.path);
    assert.equal(res.headers.get("access-control-allow-headers").includes("authorization"), Boolean(call.auth), call.path);
  }
});

test("a method the path does not take is 405 method", async () => {
  const { handler } = make();
  for (const [path, method] of [["/v1/sighting", "GET"], ["/v1/live", "POST"], ["/v1/health", "DELETE"], ["/v1/admin/keys", "PUT"]]) {
    const res = await handler(ask(path, { method, body: method === "GET" ? undefined : "{}" }), ENV, {});
    assert.equal(res.status, ERRORS.method, `${method} ${path}`);
    assert.equal((await res.json()).error, "method");
  }
});

test("CORS allows the page's origin only, and nothing when none is set", async () => {
  const { handler } = make();
  const res = await handler(ask("/v1/x", { headers: { origin: "https://elsewhere.example.test" } }), ENV, {});
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(res.headers.get("vary"), "Origin");
  assert.equal((await handler(ask("/v1/x"), {}, {})).headers.get("access-control-allow-origin"), "");
});

test("each path goes to its module with the store, rules, cache, clock and log", async () => {
  const reached = [];
  const slot = (name) => async (request, env, deps) => (reached.push([name, new URL(request.url).pathname, deps]), new Response(name));
  const cache = { match: async () => undefined, put: async () => {}, delete: async () => true };
  const { handler, store, logged } = make({
    cache,
    slots: { live: slot("live"), status: slot("status"), report: slot("report"), health: slot("health"), admin: slot("admin") },
  });
  const ctx = { waitUntil() {} };
  for (const [method, path] of [
    ["GET", "/v1/live"], ["POST", "/v1/sighting"], ["POST", "/v1/parking"], ["GET", "/v1/status"],
    ["POST", "/v1/report"], ["GET", "/v1/health"], ["GET", "/v1/admin/me"], ["PATCH", "/v1/admin/notes/abc"],
  ]) {
    const res = await handler(ask(path, { method, body: method === "GET" ? undefined : "{}" }), ENV, ctx);
    assert.equal(res.status, 200, path);
  }
  assert.deepEqual(reached.map(([n]) => n), ["live", "live", "live", "status", "report", "health", "admin", "admin"]);
  const deps = reached[0][2];
  assert.equal(deps.store, store);
  assert.equal(deps.cache, cache);
  assert.equal(deps.rules, RULES);
  assert.equal(deps.now(), 1000);
  assert.equal(deps.ctx, ctx);
  assert.equal(deps.env, ENV, "acceptReading's caps and limits read env from deps");
  assert.equal(new URL(deps.request.url).pathname, "/v1/live", "and the request, for the cached read's key");
  deps.log({ route: "x" });
  assert.deepEqual(logged, [{ route: "x" }]);
});

test("no store bound reaches the module as a null store", async () => {
  let got;
  const { handler } = make({ storeFor: () => null, slots: { status: async (_r, _e, deps) => ((got = deps.store), new Response("x")) } });
  await handler(ask("/v1/status"), ENV, {});
  assert.equal(got, null);
});

test("a module that throws is 502 store and is logged without the request", async () => {
  const { handler, logged } = make({ slots: { live: async () => { throw new Error("database is gone"); } } });
  const res = await handler(ask("/v1/live?o=secret"), ENV, {});
  assert.equal(res.status, ERRORS.store);
  assert.deepEqual(await res.json(), { ok: false, error: "store" });
  assert.equal(logged.length, 1);
  assert.equal(logged[0].route, "/v1/live");
  assert.equal(logged[0].code, "store");
  assert.doesNotMatch(JSON.stringify(logged), /secret/);
});

test("acceptReading is a slot with the signature the admin routes call", () => {
  assert.equal(typeof acceptReading, "function");
  assert.equal(acceptReading.length, 3);
});

test("the worker sends /v1/* to the v1 router and leaves the old paths to the old handlers", async () => {
  const env = { ALLOWED_ORIGIN: ORIGIN };
  const v1 = await worker.fetch(ask("/v1/x"), env, {});
  assert.equal(v1.status, 404);
  assert.equal((await v1.json()).error, "route");
  const health = await worker.fetch(ask("/health"), env, {});
  assert.equal(health.status, 503, "the old health check, with no database bound");
  assert.deepEqual(await health.json(), { ok: false });
  const pre = await worker.fetch(ask("/sighting", { method: "OPTIONS" }), env, {});
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-max-age"), null, "the old handler's own preflight");
  const report = await worker.fetch(ask("/report", { method: "GET" }), env, {});
  assert.equal(report.status, 405);
});

// ---- the hourly purge ----
const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
const PURGE_NOW = Date.UTC(2027, 1, 10, 18, 0); // noon on 2027-02-10 in Chicago

test("purgeOld cuts readings at 23 hours, statuses at 7 days, counts at 2 days and unread reports at 90 days; each cut keeps its boundary", async () => {
  const store = memoryStore();
  const O = "os-night@2027-02-10";
  for (const at of [PURGE_NOW - 23 * HOUR - 1, PURGE_NOW - 23 * HOUR]) {
    await store.addSighting({ o: O, what: "front", miles: 1, at });
    await store.addParking({ o: O, cell: "30.396,-88.885", state: "full", at });
  }
  for (const at of [PURGE_NOW - 7 * DAY_MS - 1, PURGE_NOW - 7 * DAY_MS]) {
    await store.setStatus({ o: `s${at}@2027-02-03`, series: "s", region: "r", date: "2027-02-03", state: "rolled", note: "", source: { name: "x" }, keyId: "k", at });
  }
  for (const day of ["2027-02-07", "2027-02-08"]) await store.bump(day, "", "sighting");
  for (const received of [PURGE_NOW - 90 * DAY_MS - 1, PURGE_NOW - 90 * DAY_MS]) {
    await store.addReport({ id: `r${received}`, event: "os-night", kind: "wrong-time", text: "t", source: "", received });
  }
  await store.setHold({ target: "gone", kinds: "all", until: PURGE_NOW, note: "", keyId: "k", at: 1 });
  await purgeOld({ store, rules: { timeZone: "America/Chicago" }, now: PURGE_NOW });
  assert.deepEqual((await store.sightings(O, 0)).map((r) => r.at), [PURGE_NOW - 23 * HOUR]);
  assert.deepEqual((await store.parking(O, 0)).map((r) => r.at), [PURGE_NOW - 23 * HOUR]);
  assert.deepEqual((await store.statusesSince(0)).map((s) => s.at), [PURGE_NOW - 7 * DAY_MS]);
  assert.deepEqual(await store.counts("2027-02-07"), []);
  assert.equal((await store.counts("2027-02-08")).length, 1);
  assert.deepEqual((await store.reports()).map((r) => r.received), [PURGE_NOW - 90 * DAY_MS]);
  assert.deepEqual(await store.holdsFor(["gone"], 0), []);
});

test("scheduled runs the version 1 purge in one batch, covering the old tables and reports, and does nothing with no database", async () => {
  await worker.scheduled({}, {});
  const ran = [];
  const db = { prepare: (sql) => ({ bind: (...args) => ({ sql, args }) }), batch: async (list) => { ran.push(...list); } };
  await worker.scheduled({}, { DB: db });
  const sql = ran.map((s) => s.sql).join("\n");
  for (const table of ["sighting_reports", "parking_reports", "sightings", "parking", "statuses", "counts", "holds", "reports"]) assert.match(sql, new RegExp(`DELETE FROM ${table} `), table);
  assert.equal(ran.length, 8);
  assert.doesNotMatch(sql, /DROP/);
});

test("a purge that fails is logged as one line and does not throw out of scheduled", async () => {
  const lines = [];
  const spy = mock.method(console, "error", (line) => lines.push(line));
  try {
    const db = { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error("database is gone"); } };
    await worker.scheduled({}, { DB: db });
  } finally {
    spy.mock.restore();
  }
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), { route: "scheduled", code: "store", name: "Error", message: "database is gone" });
});
