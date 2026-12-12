import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
import { acceptReading } from "../worker/src/v1/live.mjs";
import { liveCacheKey, ttlCache } from "../worker/src/v1/cache.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";
import { CAPS, POLL, liveWindow } from "../lib/live.mjs";

const ORIGIN = "https://parade.example.test";
const HOST = "https://worker.example.test";
const ZONE = "America/Chicago";
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2027, 1, 7, 1, 0); // 7 pm on Sat 2027-02-06 in Chicago
const O = "night-krewe@2027-02-06";
const DAY = "2027-02-06";

const run = (date, extra = {}) => ({ date, time: null, evidence: "confirmed", sources: ["src"], checked: "2026-12-01", ...extra });
const series = (id, runs, extra = {}) => ({
  id, was: [], kind: "parade", calendar: "carnival", name: id, region: "ms-coast", slot: { type: "offset", days: -3 }, usualTime: "14:00",
  route: { group: "g" }, retired: null, seasons: { 2027: { runs } }, ...extra,
});
const ROUTES = { g: { properties: { lengthMiles: 2.31 }, geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } } };
const RULES = buildWorkerRules({
  edition: { timeZone: ZONE },
  events: [
    series("night-krewe", [run(DAY, { time: "18:30" })], { was: ["old-night"] }),
    series("cx", [run(DAY, { state: "cancelled", time: "18:30" })]),
    series("nr", [run(DAY, { time: "18:30" })], { route: { group: null } }),
    series("mv", [run(DAY, { time: "14:00" })]),
    series("pp", [run(DAY, { date: null, movedFrom: DAY, state: "postponed" })]),
  ],
}, ROUTES);
const WIN = liveWindow({ date: DAY, time: "18:30" }, ZONE);
const INSIDE = "30.400,-88.700";

function rig({ env = {}, store = memoryStore(), now = NOW } = {}) {
  const clock = { now };
  const limits = [];
  const logged = [];
  const limiter = (name) => ({ limit: async ({ key }) => (limits.push([name, key]), { success: !env.limited }) });
  const full = { ALLOWED_ORIGIN: ORIGIN, SIGHTING_LIMIT: limiter("sighting"), PARKING_LIMIT: limiter("parking"), ...env };
  const cache = ttlCache(() => clock.now);
  const deps = { storeFor: () => store, cache, rules: RULES, now: () => clock.now, log: (l) => logged.push(l) };
  const handler = makeHandler(deps);
  return { clock, store, cache, limits, logged, env: full, handler, send: (r) => handler(r, full, { waitUntil() {} }), deps: { ...deps, store, ctx: {}, env: full } };
}

