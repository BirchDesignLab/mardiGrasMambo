import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CLUSTER_MS, PARK_MARGIN_M, PARKING_WINDOW_MS, SIGHTING_WINDOW_MS,
  freshParking, poolSightings, validateParking, validateSighting,
} from "../lib/live.mjs";
import { POLL, SHOW_MS, liveWindow, parkingCells, pollFor, poolKind, poolLive, senderKey } from "../lib/live.mjs";
import { addDays } from "../lib/calendars/dates.mjs";
import { acceptsOn, routeFor, routeGroups, slotDate } from "../lib/occurrences.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { buildWorkerRules, workerRulesProblems } from "../lib/worker-data.mjs";
import { frozenModel } from "./fixtures/model.mjs";
import { handleLive } from "../worker/src/live.mjs";
import { handleReport } from "../worker/src/handle.mjs";
import worker from "../worker/src/index.mjs";
import { memoryStore, d1Store, purgeOld } from "../worker/src/store.mjs";

const ORIGIN = "https://parade.example.test";
const MIN = 60_000;
const NOW = Date.UTC(2027, 0, 2, 20, 0, 0); // Sat 2027-01-02, 2pm in Chicago
const BOX = { south: 30.2, west: -89.5, north: 30.65, east: -88.4 };
const ZONE = "America/Chicago";
const SLOT = { type: "offset", days: -3 };
const run = (date, extra = {}) => ({ date, time: null, evidence: "confirmed", ...extra, sources: ["src"], checked: "2026-12-01" });
const series = (id, runs, extra = {}) => ({
  id, was: [], kind: "parade", calendar: "carnival", name: id, slot: SLOT, usualTime: "14:00", route: { group: null }, retired: null,
  seasons: runs === null ? {} : { 2027: { runs } }, ...extra,
});
const dataOf = (events) => ({ edition: { timeZone: ZONE }, events });
const RULES = { ...buildWorkerRules(dataOf([series("os-night", [run("2027-01-02")], { was: ["os-old"] }), series("later", [run("2027-02-01")])]), {}), box: BOX };

test("validateSighting: id, kind, miles 0 to 30 rounded to 0.05", () => {
  assert.deepEqual(validateSighting({ parade: "os-night", kind: "front", miles: 1.234 }).sighting, { parade: "os-night", kind: "front", miles: 1.25 });
  assert.equal(validateSighting({ parade: "os-night", kind: "end", miles: 0 }).ok, true);
  assert.equal(validateSighting({ parade: "os-night", kind: "end", miles: 30 }).ok, true);
  for (const bad of [
    { parade: "Bad Id", kind: "front", miles: 1 }, { parade: "x", kind: "middle", miles: 1 },
    { parade: "x", kind: "front", miles: -0.1 }, { parade: "x", kind: "front", miles: 30.1 },
    { parade: "x", kind: "front", miles: "2" }, { parade: "x", kind: "front", miles: NaN }, null, [],
  ]) assert.equal(validateSighting(bad).ok, false, JSON.stringify(bad));
});

test("validateParking: inside the box, 3 decimals, full or spaces", () => {
  const ok = validateParking({ lat: 30.39612, lon: -88.88519, state: "full" }, BOX);
  assert.deepEqual(ok.parking, { lat: 30.396, lon: -88.885, state: "full" });
  assert.equal(validateParking({ lat: 40, lon: -88.9, state: "full" }, BOX).ok, false);
  assert.equal(validateParking({ lat: 30.4, lon: -88.9, state: "maybe" }, BOX).ok, false);
  assert.equal(validateParking({ lat: "30.4", lon: -88.9, state: "full" }, BOX).ok, false);
  assert.equal(validateParking({ lat: 30.4, lon: -88.9, state: "full" }, null).ok, false);
});

test("poolSightings: the latest cluster per kind, median miles, newest time, count", () => {
  const rows = [
    { kind: "front", miles: 2.0, at: NOW - 5 * MIN }, { kind: "front", miles: 2.1, at: NOW - 3 * MIN },
    { kind: "front", miles: 2.2, at: NOW - 1 * MIN },
    { kind: "front", miles: 0.5, at: NOW - 2 * MIN },            // too far from the newest
    { kind: "front", miles: 2.1, at: NOW - 1 * MIN - CLUSTER_MS - 1 }, // too old for the cluster
    { kind: "end", miles: 0.5, at: NOW - 30 * MIN },
  ];
  const out = poolSightings(rows, NOW);
  assert.deepEqual(out.front, { miles: 2.1, at: NOW - MIN, count: 3 });
  assert.deepEqual(out.end, { miles: 0.5, at: NOW - 30 * MIN, count: 1 });
});

