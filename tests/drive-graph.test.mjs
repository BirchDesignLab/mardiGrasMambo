// Road graph and drive times, on small made-up roads. No file, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPEEDS_MPH, speedMph, buildGraph, nearestNode, mainComponent, shortest, driveTable } from "../lib/drive-graph.mjs";

const MPH = 0.44704;
// A way along a line of longitude: points every 0.01 degree of latitude (about 1112 m).
function road(id, highway, nodeIds, extra = {}) {
  const geometry = nodeIds.map((n) => [-89 + (extra.lon ?? 0), 30 + n * 0.01]);
  return { id, highway, maxspeed: "", oneway: "", nodes: nodeIds, geometry, ...extra };
}

test("SPEEDS_MPH and speedMph: table, links, maxspeed", () => {
  assert.deepEqual(
    { ...SPEEDS_MPH },
    { motorway: 65, trunk: 55, primary: 45, secondary: 40, tertiary: 35, unclassified: 30, residential: 25, living_street: 15 },
  );
  assert.equal(speedMph({ highway: "primary_link", maxspeed: "" }), 35);
  assert.equal(speedMph({ highway: "motorway_link", maxspeed: "" }), 55);
  assert.equal(speedMph({ highway: "residential", maxspeed: "45 mph" }), 45);
  assert.equal(speedMph({ highway: "residential", maxspeed: "70 km/h" }), 25);
  assert.equal(speedMph({ highway: "residential", maxspeed: "signals" }), 25);
  assert.equal(speedMph({ highway: "residential", maxspeed: "0 mph" }), 25);
});

test("buildGraph: ways join where they share a node id; edges carry metres and seconds", () => {
  const g = buildGraph([road(1, "residential", [1, 2]), road(2, "residential", [2, 3], { lon: 0 })]);
  assert.equal(g.coords.size, 3);
  const out = g.adj.get(2);
  assert.deepEqual(out.map((e) => e.to).sort(), [1, 3]);
  const e = out.find((x) => x.to === 3);
  assert.ok(Math.abs(e.metres - 1112) < 5, `metres ${e.metres}`);
  assert.ok(Math.abs(e.seconds - e.metres / (25 * MPH)) < 1e-6);
});

test("buildGraph: oneway yes goes forward only; -1 goes backward only", () => {
  const g = buildGraph([road(1, "residential", [1, 2], { oneway: "yes" }), road(2, "residential", [3, 4], { oneway: "-1" })]);
  assert.deepEqual(g.adj.get(1).map((e) => e.to), [2]);
  assert.deepEqual(g.adj.get(2) ?? [], []);
  assert.deepEqual(g.adj.get(4).map((e) => e.to), [3]);
  assert.deepEqual(g.adj.get(3) ?? [], []);
});

test("nearestNode finds the closest graph node", () => {
  const g = buildGraph([road(1, "residential", [1, 2, 3])]);
  assert.equal(nearestNode(g, [-89.0001, 30.0201]), 2);
  assert.equal(nearestNode(buildGraph([]), [-89, 30]), null);
});

test("driveTable snaps a town to the roads it can be driven to and from, when they are close", () => {
  // A long road 1-2-3-4-5, and a one-way stretch 8-9 off node 5 right at town B's place node:
  // B can drive out by it but never back in.
  const g = buildGraph([road(1, "primary", [1, 2, 3, 4, 5]), { id: 2, highway: "residential", maxspeed: "", oneway: "yes", nodes: [8, 9, 5], geometry: [[-88.999, 30.06], [-88.9995, 30.055], [-89, 30.05]] }]);
  assert.deepEqual([...mainComponent(g)].sort(), [1, 2, 3, 4, 5]);
  assert.equal(nearestNode(g, [-88.999, 30.06]), 8);
  assert.equal(nearestNode(g, [-88.999, 30.06], mainComponent(g)), 5);
  const t = driveTable(g, { A: [-89, 30.01], B: [-88.999, 30.06] });
  assert.ok(t["A|B"].miles > 0);
});

test("shortest: Dijkstra on seconds, returns metres and seconds; null when unreachable", () => {
  // 1 to 3 directly on a slow road (2 km) or round by a fast motorway (longer).
  const slow = { id: 1, highway: "residential", maxspeed: "", oneway: "", nodes: [1, 3], geometry: [[-89, 30.01], [-89, 30.03]] };
  const fast = {
    id: 2, highway: "motorway", maxspeed: "", oneway: "", nodes: [1, 9, 3],
    geometry: [[-89, 30.01], [-88.98, 30.02], [-89, 30.03]],
  };
  const g = buildGraph([slow, fast]);
  const r = shortest(g, 1, 3);
  assert.ok(r.seconds < 2224 / (25 * MPH));
  assert.ok(r.metres > 2200, `took the motorway: ${r.metres}`);
  assert.deepEqual(shortest(g, 1, 1), { metres: 0, seconds: 0 });
  const g2 = buildGraph([road(1, "residential", [1, 2]), road(2, "residential", [5, 6])]);
  assert.equal(shortest(g2, 1, 6), null);
  assert.equal(shortest(g2, 1, 999), null);
});

test("shortest respects one-way streets", () => {
  const g = buildGraph([road(1, "residential", [1, 2], { oneway: "yes" })]);
  assert.ok(shortest(g, 1, 2));
  assert.equal(shortest(g, 2, 1), null);
});

test("driveTable: sorted pair keys, slower direction kept, minutes up to next 5, miles to one decimal", () => {
  // Town A at node 1, B at node 2, C at node 4. A to B is one way (the way back is round a loop).
  const roads = [
    road(1, "primary", [1, 2], { oneway: "yes" }),
    road(2, "primary", [2, 3, 1], { lon: 0.02 }),
    road(3, "primary", [2, 4]),
  ];
  roads[1].geometry = [[-89, 30.02], [-88.97, 30.015], [-89, 30.01]];
  const g = buildGraph(roads);
  const towns = { Bravo: [-89, 30.02], Alpha: [-89, 30.01], Charlie: [-89, 30.04] };
  const t = driveTable(g, towns);
  assert.deepEqual(Object.keys(t).sort(), ["Alpha|Bravo", "Alpha|Charlie", "Bravo|Charlie"]);
  const ab = t["Alpha|Bravo"];
  assert.equal(ab.minutes % 5, 0);
  assert.ok(ab.minutes >= 5);
  assert.equal(ab.miles, Math.round(ab.miles * 10) / 10);
  // The way back (B to A) is longer than A to B (about 0.69 miles), so the slower one is kept.
  assert.ok(ab.miles > 0.8, `miles ${ab.miles}`);
  const bc = t["Bravo|Charlie"];
  assert.ok(Math.abs(bc.miles - 1.4) < 0.1, `miles ${bc.miles}`);
});

test("driveTable: minutes round up, 5 stays 5, and a pair with no route throws naming it", () => {
  // 1112 m at 65 mph is about 38 s, so it rounds up to 5 minutes.
  const g = buildGraph([road(1, "motorway", [1, 2]), road(2, "residential", [8, 9])]);
  const t = driveTable(g, { One: [-89, 30.01], Two: [-89, 30.02] });
  assert.equal(t["One|Two"].minutes, 5);
  assert.throws(() => driveTable(g, { One: [-89, 30.01], Far: [-89, 30.09] }), /Far/);
});
