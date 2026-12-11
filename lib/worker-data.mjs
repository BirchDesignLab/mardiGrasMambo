// What the backend needs from the data: the page's time zone, the box around the traced routes, each
// route group's length, the former ids, and each series' slot and written runs, which is all
// acceptsOn reads. Computed from the data and never from the clock; scripts/build-worker-data.mjs
// writes it to worker/src/rules.json and the data check flags that file when it is stale.
import { seasonsOf, writtenRuns } from "./occurrences.mjs";

const MARGIN = 0.1; // degrees, about seven miles

function visit(coords, add) {
  if (typeof coords[0] === "number") add(coords[1], coords[0]);
  else for (const c of coords) visit(c, add);
}

// What acceptsOn reads of a run: its date, and its state and old date when it has them.
function slimRun(run) {
  const out = { date: run.date ?? null };
  if (run.state !== undefined) out.state = run.state;
  if (run.movedFrom !== undefined) out.movedFrom = run.movedFrom;
  return out;
}

function slimSeries(series) {
  const seasons = {};
  for (const season of seasonsOf(series)) seasons[season] = { runs: writtenRuns(series, season).map(slimRun) };
  const out = { id: series.id, calendar: series.calendar, slot: series.slot, route: { group: series.route?.group ?? null }, retired: null, seasons };
  if (series.retired) out.retired = { since: series.retired.since };
  return out;
}

const groupsOf = (series) => [series.route?.group, ...Object.values(series.seasons ?? {}).map((s) => s.route?.group)].filter(Boolean);

// data: the flat model ({ edition, events }). routeFiles: { group: GeoJSON feature }. The box covers
// every traced route a series uses plus a margin, or is null when none is traced.
export function buildWorkerRules(data, routeFiles) {
  const out = { timeZone: data.edition.timeZone, box: null, groups: {}, was: {}, events: {} };
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const series of data.events) {
    for (const old of series.was ?? []) out.was[old] = series.id;
    out.events[series.id] = slimSeries(series);
  }
  const used = new Set(data.events.flatMap(groupsOf));
  for (const g of [...used].sort()) {
    const f = routeFiles[g];
    if (Number.isFinite(f?.properties?.lengthMiles)) out.groups[g] = { lengthMiles: f.properties.lengthMiles };
    if (!f?.geometry?.coordinates) continue;
    visit(f.geometry.coordinates, (lat, lon) => {
      south = Math.min(south, lat); north = Math.max(north, lat);
      west = Math.min(west, lon); east = Math.max(east, lon);
    });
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