test("poolSightings: older than 3 hours is ignored; nothing gives null", () => {
  const old = [{ kind: "front", miles: 1, at: NOW - SIGHTING_WINDOW_MS - 1 }];
  assert.deepEqual(poolSightings(old, NOW), { front: null, end: null });
  assert.equal(poolSightings([{ kind: "end", miles: 1, at: NOW - SIGHTING_WINDOW_MS }], NOW).end.count, 1);
});

test("freshParking: last 30 minutes, with age; the newest of full and spaces at a spot wins", () => {
  const rows = [
    { lat: 30.4, lon: -88.9, state: "full", at: NOW - 20 * MIN },
    { lat: 30.4, lon: -88.9, state: "spaces", at: NOW - 5 * MIN },
    { lat: 30.41, lon: -88.9, state: "full", at: NOW - PARKING_WINDOW_MS - 1 },
    { lat: 30.42, lon: -88.9, state: "full", at: NOW - 10 * MIN },
  ];
  const out = freshParking(rows, NOW);
  assert.deepEqual(out.map((r) => [r.lat, r.state, r.ageMinutes]), [[30.4, "spaces", 5], [30.42, "full", 10]]);
});

// ---- the worker ----
function rig({ env = {}, store = memoryStore(), now = NOW, rules = RULES } = {}) {
  const calls = { limit: [] };
  const limiter = (name) => ({ limit: async (o) => { calls.limit.push([name, o.key]); return { success: !env.limited }; } });
  const full = { ALLOWED_ORIGIN: ORIGIN, SIGHTING_LIMIT: limiter("sighting"), PARKING_LIMIT: limiter("parking"), ...env };
  return { calls, store, run: (req) => handleLive(req, full, { store, rules, now: () => now }) };
}
function req(path, body, { method = "POST", origin = ORIGIN, type = "application/json" } = {}) {
  const headers = new Headers({ "cf-connecting-ip": "203.0.113.9" });
  if (origin !== null) headers.set("origin", origin);
  if (type !== null && method === "POST") headers.set("content-type", type);
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(`https://worker.example.test${path}`, { method, headers, body: method === "POST" ? text : undefined });
}
const SIGHT = { parade: "os-night", kind: "front", miles: 1.2 };
const SPOT = { lat: 30.396, lon: -88.885, state: "full" };

test("a sighting is stored and read back pooled, with the raw count; answers are no-store with CORS", async () => {
  const { run } = rig();
  const a = await run(req("/sighting", SIGHT));
  assert.equal(a.status, 201);
  assert.equal(a.headers.get("cache-control"), "no-store");
  assert.equal(a.headers.get("access-control-allow-origin"), ORIGIN);
  await run(req("/sighting", { ...SIGHT, miles: 1.3 }));
  const g = await run(req("/sightings?parade=os-night", null, { method: "GET" }));
  assert.equal(g.status, 200);
  assert.equal(g.headers.get("cache-control"), "no-store");
  const body = await g.json();
  assert.equal(body.count, 2);
  assert.equal(body.front.count, 2);
  assert.equal(body.front.miles, 1.25);
  assert.equal(body.end, null);
});

test("a sighting is taken only on that parade's date in the page's time zone", async () => {
  const other = await rig().run(req("/sighting", { ...SIGHT, parade: "later" }));
  assert.equal(other.status, 409);
  // 2027-01-03 00:30 UTC is still 2027-01-02 in Chicago: accepted. 06:30 UTC is already the 3rd: refused.
  assert.equal((await rig({ now: Date.UTC(2027, 0, 3, 0, 30) }).run(req("/sighting", SIGHT))).status, 201);
  assert.equal((await rig({ now: Date.UTC(2027, 0, 3, 6, 30) }).run(req("/sighting", SIGHT))).status, 409);
  assert.equal((await rig().run(req("/sighting", { ...SIGHT, parade: "nope" }))).status, 400);
});

test("GET /sightings needs a known parade", async () => {
  const { run } = rig();
  assert.equal((await run(req("/sightings", null, { method: "GET" }))).status, 400);
  assert.equal((await run(req("/sightings?parade=nope", null, { method: "GET" }))).status, 400);
});

test("parking: stored, read back fresh with age, outside the box refused", async () => {
  let now = NOW;
  const store = memoryStore();
  const env = { ALLOWED_ORIGIN: ORIGIN, PARKING_LIMIT: { limit: async () => ({ success: true }) } };
  const a = await handleLive(req("/parking", SPOT), env, { store, rules: RULES, now: () => now });
  assert.equal(a.status, 201);
  now = NOW + 4 * MIN;
  const g = await handleLive(req("/parking", null, { method: "GET" }), { ALLOWED_ORIGIN: ORIGIN }, { store, rules: RULES, now: () => now });
  const body = await g.json();
  assert.deepEqual(body.spots.map((s) => [s.lat, s.lon, s.state, s.ageMinutes]), [[30.396, -88.885, "full", 4]]);
  const far = await rig().run(req("/parking", { ...SPOT, lat: 35 }));
  assert.equal(far.status, 400);
});

