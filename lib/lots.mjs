// Parking lots near a route, from open map data. Pure; build side.
// lib/osm-pbf.mjs extractLots reads them; scripts/build-lots.mjs writes the nearest few into each
// route file as properties.lots { list, review }.
import { sideOfRoute, insideBoxedIn } from "./boxed-in.mjs";

// A lot fronting the route is left out: it is barricaded or blocked while the parade runs, and in
// town it is mostly a shop's own frontage.
const NEAR_ROUTE_METRES = 75;
// A small unnamed lot with no capacity is mostly a business's own few spaces; it is left out.
const SMALL_M2 = 600;
const M2_PER_SPACE = 25;

const size = (lot) => Math.max(lot.area ?? 0, (lot.capacity ?? 0) * M2_PER_SPACE);

// Up to `limit` lots between NEAR_ROUTE_METRES and maxMetres of the route line: named lots first,
// then the biggest, then shown nearest first. Each carries its distance (rounded to 10 m) and
// boxedIn: true when it sits on a boxed-in street of the route. `area` is used to choose, not kept.
export function lotsNear(lots, routeCoords, { maxMetres = 800, limit = 8, boxedIn = null } = {}) {
  const found = [];
  const seen = new Set(); // two regions' street files overlap, so a lot can come twice
  for (const lot of lots) {
    if (seen.has(lot.id)) continue;
    seen.add(lot.id);
    if (!lot.name && size(lot) < SMALL_M2) continue;
    const { metres } = sideOfRoute(routeCoords, lot.at);
    if (metres < NEAR_ROUTE_METRES || metres > maxMetres) continue;
    const { area, ...kept } = lot;
    const entry = { ...kept, metres: Math.round(metres / 10) * 10 };
    if (boxedIn && insideBoxedIn(boxedIn, routeCoords, lot.at)) entry.boxedIn = true;
    found.push({ entry, exact: metres, named: lot.name ? 1 : 0, size: size(lot) });
  }
  const byId = (a, b) => String(a.entry.id).localeCompare(String(b.entry.id));
  found.sort((a, b) => b.named - a.named || b.size - a.size || byId(a, b));
  return found.slice(0, limit).sort((a, b) => a.exact - b.exact || byId(a, b)).map((f) => f.entry);
}

// True when both lists hold the same lot ids in the same order.
export function sameLots(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((lot, i) => lot.id === b[i].id);
}

// A re-trace rebuilds a route's properties from scratch. Carry the earlier lots forward when the
// route definition is unchanged; scripts/build-lots.mjs refreshes them.
export function carryLots(before, properties) {
  if (before?.lots && before.defHash === properties.defHash) return { ...properties, lots: before.lots };
  return properties;
}
