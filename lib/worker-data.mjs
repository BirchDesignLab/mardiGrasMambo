// What the backend needs from the data: the page's time zone, the box around the traced routes, each
// route group's length and box, the former ids, and each series' region, organiser, usual time, slot,
// routes and written runs, which is all acceptsOn, routeFor and liveWindow read. Computed from the
// data and never from the clock; scripts/build-worker-data.mjs writes it to worker/src/rules.json
// and the data check flags that file when it is stale.
import { cornerOf } from "./weather.mjs";
import { PARK_MARGIN_M } from "./live.mjs";
import { routeGroups, seasonRoutes, seasonsOf, writtenRuns } from "./occurrences.mjs";

const MARGIN = 0.1; // degrees, about seven miles
const M_PER_DEGREE = 111320;

function visit(coords, add) {
  if (typeof coords[0] === "number") add(coords[1], coords[0]);
  else for (const c of coords) visit(c, add);
}

// What the backend reads of a run: its date and time, and its state and old date when it has them.
function slimRun(run) {
  const out = { date: run.date ?? null, time: run.time ?? null };
  if (!run.time && run.evidence === "reported") out.evidence = run.evidence;
  if (run.state !== undefined) out.state = run.state;
  if (run.movedFrom !== undefined) out.movedFrom = run.movedFrom;
  return out;
}

function slimSeries(series) {
  const seasons = {};
  for (const season of seasonsOf(series)) seasons[season] = { runs: writtenRuns(series, season).map(slimRun) };
  // A season with its own route and no runs still has to be seen, or routeFor would miss its route.
  for (const [season, route] of seasonRoutes(series)) {
    seasons[season] ??= { runs: [] };
    seasons[season].route = { group: route.group ?? null };
  }
  const out = {
    id: series.id, region: series.region ?? null, organiser: series.organiser ?? null, usualTime: series.usualTime ?? null,
    calendar: series.calendar, slot: series.slot, route: { group: series.route?.group ?? null }, retired: null, seasons,
  };
  if (series.retired) out.retired = { since: series.retired.since };
  return out;
}

const floor3 = (n) => Math.floor(n * 1000 + 1e-6) / 1000;
const ceil3 = (n) => Math.ceil(n * 1000 - 1e-6) / 1000;

// A line's bounds widened by the parking margin on every side, rounded outward so the margin is never less.
function widened({ south, west, north, east }) {
  const lat = PARK_MARGIN_M / M_PER_DEGREE;
  const lon = PARK_MARGIN_M / (M_PER_DEGREE * Math.cos((((south + north) / 2) * Math.PI) / 180));
  return { south: floor3(south - lat), west: floor3(west - lon), north: ceil3(north + lat), east: ceil3(east + lon) };
}

// data: the flat model ({ edition, events }). routeFiles: { group: GeoJSON feature }. The top box
// covers every traced route a series uses plus a margin, or is null when none is traced.
export function buildWorkerRules(data, routeFiles) {
  const out = { timeZone: data.edition.timeZone, box: null, groups: {}, was: {}, events: {} };
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const series of data.events) {
    for (const old of series.was ?? []) out.was[old] = series.id;
    out.events[series.id] = slimSeries(series);
  }
  const used = new Set(data.events.flatMap(routeGroups));
  for (const g of [...used].sort()) {
    const f = routeFiles[g];
    const own = { south: Infinity, west: Infinity, north: -Infinity, east: -Infinity };
    if (f?.geometry?.coordinates) {
      visit(f.geometry.coordinates, (lat, lon) => {
        own.south = Math.min(own.south, lat); own.north = Math.max(own.north, lat);
        own.west = Math.min(own.west, lon); own.east = Math.max(own.east, lon);
      });
    }
    const traced = Number.isFinite(own.south);
    if (Number.isFinite(f?.properties?.lengthMiles)) out.groups[g] = { lengthMiles: f.properties.lengthMiles, box: traced ? widened(own) : null };
    if (!traced) continue;
    const start = cornerOf(f);
    if (start && out.groups[g]) out.groups[g].start = start;
    south = Math.min(south, own.south); north = Math.max(north, own.north);
    west = Math.min(west, own.west); east = Math.max(east, own.east);
  }
  if (Number.isFinite(south)) {
    const r = (n) => Number(n.toFixed(3));
    out.box = { south: r(south - MARGIN), west: r(west - MARGIN), north: r(north + MARGIN), east: r(east + MARGIN) };
  }
  return out;
}

// actualText is the file as found; a checkout that turned line endings into CRLF still matches.
export function workerRulesProblems(expected, actualText) {
  const want = `${JSON.stringify(expected, null, 2)}\n`;
  if (actualText.split("\r\n").join("\n") === want) return [];
  return [{ where: "worker/src/rules.json", problem: "is stale or missing; run node scripts/build-worker-data.mjs" }];
}
