import assert from "node:assert/strict";
import { test } from "node:test";
import { STATEWIDE_KINDS, areaQuery, regionOfPoint, statewideLayer, withByHand } from "../lib/statewide-places.mjs";

test("the query names the state's code and the kind's tags, and nothing about a person", () => {
  const q = areaQuery("US-LA", "stripclub");
  assert.match(q, /area\["ISO3166-2"="US-LA"\]->\.a;/);
  assert.match(q, /stripclub/);
  assert.match(q, /nwr/);
  assert.equal(areaQuery("US-LA", "liquor").includes("alcohol"), true);
});

test("the layer keeps only the statewide kinds, each place once, with hours, address and a link", () => {
  const els = [
    { type: "node", id: 1, lat: 30.1, lon: -91.1, tags: { amenity: "bar", name: "A Bar", opening_hours: "Mo-Su 18:00-02:00", "addr:street": "Main Street", "addr:housenumber": "5" } },
    { type: "node", id: 1, lat: 30.1, lon: -91.1, tags: { amenity: "bar", name: "A Bar" } },
    { type: "way", id: 2, center: { lat: 30.2, lon: -91.2 }, tags: { amenity: "stripclub", name: "Club" } },
    { type: "node", id: 3, lat: 30.3, lon: -91.3, tags: { amenity: "restaurant" } },
    { type: "node", id: 4, lat: 30.4, lon: -91.4, tags: { shop: "cannabis" } },
  ];
  const l = statewideLayer(els);
  assert.deepEqual(l.features.map((f) => f.properties.kind).sort(), ["bar", "dispensary", "stripclub"]);
  const bar = l.features.find((f) => f.properties.kind === "bar").properties;
  assert.equal(bar.hours, "Mo-Su 18:00-02:00");
  assert.equal(bar.address, "5 Main Street");
  assert.match(bar.lookup, /google\.com\/maps/);
  assert.equal(l.features.find((f) => f.properties.kind === "dispensary").properties.lookup, null, "no name, no link");
  assert.ok(STATEWIDE_KINDS.includes("liquor") && !STATEWIDE_KINDS.includes("restaurant"));
});

test("a point is assigned to the first region box that holds it, or to none", () => {
  const boxes = [{ id: "a", bbox: [29, -91, 30, -90] }, { id: "b", bbox: [30, -91, 31, -90] }];
  assert.equal(regionOfPoint([-90.5, 29.5], boxes), "a");
  assert.equal(regionOfPoint([-90.5, 30.5], boxes), "b");
  assert.equal(regionOfPoint([-95, 40], boxes), null);
});

test("places added by hand join the layer with their own source and note, and a place the map already has is not doubled", () => {
  const osm = statewideLayer([{ type: "node", id: 1, lat: 32.8, lon: -91.3, tags: { amenity: "bar", name: "Corner Tavern" } }]);
  const hand = { features: [
    { type: "Feature", properties: { kind: "bar", name: "Corner Tavern", source: "hand", note: "by hand" }, geometry: { type: "Point", coordinates: [-91.30005, 32.80005] } },
    { type: "Feature", properties: { kind: "bar", name: "Other Bar", source: "hand", note: "by hand" }, geometry: { type: "Point", coordinates: [-91.4, 32.9] } },
  ] };
  const l = withByHand(osm, hand);
  assert.deepEqual(l.features.map((f) => `${f.properties.name}:${f.properties.source}`), ["Corner Tavern:osm", "Other Bar:hand"]);
  assert.equal(osm.features[0].properties.source, "osm");
});
