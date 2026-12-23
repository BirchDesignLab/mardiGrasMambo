import { test } from "node:test";
import assert from "node:assert/strict";
import { boxedInStreets } from "../lib/boxed-in-build.mjs";
import { sideOfRoute, insideBoxedIn } from "../lib/boxed-in.mjs";

// A grid of streets: node (i, j) sits at lon -88.8 + i*0.001, lat 30.4 + j*0.001
// (about 96 m east-west and 111 m north-south between neighbours). One way per row and column.
const at = (i, j) => [-88.8 + i * 0.001, 30.4 + j * 0.001];
const id = (i, j) => 1 + i * 100 + j;
function gridRoads(n = 21) {
  const roads = [];
  let wid = 1;
  for (let j = 0; j < n; j++) {
    const idx = [...Array(n).keys()];
    roads.push({ id: wid++, highway: "residential", maxspeed: "", oneway: "", nodes: idx.map((i) => id(i, j)), geometry: idx.map((i) => at(i, j)) });
  }
  for (let i = 0; i < n; i++) {
    const idx = [...Array(n).keys()];
    roads.push({ id: wid++, highway: "residential", maxspeed: "", oneway: "", nodes: idx.map((j) => id(i, j)), geometry: idx.map((j) => at(i, j)) });
  }
  return roads;
}
const OPTS = { marginKm: 0.3, edgeMetres: 100 };
const square = [at(5, 5), at(15, 5), at(15, 15), at(5, 15), at(5, 5)];

test("a loop route boxes in the streets inside it and nothing outside", () => {
  const r = boxedInStreets(gridRoads(), square, OPTS);
  assert.ok(r.streets.length > 0);
  assert.ok(r.metres > 1000);
  for (const line of r.streets) {
    assert.ok(line.length >= 2);
    for (const [lon, lat] of line) {
      assert.ok(lon > at(5, 5)[0] - 1e-9 && lon < at(15, 5)[0] + 1e-9, "inside east-west");
      assert.ok(lat > at(5, 5)[1] - 1e-9 && lat < at(5, 15)[1] + 1e-9, "inside north-south");
    }
  }
});

test("a straight route with open ends boxes in nothing", () => {
  const r = boxedInStreets(gridRoads(), [at(5, 10), at(15, 10)], OPTS);
  assert.deepEqual(r, { streets: [], metres: 0 });
});

test("a near-loop whose ends are about 11 m apart gives the same answer as a closed loop", () => {
  const near = [...square.slice(0, -1), [square[0][0], square[0][1] + 0.0001]];
  const a = boxedInStreets(gridRoads(), near, OPTS);
  const b = boxedInStreets(gridRoads(), square, OPTS);
  assert.ok(a.streets.length > 0);
  assert.equal(a.metres, b.metres);
});

test("a pocket against the water: a U route with the open side on a street that ends", () => {
  // Only the part of the grid south of row 15 exists, so row 15 is the shoreline.
  const roads = gridRoads().map((w) => {
    const keep = w.geometry.map((c, k) => (c[1] <= at(0, 15)[1] + 1e-9 ? k : -1)).filter((k) => k >= 0);
    return { ...w, nodes: keep.map((k) => w.nodes[k]), geometry: keep.map((k) => w.geometry[k]) };
  }).filter((w) => w.nodes.length >= 2);
  const u = [at(5, 15), at(5, 5), at(15, 5), at(15, 15)];
  const r = boxedInStreets(roads, u, OPTS);
  assert.ok(r.streets.length > 0, "the pocket between the legs is boxed in");
});

test("a street the route did not touch is not boxed in, even when it is cut off in the map data", () => {
  const island = { id: 999, highway: "residential", maxspeed: "", oneway: "", nodes: [90001, 90002], geometry: [at(9, 9.3), at(11, 9.3)] };
  const withIsland = boxedInStreets([...gridRoads(), island], square, OPTS);
  const without = boxedInStreets(gridRoads(), square, OPTS);
  assert.equal(withIsland.metres, without.metres);
});

test("a street read twice, whole or in part, counts once", () => {
  const once = boxedInStreets(gridRoads(), square, OPTS);
  const copies = gridRoads().map((r) => ({ ...r, nodes: r.nodes.slice(3, 12), geometry: r.geometry.slice(3, 12) }));
  assert.deepEqual(boxedInStreets([...gridRoads(), ...gridRoads(), ...copies], square, OPTS), once);
});

