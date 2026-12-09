import { test } from "node:test";
import assert from "node:assert/strict";
import { streetKey, resolveStreet, numberLine, cornersOf, defFromBlocks, legAddresses } from "../lib/route-from-blocks.mjs";
import { checkTrace } from "../lib/route-checks.mjs";
import { buildLine } from "../lib/route-line.mjs";

// A small grid: Main Street runs east along y=0 from x=0 to x=0.02; Oak Avenue runs north along
// x=0.02 from y=0 to y=0.01. Cross streets meet Main every 0.002 (about 200 m): First at x=0.002 ...
// Houses on Main number 100 per cross street from x=0 (100 block between x=0.000 and x=0.002 ...);
// houses on Oak number 100 per 0.002 north from Main.
const S = 0.002;
function grid() {
  const streets = [];
  let id = 1;
  const way = (name, pts) => {
    const nodes = pts.map(([x, y]) => Math.round(x * 1e6) * 1e4 + Math.round(y * 1e6));
    streets.push({ id: id++, name, nodes, geometry: pts });
  };
  const main = [];
  for (let i = 0; i <= 10; i++) main.push([i * S, 0]);
  way("Main Street", main);
  const oak = [];
  for (let j = 0; j <= 5; j++) oak.push([10 * S, j * S]);
  way("Oak Avenue", oak);
  const names = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth"];
  names.forEach((n, i) => way(`${n} Street`, [[(i + 1) * S, -S], [(i + 1) * S, 0], [(i + 1) * S, S / 2]]));
  ["Elm", "Pine", "Ash", "Fir"].forEach((n, j) => way(`${n} Lane`, [[10 * S, (j + 1) * S], [10 * S + S, (j + 1) * S]]));
  const addresses = [];
  for (let b = 0; b < 10; b++) for (let k = 0; k < 4; k++) addresses.push({ street: "Main Street", number: (b + 1) * 100 + k * 20, at: [b * S + (k + 0.5) * (S / 4), 0.0002] });
  for (let b = 0; b < 5; b++) for (let k = 0; k < 4; k++) addresses.push({ street: "Oak Avenue", number: (b + 1) * 100 + k * 20, at: [10 * S + 0.0002, b * S + (k + 0.5) * (S / 4)] });
  // Another town's Main Street, far away, with the same numbers.
  for (let k = 0; k < 4; k++) addresses.push({ street: "Main Street", number: 300 + k * 20, at: [1 + k * 0.0005, 1] });
  const byStreet = new Map();
  for (const a of addresses) byStreet.set(streetKey(a.street), [...(byStreet.get(streetKey(a.street)) ?? []), a]);
  return { streets, addressesOn: (s) => byStreet.get(streetKey(s)) ?? [] };
}

test("street names compare with abbreviations written out", () => {
  assert.equal(streetKey("N Carrollton Ave."), "north carrollton avenue");
  assert.equal(streetKey("St. Charles Avenue"), "saint charles avenue");
  assert.equal(streetKey("Basin St"), "basin street");
  assert.equal(resolveStreet("N Carrollton Avenue", ["North Carrollton Avenue", "Carrollton Way"]), "North Carrollton Avenue");
  assert.equal(resolveStreet("Nowhere Road", ["Main Street"]), null);
});

test("numberLine: halfway between the blocks, or the nearest address when one side has none", () => {
  const addrs = [{ number: 280, at: [0, 0] }, { number: 300, at: [2, 0] }, { number: 420, at: [5, 0] }];
  assert.deepEqual(numberLine(addrs, 300), [1, 0]);
  assert.deepEqual(numberLine(addrs, 500), [5, 0]);
  assert.equal(numberLine(addrs, 900), null);
});

test("corners are where another named street shares a node", () => {
  const g = grid();
  const c = cornersOf("Oak Avenue", g.streets).map((x) => x.cross).sort();
  assert.deepEqual(c, ["Ash Lane", "Elm Lane", "Fir Lane", "Main Street", "Pine Lane"]);
});

const ROUTE = { route: "Test", legs: [{ street: "Main St", blocks: [[300, 1000]] }, { street: "Oak Ave", blocks: [[100, 300]] }] };

test("a definition from block ranges: start corner where the numbers enter the first block, turns, end corner", () => {
  const g = grid();
  const made = defFromBlocks(ROUTE, g, { town: "Testville", year: 2026, readFrom: ["src"] });
  assert.equal(made.problem, undefined);
  assert.deepEqual(made.def.start, { street: "Main Street", cross: "Second Street" });
  assert.deepEqual(made.def.legs, [{ along: "Main Street", to: "Oak Avenue" }, { along: "Oak Avenue", to: "Ash Lane" }]);
  assert.equal(made.def.review, "unreviewed");
  assert.deepEqual(made.def["read from"], ["src"]);
  // The far town's Main Street is left out of the box.
  assert.ok(made.def.bbox[2] < 0.5);
});

test("legAddresses keeps a leg's blocks near its turns, not another town's street of the same name", () => {
  const g = grid();
  const near = legAddresses({ street: "Main Street", from: 300, to: 400 }, [[5 * S, 0]], g);
  assert.ok(near.length === 8 && near.every((a) => a.at[1] < 0.5));
});

test("problems: an unknown street, one street only, streets that never meet", () => {
  const g = grid();
  assert.match(defFromBlocks({ legs: [{ street: "Nowhere Road", blocks: [[100, 200]] }, { street: "Main Street", blocks: [[100, 200]] }] }, g).problem, /no street named like/);
  assert.match(defFromBlocks({ legs: [{ street: "Main Street", blocks: [[100, 200]] }] }, g).problem, /fewer than two/);
  assert.match(defFromBlocks({ legs: [{ street: "Elm Lane", blocks: [[100, 200]] }, { street: "First Street", blocks: [[100, 200]] }] }, g).problem, /does not meet/);
});

test("checkTrace passes the line the definition traces, and fails one that leaves the named blocks", () => {
  const g = grid();
  const made = defFromBlocks(ROUTE, g, { town: "Testville", year: 2026, readFrom: ["src"] });
  const line = buildLine(made.def, g.streets.filter((w) => ["Main Street", "Oak Avenue", "Second Street", "Ash Lane"].includes(w.name)));
  const good = checkTrace(line, made.legs, made.legTurns, g);
  assert.equal(good.passed, true, good.problems.join("; "));

  // The same check on a line that stops halfway along Main Street.
  const short = { coordinates: line.coordinates.slice(0, 4), lengthMiles: 0.3 };
  const bad = checkTrace(short, made.legs, made.legTurns, g);
  assert.equal(bad.passed, false);
  assert.ok(bad.problems.some((p) => /Main Street: only/.test(p)));
});

test("checkTrace fails a line far longer than the blocks span, and one with a jump", () => {
  const g = grid();
  const made = defFromBlocks(ROUTE, g, { town: "Testville", year: 2026, readFrom: ["src"] });
  const line = buildLine(made.def, g.streets.filter((w) => ["Main Street", "Oak Avenue", "Second Street", "Ash Lane"].includes(w.name)));
  const long = checkTrace({ ...line, lengthMiles: 10 }, made.legs, made.legTurns, g);
  assert.ok(long.problems.some((p) => /miles long/.test(p)));
  const jump = checkTrace({ ...line, coordinates: [[0, 0], [0.01, 0], ...line.coordinates] }, made.legs, made.legTurns, g);
  assert.ok(jump.problems.some((p) => /a gap of/.test(p)));
});