const post = (path, body, { origin = ORIGIN, ip = "203.0.113.9" } = {}) => {
  const headers = { "content-type": "application/json", "cf-connecting-ip": ip };
  if (origin) headers.origin = origin;
  return new Request(`${HOST}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
};
const sight = (over = {}) => post("/v1/sighting", { o: O, what: "front", miles: 1.2, ...over });
const park = (over = {}) => post("/v1/parking", { o: O, cell: INSIDE, state: "full", ...over });
const read = (o = O) => new Request(`${HOST}/v1/live?o=${encodeURIComponent(o)}`);
const errorOf = async (res) => (await res.json()).error;
const status = (o, state, extra = {}) => ({
  o, series: o.split("@")[0], region: "ms-coast", date: o.split("@")[1], state, note: "", source: { name: "The krewe" }, keyId: "k1", at: NOW, ...extra,
});

// ---- intake ----
test("a sighting inside the window is 201 and stored under its occurrence, untrusted, at now", async () => {
  const r = rig();
  const res = await r.send(sight());
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.deepEqual(await r.store.sightings(O, 0), [{ o: O, what: "front", miles: 1.2, at: NOW, trusted: false, label: null }]);
});

test("a parking report inside the window is 201 and stored in its canonical cell", async () => {
  const r = rig();
  assert.equal((await r.send(park({ cell: "030.400,-088.700" }))).status, 201);
  assert.deepEqual(await r.store.parking(O, 0), [{ o: O, cell: INSIDE, state: "full", at: NOW }]);
});

test("not-open: the day before, 50 minutes before a timed start, at until, and a cancelled run", async () => {
  const cases = [
    ["the day before", rig({ now: NOW - 24 * HOUR }), sight()],
    ["50 minutes before the start", rig({ now: WIN.intakeFrom + 45 * MIN - 50 * MIN }), sight()],
    ["at until", rig({ now: WIN.until }), sight()],
    ["a cancelled run", rig(), sight({ o: "cx@2027-02-06" })],
    ["a date with no run", rig(), sight({ o: "night-krewe@2027-02-07" })],
    ["an unknown series", rig(), sight({ o: "nobody@2027-02-06" })],
    ["a name that is no series", rig(), sight({ o: "constructor@2027-02-06" })],
  ];
  for (const [name, r, req] of cases) {
    const res = await r.send(req);
    assert.equal(res.status, 409, name);
    assert.equal(await errorOf(res), "not-open", name);
  }
  assert.equal((await rig({ now: WIN.intakeFrom }).send(sight())).status, 201, "the window's first moment");
});

test("a former id is taken and stored under the current id", async () => {
  const r = rig();
  assert.equal((await r.send(sight({ o: "old-night@2027-02-06" }))).status, 201);
  assert.equal((await r.store.sightings(O, 0)).length, 1);
});

test("a date a status moved the run to is taken; without that status it is not-open", async () => {
  const at = Date.UTC(2027, 1, 7, 21, 0); // 3 pm on the 7th, the moved run's usual window
  const before = rig({ now: at });
  assert.equal(await errorOf(await before.send(sight({ o: "mv@2027-02-07" }))), "not-open");
  const r = rig({ now: at });
  await r.store.setStatus(status("mv@2027-02-06", "moved", { newDate: "2027-02-07" }));
  const res = await r.send(sight({ o: "mv@2027-02-07" }));
  assert.equal(res.status, 201);
  assert.equal((await r.store.sightings("mv@2027-02-07", 0)).length, 1);
  const delayed = rig({ now: at });
  await delayed.store.setStatus(status("mv@2027-02-06", "delayed", { newDate: "2027-02-07" }));
  assert.equal(await errorOf(await delayed.send(sight({ o: "mv@2027-02-07" }))), "not-open", "only a move counts");
});

test("seenAgo: over 1200 is too-old; otherwise the reading's time is shifted back by it", async () => {
  const r = rig();
  const old = await r.send(sight({ seenAgo: 1201 }));
  assert.equal(old.status, 400);
  assert.equal(await errorOf(old), "too-old");
  assert.equal((await r.send(sight({ seenAgo: 600 }))).status, 201);
  assert.equal((await r.store.sightings(O, 0))[0].at, NOW - 600_000);
  const early = rig({ now: WIN.intakeFrom + 5 * MIN });
  assert.equal(await errorOf(await early.send(sight({ seenAgo: 600 }))), "not-open", "seen before the window opened");
  assert.equal(await errorOf(await r.send(sight({ seenAgo: 1201, miles: 99 }))), "invalid", "other bad fields are still invalid");
});

test("no-route when the series has no traced route", async () => {
  const res = await rig().send(sight({ o: "nr@2027-02-06" }));
  assert.equal(res.status, 409);
  assert.equal(await errorOf(res), "no-route");
});

test("beyond-route past the route's length plus 0.1, and a parking cell outside the route's box", async () => {
  const r = rig();
  const far = await r.send(sight({ miles: 2.31 + 0.11 }));
  assert.equal(far.status, 400);
  assert.equal(await errorOf(far), "beyond-route");
  assert.equal((await r.send(sight({ miles: 2.31 + 0.1 }))).status, 201);
  assert.equal(await errorOf(await r.send(park({ cell: "30.000,-88.700" }))), "beyond-route");
});

test("paused under a hold on the occurrence or on everything, for the kinds it covers", async () => {
  const hold = (target, kinds, until = NOW + HOUR) => ({ target, kinds, until, note: "", keyId: "k1", at: NOW });
  const one = rig();
  await one.store.setHold(hold(O, "sighting"));
  const res = await one.send(sight());
  assert.equal(res.status, 423);
  assert.equal(await errorOf(res), "paused");
  assert.equal((await one.send(park())).status, 201, "a sighting hold leaves parking open");
  const all = rig();
  await all.store.setHold(hold("*", "all"));
  assert.equal(await errorOf(await all.send(sight())), "paused");
  assert.equal(await errorOf(await all.send(park())), "paused");
  const over = rig();
  await over.store.setHold(hold("*", "all", NOW));
  assert.equal((await over.send(sight())).status, 201, "an expired hold");
});

test("the sender limit: keyed by the sender, 429 busy when it trips, 503 resting with no binding", async () => {
  const r = rig();
  await r.send(sight());
  await r.send(post("/v1/parking", { o: O, cell: INSIDE, state: "full" }, { ip: "2001:db8:85a3:8d3:1319:8a2e:370:7348" }));
  assert.deepEqual(r.limits, [["sighting", "203.0.113.9"], ["parking", "2001:db8:85a3:8d3"]]);
  const busy = rig({ env: { limited: true } });
  const res = await busy.send(sight());
  assert.equal(res.status, 429);
  assert.equal(await errorOf(res), "busy");
  for (const [name, key, req] of [["sighting", "SIGHTING_LIMIT", sight()], ["parking", "PARKING_LIMIT", park()]]) {
    const none = rig({ env: { [key]: undefined } });
    const out = await none.send(req);
    assert.equal(out.status, 503, name);
    assert.equal(await errorOf(out), "resting", name);
    assert.deepEqual(await none.store.counts(DAY), [], name);
  }
});

test("the origin is checked on a post", async () => {
  const r = rig();
  assert.equal(await errorOf(await r.send(post("/v1/sighting", { o: O, what: "front", miles: 1 }, { origin: "https://elsewhere.example.test" }))), "origin");
  assert.equal(await errorOf(await r.send(post("/v1/sighting", { o: O, what: "front", miles: 1 }, { origin: null }))), "origin");
});

test("end-ahead: an end past the pooled front by more than 0.15", async () => {
  const r = rig();
  await r.store.addSighting({ o: O, what: "front", miles: 1.0, at: NOW - 2 * MIN });
  await r.store.addSighting({ o: O, what: "front", miles: 1.0, at: NOW - 3 * MIN });
  const res = await r.send(sight({ what: "end", miles: 1.2 }));
  assert.equal(res.status, 409);
  assert.equal(await errorOf(res), "end-ahead");
  assert.equal((await r.send(sight({ what: "end", miles: 1.15 }))).status, 201);
  assert.equal((await rig().send(sight({ what: "end", miles: 2 }))).status, 201, "no front, no check");
});

test("busy at the occurrence cap and at the day cap, counted in two counter rows", async () => {
  const occ = rig();
  for (let i = 0; i < CAPS.sighting.occurrence; i++) await occ.store.bump(DAY, O, "sighting");
  const res = await occ.send(sight());
  assert.equal(res.status, 429);
  assert.equal(await errorOf(res), "busy");
  assert.equal((await occ.store.sightings(O, 0)).length, 0);
  assert.equal((await occ.send(park())).status, 201, "each kind has its own counter");
  const day = rig();
  for (let i = 0; i < CAPS.parking.day; i++) await day.store.bump(DAY, "", "parking");
  assert.equal(await errorOf(await day.send(park())), "busy");
  const fresh = rig();
  await fresh.send(sight());
  assert.deepEqual(await fresh.store.counts(DAY), [{ scope: "", kind: "sighting", n: 1 }, { scope: O, kind: "sighting", n: 1 }]);
});

test("LIVE_DAILY_CAP lowers the day cap, and 0 pauses intake", async () => {
  const zero = rig({ env: { LIVE_DAILY_CAP: "0" } });
  assert.equal(await errorOf(await zero.send(sight())), "busy");
  assert.equal(await errorOf(await zero.send(park())), "busy");
  const two = rig({ env: { LIVE_DAILY_CAP: "2" } });
  assert.equal((await two.send(sight())).status, 201);
  assert.equal((await two.send(sight())).status, 201);
  assert.equal(await errorOf(await two.send(sight())), "busy");
});

test("unknown-field on an extra body field; invalid on a bad one", async () => {
  const r = rig();
  const extra = await r.send(sight({ lat: 30.4 }));
  assert.equal(extra.status, 400);
  assert.equal(await errorOf(extra), "unknown-field");
  assert.equal(await errorOf(await r.send(sight({ what: "middle" }))), "invalid");
  assert.equal(await errorOf(await r.send(park({ cell: "30.4,-88.7" }))), "invalid");
});

test("a store that throws gives 503 resting and one log line without the request", async () => {
  const broken = new Proxy({}, { get: () => async () => { throw new Error("the database is gone"); } });
  for (const req of [sight(), park(), read()]) {
    const r = rig({ store: broken });
    const res = await r.send(req);
    assert.equal(res.status, 503);
    assert.equal(await errorOf(res), "resting");
    assert.equal(r.logged.length, 1);
    assert.doesNotMatch(JSON.stringify(r.logged), /203\.0\.113|night-krewe/);
  }
  for (const req of [sight(), read()]) assert.equal(await errorOf(await rig({ store: null }).send(req)), "resting", "no store bound");
});

test("acceptReading: a trusted sighting skips the sender limit and the end check, and is stored as trusted", async () => {
  const r = rig({ env: { SIGHTING_LIMIT: undefined } });
  await r.store.addSighting({ o: O, what: "front", miles: 1.0, at: NOW - MIN });
  const got = await acceptReading(r.deps, { o: O, what: "end", miles: 2.0 }, { trusted: true, env: r.env });
  assert.equal(got.ok, true);
  const rows = await r.store.sightings(O, 0);
  assert.deepEqual(rows[0], { o: O, what: "end", miles: 2, at: NOW, trusted: true, label: null });
  const held = rig();
  await held.store.setHold({ target: "*", kinds: "all", until: NOW + HOUR, note: "", keyId: "k1", at: NOW });
  assert.deepEqual(await acceptReading(held.deps, { o: O, what: "front", miles: 1 }, { trusted: true }), { ok: false, error: "paused" });
  assert.deepEqual(await acceptReading(held.deps, { o: "cx@2027-02-06", what: "front", miles: 1 }, { trusted: true }), { ok: false, error: "not-open" });
});

test("acceptReading: a trusted reading stores the key label, from options or the key, only when it is a known one", async () => {
  const r = rig();
  const put = async (miles, options, deps = r.deps) => {
    assert.equal((await acceptReading(deps, { o: O, what: "front", miles }, { trusted: true, env: r.env, ...options })).ok, true);
    return (await r.store.sightings(O, 0)).find((x) => x.miles === miles).label;
  };
  assert.equal(await put(1, { label: "organiser" }), "organiser");
  assert.equal(await put(1.1, {}, { ...r.deps, key: { label: "volunteer" } }), "volunteer");
  assert.equal(await put(1.2, { label: "city" }, { ...r.deps, key: { label: "volunteer" } }), "city", "options win");
  assert.equal(await put(1.3, { label: "mayor" }), null, "not on the list");
  assert.equal(await put(1.4, {}), null, "none given");
});

test("the live read carries a label on a trusted front and end only", async () => {
  const r = rig();
  await acceptReading(r.deps, { o: O, what: "front", miles: 1 }, { trusted: true, env: r.env, label: "city" });
  await r.store.addSighting({ o: O, what: "end", miles: 0.5, at: NOW - MIN });
  const body = await (await r.send(read())).json();
  assert.equal(body.front.basis, "trusted");
  assert.equal(body.front.label, "city");
  assert.equal(Object.hasOwn(body.end, "label"), false);
});

test("a trusted end reading shows its label on the end object, an untrusted one never does", async () => {
  const trusted = rig();
  await acceptReading(trusted.deps, { o: O, what: "end", miles: 2 }, { trusted: true, env: trusted.env, label: "city" });
  const body = await (await trusted.send(read())).json();
  assert.equal(body.end.basis, "trusted");
  assert.equal(body.end.label, "city");
  const plain = rig();
  await plain.store.addSighting({ o: O, what: "end", miles: 2, at: NOW - MIN, trusted: false, label: "city" });
  const other = await (await plain.send(read())).json();
  assert.equal(Object.hasOwn(other.end, "label"), false);
});

// The admin route gets the router's deps and calls acceptReading(deps, body, { trusted: true }), nothing more.
function adminRig(opts) {
  const r = rig(opts);
  const slots = { admin: async (_request, _env, deps) => Response.json(await acceptReading(deps, { o: O, what: "front", miles: 1 }, { trusted: true })) };
  const handler = makeHandler({ ...r.deps, storeFor: () => r.store, slots });
  return { ...r, trusted: async () => (await handler(new Request(`${HOST}/v1/admin/sighting`, { method: "POST", body: "{}" }), r.env, {})).json() };
}

test("acceptReading: a trusted call with the router's deps keeps LIVE_DAILY_CAP's pause and clears the cached read", async () => {
  const paused = adminRig({ env: { LIVE_DAILY_CAP: "0" } });
  assert.deepEqual(await paused.trusted(), { ok: false, error: "busy" });
  assert.equal((await paused.store.sightings(O, 0)).length, 0);
  const r = adminRig();
  await r.send(read());
  assert.ok(await r.cache.match(liveCacheKey(read(), O)), "the read is cached");
  assert.equal((await r.trusted()).ok, true);
  assert.equal(await r.cache.match(liveCacheKey(read(), O)), undefined, "the trusted sighting cleared it");
  const { env: _env, ...bare } = r.deps;
  assert.deepEqual(await acceptReading(bare, { o: O, what: "front", miles: 1 }, { trusted: true }), { ok: false, error: "resting" }, "no env: refused, never an open cap");
});

// ---- the live read ----
test("the live read: its shape, the pooled readings, parking cells and the busy poll", async () => {
  const r = rig();
  await r.send(sight({ miles: 1.2 }));
  await r.send(sight({ miles: 1.3 }));
  await r.send(park());
  await r.send(park());
  const res = await r.send(read());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=20");
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.deepEqual(await res.json(), {
    ok: true, v: 1, o: O, status: null,
    front: { miles: 1.25, count: 2, age: 0, basis: "crowd" }, end: null,
    parking: [{ cell: INSIDE, state: "full", count: 2, age: 0 }],
    poll: POLL.busy, rest: null, at: NOW,
  });
});

test("the live read: a status in Events' shape, with its source's name, link and an ISO time", async () => {
  const r = rig();
  await r.store.setStatus(status(O, "delayed", { note: "Running late.", source: { name: "The krewe", url: "https://krewe.example.test/news" }, at: NOW - 10 * MIN }));
  const body = await (await r.send(read())).json();
  assert.deepEqual(body.status, {
    state: "delayed", note: "Running late.", newDate: null, source: "The krewe", sourceUrl: "https://krewe.example.test/news", at: new Date(NOW - 10 * MIN).toISOString(),
  });
  assert.equal(body.poll, POLL.busy, "a status in the last 2 hours");
  const plain = rig();
  await plain.store.setStatus(status(O, "rolled"));
  assert.equal("sourceUrl" in (await (await plain.send(read())).json()).status, false);
});

test("the live read's poll: quiet, closed before the window and once ended, and never below LIVE_POLL_MIN", async () => {
  assert.equal((await (await rig().send(read())).json()).poll, POLL.quiet);
  assert.equal((await (await rig({ now: WIN.pollFrom - 1 }).send(read())).json()).poll, POLL.closed);
  assert.equal((await (await rig({ now: WIN.until }).send(read())).json()).poll, POLL.closed);
  const ended = rig();
  await ended.store.setStatus(status(O, "ended"));
  assert.equal((await (await ended.send(read())).json()).poll, POLL.closed);
  assert.equal((await (await rig({ env: { LIVE_POLL_MIN: "200" } }).send(read())).json()).poll, 200);
});

test("the live read under a hold: rest is paused and the readings are null", async () => {
  const r = rig();
  await r.send(sight());
  await r.store.setHold({ target: O, kinds: "all", until: NOW + HOUR, note: "", keyId: "k1", at: NOW });
  const body = await (await r.send(read())).json();
  assert.equal(body.rest, "paused");
  assert.equal(body.front, null);
  assert.equal(body.end, null);
  assert.equal(body.parking, null);
});

test("the live read: invalid for a bad key, none for an occurrence that is not real, a former id answered under the current one", async () => {
  const r = rig();
  const bad = await r.send(new Request(`${HOST}/v1/live?o=Not-A-Key`));
  assert.equal(bad.status, 400);
  assert.equal(await errorOf(bad), "invalid");
  assert.equal(await errorOf(await r.send(new Request(`${HOST}/v1/live?o=${O}&x=1`))), "unknown-field");
  for (const o of ["nobody@2027-02-06", "night-krewe@2027-02-07", "night-krewe@2029-02-06"]) {
    const res = await r.send(read(o));
    assert.equal(res.status, 404, o);
    assert.equal(await errorOf(res), "none", o);
  }
  assert.equal((await (await r.send(read("cx@2027-02-06"))).json()).o, "cx@2027-02-06", "a cancelled run is still a real occurrence");
  assert.equal((await (await r.send(read("old-night@2027-02-06"))).json()).o, O);
});

test("the live read is cached for 20 seconds under its own key, and a post clears it", async () => {
  const r = rig();
  const first = await (await r.send(read())).json();
  r.clock.now = NOW + 15_000;
  await r.store.addSighting({ o: O, what: "front", miles: 1, at: NOW + 10_000 });
  const second = await r.send(read());
  assert.equal(second.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(second.headers.get("cache-control"), "public, max-age=20");
  assert.deepEqual(await second.json(), first, "served from the cache, same at");
  r.clock.now = NOW + 21_000;
  assert.equal((await (await r.send(read())).json()).at, NOW + 21_000, "expired after 20 s");
  r.clock.now = NOW + 25_000;
  assert.equal((await r.send(sight())).status, 201);
  const after = await (await r.send(read())).json();
  assert.equal(after.at, NOW + 25_000, "the post cleared the cached read");
  assert.ok(await r.cache.match(liveCacheKey(read(), O)));
});

test("the cache key is the host and the validated occurrence, nothing else from the request", () => {
  assert.equal(liveCacheKey(new Request(`${HOST}/v1/live?o=${O}&utm=x`), O), `${HOST}/v1/live?o=${O}`);
  assert.equal(liveCacheKey(new Request("http://127.0.0.1:8796/v1/sighting"), O), `https://127.0.0.1:8796/v1/live?o=${O}`);
});

