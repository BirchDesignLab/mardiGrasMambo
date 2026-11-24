// Boxed-in areas: where a car is trapped while a parade runs, worked out at authoring time from
// the route line and the shoreline. Browser-safe: no node: imports, no clock, no globals.

const M_PER_DEG = 111195;
const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const round7 = (x) => Math.round(x * 1e7) / 1e7;
const roundPoint = ([lon, lat]) => [round7(lon), round7(lat)];

// Flat-earth metres around a reference latitude: fine over a few miles.
function projector(refLat) {
  const kx = Math.cos((refLat * Math.PI) / 180) * M_PER_DEG;
  return ([lon, lat]) => [lon * kx, lat * M_PER_DEG];
}

// The nearest point of a line to p: { metres, seg, t, point } with seg the index of the segment's
// first vertex and t how far along it, 0 to 1.
function nearestOnLine(line, p) {
  const proj = projector(p[1]);
  const q = proj(p);
  let best = null;
  for (let i = 0; i < line.length - 1; i++) {
    const a = proj(line[i]);
    const b = proj(line[i + 1]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const metres = Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]);
    if (!best || metres < best.metres) {
      const point = [line[i][0] + t * (line[i + 1][0] - line[i][0]), line[i][1] + t * (line[i + 1][1] - line[i][1])];
      best = { metres, seg: i, t, point };
    }
  }
  return best;
}

function pathMetres(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const proj = projector(points[i][1]);
    const a = proj(points[i - 1]);
    const b = proj(points[i]);
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return sum;
}

// Ray casting. ring is [[lon, lat], ...], closed or not.
export function pointInPolygon([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// The shoreline points from position pa to position qa (a position is segment index plus
// fraction), vertices only, in travel order. Closed lines wrap through index 0.
function verticesBetween(line, pa, qa) {
  const n = line.length - 1;
  const out = [];
  const at = (k) => line[((k % n) + n) % n];
  if (qa > pa) for (let k = Math.floor(pa) + 1; k < qa; k++) out.push(at(k));
  else for (let k = Math.ceil(pa) - 1; k > qa; k--) out.push(at(k));
  return out;
}

// The area a car is boxed into while the parade runs, or null. A loop route encloses its own
// ring. A route whose two ends both lie within maxMetres of the same shoreline line is closed
// against the water: the route, a straight piece to the shoreline at its end, along the shoreline
// (the shorter way) to the point nearest its start, a straight piece to the start.
export function boxedInArea(routeCoords, shorelines, { maxMetres = 600 } = {}) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) return null;
  const first = routeCoords[0];
  const last = routeCoords[routeCoords.length - 1];
  if (routeCoords.length >= 4 && same(first, last)) return { kind: "loop", ring: routeCoords };

  let best = null;
  for (const line of shorelines ?? []) {
    if (!Array.isArray(line) || line.length < 2) continue;
    const s = nearestOnLine(line, first);
    const e = nearestOnLine(line, last);
    if (s.metres > maxMetres || e.metres > maxMetres) continue;
    const score = s.metres + e.metres;
    if (!best || score < best.score) best = { line, s, e, score };
  }
  if (!best) return null;

  const { line, s, e } = best;
  const pa = e.seg + e.t;
  const pb = s.seg + s.t;
  const closed = same(line[0], line[line.length - 1]);
  const endPoint = roundPoint(e.point);
  const startPoint = roundPoint(s.point);
  const candidates = [[endPoint, ...verticesBetween(line, pa, pb).map(roundPoint), startPoint]];
  if (closed) {
    const n = line.length - 1;
    const wrapped = pb > pa ? pb - n : pb + n;
    candidates.push([endPoint, ...verticesBetween(line, pa, wrapped).map(roundPoint), startPoint]);
  }
  const along = candidates.reduce((a, b) => (pathMetres(b) < pathMetres(a) ? b : a));

  const ring = [...routeCoords];
  for (const p of along) if (!same(ring[ring.length - 1], p)) ring.push(p);
  ring.push(first);
  return { kind: "shore", ring };
}

// How far the position is from the nearest point of the route line, and which way it lies from
// that point: { metres, compass }.
export function sideOfRoute(routeCoords, position) {
  const near = nearestOnLine(routeCoords, position);
  const proj = projector(position[1]);
  const a = proj(near.point);
  const b = proj(position);
  const degrees = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
  const compass = COMPASS[((Math.round(degrees / 45) % 8) + 8) % 8];
  return { metres: near.metres, compass };
}

const sameRing = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((p, i) => same(p, b[i]));

// A route's properties with the boxed-in area written in, or taken out when there is none. A
// developer review stays only when the ring is unchanged.
export function withBoxedIn(properties, area) {
  const { boxedIn: old, ...rest } = properties;
  if (!area) return rest;
  const keep = old?.review === "developer-reviewed" && sameRing(old.ring, area.ring);
  return { ...rest, boxedIn: { kind: area.kind, ring: area.ring, review: keep ? "developer-reviewed" : "unreviewed" } };
}
