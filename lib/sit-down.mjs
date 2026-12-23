// Sit-down spots: the benches, parks, squares and plazas that open map data puts beside a route.
// Pure; build side. lib/osm-pbf.mjs extractSeats reads them; scripts/build-sit-down.mjs writes
// the result into each route file as properties.sitDown.

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

// Flat metres around a latitude: good enough over a town.
function flat(lat0) {
  const kx = rad(1) * R * Math.cos(rad(lat0));
  const ky = rad(1) * R;
  return ([lon, lat]) => [lon * kx, lat * ky];
}

function pointSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return { d: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t };
}

// Nearest point of a polyline to p: distance, and how far along the line it is (in the same units).
function nearest(p, line, cum) {
  let best = { d: Infinity, along: 0 };
  for (let i = 1; i < line.length; i++) {
    const { d, t } = pointSeg(p, line[i - 1], line[i]);
    if (d < best.d) best = { d, along: cum[i - 1] + t * (cum[i] - cum[i - 1]) };
  }
  return best;
}

// Whether segments ab and cd cross.
function crosses(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

function inside(p, ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}

const r5 = (x) => Math.round(x * 1e5) / 1e5;

// Which leg a distance along the route falls in, the legs cut by their share of its length.
function legAt(along, total, legs) {
  if (!Array.isArray(legs) || legs.length === 0) return 0;
  const sum = legs.reduce((n, l) => n + (Number(l.lengthMiles) || 0), 0) || 1;
  let run = 0;
  for (let i = 0; i < legs.length; i++) {
    run += Number(legs[i].lengthMiles) || 0;
    if (along <= (run / sum) * total + 1e-6) return i;
  }
  return legs.length - 1;
}

// The spots beside one route. `seats` comes from extractSeats; `legs` from the route file.
// A bench counts within `benchMetres` of the line; a named park, square or plaza within
// `placeMetres` of its edge, or when the route runs through it. Each spot carries the leg it is beside.
// Returns { benches: [{ at, leg }], places: [{ kind, name, at, metres, leg }] }, nearest first.
export function sitDownSpots(seats, routeCoords, legs, { benchMetres = 30, placeMetres = 100 } = {}) {
  const lat0 = routeCoords.reduce((n, c) => n + c[1], 0) / routeCoords.length;
  const f = flat(lat0);
  const line = routeCoords.map(f);
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = cum.at(-1);
  const xs = line.map((p) => p[0]);
  const ys = line.map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const near = (p, m) => p[0] >= box[0] - m && p[0] <= box[2] + m && p[1] >= box[1] - m && p[1] <= box[3] + m;

  const benches = [];
  const spots = new Set(); // two regions' street files overlap, so a bench can come twice
  for (const b of seats.benches ?? []) {
    const spot = b.at.join();
    if (spots.has(spot)) continue;
    spots.add(spot);
    const p = f(b.at);
    if (!near(p, benchMetres)) continue;
    const n = nearest(p, line, cum);
    if (n.d <= benchMetres) benches.push({ at: [r5(b.at[0]), r5(b.at[1])], leg: legAt(n.along, total, legs), d: n.d });
  }

  const places = [];
  for (const pl of seats.places ?? []) {
    if (!pl.name) continue; // an unnamed "park" is often a median or a green strip
    const ring = pl.outline.map(f);
    if (!ring.some((p) => near(p, placeMetres))) continue;
    let best = { d: Infinity, along: 0 };
    for (const p of ring) {
      const n = nearest(p, line, cum);
      if (n.d < best.d) best = n;
    }
    // The route's own points against the outline's edges, and a route that runs through it.
    for (let i = 0; i < line.length && best.d > 0; i++) {
      if (inside(line[i], ring)) { best = { d: 0, along: cum[i] }; break; }
      if (i > 0) {
        for (let j = 1; j < ring.length; j++) {
          if (crosses(line[i - 1], line[i], ring[j - 1], ring[j])) { best = { d: 0, along: pointSeg(ring[j - 1], line[i - 1], line[i]).t * (cum[i] - cum[i - 1]) + cum[i - 1] }; break; }
        }
        if (best.d === 0) break;
      }
      for (let j = 1; j < ring.length; j++) {
        const { d } = pointSeg(line[i], ring[j - 1], ring[j]);
        if (d < best.d) best = { d, along: cum[i] };
      }
    }
    if (best.d > placeMetres) continue;
    const c = pl.outline.slice(0, pl.outline.length - (pl.outline.length > 1 && pl.outline[0][0] === pl.outline.at(-1)[0] && pl.outline[0][1] === pl.outline.at(-1)[1] ? 1 : 0));
    const at = [r5(c.reduce((n, q) => n + q[0], 0) / c.length), r5(c.reduce((n, q) => n + q[1], 0) / c.length)];
    places.push({ kind: pl.kind, name: pl.name, at, metres: Math.round(best.d / 5) * 5, leg: legAt(best.along, total, legs) });
  }

  benches.sort((a, b) => a.leg - b.leg || a.d - b.d);
  places.sort((a, b) => a.metres - b.metres || a.name.localeCompare(b.name));
  // Two pieces of one named park (mapped as two outlines) are one place: keep the nearer.
  const seen = new Set();
  const uniq = places.filter((p) => {
    const key = `${p.kind}|${p.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { benches: benches.map(({ at, leg }) => ({ at, leg })), places: uniq };
}

// A re-trace rebuilds a route's properties from scratch. Carry the earlier sitDown forward when
// the route definition is unchanged; scripts/build-sit-down.mjs refreshes it.
export function carrySitDown(before, properties) {
  if (before?.sitDown && before.defHash === properties.defHash) return { ...properties, sitDown: before.sitDown };
  return properties;
}
