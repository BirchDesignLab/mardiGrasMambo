import { test } from "node:test";
import assert from "node:assert/strict";
import { pointInPolygon, boxedInArea, sideOfRoute, withBoxedIn } from "../lib/boxed-in.mjs";

const square = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];

test("pointInPolygon: inside, outside, concave", () => {
  assert.equal(pointInPolygon([0.5, 0.5], square), true);
  assert.equal(pointInPolygon([1.5, 0.5], square), false);
  assert.equal(pointInPolygon([-0.1, 0.5], square), false);
  const ell = [[0, 0], [0, 2], [1, 2], [1, 1], [2, 1], [2, 0], [0, 0]];
  assert.equal(pointInPolygon([0.5, 1.5], ell), true);
  assert.equal(pointInPolygon([1.5, 1.5], ell), false);
  assert.equal(pointInPolygon([1.5, 0.5], ell), true);
});

// A shoreline along lat 30.0 with a vertex in the middle; the route is a U up from it.
const shore = [[-89.0, 30.0], [-88.95, 30.0], [-88.9, 30.0]];
const route = [[-88.99, 30.003], [-88.99, 30.006], [-88.91, 30.006], [-88.91, 30.003]];

test("boxedInArea: a loop is its own ring", () => {
  const loop = [[-88.8, 30.4], [-88.8, 30.41], [-88.79, 30.41], [-88.8, 30.4]];
  assert.deepEqual(boxedInArea(loop, []), { kind: "loop", ring: loop });
});

test("boxedInArea: both ends near one shoreline close a ring against the water", () => {
  const area = boxedInArea(route, [shore]);
  assert.equal(area.kind, "shore");
  const ring = area.ring;
  assert.deepEqual(ring[0], ring[ring.length - 1]);
  assert.deepEqual(ring.slice(0, 4), route);
  assert.deepEqual(ring[4], [-88.91, 30.0]);
  assert.deepEqual(ring[5], [-88.95, 30.0]);
  assert.deepEqual(ring[6], [-88.99, 30.0]);
  assert.deepEqual(ring[7], route[0]);
  assert.equal(ring.length, 8);
  assert.equal(pointInPolygon([-88.95, 30.003], ring), true);
  assert.equal(pointInPolygon([-88.95, 30.01], ring), false);
  assert.equal(pointInPolygon([-88.95, 29.99], ring), false);
});

test("boxedInArea: the shoreline may run either way", () => {
  const area = boxedInArea(route, [[...shore].reverse()]);
  assert.equal(area.kind, "shore");
  assert.equal(pointInPolygon([-88.95, 30.003], area.ring), true);
  assert.equal(pointInPolygon([-88.95, 30.01], area.ring), false);
});

test("boxedInArea: ends too far from the water, or on different lines, give nothing", () => {
  const far = [[-88.99, 30.02], [-88.99, 30.03], [-88.91, 30.03], [-88.91, 30.02]];
  assert.equal(boxedInArea(far, [shore]), null);
  assert.equal(boxedInArea(route, []), null);
  assert.equal(boxedInArea(route, [shore], { maxMetres: 100 }), null);
  const west = [[-89.0, 30.0], [-88.97, 30.0]];
  const east = [[-88.93, 30.0], [-88.9, 30.0]];
  assert.equal(boxedInArea(route, [west, east]), null);
  assert.equal(boxedInArea([[0, 0]], [shore]), null);
});

test("boxedInArea: around a closed shoreline the shorter way is taken", () => {
  // A shoreline ring (an island) 0.2 degrees across; the route's ends sit close together on it.
  const island = [[0, 0], [0.1, 0], [0.2, 0], [0.2, 0.2], [0, 0.2], [0, 0]];
  const r = [[0.09, 0.002], [0.09, 0.01], [0.11, 0.01], [0.11, 0.002]];
  const area = boxedInArea(r, [island]);
  assert.equal(area.kind, "shore");
  assert.equal(area.ring.length, 8);
  assert.equal(pointInPolygon([0.1, 0.005], area.ring), true);
  assert.equal(pointInPolygon([0.1, 0.1], area.ring), false);
});

test("sideOfRoute: distance and compass word from the nearest point of the line", () => {
  const line = [[-88.9, 30.0], [-88.88, 30.0]];
  const north = sideOfRoute(line, [-88.89, 30.001]);
  assert.equal(north.compass, "north");
  assert.ok(Math.abs(north.metres - 111) < 3, String(north.metres));
  assert.equal(sideOfRoute(line, [-88.89, 29.999]).compass, "south");
  assert.equal(sideOfRoute([[0, 0], [0, 0.01]], [0.001, 0.005]).compass, "east");
  assert.equal(sideOfRoute([[0, 0], [0, 0.01]], [-0.001, 0.005]).compass, "west");
  assert.equal(sideOfRoute(line, [-88.9005, 30.0005]).compass, "northwest");
  assert.equal(sideOfRoute(line, [-88.8795, 29.9995]).compass, "southeast");
  assert.equal(sideOfRoute(line, [-88.8795, 30.0005]).compass, "northeast");
  assert.equal(sideOfRoute(line, [-88.9005, 29.9995]).compass, "southwest");
});

test("withBoxedIn: sets the area unreviewed, removes it, keeps a developer review only when the ring is unchanged", () => {
  const props = { group: "g", review: "unreviewed" };
  const area = { kind: "loop", ring: square };
  const set = withBoxedIn(props, area);
  assert.deepEqual(set.boxedIn, { kind: "loop", ring: square, review: "unreviewed" });
  assert.equal(props.boxedIn, undefined);
  const reviewed = { ...set, boxedIn: { ...set.boxedIn, review: "developer-reviewed" } };
  assert.equal(withBoxedIn(reviewed, area).boxedIn.review, "developer-reviewed");
  const moved = withBoxedIn(reviewed, { kind: "loop", ring: [[0, 0], [0, 2], [2, 2], [0, 0]] });
  assert.equal(moved.boxedIn.review, "unreviewed");
  assert.equal("boxedIn" in withBoxedIn(reviewed, null), false);
  assert.equal(withBoxedIn(reviewed, null).group, "g");
});
