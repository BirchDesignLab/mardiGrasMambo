// Route geometry for sightings: the point along a line, snapping a position to it, and loop or out-and-back detection.
import { alongRoute, legSpans } from "./along.mjs";
import { FEET_PER_METRE } from "./distance-words.mjs";

// A sighting farther than 300 m from the line is refused.
export const SIGHT_MAX_OFF = 300;
const METRES_PER_MILE = 1609.344;
const ROAD = 6371000;
const rad = (d) => (d * Math.PI) / 180;

// The point on the line `miles` along it, as [lon, lat]. Clamped to the line's two ends.
export function pointAlong(coords, legs, miles) {
  const spans = legSpans(legs);
  const legTotal = spans.length ? spans.at(-1).to : 0;
  const seg = [];
  let run = 0;
  for (let i = 1; i < coords.length; i++) {
    const lat0 = rad((coords[i][1] + coords[i - 1][1]) / 2);
    const len = Math.hypot(rad(coords[i][0] - coords[i - 1][0]) * ROAD * Math.cos(lat0), rad(coords[i][1] - coords[i - 1][1]) * ROAD);
    seg.push(len);
    run += len;
  }
  const want = legTotal > 0 ? (miles / legTotal) * run : (miles * METRES_PER_MILE);
  if (!(want > 0)) return [...coords[0]];
  let left = want;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i]) {
      const t = seg[i] === 0 ? 0 : left / seg[i];
      return [coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), coords[i][1] + t * (coords[i + 1][1] - coords[i][1])];
    }
    left -= seg[i];
  }
  return [...coords.at(-1)];
}

// A position reading becomes a sighting, or says in words why not.
export function snapSighting(coords, legs, point, kind, parade, now) {
  const at = alongRoute(coords, legs, point);
  if (at.offMetres > SIGHT_MAX_OFF) return { problem: `You look to be about ${(Math.round((SIGHT_MAX_OFF * FEET_PER_METRE) / 100) * 100).toLocaleString("en-US")} feet or more from the route.` };
  return { sighting: { parade, kind, miles: Math.round(at.miles * 100) / 100, at: now, from: "you" } };
}

// ---- Loops and out-and-back routes ----
const NEAR_M = 25;
const END_M = 402;
const APART_M = 400;
const STEP_M = 10;

// True when the line passes within 25 m of itself, more than a quarter mile from both ends, after at
// least 400 m of line: there, "miles along" could be either way past, so no claim is made.
export function routeIsAmbiguous(feature) {
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const lat0 = rad(coords.reduce((n, c) => n + c[1], 0) / coords.length);
  const xy = coords.map(([lon, lat]) => [rad(lon) * ROAD * Math.cos(lat0), rad(lat) * ROAD]);
  const pts = [];
  let along = 0;
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1];
    const len = Math.hypot(xy[i][0] - ax, xy[i][1] - ay);
    for (let d = 0; d < len; d += STEP_M) pts.push({ x: ax + ((xy[i][0] - ax) * d) / len, y: ay + ((xy[i][1] - ay) * d) / len, along: along + d });
    along += len;
  }
  pts.push({ x: xy.at(-1)[0], y: xy.at(-1)[1], along });
  const inner = pts.filter((p) => p.along > END_M && along - p.along > END_M);
  const grid = new Map();
  const cellOf = (v) => Math.floor(v / NEAR_M);
  for (const p of inner) {
    const k = `${cellOf(p.x)},${cellOf(p.y)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  for (const p of inner) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const q of grid.get(`${cellOf(p.x) + dx},${cellOf(p.y) + dy}`) ?? []) {
          if (q.along - p.along >= APART_M && Math.hypot(q.x - p.x, q.y - p.y) <= NEAR_M) return true;
        }
      }
    }
  }
  return false;
}
