// A road graph and drive times between towns, worked out when the data is built, never in the
// browser. Roads come from lib/osm-pbf.mjs (extractRoads). No traffic: each road is driven at a
// typical speed for its kind, so every figure is an estimate and is labeled as one where shown.

export const SPEEDS_MPH = {
  motorway: 65,
  trunk: 55,
  primary: 45,
  secondary: 40,
  tertiary: 35,
  unclassified: 30,
  residential: 25,
  living_street: 15,
};

const MPH_TO_MPS = 0.44704;
const METRES_PER_MILE = 1609.344;

// Speed in mph for a road: an explicit "NN mph" maxspeed wins, any other form is ignored; a
// "_link" takes its parent's speed less 10.
export function speedMph({ highway, maxspeed }) {
  const m = typeof maxspeed === "string" && /^\s*(\d+)\s*mph\s*$/i.exec(maxspeed);
  if (m && Number(m[1]) > 0) return Number(m[1]);
  if (highway.endsWith("_link")) return (SPEEDS_MPH[highway.slice(0, -5)] ?? 25) - 10;
  return SPEEDS_MPH[highway] ?? 25;
}

// The town a parade city names: a city written "A and B" uses A.
export function townOf(city) {
  return String(city).split(" and ")[0].trim();
}

function metresBetween([lon1, lat1], [lon2, lat2]) {
  const k = Math.PI / 180;
  const x = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k);
  const y = (lat2 - lat1) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
}

// { coords: Map(nodeId -> [lon, lat]), adj: Map(nodeId -> [{ to, metres, seconds }]) }
export function buildGraph(roads) {
  const coords = new Map();
  const adj = new Map();
  const link = (from, to, metres, seconds) => {
    const list = adj.get(from);
    if (list) list.push({ to, metres, seconds });
    else adj.set(from, [{ to, metres, seconds }]);
  };
  for (const road of roads) {
    const mps = speedMph(road) * MPH_TO_MPS;
    for (let i = 0; i < road.nodes.length; i++) coords.set(road.nodes[i], road.geometry[i]);
    for (let i = 0; i + 1 < road.nodes.length; i++) {
      const a = road.nodes[i];
      const b = road.nodes[i + 1];
      const metres = metresBetween(road.geometry[i], road.geometry[i + 1]);
      const seconds = metres / mps;
      if (road.oneway !== "-1") link(a, b, metres, seconds);
      if (road.oneway !== "yes") link(b, a, metres, seconds);
    }
  }
  return { coords, adj };
}

// The nodes that can be driven to and from the busiest junction of the largest piece of road
// network. A town's place node can sit nearer a stretch of road that joins the rest only one way,
// or only by a road kind not driven here (Fort Morgan's sits behind a one-way); towns snap to
// these nodes instead, when one is close.
export function mainComponent(graph) {
  const back = new Map();
  for (const [from, list] of graph.adj) for (const { to } of list) (back.get(to) ?? back.set(to, []).get(to)).push(from);
  let hub = null;
  let most = -1;
  for (const [id, list] of graph.adj) {
    const degree = list.length + (back.get(id)?.length ?? 0);
    if (degree > most) { most = degree; hub = id; }
  }
  if (hub === null) return new Set();
  const reach = (next) => {
    const seen = new Set([hub]);
    const stack = [hub];
    while (stack.length) for (const n of next(stack.pop())) if (!seen.has(n)) { seen.add(n); stack.push(n); }
    return seen;
  };
  const out = reach((id) => (graph.adj.get(id) ?? []).map((e) => e.to));
  const into = reach((id) => back.get(id) ?? []);
  return new Set([...out].filter((id) => into.has(id)));
}

const SNAP_METRES = 2000;

// The id of the graph node closest to [lon, lat], or null for an empty graph. `within`, a set of
// node ids, limits the search to those nodes.
export function nearestNode(graph, point, within = null) {
  let best = null;
  let bestD = Infinity;
  for (const [id, c] of graph.coords) {
    if (within && !within.has(id)) continue;
    const d = metresBetween(point, c);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

// A minimal binary heap of [key, value].
class Heap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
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
}

// Dijkstra on seconds from one node; stops at `to` when given. Returns Map(node -> { metres, seconds }).
function search(graph, from, to = null) {
  const best = new Map();
  if (!graph.coords.has(from)) return best;
  const heap = new Heap();
  const done = new Set();
  best.set(from, { metres: 0, seconds: 0 });
  heap.push([0, from]);
  while (heap.size) {
    const [, node] = heap.pop();
    if (done.has(node)) continue;
    done.add(node);
    if (node === to) break;
    const here = best.get(node);
    for (const e of graph.adj.get(node) ?? []) {
      const seconds = here.seconds + e.seconds;
      const known = best.get(e.to);
      if (!known || seconds < known.seconds) {
        best.set(e.to, { metres: here.metres + e.metres, seconds });
        heap.push([seconds, e.to]);
      }
    }
  }
  return best;
}

// The quickest route from one node to another: { metres, seconds }, or null when none exists.
export function shortest(graph, from, to) {
  if (!graph.coords.has(to)) return null;
  return search(graph, from, to).get(to) ?? null;
}

// Every unordered pair of towns ({ name: [lon, lat] }), keyed "A|B" with the names sorted. Both
// directions are driven and the slower kept. Minutes are rounded up to the next 5, miles to one
// decimal. Throws, naming the towns, when two have no road between them.
export function driveTable(graph, towns) {
  const names = Object.keys(towns).sort();
  const main = mainComponent(graph);
  const snap = (point) => {
    const near = nearestNode(graph, point, main);
    return near !== null && metresBetween(point, graph.coords.get(near)) <= SNAP_METRES ? near : nearestNode(graph, point);
  };
  const node = Object.fromEntries(names.map((n) => [n, snap(towns[n])]));
  const runs = Object.fromEntries(names.map((n) => [n, search(graph, node[n])]));
  const pairs = {};
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = names[i];
      const b = names[j];
      const there = runs[a].get(node[b]);
      const back = runs[b].get(node[a]);
      if (!there || !back) throw new Error(`no road route between ${a} and ${b}`);
      const slow = there.seconds >= back.seconds ? there : back;
      pairs[`${a}|${b}`] = {
        miles: Math.round((slow.metres / METRES_PER_MILE) * 10) / 10,
        minutes: Math.max(5, Math.ceil(slow.seconds / 60 / 5) * 5),
      };
    }
  }
  return pairs;
}