test("same checks as the report route: origin, type, size, json, method, OPTIONS", async () => {
  const { run, calls } = rig();
  assert.equal((await run(req("/sighting", SIGHT, { origin: "https://evil.example.test" }))).status, 403);
  assert.equal((await run(req("/sighting", SIGHT, { origin: null }))).status, 403);
  assert.equal((await run(req("/sighting", SIGHT, { type: "text/plain" }))).status, 415);
  assert.equal((await run(req("/sighting", "x".repeat(9000)))).status, 413);
  assert.equal((await run(req("/sighting", "{bad"))).status, 400);
  assert.equal((await run(req("/sighting", "[1]"))).status, 400);
  assert.equal((await run(req("/sighting", { parade: "os-night" }))).status, 400);
  assert.equal((await run(req("/parking", null, { method: "DELETE" }))).status, 405);
  assert.equal((await run(req("/sightings", SIGHT))).status, 405);
  assert.equal(calls.limit.length, 0);
  const o = await run(req("/sighting", "", { method: "OPTIONS" }));
  assert.equal(o.status, 204);
  assert.equal(o.headers.get("access-control-allow-origin"), ORIGIN);
});

test("each job has its own sender limiter, keyed on the sender's address", async () => {
  const { run, calls } = rig();
  await run(req("/sighting", SIGHT));
  await run(req("/parking", SPOT));
  assert.deepEqual(calls.limit, [["sighting", "203.0.113.9"], ["parking", "203.0.113.9"]]);
  const busy = rig({ env: { limited: true } });
  assert.equal((await busy.run(req("/sighting", SIGHT))).status, 429);
  assert.equal(await busy.store.count("sighting", 0), 0);
});

test("a missing sender limiter binding fails closed with 503, storing nothing", async () => {
  for (const [path, body, what, key] of [["/sighting", SIGHT, "sighting", "SIGHTING_LIMIT"], ["/parking", SPOT, "parking", "PARKING_LIMIT"]]) {
    const r = rig({ env: { [key]: undefined } });
    assert.equal((await r.run(req(path, body))).status, 503);
    assert.equal(await r.store.count(what, 0), 0);
  }
});

test("the daily cap is counted in the store; 0 pauses intake; default 5000", async () => {
  const { run, store } = rig({ env: { LIVE_DAILY_CAP: "2" } });
  assert.equal((await run(req("/sighting", SIGHT))).status, 201);
  assert.equal((await run(req("/sighting", SIGHT))).status, 201);
  assert.equal((await run(req("/sighting", SIGHT))).status, 429);
  assert.equal((await run(req("/parking", SPOT))).status, 201, "each kind has its own cap");
  assert.equal(await store.count("sighting", 0), 2);
  assert.equal((await rig({ env: { LIVE_DAILY_CAP: "0" } }).run(req("/parking", SPOT))).status, 429);
  const big = memoryStore();
  for (let i = 0; i < 4999; i++) await big.addParking({ ...SPOT, at: NOW });
  const r = rig({ store: big });
  assert.equal((await r.run(req("/parking", SPOT))).status, 201);
  assert.equal((await r.run(req("/parking", SPOT))).status, 429);
});

test("no store bound answers 503; a failing store answers 502", async () => {
  assert.equal((await rig({ store: null }).run(req("/parking", SPOT))).status, 503);
  const broken = { ...memoryStore(), count: async () => { throw new Error("down"); } };
  assert.equal((await rig({ store: broken }).run(req("/parking", SPOT))).status, 502);
});

test("rows older than 24 hours are skipped on read and removed by purge", async () => {
  const store = memoryStore();
  await store.addParking({ ...SPOT, at: NOW - 25 * 60 * MIN });
  await store.addParking({ ...SPOT, at: NOW - 2 * 60 * MIN });
  assert.equal((await store.parking(NOW - 24 * 60 * MIN)).length, 1);
  await purgeOld(store, NOW);
  assert.equal(await store.count("parking", 0), 1);
});