test("a short dead end off the route is below the minimum length", () => {
  // A 40 m stub off the outside of the route; it joins only at a removed node.
  const stub = { id: 998, highway: "residential", maxspeed: "", oneway: "", nodes: [id(5, 5), 90003], geometry: [at(5, 5), [at(5, 5)[0] - 0.0004, at(5, 5)[1]]] };
  const route = [at(5, 5), at(15, 5)];
  const roads = [stub];
  assert.deepEqual(boxedInStreets(roads, route, OPTS), { streets: [], metres: 0 });
  const longer = { ...stub, nodes: [id(5, 5), 90003], geometry: [at(5, 5), [at(5, 5)[0] - 0.0009, at(5, 5)[1]]] };
  assert.ok(boxedInStreets([longer], route, OPTS).metres >= 60);
  assert.deepEqual(boxedInStreets([stub], route, { ...OPTS, minMetres: 20 }).streets.length, 1);
});

test("roads far from the route are ignored and empty input is safe", () => {
  assert.deepEqual(boxedInStreets([], square, OPTS), { streets: [], metres: 0 });
  assert.throws(() => boxedInStreets(gridRoads(), [at(1, 1)], OPTS));
});

test("sideOfRoute: distance to the line and the compass word from the line to the position", () => {
  const line = [[-88.8, 30.4], [-88.79, 30.4]]; // runs east, about 960 m
  const north = sideOfRoute(line, [-88.795, 30.401]);
  assert.equal(north.compass, "north");
  assert.ok(Math.abs(north.metres - 111) < 3, `got ${north.metres}`);
  assert.equal(sideOfRoute(line, [-88.795, 30.399]).compass, "south");
  assert.equal(sideOfRoute([[-88.8, 30.4], [-88.8, 30.41]], [-88.799, 30.405]).compass, "east");
  assert.equal(sideOfRoute([[-88.8, 30.4], [-88.8, 30.41]], [-88.801, 30.405]).compass, "west");
  assert.equal(sideOfRoute(line, [-88.8 - 0.001, 30.4 + 0.001]).compass, "northwest");
  assert.equal(sideOfRoute(line, [-88.79 + 0.001, 30.4 - 0.001]).compass, "southeast");
  assert.equal(sideOfRoute(line, [-88.79 + 0.001, 30.4 + 0.001]).compass, "northeast");
  assert.equal(sideOfRoute(line, [-88.8 - 0.001, 30.4 - 0.001]).compass, "southwest");
});

test("insideBoxedIn: near a boxed-in street and nearer to it than to the route", () => {
  const route = square;
  const r = boxedInStreets(gridRoads(), route, OPTS);
  // The middle of the loop is on a boxed-in street.
  assert.equal(insideBoxedIn(r.streets, route, at(10, 10)), true);
  // Outside the loop, on an outside street.
  assert.equal(insideBoxedIn(r.streets, route, at(2, 10)), false);
  // On the route itself: the route is nearer than any boxed-in street.
  assert.equal(insideBoxedIn(r.streets, route, at(10, 5)), false);
  // Far from everything.
  assert.equal(insideBoxedIn(r.streets, route, [-87, 30]), false);
  assert.equal(insideBoxedIn([], route, at(10, 10)), false);
  assert.equal(insideBoxedIn(r.streets, route, at(10.5, 10.5), { nearMetres: 10 }), false);
  assert.equal(insideBoxedIn(r.streets, route, at(10.5, 10.5)), true);
});

test("boxed-in modules read no clock and touch no node module", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["../lib/boxed-in.mjs", "../lib/boxed-in-build.mjs"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.equal(/from\s+["']node:/.test(src), false);
    assert.equal(/Date\.now|new Date\(|\bwindow\b|\bdocument\b|\bnavigator\b/.test(src), false);
    assert.equal(src.includes(String.fromCharCode(0x2014)), false);
  }
});

test("carryBoxedIn keeps boxedIn (with its review) across a re-trace of an unchanged route", async () => {
  const { carryBoxedIn } = await import("../lib/boxed-in-build.mjs");
  const boxedIn = { streets: [[[1, 2], [3, 4]]], metres: 5, review: "developer-reviewed" };
  const before = { group: "g", defHash: "a", boxedIn };
  assert.deepEqual(carryBoxedIn(before, { group: "g", defHash: "a" }), { group: "g", defHash: "a", boxedIn });
  assert.deepEqual(carryBoxedIn(before, { group: "g", defHash: "b" }), { group: "g", defHash: "b" });
  assert.deepEqual(carryBoxedIn(undefined, { group: "g", defHash: "a" }), { group: "g", defHash: "a" });
  assert.deepEqual(carryBoxedIn({ defHash: "a" }, { defHash: "a" }), { defHash: "a" });
});