test("no live read carries cache-control: no-store; errors do", async () => {
  const r = rig();
  await r.send(sight());
  for (const res of [await r.send(read()), await r.send(read())]) assert.notEqual(res.headers.get("cache-control"), "no-store");
  assert.equal((await r.send(read("nobody@2027-02-06"))).headers.get("cache-control"), "no-store");
});

test("the deployed sender limits: 20 sightings and 10 parking reports a minute, since a crowd shares carrier addresses", () => {
  const text = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(text.split(/\r?\n/).filter((line) => !line.trim().startsWith("//")).join("\n"));
  const limit = (name) => config.ratelimits.find((r) => r.name === name).simple;
  assert.deepEqual(limit("SIGHTING_LIMIT"), { limit: 20, period: 60 });
  assert.deepEqual(limit("PARKING_LIMIT"), { limit: 10, period: 60 });
});

test("ttlCache: honours max-age, never keeps what has none, and delete answers whether it held the key", async () => {
  let now = 0;
  const cache = ttlCache(() => now);
  await cache.put("https://a.example.test/x", new Response("one", { headers: { "cache-control": "public, max-age=20" } }));
  await cache.put("https://a.example.test/y", new Response("two"));
  assert.equal(await (await cache.match("https://a.example.test/x")).text(), "one");
  assert.equal(await cache.match("https://a.example.test/y"), undefined);
  now = 20_000;
  assert.equal(await cache.match("https://a.example.test/x"), undefined);
  await cache.put("https://a.example.test/x", new Response("three", { headers: { "cache-control": "max-age=5" } }));
  assert.equal(await cache.delete("https://a.example.test/x"), true);
  assert.equal(await cache.delete("https://a.example.test/x"), false);
});

