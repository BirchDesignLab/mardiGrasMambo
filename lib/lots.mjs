// Parking lots near a route, from open map data. Pure; build side.
// lib/osm-pbf.mjs extractLots reads them; scripts/build-lots.mjs writes the nearest few into each
// route file as properties.lots { list, review }.
import { sideOfRoute, insideBoxedIn } from "./boxed-in.mjs";

// A lot on the route itself is left out: the route will be closed.
const ON_ROUTE_METRES = 15;

// The lots within maxMetres of the route line, nearest first, at most `limit`. Each carries its
// distance (rounded to 10 m) and boxedIn: true when it sits on a boxed-in street of the route.
export function lotsNear(lots, routeCoords, { maxMetres = 800, limit = 12, boxedIn = null } = {}) {
  const found = [];
  for (const lot of lots) {
    const { metres } = sideOfRoute(routeCoords, lot.at);
    if (metres < ON_ROUTE_METRES || metres > maxMetres) continue;
    const entry = { ...lot, metres: Math.round(metres / 10) * 10 };
    if (boxedIn && insideBoxedIn(boxedIn, routeCoords, lot.at)) entry.boxedIn = true;
    found.push({ entry, exact: metres });
  }
  found.sort((a, b) => a.exact - b.exact || String(a.entry.id).localeCompare(String(b.entry.id)));
  return found.slice(0, limit).map((f) => f.entry);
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
