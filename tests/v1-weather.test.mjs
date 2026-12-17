import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { buildWorkerRules } from "../lib/worker-data.mjs";
import { edition, series, run } from "./fixtures/build.mjs";
import points from "./fixtures/weather/points.json" with { type: "json" };
import hourly from "./fixtures/weather/hourly.json" with { type: "json" };
import { refreshForecasts, weatherFor } from "../worker/src/v1/weather.mjs";

const date = "2026-12-16";
const now = Date.parse(date + "T19:00:00-06:00");
const sql = readFileSync(new URL("../worker/migrations/0003_weather.sql", import.meta.url), "utf8");
function setup(t, count = 1) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(sql);
  db.exec(sql);
  const DB = { prepare(query) {
    const stmt = db.prepare(query);
    return { bind: (...args) => ({ run: () => stmt.run(...args), all: () => ({ results: stmt.all(...args) }) }) };
  }, batch: (list) => list.map(s => s.run()) };
  const events = [], routes = {};
  for (let i = 0; i < count; i++) {
    const group = "g" + i;
    routes[group] = { properties: { lengthMiles: 1 }, geometry: { type: "LineString", coordinates: [[-88.8856, 30.3956 + i], [-89, 30]] } };
    events.push(series({ id: group, route: { group }, seasons: { 2027: { runs: [
      run({ date, time: "19:30" }), run({ date: "2026-12-17", state: "moved", movedFrom: "2026-12-15", time: "00:00" }),
      run({ date: "2026-12-18", state: "cancelled" }),
    ] } } }));
  }
  const rules = buildWorkerRules({ edition: edition(), events }, routes);
  const calls = [], logs = [];
  const env = { DB };
  const refresh = (answer = url => Response.json(url.includes("/points/") ? points : hourly), at = now) =>
    refreshForecasts(env, at, { rules, log: l => logs.push(l), fetch(url, options) {
      calls.push({ url, options });
      return answer(url);
    } });
  return { db, env, rules, calls, logs, refresh };
}

test("one point and cell cover scheduled and moved runs, cached points and hourly purge", async t => {
  const { db, env, calls, logs, refresh, rules } = setup(t);
  assert.equal(rules.groups.g0.start, "30.396,-88.886");
  assert.equal(await weatherFor(env, "r", date), undefined);
  await refresh();
  assert.deepEqual(logs, []);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers["User-Agent"], "MardiGrasMambo (https://mardigrasmambo.app)");
  assert.equal(calls[0].options.redirect, "error");
  assert.ok(calls[0].options.signal);
  const weather = await weatherFor(env, "r", date);
  assert.equal(weather.source, "National Weather Service");
  assert.equal(weather.at["g0@" + date].rainChance, 0);
  assert.equal(weather.at["g0@" + date].temperature, 51);
  assert.equal(await weatherFor(env, "other", date), undefined);
  assert.deepEqual(db.prepare("SELECT o FROM forecasts ORDER BY o").all().map(r => r.o), ["g0@2026-12-16", "g0@2026-12-17"]);
  await refresh();
  assert.equal(calls.length, 3);
  await refresh(undefined, now + 2 * 86400000);
  assert.equal(db.prepare("SELECT count(*) n FROM forecasts").get().n, 1);
});

test("bad responses and timeouts leave saved rows and log only a fixed message", async t => {
  const { db, refresh, logs } = setup(t);
  await refresh();
  const saved = () => db.prepare("SELECT * FROM forecasts").all();
  const before = saved();
  for (const fail of [() => new Response("secret", { status: 503 }), () => new Response("secret"),
    () => Response.json({}), () => { throw new Error("secret"); },
    () => Response.json({ properties: { ...points.properties, forecastHourly: "https://wrong.example/" } })]) {
    db.exec("UPDATE forecast_points SET fetched_at=0");
    await refresh(fail, now + 1000);
    assert.deepEqual(saved(), before);
    assert.equal(logs.length, 1);
    assert.doesNotMatch(JSON.stringify(logs.pop()), /secret|https|30\.396/);
  }
});

test("hourly failures do not replace a period or expose the failing response", async t => {
  const { db, refresh, logs } = setup(t);
  await refresh();
  const rows = () => db.prepare("SELECT * FROM forecasts").all();
  const before = rows();
  for (const fail of [() => Response.json({ properties: { periods: [{}] } }),
    () => new Response("secret", { status: 503 }), () => { throw new DOMException("secret", "TimeoutError"); }]) {
    await refresh(fail, now + 1000);
    assert.deepEqual(rows(), before);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].code, "hourly");
    assert.doesNotMatch(JSON.stringify(logs.pop()), /secret|https/);
  }
});

test("a point expires after 30 days and an unavailable database cannot escape the job", async t => {
  const { db, refresh, logs, calls } = setup(t);
  await refresh();
  db.exec("UPDATE forecast_points SET fetched_at = fetched_at - 30 * 86400000");
  await refresh();
  assert.equal(calls.length, 4);
  await refreshForecasts({ DB: {} }, now, { log: l => logs.push(l) });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].code, "store");
});

test("lookup and cell caps rotate to unfetched cells", async t => {
  const { calls, refresh } = setup(t, 7);
  let x = 0;
  const answer = url => url.includes("/points/") ? Response.json({ properties: { ...points.properties, gridX: ++x,
    forecastHourly: "https://api.weather.gov/gridpoints/LIX/" + x + ",110/forecast/hourly" } }) : Response.json(hourly);
  await refresh(answer);
  assert.equal(x, 5);
  assert.equal(calls.length, 8);
  calls.length = 0;
  await refresh(answer, now + 1000);
  assert.equal(x, 7);
  assert.equal(calls.length, 5);
  assert.ok(calls.some(c => c.url.includes("/4,110/")));
});
