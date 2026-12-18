import { test } from "node:test";
import assert from "node:assert/strict";
import { series } from "./fixtures/build.mjs";
import { paradeRows, parkingInfo, closureShapes } from "../lib/view-model.mjs";
import { paradeView, esc } from "../lib/views.mjs";
import { closureMarks, closureLayers } from "../lib/map-data.mjs";
import { mapLegend, dropClosureLegend } from "../lib/map-legend.mjs";

const data = {
  sources: { city: { name: "City page", kind: "city", url: "https://example.org/city" } },
  organisers: {},
  events: [series({ id: "a", name: "A", region: "r", place: "Biloxi", slot: { type: "offset", days: -10 }, usualTime: "13:00", tags: ["day"], seasons: {} })],
  notices: [],
};
const notice = (id, over = {}) => ({ id, kind: "closure", region: "r", season: "2027", events: ["a"], time: null, text: `Text ${id}.`, sources: ["city"], checked: "2026-11-23", ...over });
const row = () => paradeRows(data, "2027", "2026-11-23").find((r) => r.id === "a");
const file = { closures: {
  n1: { lines: [[[-88.9, 30.39], [-88.89, 30.39]]], points: [], defHash: "x", review: "unreviewed" },
  n2: { lines: [], points: [[-88.88, 30.4]], review: "developer-reviewed" },
  n9: { lines: [[[-88.9, 30.3], [-88.8, 30.3]]], points: [], review: "unreviewed" },
} };
const info = (notices, closures = file, season = "2027") => parkingInfo({ ...data, notices }, row(), season, closures);

test("a shown closure notice with a shape is drawn, with its source, checked date and review state", () => {
  const r = info([notice("n1")]);
  assert.equal(r.groups[0].items[0].drawn, true);
  assert.equal(r.closures.shapes.length, 1);
  const s = r.closures.shapes[0];
  assert.equal(s.id, "n1");
  assert.deepEqual(s.sourceLinks, [{ name: "City page", url: "https://example.org/city" }]);
  assert.ok(s.checkedText.includes("2026"));
  assert.equal(s.unreviewed, true);
  assert.equal(r.closures.unreviewed, true);
});

test("reviewed shapes are not marked unreviewed; the page note follows the shapes shown", () => {
  const r = info([notice("n2")]);
  assert.equal(r.closures.shapes[0].unreviewed, false);
  assert.equal(r.closures.unreviewed, false);
});

test("a shape whose notice the page does not show is not drawn (year rules unchanged)", () => {
  const r = info([notice("n1", { season: "2028" }), notice("n9", { kind: "bus" })]);
  assert.equal(r.closures, undefined);
  const older = info([notice("n1", { season: "2026" }), notice("n2")]);
  assert.deepEqual(older.closures.shapes.map((s) => s.id), ["n2"]); // the newest season only
});

test("no file, no shape: words only, as before", () => {
  assert.equal(info([notice("n1")], null).closures, undefined);
  assert.equal(info([notice("zz")]).closures, undefined);
  assert.equal(info([notice("zz")]).groups[0].items[0].drawn, undefined);
  assert.deepEqual(closureShapes({ groups: [] }, file), []);
});

const routeInfo = { kind: "line", heading: "Route", lines: [], legs: [], lengthText: null, boxedIn: null, sun: null };
const cfg = { name: "Mambo", tagline: "t", timeZone: "America/Chicago" };
const view = (parking, legend) => paradeView({ row: row(), routeInfo, config: cfg, spot: null, mapLegend: legend, parking, rules: null, hasRings: legend != null });

test("the parking section says a notice is drawn, and that the lines are unchecked, only with a map", () => {
  const parking = info([notice("n1")]);
  const withMap = view(parking, "L");
  assert.ok(withMap.includes("Text n1. <span data-closure-drawn>Drawn on the map in red.</span>"));
  assert.ok(withMap.includes(esc("The red lines were placed from the city's words and the street map. Not yet checked by someone who knows the area.")));
  const without = view(parking, null);
  assert.ok(!without.includes("Drawn on the map in red."));
  assert.ok(!without.includes("red lines"));
  assert.ok(!view(info([notice("n2")]), "L").includes("red lines were placed"));
});

test("map legend gains the red-dashes line only when closures are drawn, and it can be dropped", () => {
  const f = { properties: {}, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
  assert.ok(!mapLegend(f).includes("Red dashes"));
  const l = mapLegend(f, { closures: true });
  assert.ok(l.endsWith("Red dashes: other streets the city posted as closed or narrowed."));
  assert.equal(dropClosureLegend(l), mapLegend(f));
});

test("closureMarks and closureLayers", () => {
  assert.equal(closureMarks([]), null);
  const c = closureMarks(info([notice("n1"), notice("n2")]).closures.shapes);
  assert.deepEqual(c.features.map((f) => [f.geometry.type, f.properties.kind]), [["LineString", "stretch"], ["Point", "corner"]]);
  const light = closureLayers({ source: "s", dark: false });
  const dark = closureLayers({ source: "s", dark: true });
  assert.equal(light[0].paint["line-color"], "#b00020");
  assert.ok(light[0].paint["line-dasharray"]);
  assert.equal(dark[0].paint["line-color"], "#ff6b6b");
  assert.equal(light[1].paint["circle-stroke-color"], "#ffffff");
  assert.notEqual(dark[1].paint["circle-stroke-color"], "#ffffff");
});
