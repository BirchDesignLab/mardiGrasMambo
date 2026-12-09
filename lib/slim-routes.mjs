// The phone's copy of the traced routes: the same lines with fewer points, and no fields the page
// never reads. Node side only (the build); the repo's route files keep every point.
//
// Lines are thinned with Douglas-Peucker: a point goes when the line without it stays within
// TOLERANCE_M metres of it. Ends always stay. One metre is under a lane's width, so the map, the
// walk rings and "how far along" do not change in any way a person could see.

export const TOLERANCE_M = 1;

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

// A lot keeps what the page shows: id, position, distance, boxed in, and a name or fee when it has one.
function slimLot({ capacity, access, name, fee, ...rest }) {
  return { ...rest, ...(name ? { name } : {}), ...(fee ? { fee } : {}) };
}

export function slimRoute(feature) {
  const p = feature.properties ?? {};
  const properties = { ...p };
  if (Array.isArray(p.boxedIn?.streets)) properties.boxedIn = { ...p.boxedIn, streets: p.boxedIn.streets.map((l) => simplifyLine(l)) };
  if (Array.isArray(p.lots?.list)) properties.lots = { ...p.lots, list: p.lots.list.map(slimLot) };
  return { ...feature, properties, geometry: slimGeometry(feature.geometry) };
}

export function slimRoutes(routeFeatures) {
  return Object.fromEntries(Object.entries(routeFeatures).map(([group, f]) => [group, slimRoute(f)]));
}