test("the D1 backing issues the right statements", async () => {
  const log = [];
  const stmt = (sql) => ({ bind: (...args) => ({ run: async () => { log.push([sql, args]); }, all: async () => { log.push([sql, args]); return { results: [{ n: 3, lat: 1 }] }; }, sql, args }) });
  const db = { prepare: stmt, batch: async (list) => { log.push(["batch", list.map((s) => s.sql)]); } };
  const s = d1Store(db);
  await s.addSighting({ parade: "p", kind: "end", miles: 1, at: 5 });
  await s.addParking({ lat: 1, lon: 2, state: "full", at: 6 });
  assert.equal(await s.count("sighting", 0), 3);
  assert.equal((await s.sightings("p", 1)).length, 1);
  await s.purge(9);
  assert.match(log[0][0], /INSERT INTO sightings/);
  assert.deepEqual(log[0][1], ["p", "end", 1, 5]);
  assert.match(log[2][0], /FROM sightings/);
  assert.match(log.at(-1)[1].join(" "), /DELETE FROM sightings.*DELETE FROM parking/);
  const schema = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");
  assert.match(schema, /CREATE TABLE IF NOT EXISTS sightings \(\s*parade/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS parking/);
  assert.match(schema, /INDEX IF NOT EXISTS sightings_parade_at ON sightings \(parade, at\)/);
});

test("index answers only /v1/*, and has a cron handler", async () => {
  const env = { ALLOWED_ORIGIN: ORIGIN };
  for (const path of ["/parking", "/report", "/"]) assert.equal((await worker.fetch(req(path, null, { method: "GET" }), env)).status, 404, path);
  assert.equal(typeof worker.scheduled, "function");
  await worker.scheduled({}, {}); // no database: nothing to do
  let ran = null;
  await worker.scheduled({}, { DB: { prepare: (sql) => ({ bind: () => ({ sql }) }), batch: async (l) => { ran = l.map((s) => s.sql); } } });
  assert.equal(ran.length, 8, "the version 1 purge: every table with a keeping time");
  const r = await handleReport(req("/report", null, { method: "GET" }), env);
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("GET /sightings and sightings by a former id use the series' own id", async () => {
  const { run: go } = rig();
  assert.equal((await go(req("/sighting", { ...SIGHT, parade: "os-old" }))).status, 201);
  const g = await (await go(req("/sightings?parade=os-night", null, { method: "GET" }))).json();
  assert.equal(g.count, 1);
  const old = await (await go(req("/sightings?parade=os-old", null, { method: "GET" }))).json();
  assert.equal(old.count, 1);
});

// ---- the backend's slim rules ----
const noon = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d, 18, 0, 0); }; // noon in Chicago in winter
const sighting = (rules, id, iso) => rig({ rules, now: noon(iso) }).run(req("/sighting", { ...SIGHT, parade: id }));

test("rules are the zone, the box, the group lengths, the former ids and each series' dates, exactly", () => {
  const events = [
    series("a", [run("2027-02-06")], { was: ["a-old", "a-older"], route: { group: "g" }, region: "r1", organiser: "o1", usualTime: "19:00" }),
    series("b", [run("2027-02-05", { state: "moved", movedFrom: "2027-02-04" }), run("2027-02-13", { slotException: "second" })], { route: { group: "g" } }),
    series("c", [run("2027-02-06", { state: "cancelled" })]),
    series("d", [run(null, { state: "postponed", movedFrom: "2027-02-06" })], { retired: { since: "2029", note: "n", sources: ["s"], checked: "2026-12-01" } }),
    series("e", [run(null, { state: "not-held" })]),
    series("f", null),
    series("g", [], { seasons: { 2027: { runs: [], route: { group: "h" } } } }),
  ];
  const routes = {
    g: { properties: { lengthMiles: 2.31 }, geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } },
    h: { properties: { lengthMiles: 1.5 }, geometry: { type: "LineString", coordinates: [[-89.2, 30.4], [-89, 30.4]] } },
    unused: { properties: { lengthMiles: 9 }, geometry: { type: "LineString", coordinates: [[-80, 20], [-81, 21]] } },
  };
  const got = buildWorkerRules(dataOf(events), routes);
  const row = (id, over, seasons) => ({ id, region: null, organiser: null, usualTime: "14:00", calendar: "carnival", slot: SLOT, route: { group: null }, retired: null, seasons, ...over });
  assert.deepEqual(got, {
    timeZone: ZONE,
    box: { south: 30.2, west: -89.3, north: 30.6, east: -88.4 },
    groups: { g: { lengthMiles: 2.31, box: got.groups.g.box }, h: { lengthMiles: 1.5, box: got.groups.h.box } },
    was: { "a-old": "a", "a-older": "a" },
    events: {
      a: row("a", { route: { group: "g" }, region: "r1", organiser: "o1", usualTime: "19:00" }, { 2027: { runs: [{ date: "2027-02-06", time: null }] } }),
      b: row("b", { route: { group: "g" } }, { 2027: { runs: [{ date: "2027-02-05", time: null, state: "moved", movedFrom: "2027-02-04" }, { date: "2027-02-13", time: null }] } }),
      c: row("c", {}, { 2027: { runs: [{ date: "2027-02-06", time: null, state: "cancelled" }] } }),
      d: row("d", { retired: { since: "2029" } }, { 2027: { runs: [{ date: null, time: null, state: "postponed", movedFrom: "2027-02-06" }] } }),
      e: row("e", {}, { 2027: { runs: [{ date: null, time: null, state: "not-held" }] } }),
      f: row("f", {}, {}),
      g: row("g", {}, { 2027: { runs: [], route: { group: "h" } } }),
    },
  });
  assert.deepEqual(Object.keys(got), ["timeZone", "box", "groups", "was", "events"]);
});