// ---- a failing cache ----
const throwing = () => { throw new Error("cache is gone"); };
const rejecting = async () => { throw new Error("cache is gone"); };

test("a cache whose match and put throw is a miss: the read still answers, and one line is logged", async () => {
  for (const op of [throwing, rejecting]) {
    const r = rig();
    const handler = makeHandler({ ...r.deps, storeFor: () => r.store, cache: { match: op, put: op, delete: op } });
    await r.store.addSighting({ o: O, what: "front", miles: 1.2, at: NOW });
    const res = await handler(read(), r.env, {});
    assert.equal(res.status, 200);
    assert.equal((await res.json()).front.miles, 1.2);
    assert.deepEqual(r.logged.map((l) => [l.route, l.code]), [["/v1/live", "cache"]], "once, not once per cache call");
  }
});

test("a cache whose put alone throws still answers the read and logs once", async () => {
  const r = rig();
  const handler = makeHandler({ ...r.deps, storeFor: () => r.store, cache: { match: async () => undefined, put: rejecting, delete: async () => true } });
  const res = await handler(read(), r.env, {});
  assert.equal(res.status, 200);
  assert.deepEqual(r.logged.map((l) => l.code), ["cache"]);
});

test("a cache whose delete throws or rejects does not turn a post into resting: the reading is kept and one line is logged", async () => {
  for (const op of [throwing, rejecting]) {
    const r = rig();
    const handler = makeHandler({ ...r.deps, storeFor: () => r.store, cache: { match: async () => undefined, put: async () => {}, delete: op } });
    const res = await handler(sight(), r.env, {});
    assert.equal(res.status, 201);
    assert.equal((await r.store.sightings(O, 0)).length, 1);
    assert.deepEqual(r.logged.map((l) => [l.route, l.code]), [["/v1/sighting", "cache"]]);
  }
});

