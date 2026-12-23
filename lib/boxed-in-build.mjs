// Works out which streets a route boxes in: streets that cannot reach the rest of town without
// crossing the route. Authoring-time, pure (no files, no network). Coordinates are [lon, lat].
// roads is what extractRoads returns: [{ nodes: [id...], geometry: [[lon, lat]...] }].
// The result is an estimate from open map data and is labeled that way wherever it is shown.
import { plane, nearestOnSegment } from "./boxed-in.mjs";

const M_PER_DEG = 111320;
const round5 = (x) => Math.round(x * 1e5) / 1e5;

export function boxedInStreets(roads, routeCoords, { marginKm = 2, edgeMetres = 250, minMetres = 60, onRouteMetres = 3 } = {}) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) throw new Error("a route needs at least two points");
  const lons = routeCoords.map((c) => c[0]);
  const lats = routeCoords.map((c) => c[1]);
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const p = plane(lon0, lat0);
  const padLat = (marginKm * 1000) / M_PER_DEG;
  const padLon = padLat / cosLat;
  const box = {
    west: Math.min(...lons) - padLon,
    east: Math.max(...lons) + padLon,
    south: Math.min(...lats) - padLat,
    north: Math.max(...lats) + padLat,
  };
  const inBox = ([lon, lat]) => lon >= box.west && lon <= box.east && lat >= box.south && lat <= box.north;
  const kept = (Array.isArray(roads) ? roads : []).filter((r) => Array.isArray(r.geometry) && r.geometry.some(inBox));

  const segs = [];
  for (let i = 1; i < routeCoords.length; i++) {
    segs.push([p.x(routeCoords[i - 1][0]), p.y(routeCoords[i - 1][1]), p.x(routeCoords[i][0]), p.y(routeCoords[i][1])]);
  }

  // One entry per road node: position, whether the route removes it, whether it is at the box edge.
  const nodes = new Map();
  const nodeOf = (nodeId, c) => {
    if (nodes.has(nodeId)) return;
    const x = p.x(c[0]);
    const y = p.y(c[1]);
    const removed = segs.some((s) => nearestOnSegment(x, y, s[0], s[1], s[2], s[3]).d <= onRouteMetres);
    let outside = true;
    if (inBox(c)) {
      const edge = Math.min((c[0] - box.west) * cosLat, (box.east - c[0]) * cosLat, c[1] - box.south, box.north - c[1]) * M_PER_DEG;
      outside = edge <= edgeMetres;
    }
    nodes.set(nodeId, { c, x, y, removed, outside, touched: false, parent: nodeId });
  };

  // Union-find over the nodes the route leaves in place.
  const find = (a) => {
    let r = a;
    while (nodes.get(r).parent !== r) r = nodes.get(r).parent;
    while (nodes.get(a).parent !== r) {
      const next = nodes.get(a).parent;
      nodes.get(a).parent = r;
      a = next;
    }
    return r;
  };
  // Two regions' street files overlap, so the same street can come twice: each stretch counts once.
  const seen = new Set();
  const edges = []; // [way index, position in way, node a, node b, metres, kept end]
  kept.forEach((road, w) => {
    for (let i = 0; i < road.nodes.length; i++) nodeOf(road.nodes[i], road.geometry[i]);
    for (let i = 1; i < road.nodes.length; i++) {
      const aId = road.nodes[i - 1];
      const bId = road.nodes[i];
      const a = nodes.get(aId);
      const b = nodes.get(bId);
      if (a.removed && b.removed) continue;
      const stretch = aId < bId ? `${aId} ${bId}` : `${bId} ${aId}`;
      if (seen.has(stretch)) continue;
      seen.add(stretch);
      if (!a.removed && !b.removed) {
        const ra = find(aId);
        const rb = find(bId);
        if (ra !== rb) nodes.get(ra).parent = rb;
      } else if (a.removed) b.touched = true;
      else a.touched = true;
      // A street that runs up to the route counts, drawn to the route; anchor is its kept end.
      edges.push([w, i, aId, bId, Math.hypot(a.x - b.x, a.y - b.y), a.removed ? bId : aId]);
    }
  });

  // A part is outside when any node is near the box edge; boxed in when it is not, the route
  // made it (a node joined to a removed node), and its streets are long enough.
  const parts = new Map(); // root -> { outside, touched, metres }
  for (const [id, n] of nodes) {
    if (n.removed) continue;
    const root = find(id);
    const part = parts.get(root) ?? { outside: false, touched: false, metres: 0 };
    part.outside ||= n.outside;
    part.touched ||= n.touched;
    parts.set(root, part);
  }
  for (const e of edges) parts.get(find(e[5])).metres += e[4];
  const boxed = (id) => {
    const part = parts.get(find(id));
    return !part.outside && part.touched && part.metres >= minMetres;
  };

  // Lines: per way, runs of joined edges in boxed-in parts.
  const streets = [];
  let metres = 0;
  let run = null;
  let last = null;
  const flush = () => {
    if (run && run.length >= 2) streets.push(run);
    run = null;
  };
  for (const e of edges) {
    if (!boxed(e[5])) continue;
    if (!(run && last && last[0] === e[0] && last[1] === e[1] - 1 && !nodes.get(last[3]).removed)) {
      flush();
      run = [nodes.get(e[2]).c.map(round5)];
    }
    run.push(nodes.get(e[3]).c.map(round5));
    last = e;
    metres += e[4];
  }
  flush();
  return { streets, metres: Math.round(metres) };
}

// A re-trace rebuilds a route's properties from scratch. Carry the earlier boxedIn (with its
// review mark) forward when the route definition is unchanged; scripts/build-boxed-in.mjs then
// keeps or resets the mark by comparing streets.
export function carryBoxedIn(before, properties) {
  if (before?.boxedIn && before.defHash === properties.defHash) return { ...properties, boxedIn: before.boxedIn };
  return properties;
}