test("a run's own time and a season's own route reach the bundle, and a group's box is its line widened by the parking margin", () => {
  const events = [
    series("t", [run("2027-02-06", { time: "11:30" })], { seasons: { 2027: { runs: [run("2027-02-06", { time: "11:30" })], route: { group: "g" } } } }),
  ];
  const routes = { g: { properties: { lengthMiles: 2.31 }, geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } } };
  const got = buildWorkerRules(dataOf(events), routes);
  assert.equal(got.events.t.seasons[2027].runs[0].time, "11:30");
  assert.deepEqual(got.events.t.seasons[2027].route, { group: "g" });
  assert.equal(routeFor(got.events.t, "2027").group, "g");
  const { box } = got.groups.g;
  assert.deepEqual(Object.keys(box), ["south", "west", "north", "east"]);
  const degLat = PARK_MARGIN_M / 111320;
  const degLon = PARK_MARGIN_M / (111320 * Math.cos((30.4 * Math.PI) / 180));
  const room = 0.002; // rounding outward to three decimals, and the middle latitude
  assert.ok(box.south <= 30.3 - degLat && box.south > 30.3 - degLat - room, String(box.south));
  assert.ok(box.north >= 30.5 + degLat && box.north < 30.5 + degLat + room, String(box.north));
  assert.ok(box.west <= -89 - degLon && box.west > -89 - degLon - room, String(box.west));
  assert.ok(box.east >= -88.5 + degLon && box.east < -88.5 + degLon + room, String(box.east));
});

test("rules never read the clock: two calls, same output; no route files, no box", () => {
  const data = dataOf([series("a", [run("2027-02-06")])]);
  const real = Date.now;
  Date.now = () => { throw new Error("clock read"); };
  try {
    const first = buildWorkerRules(data, {});
    assert.deepEqual(first, buildWorkerRules(data, {}));
    assert.equal(first.box, null);
    assert.deepEqual(first.groups, {});
  } finally {
    Date.now = real;
  }
});

function* days(from, to) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

test("for every series and day around two seasons, the rules accept what the series accepts", () => {
  const model = frozenModel();
  const rules = buildWorkerRules(model, {});
  assert.equal(Object.keys(rules.events).length, model.events.length);
  let accepted = 0;
  for (const s of model.events) {
    for (const [from, to] of [["2026-12-01", "2027-03-15"], ["2027-12-01", "2028-03-15"]]) {
      for (const d of days(from, to)) {
        const want = acceptsOn(s, d);
        assert.equal(acceptsOn(rules.events[s.id], d), want, `${s.id} ${d}`);
        if (want) accepted++;
      }
    }
  }
  assert.ok(accepted > 0);
});

test("the rules accept the same days as the series for every state a run can be in", () => {
  const events = [
    series("exp", null),
    series("w", [run("2027-02-06")]),
    series("mv", [run("2027-02-05", { state: "moved", movedFrom: "2027-02-06" })]),
    series("cx", [run("2027-02-06", { state: "cancelled" })]),
    series("pp", [run(null, { state: "postponed", movedFrom: "2027-02-06" })]),
    series("nh", [run(null, { state: "not-held" })]),
    series("two", [run("2027-02-06"), run("2027-02-13", { slotException: "second" })]),
    series("ret", null, { retired: { since: "2027", note: "n", sources: ["s"], checked: "2026-12-01" } }),
  ];
  const rules = buildWorkerRules(dataOf(events), {});
  for (const s of events) for (const d of days("2026-12-01", "2028-03-15")) assert.equal(acceptsOn(rules.events[s.id], d), acceptsOn(s, d), `${s.id} ${d}`);
});

test("a sighting is taken on an Expected date and refused the day before", async () => {
  const events = [series("c", null)];
  const rules = { ...buildWorkerRules(dataOf(events), {}), box: BOX };
  const expected = slotDate(events[0], "2027");
  assert.equal((await sighting(rules, "c", expected)).status, 201);
  const early = await sighting(rules, "c", addDays(expected, -1));
  assert.equal(early.status, 409);
  assert.equal((await early.json()).error, "not-today");
});

