// Build a parade line from street data. Pure functions, no fetching.
// A way is { id, name, nodes: [nodeId...], geometry: [[lon, lat]...] }.
// Coordinates are [longitude, latitude]. Nothing here reads a one-way flag.

const EARTH_RADIUS_MILES = 3958.7613;

const norm = (s) => String(s ?? "").trim().toLowerCase();

function haversineMiles(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lengthMiles(coords) {
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += haversineMiles(coords[i - 1], coords[i]);
  return total;
}

function waysNamed(ways, street) {
  const key = norm(street);
  return ways.filter((w) => norm(w.name) === key);
}

function nodeCoords(wayList) {
  const coords = new Map();
  for (const w of wayList) {
    w.nodes.forEach((id, i) => {
      if (!coords.has(id)) coords.set(id, w.geometry[i]);
    });
  }
  return coords;
}

export function crossings(ways, streetA, streetB) {
  const a = nodeCoords(waysNamed(ways, streetA));
  const b = nodeCoords(waysNamed(ways, streetB));
  const found = [];
  for (const [node, coord] of a) {
    if (b.has(node)) found.push({ node, coord });
  }
  return found;
}

export function nearestOnStreet(ways, street, point) {
  const coords = nodeCoords(waysNamed(ways, street));
  let best = null;
  for (const [node, coord] of coords) {
    const d = haversineMiles(coord, point);
    if (!best || d < best.d) best = { node, coord, d };
  }
  if (!best) throw new Error(`street "${street}" not found in the street data`);
  return { node: best.node, coord: best.coord };
}

export function pathAlong(ways, street, fromNode, toNode) {
  const named = waysNamed(ways, street);
  if (named.length === 0) throw new Error(`street "${street}" not found in the street data`);
  const coords = nodeCoords(named);
  for (const [label, id] of [["start", fromNode], ["end", toNode]]) {
    if (!coords.has(id)) {
      throw new Error(`${label} node ${id} is not on "${street}"`);
    }
  }

  const edges = new Map();
  const link = (u, v, w) => {
    if (!edges.has(u)) edges.set(u, []);
    edges.get(u).push([v, w]);
  };
  for (const way of named) {
    for (let i = 1; i < way.nodes.length; i++) {
      const u = way.nodes[i - 1];
      const v = way.nodes[i];
      const w = haversineMiles(way.geometry[i - 1], way.geometry[i]);
      link(u, v, w);
      link(v, u, w);
    }
  }

  // Dijkstra with a linear scan: one street has a few hundred nodes at most.
  const dist = new Map([[fromNode, 0]]);
  const prev = new Map();
  const done = new Set();
  for (;;) {
    let u = null;
    for (const [id, d] of dist) {
      if (!done.has(id) && (u === null || d < dist.get(u))) u = id;
    }
    if (u === null) break;
    if (u === toNode) break;
    done.add(u);
    for (const [v, w] of edges.get(u) ?? []) {
      const nd = dist.get(u) + w;
      if (!dist.has(v) || nd < dist.get(v)) {
        dist.set(v, nd);
        prev.set(v, u);
      }
    }
  }
  if (!dist.has(toNode)) {
    throw new Error(`"${street}" is not connected between node ${fromNode} and node ${toNode}`);
  }
  const ids = [toNode];
  while (ids[0] !== fromNode) ids.unshift(prev.get(ids[0]));
  return ids.map((id) => coords.get(id));
}

function nearest(candidates, point) {
  let best = null;
  for (const c of candidates) {
    const d = haversineMiles(c.coord, point);
    if (!best || d < best.d) best = { ...c, d };
  }
  return { node: best.node, coord: best.coord };
}

function requireStreet(ways, street, where) {
  if (waysNamed(ways, street).length === 0) {
    throw new Error(`${where}: street "${street}" not found in the street data`);
  }
}

// The nodes a leg could end at (more than one when two streets meet twice).
function legEnds(ways, leg, where) {
  requireStreet(ways, leg.along, where);
  if (leg.point) return [nearestOnStreet(ways, leg.along, leg.point)];
  requireStreet(ways, leg.to, where);
  const found = crossings(ways, leg.along, leg.to);
  if (found.length === 0) {
    throw new Error(`${where}: "${leg.along}" and "${leg.to}" never meet`);
  }
  return found;
}

function startNode(def, ways) {
  const where = "start";
  const { street } = def.start;
  requireStreet(ways, street, where);
  if (def.start.point) return nearestOnStreet(ways, street, def.start.point);

  const cross = def.start.cross;
  requireStreet(ways, cross, where);
  const found = crossings(ways, street, cross);
  if (found.length === 0) throw new Error(`${where}: "${street}" and "${cross}" never meet`);
  if (found.length === 1 || !def.legs?.length) return found[0];

  // Several candidates: take the one nearest the first leg's end. A broken first
  // leg is reported by that leg, not here.
  let ends;
  try {
    ends = legEnds(ways, def.legs[0], "leg 1");
  } catch {
    return found[0];
  }
  let best = null;
  for (const c of found) {
    const d = Math.min(...ends.map((e) => haversineMiles(c.coord, e.coord)));
    if (!best || d < best.d) best = { ...c, d };
  }
  return { node: best.node, coord: best.coord };
}

export function buildLine(def, ways) {
  const start = startNode(def, ways);
  const coordinates = [start.coord];
  const legs = [];
  let here = start;

  (def.legs ?? []).forEach((leg, i) => {
    const target = leg.point ? `point on ${leg.along}` : leg.to;
    const where = `leg ${i + 1} (along ${leg.along} to ${target})`;
    const end = nearest(legEnds(ways, leg, where), here.coord);
    let path;
    try {
      path = pathAlong(ways, leg.along, here.node, end.node);
    } catch (e) {
      throw new Error(`${where}: ${e.message}`);
    }
    coordinates.push(...path.slice(1));
    legs.push({ along: leg.along, to: leg.to ?? leg.along, lengthMiles: lengthMiles(path) });
    here = end;
  });

  return { coordinates, lengthMiles: lengthMiles(coordinates), legs };
}
