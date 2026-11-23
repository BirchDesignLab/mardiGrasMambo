import { test } from "node:test";
import assert from "node:assert/strict";
import {
  crossings,
  nearestOnStreet,
  pathAlong,
  lengthMiles,
  buildLine,
} from "../lib/route-line.mjs";

const LON0 = -88.8;
const LAT0 = 30.4;
const STEP = 0.01;
const at = (x, y) => [LON0 + x * STEP, LAT0 + y * STEP];

// A way on an integer grid; node ids are shared wherever two ways use the same grid spot.
function way(id, name, pts, extra = {}) {
  return {
    id,
    name,
    nodes: pts.map(([x, y]) => `n${x}_${y}`),
    geometry: pts.map(([x, y]) => at(x, y)),
    ...extra,
  };
}

const line = (x0, y0, x1, y1) => {
  const pts = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) {
    pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  }
  return pts;
};

// Independent flat-earth estimate of a grid run, in miles.
function handMiles(units) {
  return {
    lat: units * STEP * 69.0,
    lon: units * STEP * 69.17 * Math.cos((LAT0 * Math.PI) / 180),
  };
}

function uShape() {
  return [
    way(1, "Alpha Street", line(0, 0, 0, 2)),
    way(2, "Beach Road", line(0, 0, 2, 0)),
    way(3, "Bravo Street", line(2, 0, 2, 2)),
    way(4, "Cross Avenue", line(0, 2, 2, 2)),
  ];
}

const uDef = {
  start: { street: "Alpha Street", cross: "Beach Road" },
  legs: [
    { along: "Beach Road", to: "Bravo Street" },
    { along: "Bravo Street", to: "Cross Avenue" },
    { along: "Cross Avenue", to: "Alpha Street" },
  ],
};

test("three-leg U gives corners in order and a length near the hand sum", () => {
  const out = buildLine(uDef, uShape());
  assert.deepEqual(out.coordinates[0], at(0, 0));
  assert.deepEqual(out.legs.map((l) => l.along), ["Beach Road", "Bravo Street", "Cross Avenue"]);
  assert.deepEqual(out.legs.map((l) => l.to), ["Bravo Street", "Cross Avenue", "Alpha Street"]);
  const corners = [at(2, 0), at(2, 2), at(0, 2)];
  const idx = corners.map((c) => out.coordinates.findIndex((p) => p[0] === c[0] && p[1] === c[1]));
  assert.ok(idx.every((i) => i >= 0));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
  assert.deepEqual(out.coordinates.at(-1), at(0, 2));
  const a = handMiles(2);
  const expected = a.lon + a.lat + a.lon;
  assert.ok(Math.abs(out.lengthMiles - expected) / expected < 0.01);
  const legSum = out.legs.reduce((s, l) => s + l.lengthMiles, 0);
  assert.ok(Math.abs(legSum - out.lengthMiles) < 1e-9);
});

test("an L shape works too", () => {
  const out = buildLine(
    {
      start: { street: "Alpha Street", cross: "Beach Road" },
      legs: [
        { along: "Beach Road", to: "Bravo Street" },
        { along: "Bravo Street", to: "Cross Avenue" },
      ],
    },
    uShape(),
  );
  const a = handMiles(2);
  const expected = a.lon + a.lat;
  assert.ok(Math.abs(out.lengthMiles - expected) / expected < 0.01);
  assert.equal(out.legs.length, 2);
});

test("a street split into three ways is walked end to end", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 3, 0)),
    way(2, "Main Street", line(3, 0, 6, 0)),
    way(3, "Main Street", line(6, 0, 10, 0)),
    way(4, "Side Street", line(0, -1, 0, 1)),
    way(5, "End Street", line(10, -1, 10, 1)),
  ];
  const out = buildLine(
    {
      start: { street: "Side Street", cross: "Main Street" },
      legs: [{ along: "Main Street", to: "End Street" }],
    },
    ways,
  );
  assert.equal(out.coordinates.length, 11);
  assert.deepEqual(out.coordinates[0], at(0, 0));
  assert.deepEqual(out.coordinates[10], at(10, 0));
});

test("ways listed out of order and reversed still join", () => {
  const ways = [
    way(1, "Main Street", line(6, 0, 3, 0)),
    way(2, "Main Street", line(0, 0, 3, 0)),
  ];
  const path = pathAlong(ways, "Main Street", "n0_0", "n6_0");
  assert.equal(path.length, 7);
  assert.deepEqual(path[0], at(0, 0));
  assert.deepEqual(path[6], at(6, 0));
});

test("a one-way flag makes no difference", () => {
  const plain = uShape();
  const flagged = uShape().map((w) => ({ ...w, oneway: true, tags: { oneway: "yes" } }));
  assert.deepEqual(buildLine(uDef, flagged), buildLine(uDef, plain));
});

test("name match ignores case and surrounding spaces", () => {
  const found = crossings(uShape(), "  alpha STREET ", "beach road");
  assert.equal(found.length, 1);
  assert.equal(found[0].node, "n0_0");
  assert.deepEqual(found[0].coord, at(0, 0));
});

test("two streets that cross twice: the nearer crossing is used", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 10, 0)),
    way(2, "Curvy Road", [[2, 0], [2, 1], [8, 1], [8, 0]]),
    way(3, "East Street", line(9, -1, 9, 1)),
    way(4, "West Street", line(1, -1, 1, 1)),
  ];
  assert.equal(crossings(ways, "Main Street", "Curvy Road").length, 2);

  const fromEast = buildLine(
    {
      start: { street: "East Street", cross: "Main Street" },
      legs: [{ along: "Main Street", to: "Curvy Road" }],
    },
    ways,
  );
  assert.deepEqual(fromEast.coordinates.at(-1), at(8, 0));

  const fromWest = buildLine(
    {
      start: { street: "West Street", cross: "Main Street" },
      legs: [{ along: "Main Street", to: "Curvy Road" }],
    },
    ways,
  );
  assert.deepEqual(fromWest.coordinates.at(-1), at(2, 0));
});