test("a moved run is taken on its new date and refused on its old one", async () => {
  const rules = buildWorkerRules(dataOf([series("m", [run("2027-02-05", { state: "moved", movedFrom: "2027-02-06" })])]), {});
  assert.equal((await sighting(rules, "m", "2027-02-05")).status, 201);
  assert.equal((await sighting(rules, "m", "2027-02-06")).status, 409);
});

test("a cancelled, a postponed and a not-held date are refused", async () => {
  const rules = buildWorkerRules(dataOf([
    series("cx", [run("2027-02-06", { state: "cancelled" })]),
    series("pp", [run(null, { state: "postponed", movedFrom: "2027-02-06" })]),
    series("nh", [run(null, { state: "not-held" })]),
  ]), {});
  for (const id of ["cx", "pp", "nh"]) {
    const res = await sighting(rules, id, "2027-02-06");
    assert.equal(res.status, 409, id);
    assert.equal((await res.json()).error, "not-today", id);
  }
});

test("a former id is taken on its series' date; an unknown id is a 400", async () => {
  assert.equal((await sighting(RULES, "os-old", "2027-01-02")).status, 201);
  assert.equal((await sighting(RULES, "os-old", "2027-01-03")).status, 409);
  for (const id of ["nobody", "toString", "__proto__"]) assert.equal((await sighting(RULES, id, "2027-01-02")).status, 400, id);
});

test("the committed worker/src/rules.json is current; a stale one is flagged", () => {
  const root = new URL("../", import.meta.url);
  const read = (p) => readFileSync(new URL(p, root), "utf8");
  const data = flat(readModel(fileURLToPath(root)));
  const routes = {};
  for (const s of data.events) {
    for (const g of routeGroups(s)) {
      if (g && !routes[g]) routes[g] = JSON.parse(read(`data/routes/${g}.geojson`));
    }
  }
  const expected = buildWorkerRules(data, routes);
  const found = read("worker/src/rules.json");
  assert.deepEqual(workerRulesProblems(expected, found), [], "as checked out");
  const file = found.replaceAll("\r\n", "\n"); // LF, so the CRLF case below starts from LF on any checkout
  assert.deepEqual(workerRulesProblems(expected, file), []);
  assert.deepEqual(workerRulesProblems(expected, file.split("\n").join("\r\n")), []);
  assert.equal(workerRulesProblems(expected, file.replace("America", "Amerika")).length, 1);
  const none = workerRulesProblems(expected, "");
  assert.equal(none.length, 1);
  assert.equal(none[0].where, "worker/src/rules.json");
});

// ---- version 1 pooling: the largest recent cluster, held against an agreed earlier one ----
const S = 1000;
// A reading `min` minutes before NOW at `miles`; rows are given newest first, as the store gives them.
const at = (min, miles, extra = {}) => ({ miles, at: NOW - Math.round(min * MIN), trusted: false, ...extra });
const newestFirst = (rows) => [...rows].sort((a, b) => b.at - a.at);
const HONEST = Array.from({ length: 20 }, (_, i) => ({ miles: 1.0, at: NOW - 60 * S - i * S, trusted: false }));
const AGREED_EARLIER = [at(25, 2.0), at(26, 2.05), at(27, 1.95)];
const PROGRESS = [at(40, 1.0), at(39, 1.0), at(38, 1.0), at(24, 1.5), at(23, 1.5), at(22, 1.5), at(4, 2.0), at(3, 2.0), at(2, 2.0)];

