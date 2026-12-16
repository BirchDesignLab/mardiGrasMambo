import { test } from "node:test";
import assert from "node:assert/strict";
import { paradeLayer, paradeRouteLayer, regionLayer, routeLayer, routeProblems, routeStartsOf, townPoint } from "../lib/qgis-layers.mjs";

const series = (over = {}) => ({
  id: "krewe-a", name: "Krewe A parade", region: "la-x", place: "Town", counties: ["Parish"], tags: ["day"], usualTime: "13:00",
  calendar: "carnival", slot: { type: "offset", days: -3 }, route: { status: "text", group: "route-a", note: "" },
  follows: null, retired: null, seasons: {}, ...over,
});
const regions = { "la-x": { id: "la-x", name: "X", slug: "x", counties: ["Parish"], bbox: [30, -92, 31, -91], places: ["Town"] }, nobox: { id: "nobox", name: "No box", counties: [], places: [] } };
const line = (coords, over = {}) => ({
  type: "Feature",
  properties: { group: "route-a", town: "Town", year: 2026, review: "unreviewed", directionKnown: true, lengthMiles: 1.2, legs: [{}, {}], ...over },
  geometry: { type: "LineString", coordinates: coords },
});

test("regionLayer: one closed box per region that has one, as [lon, lat]", () => {
  const { features } = regionLayer(regions);
  assert.equal(features.length, 1);
  assert.deepEqual(features[0].geometry.coordinates[0][0], [-92, 30]);
  assert.deepEqual(features[0].geometry.coordinates[0][2], [-91, 31]);
  assert.deepEqual(features[0].geometry.coordinates[0].at(-1), features[0].geometry.coordinates[0][0]);
  assert.equal(features[0].properties.places, 1);
});

test("paradeLayer: a written run gives its date and evidence, a series with none gives the slot's, an unplaced town is left out", () => {
  const written = series({ seasons: { 2027: { runs: [{ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["s"], checked: "2026-12-14" }] } } });
  const slotted = series({ id: "krewe-b", place: "Town" });
  const lost = series({ id: "krewe-c", place: "Elsewhere" });
  const { features } = paradeLayer([written, slotted, lost], { Town: [-91.5, 30.5] }, 2027);
  assert.equal(features.length, 2);
  assert.deepEqual(features[0].geometry.coordinates, [-91.5, 30.5]);
  assert.equal(features[0].properties.date, "2027-02-06");
  assert.equal(features[0].properties.evidence, "confirmed");
  assert.equal(features[1].properties.date, "2027-02-06");
  assert.equal(features[1].properties.evidence, "expected");
  assert.equal(townPoint(lost, { Town: [1, 2] }), null);
});

test("routeLayer: names the parades that use the group and the region of the line", () => {
  const { features } = routeLayer([line([[-91.5, 30.5], [-91.4, 30.6]])], [series(), series({ id: "x", name: "Other", route: { status: "none", group: null, note: "" } })], () => "la-x", 2027);
  assert.equal(features[0].properties.parades, "Krewe A parade");
  assert.equal(features[0].properties.region, "la-x");
  assert.equal(features[0].properties.legs, 2);
});

test("routeProblems: a good line has none; length, own box, region and long jumps are named", () => {
  const def = { bbox: [30, -92, 31, -91] };
  const ok = line([[-91.5, 30.5], [-91.497, 30.503], [-91.494, 30.506]]);
  assert.deepEqual(routeProblems(ok, def, regions["la-x"]), []);
  assert.match(routeProblems(line([[-91.5, 30.5], [-91.497, 30.503]], { lengthMiles: 12 }), def, regions["la-x"])[0], /12 miles/);
  assert.match(routeProblems(line([[-91.5, 30.5], [-90.5, 30.5]]), def, regions["la-x"]).join(" "), /outside the route's own box/);
  assert.match(routeProblems(line([[-91.5, 30.5], [-91.4, 30.5]]), { bbox: [31, -92, 32, -91] }, regions["la-x"]).join(" "), /outside the route's own box/);
  assert.match(routeProblems(line([[-91.5, 30.5], [-91.4, 30.5]]), def, { id: "other", bbox: [10, 10, 11, 11] }).join(" "), /outside region other/);
  assert.match(routeProblems(line([[-91.5, 30.5], [-91.3, 30.7]]), { bbox: [30, -92, 31, -91] }, null).join(" "), /jumps/);
  assert.match(routeProblems({ ...ok, geometry: { type: "Point", coordinates: [0, 0] } }, def, null)[0], /not a single line/);
});

test("a parade with a traced route sits at the route's start, and the route layer carries its line and date", () => {
  const route = { type: "Feature", properties: { group: "g", lengthMiles: 1.5, review: "unreviewed", directionKnown: true }, geometry: { type: "LineString", coordinates: [[-90.1, 29.9], [-90.09, 29.91]] } };
  const e = { id: "p", name: "P", place: "Town", region: "r", counties: [], tags: [], route: { status: "text", group: "g" }, seasons: { 2027: { runs: [{ date: "2027-02-06", time: "14:00", evidence: "reported" }] } } };
  const placed = paradeLayer([e], { Town: [-91.5, 30.5] }, 2027, routeStartsOf([route]));
  assert.deepEqual(placed.features[0].geometry.coordinates, [-90.1, 29.9]);
  assert.equal(placed.features[0].properties.atRouteStart, true);
  const lines = paradeRouteLayer([e], [route], 2027);
  assert.equal(lines.features.length, 1);
  assert.equal(lines.features[0].properties.date, "2027-02-06");
  assert.equal(lines.features[0].properties.evidence, "reported");
  assert.equal(lines.features[0].geometry.type, "LineString");
  const noRoute = paradeLayer([{ ...e, route: { status: "none", group: null } }], { Town: [-91.5, 30.5] }, 2027, routeStartsOf([route]));
  assert.deepEqual(noRoute.features[0].geometry.coordinates, [-91.5, 30.5]);
});

test("a usual time from past seasons is never passed off as this season's posted time", () => {
  const posted = series({ usualTime: "18:00", seasons: { 2027: { runs: [{ date: "2027-02-06", time: "14:00", evidence: "reported", sources: ["s"], checked: "2026-12-14" }] } } });
  const noTime = series({ id: "krewe-b", usualTime: "18:00", seasons: { 2027: { runs: [{ date: "2027-02-07", time: null, evidence: "reported", sources: ["s"], checked: "2026-12-14" }] } } });
  const expected = series({ id: "krewe-c", usualTime: "19:00" });
  const { features } = paradeLayer([posted, noTime, expected], { Town: [-91.5, 30.5] }, 2027);
  assert.equal(features[0].properties.time, "14:00");
  assert.equal(features[1].properties.time, null, "a dated run with no posted time has no time, not the usual one");
  assert.equal(features[1].properties.usualTime, "18:00");
  assert.equal(features[2].properties.time, null);
  assert.equal(features[2].properties.usualTime, "19:00");
});