test("a hit that cannot be read is a miss too", async () => {
  const r = rig();
  const broken = { text: rejecting };
  const handler = makeHandler({ ...r.deps, storeFor: () => r.store, cache: { match: async () => broken, put: async () => {}, delete: async () => true } });
  assert.equal((await handler(read(), r.env, {})).status, 200);
  assert.deepEqual(r.logged.map((l) => l.code), ["cache"]);
});

// ---- polling closes for what the data or a status says is over ----
const pollOf = async (r, o) => (await (await r.send(read(o))).json()).poll;

test("the live read's poll is closed for a run the data marks cancelled or postponed, status row or not", async () => {
  for (const o of ["cx@2027-02-06", "pp@2027-02-06"]) {
    const r = rig();
    await r.store.addSighting({ o, what: "front", miles: 1, at: NOW });
    assert.equal(await pollOf(r, o), POLL.closed, o);
  }
  assert.notEqual(await pollOf(rig(), O), POLL.closed, "a scheduled run in its window still polls");
});

test("a moved status is the status of the new date's key: the live read shows it, and a later ended there closes polling", async () => {
  const at = Date.UTC(2027, 1, 7, 21, 0);
  const r = rig({ now: at });
  await r.store.setStatus(status("mv@2027-02-06", "moved", { newDate: "2027-02-07", at: at - 10 * MIN }));
  const moved = await (await r.send(read("mv@2027-02-07"))).json();
  assert.equal(moved.status.state, "moved");
  assert.equal(moved.status.newDate, "2027-02-07");
  assert.equal(moved.poll, POLL.busy, "a status in the last 2 hours");
  const own = await (await r.send(read("mv@2027-02-06"))).json();
  assert.equal(own.status.state, "moved", "the old key still has its own row");
  r.clock.now = at + 1000;
  await r.store.setStatus(status("mv@2027-02-07", "ended", { at: at + 1000 }));
  r.clock.now = at + 22_000; // past the cached read
  const ended = await (await r.send(read("mv@2027-02-07"))).json();
  assert.equal(ended.status.state, "ended", "a row under the asked key wins");
  assert.equal(ended.poll, POLL.closed);
  r.clock.now = at + 23_000;
  assert.equal((await r.send(sight({ o: "mv@2027-02-07" }))).status, 201, "intake still sees the move");
});

test("each moved key shows its own series' move, never another series' move to the same date", async () => {
  const at = Date.UTC(2027, 1, 7, 21, 0);
  const r = rig({ now: at });
  await r.store.setStatus(status("night-krewe@2027-02-06", "moved", { newDate: "2027-02-07", note: "Night krewe moved." }));
  await r.store.setStatus(status("mv@2027-02-06", "moved", { newDate: "2027-02-07", note: "Mv moved." }));
  assert.equal((await (await r.send(read("mv@2027-02-07"))).json()).status.note, "Mv moved.");
  assert.equal((await (await r.send(read("night-krewe@2027-02-07"))).json()).status.note, "Night krewe moved.");
});
