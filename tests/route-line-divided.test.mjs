// A divided road meets each cross street twice, once per carriageway. The line must stay on
// one carriageway instead of looping round through a distant crossover.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLine } from "../lib/route-line.mjs";

// Two carriageways of "Coast Road" running east, joined only by a crossover far to the east.
// "Start Street" and "End Street" cross both, at slightly different places on each.
const N = 0.0002;
const ways = [
  { id: 1, name: "Coast Road", nodes: [10, 11, 12], geometry: [[0, N], [0.01, N], [0.03, N]] }, // north carriageway
  { id: 2, name: "Coast Road", nodes: [20, 21, 22], geometry: [[0.0005, 0], [0.011, 0], [0.03, 0]] }, // south carriageway
  { id: 3, name: "Coast Road", nodes: [12, 22], geometry: [[0.03, N], [0.03, 0]] }, // crossover
  { id: 4, name: "Start Street", nodes: [10, 20], geometry: [[0, N], [0.0005, 0]] },
  { id: 5, name: "End Street", nodes: [11, 21], geometry: [[0.01, N], [0.011, 0]] },
];

test("a leg along a divided road stays on one carriageway", () => {
  const line = buildLine(
    { start: { street: "Coast Road", cross: "Start Street" }, legs: [{ along: "Coast Road", to: "End Street" }] },
    ways,
  );
  assert.ok(line.lengthMiles < 0.8, `expected a direct line, got ${line.lengthMiles} miles`);
  const lats = new Set(line.coordinates.map((c) => c[1]));
  assert.equal(lats.size, 1, "the line changes carriageway");
});

test("the next leg carries on from wherever the divided road was left", () => {
  const withTurn = [...ways, { id: 6, name: "End Street", nodes: [21, 30], geometry: [[0.011, 0], [0.011, -0.005]] },
    { id: 7, name: "Far Street", nodes: [30, 31], geometry: [[0.011, -0.005], [0.02, -0.005]] }];
  const line = buildLine(
    {
      start: { street: "Coast Road", cross: "Start Street" },
      legs: [{ along: "Coast Road", to: "End Street" }, { along: "End Street", to: "Far Street" }],
    },
    withTurn,
  );
  assert.deepEqual(line.coordinates.at(-1), [0.011, -0.005]);
  assert.ok(line.lengthMiles < 1.3);
});

test("streets that meet twice: a leg that starts on one crossing goes on to the other", () => {
  // "Loop Road" leaves "Main Road" and rejoins it further on.
  const loop = [
    { id: 1, name: "Main Road", nodes: [1, 2, 3], geometry: [[0, 0], [0.01, 0], [0.02, 0]] },
    { id: 2, name: "Loop Road", nodes: [1, 4, 3], geometry: [[0, 0], [0.01, 0.005], [0.02, 0]] },
  ];
  const line = buildLine(
    { start: { street: "Main Road", point: [0, 0] }, legs: [{ along: "Loop Road", to: "Main Road" }] },
    loop,
  );
  assert.deepEqual(line.coordinates.at(-1), [0.02, 0]);
  assert.equal(line.coordinates.length, 3);
});
