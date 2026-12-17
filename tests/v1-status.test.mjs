import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
import { ttlCache } from "../worker/src/v1/cache.mjs";

const ORIGIN = "https://parade.example.test";
const HOST = "https://worker.example.test";
const NOW = Date.UTC(2027, 1, 6, 13, 0);
const ENV = { ALLOWED_ORIGIN: ORIGIN };

function rig({ store = memoryStore(), cache } = {}) {
  const clock = { now: NOW };
  const logged = [];
  const held = cache === undefined ? ttlCache(() => clock.now) : cache;
  const handler = makeHandler({ storeFor: () => store, cache: held, rules: {}, now: () => clock.now, log: (l) => logged.push(l) });
  return { clock, store, logged, cache: held, send: (path) => handler(new Request(`${HOST}${path}`), ENV, {}) };
}

const row = (o, state, extra = {}) => ({
  o, series: o.split("@")[0], region: "ms-coast", date: o.split("@")[1], state, note: "", source: { name: "The krewe" }, keyId: "k1", at: NOW - 60_000, ...extra,
});
const ask = (region = "ms-coast", date = "2027-02-06") => `/v1/status?region=${region}&date=${date}`;

test("optional forecast changes no bytes on an empty day", async () => {
  const handler = makeHandler({ storeFor: memoryStore, cache: null, rules: {}, now: () => NOW, log: assert.fail });
  const request = new Request(HOST + ask());
  const rows = [];
  const DB = { prepare: () => ({ bind: () => ({ all: () => ({ results: rows }) }) }) };
  assert.equal(await (await handler(request, { DB }, {})).text(), JSON.stringify({
    ok: true, v: 1, region: "ms-coast", date: "2027-02-06", statuses: {}, at: NOW,
  }));
  rows.push({ o: "a@2027-02-06", fetched_at: NOW, period: JSON.stringify({ startTime: new Date(NOW).toISOString(), rainChance: 40 }), time_word: "the usual time" });
  const res = await handler(request, { DB }, {});
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
  assert.equal((await res.json()).weather.at[rows[0].o].rainChance, 40);
});

test("the status read: its shape, each status in Events' shape keyed by occurrence, cached for 60 seconds", async () => {
  const r = rig();
  await r.store.setStatus(row("a@2027-02-06", "delayed", { note: "Running late.", source: { name: "The krewe", url: "https://krewe.example.test/news" } }));
  await r.store.setStatus(row("b@2027-02-06", "rolled"));
  await r.store.setStatus(row("c@2027-02-07", "rolled"));
  await r.store.setStatus({ ...row("d@2027-02-06", "rolled"), region: "la-north" });
  const res = await r.send(ask());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.deepEqual(await res.json(), {
    ok: true, v: 1, region: "ms-coast", date: "2027-02-06", at: NOW,
    statuses: {
      "a@2027-02-06": { state: "delayed", note: "Running late.", newDate: null, source: "The krewe", sourceUrl: "https://krewe.example.test/news", at: new Date(NOW - 60_000).toISOString() },
      "b@2027-02-06": { state: "rolled", note: "", newDate: null, source: "The krewe", at: new Date(NOW - 60_000).toISOString() },
    },
  });
});

test("the status read has no origin check: a foreign Origin still gets the normal answer", async () => {
  const r = rig();
  await r.store.setStatus(row("a@2027-02-06", "rolled"));
  const handler = makeHandler({ storeFor: () => r.store, cache: null, rules: {}, now: () => NOW, log: () => {} });
  const res = await handler(new Request(`${HOST}${ask()}`, { headers: { origin: "https://elsewhere.example.test" } }), ENV, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.v, 1);
  assert.deepEqual(Object.keys(body.statuses), ["a@2027-02-06"]);
});

test("an empty day answers an empty map", async () => {
  assert.deepEqual((await (await rig().send(ask())).json()).statuses, {});
});

test("a moved status is listed on both its dates", async () => {
  const r = rig();
  await r.store.setStatus(row("m@2027-02-06", "moved", { newDate: "2027-02-07" }));
  for (const date of ["2027-02-06", "2027-02-07"]) {
    const body = await (await r.send(ask("ms-coast", date))).json();
    assert.deepEqual(Object.keys(body.statuses), ["m@2027-02-06"], date);
    assert.equal(body.statuses["m@2027-02-06"].newDate, "2027-02-07");
  }
  assert.deepEqual((await (await r.send(ask("ms-coast", "2027-02-08"))).json()).statuses, {});
});

test("a second read inside 60 seconds is served from the cache, under a key built from the validated values only", async () => {
  const r = rig();
  const first = await (await r.send(ask())).json();
  r.clock.now = NOW + 59_000;
  await r.store.setStatus(row("a@2027-02-06", "cancelled"));
  const second = await r.send(ask());
  assert.deepEqual(await second.json(), first);
  assert.equal(second.headers.get("cache-control"), "public, max-age=60");
  assert.ok(await r.cache.match(`${HOST}/v1/status?region=ms-coast&date=2027-02-06`));
  r.clock.now = NOW + 61_000;
  const later = await (await r.send(ask())).json();
  assert.equal(later.at, NOW + 61_000);
  assert.equal(Object.keys(later.statuses).length, 1);
});

test("a bad date or region is invalid and no-store, an extra field is unknown-field", async () => {
  const r = rig();
  for (const path of ["/v1/status?region=ms-coast&date=2027-02-30", "/v1/status?region=Bad%20Region&date=2027-02-06", "/v1/status?region=ms-coast", "/v1/status"]) {
    const res = await r.send(path);
    assert.equal(res.status, 400, path);
    assert.equal((await res.json()).error, "invalid", path);
    assert.equal(res.headers.get("cache-control"), "no-store", path);
  }
  assert.equal((await (await r.send(`${ask()}&x=1`)).json()).error, "unknown-field");
});

test("a store that throws is 503 resting with one log line; no store bound is resting too", async () => {
  const store = { ...memoryStore(), statusesFor: async () => { throw new Error("database is gone"); } };
  const r = rig({ store });
  const res = await r.send(ask());
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "resting");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(r.logged.length, 1);
  assert.equal(r.logged[0].route, "/v1/status");
  const none = makeHandler({ storeFor: () => null, cache: null, rules: {}, now: () => NOW, log: () => {} });
  assert.equal((await none(new Request(`${HOST}${ask()}`), ENV, {})).status, 503);
});

test("a cache that throws is a miss, logged once, never a resting read", async () => {
  const boom = () => { throw new Error("cache is gone"); };
  const r = rig({ cache: { match: boom, put: boom, delete: boom } });
  await r.store.setStatus(row("a@2027-02-06", "rolled"));
  const res = await r.send(ask());
  assert.equal(res.status, 200);
  assert.equal(Object.keys((await res.json()).statuses).length, 1);
  assert.equal(r.logged.length, 1);
  assert.equal(r.logged[0].code, "cache");
});
