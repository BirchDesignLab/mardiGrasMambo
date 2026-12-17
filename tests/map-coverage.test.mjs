import test from "node:test";
import assert from "node:assert/strict";
import { bandBoxes, regionOfGroups, routesForRegion, routesOffMap } from "../lib/map-coverage.mjs";
import { routeBox, MAP_PAD_KM } from "../lib/map-data.mjs";

const line = [[-88.6, 30.4], [-88.5, 30.41]];
const feature = (coords) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } });
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const [[bw, bs], [be, bn]] = routeBox(line, MAP_PAD_KM);
const covering = [bw - 0.01, bs - 0.01, be + 0.01, bn + 0.01];

test("a route box inside one band box is on the map", () => {
  const off = routesOffMap({ routeFeatures: { a: feature(line) }, regionOfGroup: { a: "r" }, bandsByRegion: { r: [covering] } });
  assert.deepEqual(off, []);
});

test("a route box poking out of the band is reported with its point count", () => {
  // Band stops at the box's middle longitude: the eastern 4 of 9 columns are out, 36 of 81 points.
  const mid = (bw + be) / 2;
  const half = [bw - 0.01, bs - 0.01, mid + 1e-4, bn + 0.01];
  const off = routesOffMap({ routeFeatures: { a: feature(line) }, regionOfGroup: { a: "r" }, bandsByRegion: { r: [half] } });
  assert.deepEqual(off, [{ group: "a", region: "r", outside: 36 }]);
});

test("a box covered only by the union of two band boxes is on the map", () => {
  const mid = (bw + be) / 2;
  const left = [bw - 0.01, bs - 0.01, mid, bn + 0.01];
  const right = [mid, bs - 0.01, be + 0.01, bn + 0.01];
  const off = routesOffMap({ routeFeatures: { a: feature(line) }, regionOfGroup: { a: "r" }, bandsByRegion: { r: [left, right] } });
  assert.deepEqual(off, []);
});

test("a region with no band is skipped", () => {
  const off = routesOffMap({ routeFeatures: { a: feature(line) }, regionOfGroup: { a: "r" }, bandsByRegion: {} });
  assert.deepEqual(off, []);
});

test("a band that misses the route box entirely reports all 81 points", () => {
  const far = [10, 10, 11, 11];
  const off = routesOffMap({ routeFeatures: { a: feature(line) }, regionOfGroup: { a: "r" }, bandsByRegion: { r: [far] } });
  assert.deepEqual(off, [{ group: "a", region: "r", outside: 81 }]);
});

test("bandBoxes reads a Polygon", () => {
  const g = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring([-89, 30, -88, 31])] } };
  assert.deepEqual(bandBoxes(g), [[-89, 30, -88, 31]]);
});

test("bandBoxes reads a MultiPolygon in a FeatureCollection", () => {
  const multi = { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[ring([-89, 30, -88, 31])], [ring([-87, 29, -86, 30])]] } };
  const fc = { type: "FeatureCollection", features: [multi] };
  assert.deepEqual(bandBoxes(fc), [[-89, 30, -88, 31], [-87, 29, -86, 30]]);
});

test("regionOfGroups maps each route group to its region; a group repeated in one region is fine", () => {
  const parades = [
    { region: "a", route: { group: "g1" } },
    { region: "a", route: { group: "g1" } },
    { region: "b", route: { group: "g2" } },
    { region: "b" },
  ];
  assert.deepEqual(regionOfGroups(parades), { g1: "a", g2: "b" });
});

test("regionOfGroups throws naming the group and both regions when a group spans regions", () => {
  const parades = [{ region: "a", route: { group: "g1" } }, { region: "b", route: { group: "g1" } }];
  assert.throws(() => regionOfGroups(parades), (e) => /g1/.test(e.message) && /\ba\b/.test(e.message) && /\bb\b/.test(e.message));
});

test("routesForRegion uses the parade region when region boxes overlap, with a line fallback for orphans", () => {
  const overlapping = {
    lineRegion: { bbox: [0, 0, 2, 2] },
    paradeRegion: { bbox: [0, 1.15, 2, 3] },
  };
  const routeFeatures = {
    used: feature([[1, 1], [1.1, 1.1], [1.2, 1.2]]),
    orphan: feature([[1, 1], [1.1, 1.1], [1.2, 1.2]]),
  };
  const selected = routesForRegion({
    routeFeatures,
    regions: overlapping,
    regionOfGroup: regionOfGroups([{ region: "paradeRegion", route: { group: "used" } }]),
    region: "paradeRegion",
  });
  assert.deepEqual(Object.keys(selected), ["used"]);
  assert.deepEqual(Object.keys(routesForRegion({
    routeFeatures,
    regions: overlapping,
    regionOfGroup: {},
    region: "lineRegion",
  })), ["used", "orphan"]);
});
