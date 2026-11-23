// Walking-distance rings round a route: the line where the straight-line distance to the route
// equals a few minutes on foot. Pure, browser-safe, no dependencies. Coordinates are [lon, lat].
// It is an estimate (straight lines, not streets) and is labeled so everywhere it is drawn.

export const WALK_METRES_PER_MINUTE = 80; // about 3 miles an hour
export const RING_MINUTES = [5, 10, 15];

const M_PER_DEG = 111320;

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// The ring `minutes` of walking from the route: one MultiLineString of closed loops.
export function walkRings(coords, { minutes, cellMetres = 30 } = {}) {
  if (!Array.isArray(coords) || coords.length < 2) throw new Error("a route needs at least two points");
  if (!(minutes > 0)) throw new Error("minutes must be above zero");
  if (!(cellMetres > 0)) throw new Error("cellMetres must be above zero");
  const radius = minutes * WALK_METRES_PER_MINUTE;

  // Flat metres about the centre of the route.
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  for (const [lon, lat] of coords) {
    w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  const lon0 = (w + e) / 2;
  const lat0 = (s + n) / 2;
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const pts = coords.map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG]);
  const toLonLat = (x, y) => [lon0 + x / kx, lat0 + y / M_PER_DEG];

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  // Room for the ring and two spare cells, so the grid's edge is always outside the ring.
  const reach = radius + 2 * cellMetres;
  const x0 = minX - reach;
  const y0 = minY - reach;
  const cols = Math.ceil((maxX - minX + 2 * reach) / cellMetres) + 1;
  const rows = Math.ceil((maxY - minY + 2 * reach) / cellMetres) + 1;
  const at = (i, j) => j * cols + i;

  // Distance to the nearest part of the line at each grid corner. Each segment only touches the
  // corners near it; the rest stay at Infinity, which is outside the ring either way.
  const dist = new Float64Array(cols * rows).fill(Infinity);
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1];
    const [bx, by] = pts[k];
    const iLo = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / cellMetres));
    const iHi = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / cellMetres));
    const jLo = Math.max(0, Math.floor((Math.min(ay, by) - reach - y0) / cellMetres));
    const jHi = Math.min(rows - 1, Math.ceil((Math.max(ay, by) + reach - y0) / cellMetres));
    for (let j = jLo; j <= jHi; j++) {
      for (let i = iLo; i <= iHi; i++) {
        const d = distanceToSegment(x0 + i * cellMetres, y0 + j * cellMetres, ax, ay, bx, by);
        if (d < dist[at(i, j)]) dist[at(i, j)] = d;
      }
    }
  }

  // Marching squares. A grid edge is named by its lower corner and direction, so the pieces from
  // neighbouring cells meet exactly and can be joined into loops.
  const inside = (i, j) => dist[at(i, j)] < radius;
  const edgeKey = (i, j, horizontal) => (at(i, j) * 2 + (horizontal ? 0 : 1));
  const edgePoint = (i, j, horizontal) => {
    const i2 = horizontal ? i + 1 : i;
    const j2 = horizontal ? j : j + 1;
    const d1 = dist[at(i, j)];
    const d2 = dist[at(i2, j2)];
    const t = (radius - d1) / (d2 - d1);
    return [x0 + (i + (i2 - i) * t) * cellMetres, y0 + (j + (j2 - j) * t) * cellMetres];
  };
  const pieces = []; // [keyA, keyB]
  const place = new Map(); // key -> [i, j, horizontal]
  const note = (i, j, h) => { const k = edgeKey(i, j, h); place.set(k, [i, j, h]); return k; };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const c = [inside(i, j), inside(i + 1, j), inside(i + 1, j + 1), inside(i, j + 1)];
      const count = c.filter(Boolean).length;
      if (count === 0 || count === 4) continue;
      // edges: bottom (i,j,h), right (i+1,j,v), top (i,j+1,h), left (i,j,v)
      const edge = [[i, j, true], [i + 1, j, false], [i, j + 1, true], [i, j, false]];
      const crossing = [];
      for (let k = 0; k < 4; k++) if (c[k] !== c[(k + 1) % 4]) crossing.push(edge[k]);
      if (crossing.length === 2) {
        pieces.push([note(...crossing[0]), note(...crossing[1])]);
      } else {
        // A saddle: decide by the cell's average whether the inside corners are joined.
        const centre = (dist[at(i, j)] + dist[at(i + 1, j)] + dist[at(i + 1, j + 1)] + dist[at(i, j + 1)]) / 4;
        const joined = centre < radius;
        const [b, r, t, l] = edge.map((x) => note(...x));
        if (c[0] === joined) pieces.push([l, t], [b, r]);
        else pieces.push([b, l], [r, t]);
      }
    }
  }

  // Join the pieces into closed loops.
  const touching = new Map();
  pieces.forEach(([a, b], idx) => {
    for (const k of [a, b]) {
      if (!touching.has(k)) touching.set(k, []);
      touching.get(k).push(idx);
    }
  });
  const used = new Array(pieces.length).fill(false);
  const loops = [];
  for (let start = 0; start < pieces.length; start++) {
    if (used[start]) continue;
    used[start] = true;
    const first = pieces[start][0];
    const keys = [first, pieces[start][1]];
    while (keys.at(-1) !== first) {
      const here = keys.at(-1);
      const next = (touching.get(here) ?? []).find((idx) => !used[idx]);
      if (next === undefined) break;
      used[next] = true;
      keys.push(pieces[next][0] === here ? pieces[next][1] : pieces[next][0]);
    }
    if (keys.at(-1) !== first) continue; // cannot happen with the edge of the grid outside the ring
    loops.push(keys.map((k) => {
      const [i, j, h] = place.get(k);
      return toLonLat(...edgePoint(i, j, h));
    }));
  }

  return {
    type: "Feature",
    properties: { minutes, metres: radius, label: `${minutes} min walk (estimate)` },
    geometry: { type: "MultiLineString", coordinates: loops },
  };
}
