// Boxed-in streets, the part the phone uses: which side of a route a position is on, and
// whether it is on a street the route boxes in. Pure, browser-safe, no dependencies.
// Coordinates are [lon, lat]. The streets themselves are worked out at authoring time by
// lib/boxed-in-build.mjs and stored with each route.

const M_PER_DEG = 111320;
const WORDS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

// Flat local plane in metres around a point. Good for the few kilometres a route covers.
export function plane(lon0, lat0) {
  const k = Math.cos((lat0 * Math.PI) / 180);
  return {
    x: (lon) => (lon - lon0) * k * M_PER_DEG,
    y: (lat) => (lat - lat0) * M_PER_DEG,
  };
}

// Nearest point of a segment (all in metres): { d, px, py }.
export function nearestOnSegment(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return { d: Math.hypot(x - px, y - py), px, py };
}

function nearestOnLine(coords, position) {
  const p = plane(position[0], position[1]);
  let best = { d: Infinity, px: 0, py: 0 };
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const hit = nearestOnSegment(0, 0, p.x(a[0]), p.y(a[1]), p.x(b[0]), p.y(b[1]));
    if (hit.d < best.d) best = hit;
  }
  return best;
}

// The distance from the position to the nearest point of the line, and the compass word
// from that point to the position ("" when the position is on the line).
export function sideOfRoute(routeCoords, position) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) throw new Error("a route needs at least two points");
  const best = nearestOnLine(routeCoords, position);
  if (!(best.d > 0)) return { metres: 0, compass: "" };
  // The position is the origin; the nearest point is (px, py), so the way from it is the negative.
  const angle = (Math.atan2(-best.px, -best.py) * 180) / Math.PI;
  return { metres: best.d, compass: WORDS[Math.round(((angle + 360) % 360) / 45) % 8] };
}

// True when the nearest boxed-in street is within nearMetres and nearer than the route line.
export function insideBoxedIn(streets, routeCoords, position, { nearMetres = 100 } = {}) {
  if (!Array.isArray(streets) || streets.length === 0) return false;
  const p = plane(position[0], position[1]);
  let near = Infinity;
  for (const line of streets) {
    for (let i = 1; i < line.length; i++) {
      const d = nearestOnSegment(0, 0, p.x(line[i - 1][0]), p.y(line[i - 1][1]), p.x(line[i][0]), p.y(line[i][1])).d;
      if (d < near) near = d;
    }
  }
  if (!(near <= nearMetres)) return false;
  return near < sideOfRoute(routeCoords, position).metres;
}

const METRES_PER_MILE = 1609.344;

// The sentence for a position inside the map: on a boxed-in street, else how far and which way
// from the route. Metres rounded to 50 under 1,000; above that, miles to one decimal.
export function whereNote(streets, routeCoords, position) {
  if (insideBoxedIn(streets, routeCoords, position)) {
    return "You look to be on a boxed-in street: you cannot drive out until the route reopens. An estimate.";
  }
  const { metres, compass } = sideOfRoute(routeCoords, position);
  const rounded = Math.round(metres / 50) * 50;
  if (compass === "" || rounded === 0) return "You are on the route.";
  const far = rounded >= 1000 ? `${(metres / METRES_PER_MILE).toFixed(1)} miles` : `${rounded} metres`;
  return `You are about ${far} ${compass} of the route.`;
}