test("a start corner with two crossings uses the one nearest the first leg end", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 10, 0)),
    way(2, "Curvy Road", [[2, 0], [2, 1], [8, 1], [8, 0]]),
    way(3, "End Street", line(9, -1, 9, 1)),
  ];
  const out = buildLine(
    {
      start: { street: "Main Street", cross: "Curvy Road" },
      legs: [{ along: "Main Street", to: "End Street" }],
    },
    ways,
  );
  assert.deepEqual(out.coordinates[0], at(8, 0));
  assert.deepEqual(out.coordinates.at(-1), at(9, 0));
});

test("a leg ending at a point stops at the nearest node on that street", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 10, 0)),
    way(2, "Side Street", line(0, -1, 0, 1)),
  ];
  const near = nearestOnStreet(ways, "Main Street", at(5.2, 0.4));
  assert.equal(near.node, "n5_0");
  assert.deepEqual(near.coord, at(5, 0));

  const out = buildLine(
    {
      start: { street: "Side Street", cross: "Main Street" },
      legs: [{ along: "Main Street", point: at(5.2, 0.4) }],
    },
    ways,
  );
  assert.deepEqual(out.coordinates.at(-1), at(5, 0));
  assert.equal(out.coordinates.length, 6);
});

test("a start given as a point snaps to the nearest spot on its street", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 10, 0)),
    way(2, "End Street", line(10, -1, 10, 1)),
  ];
  const out = buildLine(
    {
      start: { street: "Main Street", point: at(2.9, 0.2) },
      legs: [{ along: "Main Street", to: "End Street" }],
    },
    ways,
  );
  assert.deepEqual(out.coordinates[0], at(3, 0));
});

test("pathAlong takes the shorter way round", () => {
  const ring = way(1, "Ring Road", [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1], [0, 0]]);
  const path = pathAlong([ring], "Ring Road", "n0_0", "n2_0");
  assert.equal(path.length, 3);
});

test("missing street throws with the street named", () => {
  assert.throws(
    () =>
      buildLine(
        { start: { street: "Alpha Street", cross: "Beach Road" }, legs: [{ along: "Nowhere Lane", to: "Bravo Street" }] },
        uShape(),
      ),
    (e) => e instanceof Error && /leg 1/.test(e.message) && /Nowhere Lane/.test(e.message),
  );
  assert.throws(
    () =>
      buildLine(
        { start: { street: "Alpha Street", cross: "Beach Road" }, legs: [{ along: "Beach Road", to: "Ghost Street" }] },
        uShape(),
      ),
    (e) => e instanceof Error && /leg 1/.test(e.message) && /Ghost Street/.test(e.message),
  );
  assert.throws(
    () => buildLine({ start: { street: "Ghost Street", cross: "Beach Road" }, legs: [] }, uShape()),
    /Ghost Street/,
  );
});

test("streets that never meet throw with both streets named", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 5, 0)),
    way(2, "Far Street", line(0, 5, 5, 5)),
    way(3, "Side Street", line(0, -1, 0, 1)),
  ];
  assert.throws(
    () =>
      buildLine(
        { start: { street: "Side Street", cross: "Main Street" }, legs: [{ along: "Main Street", to: "Far Street" }] },
        ways,
      ),
    (e) =>
      e instanceof Error &&
      /Main Street/.test(e.message) &&
      /Far Street/.test(e.message) &&
      /leg 1/.test(e.message),
  );
});

test("a street in two unconnected pieces throws with the street named", () => {
  const ways = [
    way(1, "Main Street", line(0, 0, 3, 0)),
    way(2, "Main Street", line(6, 0, 10, 0)),
    way(3, "Side Street", line(1, -1, 1, 1)),
    way(4, "End Street", line(8, -1, 8, 1)),
  ];
  assert.throws(
    () =>
      buildLine(
        { start: { street: "Side Street", cross: "Main Street" }, legs: [{ along: "Main Street", to: "End Street" }] },
        ways,
      ),
    (e) => e instanceof Error && /Main Street/.test(e.message) && /leg 1/.test(e.message),
  );
  assert.throws(() => pathAlong(ways, "Main Street", "n0_0", "n10_0"), /Main Street/);
});

test("a closed loop yields equal first and last coordinates", () => {
  const ways = [
    way(1, "South Street", line(0, 0, 2, 0)),
    way(2, "East Street", line(2, 0, 2, 2)),
    way(3, "North Street", line(0, 2, 2, 2)),
    way(4, "West Street", line(0, 0, 0, 2)),
  ];
  const out = buildLine(
    {
      start: { street: "South Street", cross: "West Street" },
      legs: [
        { along: "South Street", to: "East Street" },
        { along: "East Street", to: "North Street" },
        { along: "North Street", to: "West Street" },
        { along: "West Street", to: "South Street" },
      ],
    },
    ways,
  );
  assert.deepEqual(out.coordinates[0], out.coordinates.at(-1));
  assert.equal(out.coordinates.length, 9);
});

test("lengthMiles: one degree of latitude is about 69 miles, short input is zero", () => {
  const miles = lengthMiles([[-88, 30], [-88, 31]]);
  assert.ok(Math.abs(miles - 69.09) < 0.2);
  assert.equal(lengthMiles([]), 0);
  assert.equal(lengthMiles([[-88, 30]]), 0);
});
