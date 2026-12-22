import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fromWorld, passesNear, retraced, routeSteps, stretchesAt, streetIndex, toWorld, traced } from "../lib/passes.mjs";

const read = (group) => JSON.parse(readFileSync(new URL(`../data/routes/${group}.geojson`, import.meta.url)));
const liners = read("second-liners");
const row = { id: "second-liners", rolling: true, routeGroup: "second-liners" };
const steps = routeSteps(row, liners, "2027");
// The middle of the part of Howard Avenue the parade drives both ways.
const both = { lat: 30.39602, lon: -88.8829, accuracy: 12 };

test("toWorld and fromWorld undo each other", () => {
  const [lon, lat] = fromWorld(toWorld([-88.8829, 30.39602]));
  assert.ok(Math.abs(lon + 88.8829) < 1e-9 && Math.abs(lat - 30.39602) < 1e-9);
});

test("a route's stretches join end to end and cover the whole line, on every route in the data", () => {
  for (const file of readdirSync(new URL("../data/routes/", import.meta.url)).filter((f) => f.endsWith(".geojson"))) {
    const { points, stretches } = traced(read(file.slice(0, -8)));
    const drawn = stretches.filter((s) => s.length > 1);
    assert.deepEqual(drawn[0][0], points[0], file);
    for (let i = 1; i < drawn.length; i++) assert.ok(Math.hypot(drawn[i][0][0] - drawn[i - 1].at(-1)[0], drawn[i][0][1] - drawn[i - 1].at(-1)[1]) < 0.002, `${file} stretch ${i}`);
  }
});

test("Second Liners: four stretches, Howard Avenue twice, about 750 feet of it both ways", () => {
  assert.equal(steps.steps.length, 4);
  assert.ok(steps.trusted);
  const { line, ...twice } = steps.twice;
  assert.deepEqual(twice, { street: "Howard Avenue", first: 1, last: 4, feet: 750 });
  assert.ok(line.length > 1);
  assert.deepEqual(steps.steps.map((s) => [s.pass, s.passes]), [[1, 2], [1, 1], [1, 1], [2, 2]]);
});

test("nothing definite is said of a prior year, an unreviewed line, an unknown direction or a parade that is off", () => {
  const with_ = (p) => ({ ...liners, properties: { ...liners.properties, ...p } });
  const off = (state) => ({ ...row, now: Date.now(), liveStatus: { state, source: "City", at: new Date().toISOString() } });
  const cases = [
    routeSteps(row, liners, "2028"), routeSteps(row, with_({ review: "unreviewed" }), "2027"), routeSteps(row, with_({ directionKnown: false }), "2027"),
    routeSteps({ ...row, rolling: false }, liners, "2027"), routeSteps(off("cancelled"), liners, "2027"), routeSteps(off("postponed"), liners, "2027"), routeSteps(off("moved"), liners, "2027"),
  ];
  for (const s of cases) {
    assert.equal(s.trusted, false);
    assert.equal(s.twice, null);
    assert.ok(s.steps.every((q) => q.corner === false));
  }
  assert.ok(routeSteps(off("delayed"), liners, "2027").trusted, "a delayed parade still takes its route");
});

test("a corner needs two street names that differ", () => {
  const legs = [{ along: "Main Street", to: "the end of the route", lengthMiles: 0.5 }, { along: "Oak Street", to: "Oak Street", lengthMiles: 0.5 }];
  const f = { properties: { year: 2027, review: "developer-reviewed", legs }, geometry: { coordinates: [[-88.9, 30.4], [-88.89, 30.4], [-88.88, 30.4]] } };
  assert.deepEqual(routeSteps(row, f, "2027").steps.map((s) => s.corner), [false, false]);
});

test("on the shared stretch both passes are found in route order, with their own distances", () => {
  const near = stretchesAt(liners, both);
  assert.deepEqual(near.map((q) => q.n), [1, 4]);
  assert.ok(near[1].miles - near[0].miles > 0.8);
  assert.equal(passesNear(liners, steps, both).kind, "twice");
});

test("one pass, a crossing, a rough reading and a far one are each told apart", () => {
  const kind = (p) => passesNear(liners, steps, p).kind;
  assert.equal(kind({ lat: 30.39655, lon: -88.888, accuracy: 10 }), "one");
  const [lon, lat] = fromWorld(traced(liners).stretches[1].at(-1));
  assert.equal(kind({ lat, lon, accuracy: 10 }), "several", "where two streets meet it does not pick one");
  assert.equal(kind({ ...both, accuracy: 400 }), "none");
  assert.equal(kind({ lat: 30.41, lon: -88.88, accuracy: 10 }), "none");
});

test("parallel streets are not a street driven twice", () => {
  const legs = [{ along: "Main Street", to: "Oak Street", lengthMiles: 0.6 }, { along: "Main Street", to: "Elm Street", lengthMiles: 0.6 }];
  const f = { properties: { legs }, geometry: { coordinates: [[-88.9, 30.4], [-88.89, 30.4], [-88.9, 30.40005]] } };
  assert.equal(retraced(f), null);
});

test("streetIndex: each street once, with its parades, prior years and the stretches on it", () => {
  const other = { ...liners, properties: { ...liners.properties, year: 2026, review: "unreviewed" } };
  const list = streetIndex([row, { ...row, id: "b", routeGroup: "b" }, { ...row, id: "c", routeGroup: null }], { "second-liners": liners, b: other }, "2027");
  assert.deepEqual(list.map((s) => s.name), ["Howard Avenue", "Reynoir Street", "Washington Loop"]);
  const howard = list[0];
  assert.deepEqual([howard.slug, howard.parades, howard.prior, howard.unreviewed], ["howard-avenue", 2, 1, 1]);
  assert.deepEqual(howard.matches[0].hits, [1, 4]);
});
