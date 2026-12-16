import assert from "node:assert/strict";
import { test } from "node:test";
import { basemapKind, basemapLayers, basemapQuery, mergeElements } from "../lib/basemap.mjs";

const g = (...pts) => pts.map(([lon, lat]) => ({ lon, lat }));

test("kinds come from tags", () => {
  assert.equal(basemapKind({ highway: "residential" }), "streets");
  assert.equal(basemapKind({ railway: "tram" }), "tram");
  assert.equal(basemapKind({ natural: "water" }), "water");
  assert.equal(basemapKind({ leisure: "park" }), "parks");
  assert.equal(basemapKind({ building: "yes" }), null);
});

test("streets become lines, closed parks become polygons, open parks are dropped, each way once", () => {
  const els = [
    { type: "way", id: 1, tags: { highway: "primary", name: "Main" }, geometry: g([0, 0], [1, 1]) },
    { type: "way", id: 1, tags: { highway: "primary", name: "Main" }, geometry: g([0, 0], [1, 1]) },
    { type: "way", id: 2, tags: { leisure: "park" }, geometry: g([0, 0], [0, 1], [1, 1], [0, 0]) },
    { type: "way", id: 3, tags: { leisure: "park" }, geometry: g([0, 0], [0, 1], [1, 1], [2, 2]) },
    { type: "node", id: 4, tags: { highway: "bus_stop" }, lat: 0, lon: 0 },
  ];
  const l = basemapLayers(els);
  assert.equal(l.streets.features.length, 1);
  assert.equal(l.streets.features[0].geometry.type, "LineString");
  assert.equal(l.parks.features.length, 1);
  assert.equal(l.parks.features[0].geometry.type, "Polygon");
});

test("merging keeps one copy of an element and the query is only a box and tags", () => {
  assert.equal(mergeElements([[{ type: "way", id: 1 }], [{ type: "way", id: 1 }, { type: "way", id: 2 }]]).length, 2);
  assert.match(basemapQuery([29.9, -90.1, 29.91, -90.09]), /29\.900000,-90\.100000,29\.910000,-90\.090000/);
});
