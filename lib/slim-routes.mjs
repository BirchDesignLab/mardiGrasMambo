// The phone's copy of the traced routes: the same lines with fewer points, and no fields the page
// never reads. Node side only (the build); the repo's route files keep every point.
//
// Lines are thinned with Douglas-Peucker: a point goes when the line without it stays within
// TOLERANCE_M metres of it. Ends always stay. One metre is under a lane's width, so the map, the
// walk rings and "how far along" do not change in any way a person could see.
//
// Boxed-in streets are an estimate drawn as dashes, and there can be over a hundred on one route. Pieces
// that meet end to end become one line, thinned to STREET_TOLERANCE_M and to every GRID-th step of a
// 5-decimal position: within about 15 feet of the full line, so still on its own street.
import { GRID } from "./route-code.mjs";

export const TOLERANCE_M = 1;
export const STREET_TOLERANCE_M = 3;

const R = 6371008.8;
const RAD = Math.PI / 180;

// Metres from p to the segment a-b, on a flat plane around a (fine at street scale).
function offSegment(p, a, b) {
  const k = Math.cos(a[1] * RAD) * RAD * R;
  const bx = (b[0] - a[0]) * k, by = (b[1] - a[1]) * RAD * R;
  const px = (p[0] - a[0]) * k, py = (p[1] - a[1]) * RAD * R;
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
  return Math.hypot(px - t * bx, py - t * by);
}

export function simplifyLine(points, tolerance = TOLERANCE_M) {
  if (!Array.isArray(points) || points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let worst = 0, at = -1;
    for (let i = first + 1; i < last; i++) {
      const d = offSegment(points[i], points[first], points[last]);
      if (d > worst) { worst = d; at = i; }
    }
    if (at !== -1 && worst > tolerance) {
      keep[at] = 1;
      stack.push([first, at], [at, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

function slimGeometry(g) {
  if (g?.type === "LineString") return { ...g, coordinates: simplifyLine(g.coordinates) };
  if (g?.type === "MultiLineString") return { ...g, coordinates: g.coordinates.map((l) => simplifyLine(l)) };
  return g;
}

// A lot keeps what the page shows: position, distance, boxed in, and a name or fee when it has one.
function slimLot({ id, capacity, access, name, fee, ...rest }) {
  return { ...rest, ...(name ? { name } : {}), ...(fee ? { fee } : {}) };
}

// Pieces joined where one ends and another starts, either way round.
function joinLines(lines) {
  const key = (p) => p.join();
  const out = lines.map((l) => [...l]);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const [a, b] = [out[i], out[j]];
      const [a0, a1, b0, b1] = [a[0], a.at(-1), b[0], b.at(-1)].map(key);
      const joined = a1 === b0 ? [...a, ...b.slice(1)] : a1 === b1 ? [...a, ...b.toReversed().slice(1)]
        : a0 === b1 ? [...b, ...a.slice(1)] : a0 === b0 ? [...b.toReversed(), ...a.slice(1)] : null;
      if (!joined) continue;
      out[i] = joined;
      out.splice(j, 1);
      j = i; // the longer line may now meet one passed over before
    }
  }
  return out;
}

// The same streets, ordered so each starts near where the last one ended (short steps to encode).
export function slimStreets(streets, start = [0, 0]) {
  const snap = (v) => (Math.round((v * 1e5) / GRID) * GRID) / 1e5;
  const left = joinLines(streets).map((l) => simplifyLine(l, STREET_TOLERANCE_M).map((p) => p.map(snap)))
    .map((l) => l.filter((p, i) => i === 0 || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1])).filter((l) => l.length > 1);
  const out = [];
  let at = start;
  while (left.length > 0) {
    let best = { d: Infinity };
    left.forEach((l, i) => {
      for (const back of [false, true]) {
        const p = back ? l.at(-1) : l[0];
        const d = Math.abs(p[0] - at[0]) + Math.abs(p[1] - at[1]);
        if (d < best.d) best = { d, i, back };
      }
    });
    const [line] = left.splice(best.i, 1);
    out.push(best.back ? line.toReversed() : line);
    at = out.at(-1).at(-1);
  }
  return out;
}

export function slimRoute(feature) {
  const p = feature.properties ?? {};
  const { worked, ...properties } = p; // the build's own mark (lib/trace-write.mjs)
  if (Array.isArray(p.boxedIn?.streets)) properties.boxedIn = { ...p.boxedIn, streets: slimStreets(p.boxedIn.streets, feature.geometry?.coordinates?.[0]) };
  if (Array.isArray(p.lots?.list)) properties.lots = { ...p.lots, list: p.lots.list.map(slimLot) };
  return { ...feature, properties, geometry: slimGeometry(feature.geometry) };
}

export function slimRoutes(routeFeatures) {
  return Object.fromEntries(Object.entries(routeFeatures).map(([group, f]) => [group, slimRoute(f)]));
}