const POOLING = [
  { name: "one report is single", rows: [at(2, 1.0)], want: { miles: 1, count: 1, age: 120, basis: "single" } },
  { name: "two agreeing are a crowd", rows: [at(1, 1.1), at(3, 1.0)], want: { miles: 1.05, count: 2, age: 60, basis: "crowd" } },
  {
    name: "20 honest at 1.0, one forged at 4.0 a second later: still 1.0, count 20",
    rows: [{ miles: 4.0, at: NOW - 59 * S, trusted: false }, ...HONEST],
    want: { miles: 1, count: 20, age: 60, basis: "crowd" },
  },
  {
    name: "one newer report 0.5 behind an agreed earlier cluster: the earlier one shows",
    rows: [at(2, 1.5), ...AGREED_EARLIER],
    want: { miles: 2, count: 3, age: 1500, basis: "crowd" },
  },
  {
    name: "two newer reports behind: the newer ones show",
    rows: [at(2, 1.5), at(3, 1.6), ...AGREED_EARLIER],
    want: { miles: 1.55, count: 2, age: 120, basis: "crowd" },
  },
  { name: "steady progress, now: follows to 2.0", rows: PROGRESS, want: { miles: 2, count: 3, age: 120, basis: "crowd" } },
  { name: "steady progress, 18 minutes ago: was at 1.5", rows: PROGRESS, now: NOW - 18 * MIN, want: { miles: 1.5, count: 3, age: 240, basis: "crowd" } },
  { name: "steady progress, 36 minutes ago: was at 1.0", rows: PROGRESS, now: NOW - 36 * MIN, want: { miles: 1, count: 3, age: 120, basis: "crowd" } },
  {
    name: "an outlier over 0.4 from the median is dropped from 5 readings",
    rows: [at(1, 2.3), at(2, 2.0), at(3, 1.8), at(4, 1.8), at(5, 1.8)],
    want: { miles: 1.8, count: 4, age: 120, basis: "crowd" },
  },
  {
    name: "a trusted reading beats a crowd",
    rows: [at(1, 2.0), at(2, 2.0), at(3, 2.2, { trusted: true }), at(4, 2.0), at(5, 2.1), at(6, 2.0)],
    want: { miles: 2.2, count: 1, age: 180, basis: "trusted" },
  },
  {
    name: "a trusted reading carries its key label",
    rows: [at(1, 2.2, { trusted: true, label: "city" }), at(2, 2.0), at(3, 2.0)],
    want: { miles: 2.2, count: 1, age: 60, basis: "trusted", label: "city" },
  },
  {
    name: "a trusted reading without a label shows none",
    rows: [at(1, 2.2, { trusted: true })],
    want: { miles: 2.2, count: 1, age: 60, basis: "trusted" },
  },
  {
    name: "a crowd shows no label even when a row has one",
    rows: [at(1, 2.0, { label: "city" }), at(2, 2.0)],
    want: { miles: 2, count: 2, age: 60, basis: "crowd" },
  },
  {
    name: "a trusted reading well behind an agreed earlier cluster is held out too",
    rows: [at(2, 1.5, { trusted: true }), ...AGREED_EARLIER],
    want: { miles: 2, count: 3, age: 1500, basis: "crowd" },
  },
  { name: "nothing for 50 minutes: the old cluster, age over 2700 s", rows: [at(50, 3.0), at(51, 3.1)], want: { miles: 3.05, count: 2, age: 3000, basis: "crowd" } },
  { name: "a reading in the route's slack shows at the route's end", rows: [at(1, 2.35), at(2, 2.35)], routeMiles: 2.31, want: { miles: 2.31, count: 2, age: 60, basis: "crowd" } },
  { name: "nothing at all is null", rows: [], want: null },
  { name: "older than 3 hours is nothing", rows: [at(181, 1.0)], want: null },
];

for (const c of POOLING) {
  test(`poolKind: ${c.name}`, () => {
    assert.deepEqual(poolKind(newestFirst(c.rows), c.now ?? NOW, { routeMiles: c.routeMiles }), c.want);
  });
}

test("poolKind: equal clusters go to the one whose newest row is newest", () => {
  const rows = newestFirst([at(1, 3.0), at(4, 3.1), at(2, 1.0), at(3, 1.1)]);
  assert.equal(poolKind(rows, NOW, {}).miles, 3.05);
});

test("poolLive: an end ahead of the front by more than 0.15 is dropped, unless it is trusted", () => {
  const front = [{ what: "front", ...at(1, 1.0) }, { what: "front", ...at(2, 1.0) }];
  const end = [{ what: "end", ...at(1, 1.5) }, { what: "end", ...at(2, 1.5) }];
  const out = poolLive(newestFirst([...front, ...end]), [], NOW, {});
  assert.deepEqual(out.front, { miles: 1, count: 2, age: 60, basis: "crowd" });
  assert.equal(out.end, null);
  assert.deepEqual(out.parking, []);
  const behind = poolLive(newestFirst([...front, { what: "end", ...at(1, 0.6) }]), [], NOW, {});
  assert.deepEqual(behind.end, { miles: 0.6, count: 1, age: 60, basis: "single" });
  const level = poolLive(newestFirst([...front, { what: "end", ...at(1, 1.15) }]), [], NOW, {});
  assert.equal(level.end.miles, 1.15, "0.15 ahead is allowed");
  const trusted = poolLive(newestFirst([...front, { what: "end", ...at(1, 1.5, { trusted: true }) }]), [], NOW, {});
  assert.equal(trusted.end.basis, "trusted");
  assert.deepEqual(poolLive([], [], NOW, {}), { front: null, end: null, parking: [] });
});

