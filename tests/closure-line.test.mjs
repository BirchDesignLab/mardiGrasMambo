import { test } from "node:test";
import assert from "node:assert/strict";
import { traceClosure } from "../lib/closure-line.mjs";

const at = (x, y) => [-88.8 + x * 0.01, 30.4 + y * 0.01];
function way(id, name, pts) {
  return { id, name, nodes: pts.map(([x, y]) => `n${x}_${y}`), geometry: pts.map(([x, y]) => at(x, y)) };
}
// East-west "Beach" along y=0 from x=0..6; north-south streets cross it at x=1, 3 and 5.
const ways = [
  way(1, "Beach", [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]]),
  way(2, "Porter", [[1, -1], [1, 0], [1, 1]]),
  way(3, "Caillavet", [[3, -1], [3, 0], [3, 1]]),
  way(4, "Lee", [[5, -1], [5, 0], [5, 1]]),
];

test("a stretch is the path along the street between two crossings", () => {
  const t = traceClosure([{ along: "Beach", from: "Porter", to: "Caillavet" }], ways);
  assert.equal(t.lines.length, 1);
  assert.deepEqual(t.lines[0], [at(1, 0), at(2, 0), at(3, 0)].map((c) => c.map((n) => Math.round(n * 1e5) / 1e5)));
  assert.deepEqual(t.points, []);
});

test("a corner is the crossing point of two streets", () => {
  const t = traceClosure([{ on: "Lee", at: "Beach" }], ways);
  assert.deepEqual(t.lines, []);
  assert.deepEqual(t.points, [at(5, 0).map((n) => Math.round(n * 1e5) / 1e5)]);
});

test("positions are rounded to 5 decimals", () => {
  const w = [
    { id: 1, name: "A", nodes: [1, 2], geometry: [[-88.123456789, 30.123456789], [-88.2, 30.2]] },
    { id: 2, name: "B", nodes: [1, 9], geometry: [[-88.123456789, 30.123456789], [-88.1, 30.1]] },
  ];
  assert.deepEqual(traceClosure([{ on: "A", at: "B" }], w).points, [[-88.12346, 30.12346]]);
});

test("a missing street or crossing throws an error naming the item", () => {
  assert.throws(() => traceClosure([{ along: "Beach", from: "Nowhere", to: "Lee" }], ways), /Nowhere/);
  assert.throws(() => traceClosure([{ on: "Porter", at: "Lee" }], ways), /Porter.*Lee|never meet/);
  assert.throws(() => traceClosure([{ along: "Beach", from: "Porter", to: "Porter" }], ways), /Beach/);
});

test("readEarlierClosures: missing file is empty, corrupt file throws", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const { readEarlierClosures } = await import("../lib/closure-line.mjs");
  const dir = mkdtempSync(join(tmpdir(), "closures-"));
  assert.deepEqual(readEarlierClosures(pathToFileURL(join(dir, "none.json"))), {});
  const good = join(dir, "good.json");
  writeFileSync(good, JSON.stringify({ closures: { a: { review: "developer-reviewed" } } }));
  assert.equal(readEarlierClosures(pathToFileURL(good)).a.review, "developer-reviewed");
  const bad = join(dir, "bad.json");
  writeFileSync(bad, "<<<<<<< HEAD\n{");
  assert.throws(() => readEarlierClosures(pathToFileURL(bad)), SyntaxError);
});
