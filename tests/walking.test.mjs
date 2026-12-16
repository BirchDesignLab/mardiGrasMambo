import assert from "node:assert/strict";
import { test } from "node:test";
import { avoidLine, buildGraph, minutesOf, nearestNode, shortestPath } from "../lib/walking.mjs";

// A square block: a short way round the south side, a long way round the north, plus a motorway across it.
const street = (kind, ...coords) => ({ type: "Feature", properties: { kind }, geometry: { type: "LineString", coordinates: coords } });
const A = [-90.1, 29.9], B = [-90.099, 29.9], C = [-90.099, 29.901], D = [-90.1, 29.901];
const graph = buildGraph([street("residential", A, B), street("residential", B, C), street("residential", C, D), street("residential", D, A), street("motorway", A, C)]);

test("a motorway is not walkable", () => {
  const p = shortestPath(graph, nearestNode(graph, A).node, nearestNode(graph, C).node);
  assert.ok(p.feet > 600, `went ${p.feet} feet; the motorway diagonal would be about 480`);
});

test("the shortest path takes the shorter side", () => {
  const p = shortestPath(graph, nearestNode(graph, A).node, nearestNode(graph, B).node);
  assert.ok(p.feet > 310 && p.feet < 330, String(p.feet));
  assert.equal(p.coords.length, 2);
});

test("a heavier weight on a street sends the path round the other way", () => {
  const south = [A, B];
  const p = shortestPath(graph, nearestNode(graph, A).node, nearestNode(graph, B).node, avoidLine(south, 20, 10));
  assert.ok(p.coords.length > 2, "should go round the block, not along the avoided south side");
});

test("not connected is null, and minutes round at 260 feet a minute", () => {
  const g = buildGraph([street("residential", A, B), street("residential", C, D)]);
  assert.equal(shortestPath(g, nearestNode(g, A).node, nearestNode(g, C).node), null);
  assert.equal(minutesOf(520), 2);
  assert.equal(minutesOf(10), 1);
});
