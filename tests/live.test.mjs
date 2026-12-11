import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CLUSTER_MS, PARKING_WINDOW_MS, SIGHTING_WINDOW_MS,
  freshParking, poolSightings, validateParking, validateSighting,
} from "../lib/live.mjs";
import { addDays, resolveSlot } from "../lib/carnival.mjs";
import { season } from "../lib/season.mjs";
import { buildWorkerData, workerDataProblems } from "../lib/worker-data.mjs";
import { handleLive } from "../worker/src/live.mjs";
import { handleReport } from "../worker/src/handle.mjs";
import worker from "../worker/src/index.mjs";
import { memoryStore, d1Store, purgeOld } from "../worker/src/store.mjs";

const ORIGIN = "https://parade.example.test";
const MIN = 60_000;
const NOW = Date.UTC(2027, 0, 2, 20, 0, 0); // Sat 2027-01-02, 2pm in Chicago
const BOX = { south: 30.2, west: -89.5, north: 30.65, east: -88.4 };
const DATA = { timeZone: "America/Chicago", box: BOX, parades: { "os-night": ["2027-01-02"], later: ["2027-02-01"] } };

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
function rig({ env = {}, store = memoryStore(), now = NOW, data = DATA } = {}) {
  const calls = { limit: [] };
  const limiter = (name) => ({ limit: async (o) => { calls.limit.push([name, o.key]); return { success: !env.limited }; } });
  const full = { ALLOWED_ORIGIN: ORIGIN, SIGHTING_LIMIT: limiter("sighting"), PARKING_LIMIT: limiter("parking"), ...env };
  return { calls, store, run: (req) => handleLive(req, full, { store, data, now: () => now }) };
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
  const a = await handleLive(req("/parking", SPOT), env, { store, data: DATA, now: () => now });
  assert.equal(a.status, 201);
  now = NOW + 4 * MIN;
  const g = await handleLive(req("/parking", null, { method: "GET" }), { ALLOWED_ORIGIN: ORIGIN }, { store, data: DATA, now: () => now });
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

test("index routes live paths to the live handler, the rest (and /) to the report service, and has a cron handler", async () => {
  const env = { ALLOWED_ORIGIN: ORIGIN };
  assert.equal((await worker.fetch(req("/parking", null, { method: "GET" }), env)).status, 503);
  assert.equal((await worker.fetch(req("/report", null, { method: "GET" }), env)).status, 405);
  assert.equal((await worker.fetch(req("/", null, { method: "GET" }), env)).status, 405);
  assert.equal(typeof worker.scheduled, "function");
  await worker.scheduled({}, {}); // no database: nothing to do
  let ran = null;
  await worker.scheduled({}, { DB: { prepare: (sql) => ({ bind: () => ({ sql }) }), batch: async (l) => { ran = l.map((s) => s.sql); } } });
  assert.equal(ran.length, 2);
  const r = await handleReport(req("/report", null, { method: "GET" }), env);
  assert.equal(r.headers.get("cache-control"), "no-store");
});

// ---- the bundled slice of the data ----
const SLOT = { type: "offset", days: -3 };
const slotDate = (year) => resolveSlot(SLOT, year);
const sortedUnique = (list) => [...new Set(list)].sort();
const entry = (date) => ({ date, time: null, status: "confirmed", sources: [], checked: null, note: "" });
const parade = (id, dates, group = null) => ({
  id, name: id, city: "x", slot: SLOT, usualTime: "14:00", route: { group },
  years: Object.fromEntries(Object.entries(dates).map(([y, d]) => [y, entry(d)])),
});
const fixture = () => ({ parades: [
  parade("a", { 2026: "2026-02-01", 2027: "2027-01-30" }, "g"),
  parade("b", { 2027: "2027-02-06" }),
  parade("c", { 2026: "2026-02-08" }),
] });
const ZONE = { timeZone: "America/Chicago" };

test("worker data is computed from the parade data: dates, zone, a box around the routes", () => {
  const routes = { g: { geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } } };
  const out = buildWorkerData(fixture(), routes, ZONE);
  assert.equal(out.timeZone, "America/Chicago");
  assert.deepEqual(out.parades.a, sortedUnique(["2026-02-01", "2027-01-30", slotDate(2028)]));
  assert.deepEqual(out.parades.b, sortedUnique(["2027-02-06", slotDate(2027), slotDate(2028)]));
  assert.deepEqual(out.box, { south: 30.2, west: -89.1, north: 30.6, east: -88.4 });
  assert.equal(buildWorkerData(fixture(), {}, { timeZone: "x" }).box, null);
});

test("a parade with no entry for the newest season gets its slot dates for that season and the next, sorted, no duplicates", () => {
  const c = buildWorkerData(fixture(), {}, ZONE).parades.c;
  assert.deepEqual(c, sortedUnique(["2026-02-08", slotDate(2027), slotDate(2028)]));
  assert.equal(c.length, 3);
});

test("the newest season is the largest year in the data, never the clock", () => {
  const data = fixture();
  data.parades[0].years[2029] = entry("2029-02-10");
  const first = buildWorkerData(data, {}, ZONE);
  assert.deepEqual(first, buildWorkerData(data, {}, ZONE));
  assert.ok(first.parades.b.includes(slotDate(2029)));
  assert.ok(first.parades.b.includes(slotDate(2030)));
  assert.ok(!first.parades.b.includes(slotDate(2028)));
});

test("every parade's date for the newest season is in its worker list, in the real data", () => {
  const real = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));
  const newest = Math.max(...real.parades.flatMap((p) => Object.keys(p.years).map(Number)));
  const out = buildWorkerData(real, {}, ZONE);
  for (const row of season(real, newest)) assert.ok(out.parades[row.id].includes(row.date), row.id);
});

test("a sighting is taken on a parade's Expected date and refused the day before", async () => {
  const data = buildWorkerData(fixture(), {}, ZONE);
  data.box = BOX;
  const expected = slotDate(2027);
  const noon = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d, 18, 0, 0); }; // noon in Chicago in winter
  const body = { ...SIGHT, parade: "c" };
  assert.equal((await rig({ data, now: noon(expected) }).run(req("/sighting", body))).status, 201);
  const early = await rig({ data, now: noon(addDays(expected, -1)) }).run(req("/sighting", body));
  assert.equal(early.status, 409);
  assert.equal((await early.json()).error, "not-today");
});

test("the committed worker/src/parades.json is current; a stale one is flagged", () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const parades = JSON.parse(read("data/parades.json"));
  const site = JSON.parse(read("data/site.json"));
  const routes = {};
  for (const p of parades.parades) {
    const g = p.route?.group;
    if (g && !routes[g]) routes[g] = JSON.parse(read(`data/routes/${g}.geojson`));
  }
  const expected = buildWorkerData(parades, routes, site);
  const found = read("worker/src/parades.json");
  assert.deepEqual(workerDataProblems(expected, found), [], "as checked out");
  const file = found.replaceAll("\r\n", "\n"); // LF, so the CRLF case below starts from LF on any checkout
  assert.deepEqual(workerDataProblems(expected, file), []);
  assert.deepEqual(workerDataProblems(expected, file.split("\n").join("\r\n")), []);
  assert.equal(workerDataProblems(expected, file.replace("2026", "2025")).length, 1);
  assert.equal(workerDataProblems(expected, "").length, 1);
});
