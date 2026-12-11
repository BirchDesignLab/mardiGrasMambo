// What the worker needs from the parade data: each parade's dates, the page's time zone, and the
// box around the regions. Computed from the data, never hard-coded; scripts/build-worker-data.mjs
// writes it to worker/src/parades.json and the data check flags that file when it is stale.
import { season } from "./season.mjs";

const MARGIN = 0.1; // degrees, about seven miles

function visit(coords, add) {
  if (typeof coords[0] === "number") add(coords[1], coords[0]);
  else for (const c of coords) visit(c, add);
}

// routeFiles: { group: GeoJSON feature }. The box covers every traced route plus a margin, or is
// null when none is traced.
export function buildWorkerData(parades, routeFiles, site) {
  const out = { timeZone: site.timeZone, box: null, parades: {} };
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  // Expected dates for the newest season and the next; replaced when the backend computes occurrences itself.
  const years = parades.parades.flatMap((p) => Object.keys(p.years).map(Number));
  const newest = years.length > 0 ? Math.max(...years) : null;
  const expected = newest === null ? [] : [season(parades, newest), season(parades, newest + 1)];
  for (const p of parades.parades) {
    const dates = Object.values(p.years).map((y) => y.date).filter(Boolean);
    for (const rows of expected) dates.push(rows.find((r) => r.id === p.id).date);
    out.parades[p.id] = [...new Set(dates)].sort();
  }
  const groups = new Set(parades.parades.map((p) => p.route?.group).filter(Boolean));
  for (const g of [...groups].sort()) {
    const f = routeFiles[g];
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
export function workerDataProblems(expected, actualText) {
  const want = `${JSON.stringify(expected, null, 2)}\n`;
  if (actualText.split("\r\n").join("\n") === want) return [];
  return [{ where: "worker/src/parades.json", problem: "is stale or missing; run node scripts/build-worker-data.mjs" }];
}
