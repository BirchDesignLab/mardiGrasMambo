import { addDays } from "../../../lib/calendars/dates.mjs";
import { isRolling, routeFor, runs, seasonOf, today } from "../../../lib/occurrences.mjs";
import { cellOf, forecastUrlFrom, hourlyUrl, periodAt, pointsUrl, rollTime } from "../../../lib/weather.mjs";
import { validStatusWeather } from "../../../lib/wire.mjs";
import { logFailure } from "./log.mjs";
import bundled from "../rules.json" with { type: "json" };

export const USER_AGENT = "MardiGrasMambo (https://mardigrasmambo.app)";
export const MAX_CELLS = 3;
export const MAX_POINT_LOOKUPS = 5;
const POINT_LIFE = 30 * 86400000;
const source = "National Weather Service";

export function upcoming(rules, first, last) {
  const list = [];
  const seasons = new Map();
  for (const series of Object.values(rules.events)) {
    const calendar = series.calendar;
    if (!seasons.has(calendar)) {
      seasons.set(calendar, new Set([seasonOf(first, calendar), seasonOf(last, calendar)]));
    }
    for (const season of seasons.get(calendar)) {
      const corner = rules.groups[routeFor(series, season)?.group]?.start;
      if (!corner) continue;
      for (const o of runs(series, season)) {
        if (!isRolling(o) || !o.date || o.date < first || o.date > last) continue;
        const roll = rollTime(o, series);
        if (roll) list.push({ corner, region: series.region, date: o.date, o: o.key, ...roll });
      }
    }
  }
  return list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

async function getJson(fetch, url) {
  const response = await fetch(url, {
    headers: { Accept: "application/geo+json", "User-Agent": USER_AGENT },
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || response.redirected) throw new Error();
  return response.json();
}

function summary(p) {
  const data = { startTime: p.startTime };
  if (p.shortForecast && !/storm|tornado|hurricane|warning|watch|advisory/i.test(p.shortForecast)) data.shortForecast = p.shortForecast;
  if (p.probabilityOfPrecipitation?.value != null) data.rainChance = p.probabilityOfPrecipitation.value;
  if (p.temperature != null && p.temperatureUnit) {
    data.temperature = p.temperature;
    data.unit = p.temperatureUnit;
  }
  if (p.windSpeed) data.windSpeed = p.windSpeed;
  if (p.windDirection) data.windDirection = p.windDirection;
  return data;
}

async function refresh(db, rules, now, fetch, fail) {
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const first = today(rules.timeZone, now);
  await query("DELETE FROM forecasts WHERE date < ?", addDays(first, -1)).run();
  const wanted = upcoming(rules, first, addDays(first, 7));
  if (!wanted.length) return;
  const points = new Map((await query("SELECT * FROM forecast_points").all()).results.map(p => [p.corner, p]));
  const cells = new Map();
  const corners = new Map();
  for (const row of wanted) {
    if (!corners.has(row.corner)) corners.set(row.corner, []);
    corners.get(row.corner).push(row);
  }
  let lookups = 0;
  for (const [corner, rows] of corners) {
    let point = points.get(corner);
    if (!point || now - point.fetched_at >= POINT_LIFE) {
      if (lookups++ >= MAX_POINT_LOOKUPS) continue;
      try {
        const body = await getJson(fetch, pointsUrl(corner));
        const cell = cellOf(body), url = forecastUrlFrom(body);
        if (!cell || !url) throw new Error();
        await query("INSERT OR REPLACE INTO forecast_points (corner, cell, forecast_url, fetched_at) VALUES (?, ?, ?, ?)", corner, cell, url, now).run();
        point = { cell, forecast_url: url, last_checked: 0 };
      } catch {
        fail("point");
        continue;
      }
    }
    const { cell, forecast_url, last_checked } = point;
    if (!cells.has(cell)) cells.set(cell, { cell, url: forecast_url, checked: last_checked, rows: [] });
    const group = cells.get(cell);
    group.checked = Math.min(group.checked, last_checked);
    group.rows.push(...rows);
  }

  // Track successful reads separately so even a cell outside the hourly horizon yields its turn.
  const queue = [...cells.values()].sort((a, b) => a.checked - b.checked);
  for (const { cell, url, rows } of queue.slice(0, MAX_CELLS)) {
    try {
      if (!hourlyUrl(url)) throw new Error();
      const body = await getJson(fetch, url);
      const periods = body?.properties?.periods;
      if (!Array.isArray(periods) || !periods.length || !periods.every(p => Date.parse(p.startTime) < Date.parse(p.endTime))) throw new Error();
      const writes = [];
      for (const { date, time, timeWord, region, o } of rows) {
        const p = periodAt(body, date, time, rules.timeZone);
        if (!p) continue;
        const period = summary(p);
        if (!validStatusWeather({ weather: { source, at: { [o]: { ...period, timeWord, fetchedAt: now } } } })) throw new Error();
        if (Object.keys(period).length === 1) continue;
        writes.push(query("INSERT OR REPLACE INTO forecasts (o, region, date, period, time_word, fetched_at) VALUES (?, ?, ?, ?, ?, ?)",
          o, region, date, JSON.stringify(period), timeWord, now));
      }
      writes.push(query("UPDATE forecast_points SET last_checked = ? WHERE cell = ?", now, cell));
      await db.batch(writes);
    } catch {
      fail("hourly");
    }
  }
}

export async function refreshForecasts(env, now, { fetch = globalThis.fetch, rules = bundled, log = logFailure } = {}) {
  const fail = code => log({ route: "scheduled/weather", code, error: "Forecast unavailable" });
  try {
    if (env.DB) await refresh(env.DB, rules, now, fetch, fail);
  } catch {
    fail("store");
  }
}

export async function weatherFor(env, region, date) {
  if (!env.DB) return;
  const { results } = await env.DB.prepare("SELECT o, period, time_word, fetched_at FROM forecasts WHERE region = ? AND date = ?").bind(region, date).all();
  if (!results.length) return;
  const at = {};
  for (const row of results) at[row.o] = { ...JSON.parse(row.period), fetchedAt: row.fetched_at, timeWord: row.time_word };
  return { source, at };
}
