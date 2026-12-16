// Walking paths along streets, for the phone project (authoring time only; the page never reads this).
// Pure functions: scripts/walking-links.mjs reads the street layer and writes the paths.
// Coordinates are [longitude, latitude]; distances are in feet. Map data: (c) OpenStreetMap contributors,
// Open Database License. A path is an estimate along streets the map lists, not checked on the ground.
import { feetBetween, feetToLine } from "./nearby-places.mjs";

export const FEET_PER_MINUTE = 260; // about 3 miles an hour, the pace the page's walking rings use
const key = (c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`;
const NOT_WALKABLE = new Set(["motorway", "motorway_link", "trunk", "trunk_link"]);

// A graph from street lines: a node per point, an edge per step along a line, both ways (walking ignores one-way).
export function buildGraph(features) {
  const nodes = new Map();
  const adj = new Map();
  const link = (a, b, ft) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, ft });
  };
  for (const f of features) {
    if (NOT_WALKABLE.has(f.properties?.kind) || f.geometry.type !== "LineString") continue;
    const c = f.geometry.coordinates;
    for (let i = 1; i < c.length; i++) {
      const a = key(c[i - 1]);
      const b = key(c[i]);
      if (a === b) continue;
      nodes.set(a, c[i - 1]);
      nodes.set(b, c[i]);
      const ft = feetBetween(c[i - 1], c[i]);
      link(a, b, ft);
      link(b, a, ft);
    }
  }
  return { nodes, adj };
}

// The node nearest a point, by straight line (a scan; the graphs here are small).
export function nearestNode(graph, point) {
  let best = null;
  let bestFt = Infinity;
  for (const [k, c] of graph.nodes) {
    if (Math.abs(c[0] - point[0]) > 0.01 || Math.abs(c[1] - point[1]) > 0.01) continue;
    const ft = feetBetween(point, c);
    if (ft < bestFt) { bestFt = ft; best = k; }
  }
  return best === null ? null : { node: best, feet: bestFt };
}

class Heap {
  constructor() { this.a = []; }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

// Cheapest path from one node to another. `weight(fromCoord, toCoord, feet)` returns the cost of a step (default:
// its length), so a caller can make some streets cost more. Returns { feet, coords } or null when not connected.
export function shortestPath(graph, from, to, weight = (a, b, ft) => ft) {
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const heap = new Heap();
  heap.push([0, from]);
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;
    if (u === to) break;
    for (const e of graph.adj.get(u) ?? []) {
      const nd = d + weight(graph.nodes.get(u), graph.nodes.get(e.to), e.ft);
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, u);
        heap.push([nd, e.to]);
      }
    }
  }
  if (!dist.has(to)) return null;
  const coords = [];
  for (let n = to; n !== undefined; n = prev.get(n)) coords.push(graph.nodes.get(n));
  coords.reverse();
  let feet = 0;
  for (let i = 1; i < coords.length; i++) feet += feetBetween(coords[i - 1], coords[i]);
  return { feet, coords };
}

// A step weight that makes walking along a parade route cost `factor` times as much, so paths keep off it.
export function avoidLine(line, widthFeet = 50, factor = 4) {
  const cache = new Map();
  return (a, b, ft) => {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const k = key(mid);
    let near = cache.get(k);
    if (near === undefined) { near = feetToLine(mid, line) <= widthFeet; cache.set(k, near); }
    return near ? ft * factor : ft;
  };
}

export const minutesOf = (feet) => Math.max(1, Math.round(feet / FEET_PER_MINUTE));