// ---- parking cells ----
const C = "30.396,-88.885";
const spot = (state, min, cell = C) => ({ cell, state, at: NOW - min * MIN });
const PARKING = [
  { name: "one report is hidden", rows: [spot("full", 2)], want: [] },
  { name: "two agreeing show", rows: [spot("full", 2), spot("full", 5)], want: [{ cell: C, state: "full", count: 2, age: 120 }] },
  {
    name: "two and two show mixed",
    rows: [spot("full", 2), spot("spaces", 3), spot("spaces", 4), spot("full", 5)],
    want: [{ cell: C, state: "mixed", count: 4, age: 120 }],
  },
  {
    name: "three against one show the three",
    rows: [spot("spaces", 1), spot("full", 2), spot("full", 3), spot("full", 4)],
    want: [{ cell: C, state: "full", count: 3, age: 120 }],
  },
  { name: "one and one show nothing", rows: [spot("spaces", 1), spot("full", 2)], want: [] },
  { name: "older than 30 minutes is gone", rows: [spot("full", 31), spot("full", 32)], want: [] },
];

for (const c of PARKING) {
  test(`parkingCells: ${c.name}`, () => assert.deepEqual(parkingCells(c.rows, NOW), c.want));
}

test("parkingCells: 61 cells give the 60 newest, newest first", () => {
  const rows = [];
  for (let i = 0; i < 61; i++) {
    const cell = `30.${100 + i},-88.885`;
    rows.push({ cell, state: "full", at: NOW - i * 20 * S }, { cell, state: "full", at: NOW - i * 20 * S - S });
  }
  const out = parkingCells(rows, NOW);
  assert.equal(out.length, 60);
  assert.equal(out[0].cell, "30.100,-88.885");
  assert.equal(out.at(-1).cell, "30.159,-88.885");
  assert.ok(out.every((c, i) => i === 0 || out[i - 1].age <= c.age));
});

// ---- the server's poll ----
test("pollFor: busy with a fresh reading or status, quiet otherwise, closed outside the window or once over", () => {
  const win = liveWindow({ date: "2027-01-02", time: "14:00" }, ZONE); // NOW is 2pm on the day
  const base = { now: NOW, win, lastReading: null, status: null };
  assert.equal(pollFor(base), POLL.quiet);
  assert.equal(pollFor({ ...base, lastReading: NOW - SHOW_MS }), POLL.busy);
  assert.equal(pollFor({ ...base, lastReading: NOW - SHOW_MS - 1 }), POLL.quiet);
  assert.equal(pollFor({ ...base, status: { state: "delayed", at: NOW - 120 * MIN } }), POLL.busy);
  assert.equal(pollFor({ ...base, status: { state: "delayed", at: NOW - 120 * MIN - 1 } }), POLL.quiet);
  for (const state of ["ended", "cancelled"]) assert.equal(pollFor({ ...base, lastReading: NOW, status: { state, at: NOW } }), POLL.closed, state);
  assert.equal(pollFor({ ...base, now: win.pollFrom - 1, lastReading: win.pollFrom - 1 }), POLL.closed);
  assert.equal(pollFor({ ...base, now: win.until, lastReading: win.until }), POLL.closed);
  assert.equal(pollFor({ ...base, now: win.pollFrom }), POLL.quiet);
});

test("pollFor: closed for a run the data says is cancelled or postponed, with or without a status row", () => {
  const win = liveWindow({ date: "2027-02-06", time: "18:30" }, "America/Chicago");
  const base = { now: win.pollFrom + 1, win, lastReading: win.pollFrom, status: null };
  for (const runState of ["cancelled", "postponed"]) assert.equal(pollFor({ ...base, runState }), POLL.closed, runState);
  for (const runState of ["scheduled", "moved", undefined]) assert.equal(pollFor({ ...base, runState }), POLL.busy, String(runState));
});

test("pollFor: never below the minimum when one is set", () => {
  const win = liveWindow({ date: "2027-01-02", time: "14:00" }, ZONE);
  assert.equal(pollFor({ now: NOW, win, lastReading: NOW, status: null, min: 150 }), 150);
  assert.equal(pollFor({ now: NOW, win, lastReading: NOW, status: null, min: 30 }), POLL.busy);
  assert.equal(pollFor({ now: NOW, win, lastReading: null, status: null, min: Number.NaN }), POLL.quiet);
});

// ---- the sender's key for the rate limit ----
test("senderKey: an IPv4 address whole, an IPv6 address cut to its first four groups", () => {
  const from = (ip) => senderKey(new Request("https://worker.example.test/v1/sighting", { headers: ip === null ? {} : { "cf-connecting-ip": ip } }));
  assert.equal(from("203.0.113.9"), "203.0.113.9");
  assert.equal(from("2001:db8:85a3:8d3:1319:8a2e:370:7348"), "2001:db8:85a3:8d3");
  assert.equal(from("2001:0DB8:85A3:08D3:1319:8a2e:370:7348"), "2001:db8:85a3:8d3");
  assert.equal(from("2001:db8::1"), "2001:db8:0:0");
  assert.equal(from("2001:db8:85a3:8d3::"), "2001:db8:85a3:8d3");
  assert.equal(from("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(from(null), "");
});
