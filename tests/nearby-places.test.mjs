import assert from "node:assert/strict";
import { test } from "node:test";
import { boxAround, feetToLine, kindOf, nearbyLayer, overpassQuery } from "../lib/nearby-places.mjs";

const line = [[-90.1, 29.9], [-90.1, 29.91]];

test("a point on the line is 0 feet away and a point 0.001 degrees east is about 320 feet", () => {
  assert.ok(feetToLine([-90.1, 29.905], line) < 1);
  const d = feetToLine([-90.099, 29.905], line);
  assert.ok(d > 310 && d < 330, String(d));
});

test("past the end of the line the distance is to the end point", () => {
  const d = feetToLine([-90.1, 29.92], line);
  assert.ok(d > 3600 && d < 3700, String(d));
});

test("the box is wider than the line by the margin", () => {
  const [s, w, n, e] = boxAround(line, 500);
  assert.ok(s < 29.9 && n > 29.91 && w < -90.1 && e > -90.1);
});

test("kinds come from tags, and an unrelated shop is none", () => {
  assert.equal(kindOf({ amenity: "pub" }), "bar");
  assert.equal(kindOf({ shop: "alcohol" }), "liquor");
  assert.equal(kindOf({ amenity: "fuel" }), "fuel");
  assert.equal(kindOf({ shop: "bakery" }), null);
});

test("the layer keeps places inside the margin, nearest first, once each", () => {
  const els = [
    { type: "node", id: 1, lat: 29.905, lon: -90.0995, tags: { amenity: "bar", name: "A" } },
    { type: "node", id: 1, lat: 29.905, lon: -90.0995, tags: { amenity: "bar", name: "A" } },
    { type: "way", id: 2, center: { lat: 29.905, lon: -90.1001 }, tags: { shop: "alcohol" } },
    { type: "node", id: 3, lat: 29.905, lon: -90.09, tags: { amenity: "fuel" } },
    { type: "node", id: 4, lat: 29.905, lon: -90.1, tags: { shop: "bakery" } },
  ];
  const layer = nearbyLayer(els, line, 500, "x");
  assert.deepEqual(layer.features.map((f) => f.properties.osm), ["way/2", "node/1"]);
  assert.equal(layer.features[1].properties.name, "A");
});

test("the query names all three kinds and sends only a box", () => {
  const q = overpassQuery([29.9, -90.1, 29.91, -90.09]);
  assert.match(q, /bar\|pub\|nightclub/);
  assert.match(q, /alcohol/);
  assert.match(q, /fuel/);
  assert.match(q, /29\.900000,-90\.100000,29\.910000,-90\.090000/);
});

test("a place near two routes is merged once, with both routes and the shorter distance", async () => {
  const { mergeNearby } = await import("../lib/nearby-places.mjs");
  const f = (route, feet) => ({ type: "Feature", properties: { osm: "node/1", kind: "bar", feetFromRoute: feet, route }, geometry: { type: "Point", coordinates: [0, 0] } });
  const m = mergeNearby([{ features: [f("a", 300)] }, { features: [f("b", 120)] }]);
  assert.equal(m.features.length, 1);
  assert.equal(m.features[0].properties.feetFromRoute, 120);
  assert.equal(m.features[0].properties.routes, "a, b");
});

test("every kind has a label, a color, a group and a selector", async () => {
  const { KINDS } = await import("../lib/nearby-places.mjs");
  for (const [k, v] of Object.entries(KINDS)) assert.ok(v.label && /^#[0-9a-f]{6}$/.test(v.color) && v.group && v.sel.length, k);
  assert.equal(kindOf({ amenity: "toilets" }), "toilets");
  assert.equal(kindOf({ railway: "tram_stop" }), "transit");
});

test("near routes share a group and far routes do not", async () => {
  const { clusterLines, widen } = await import("../lib/nearby-places.mjs");
  const items = [
    { id: "a", line: [[-90.1, 29.9], [-90.09, 29.91]] },
    { id: "b", line: [[-90.08, 29.92], [-90.07, 29.93]] },
    { id: "c", line: [[-89.0, 30.4], [-88.99, 30.41]] },
  ];
  const g = clusterLines(items);
  assert.deepEqual(g.map((x) => x.ids), [["a", "b"], ["c"]]);
  const [s, w, n, e] = widen(g[0].bbox, 500);
  assert.ok(s < 29.9 && w < -90.1 && n > 29.93 && e > -90.07);
});

test("the new kinds: smoke shops, dispensaries, gentlemen's clubs, jazz, comedy and restaurants", async () => {
  const { kindOf: k, KINDS: K } = await import("../lib/nearby-places.mjs");
  assert.equal(k({ shop: "tobacco" }), "smoke");
  assert.equal(k({ shop: "e-cigarette" }), "smoke");
  assert.equal(k({ shop: "cannabis" }), "dispensary");
  assert.equal(k({ amenity: "stripclub" }), "stripclub");
  assert.equal(k({ amenity: "restaurant" }), "restaurant");
  assert.equal(k({ amenity: "comedy_club" }), "comedy");
  assert.equal(k({ amenity: "theatre", name: "The Comedy Cellar" }), "comedy");
  assert.equal(k({ amenity: "bar" }), "bar");
  assert.equal(k({ amenity: "bar", music_genre: "jazz;blues" }), "jazz", "a bar tagged jazz is a jazz club, not a plain bar");
  assert.equal(k({ amenity: "bar", name: "Jazz Corner" }), "jazz");
  assert.equal(new Set(Object.values(K).map((v) => v.group)).size, 5);
});

test("a place carries its hours, address, cuisine and a Google Maps link, and an unnamed one has no link", async () => {
  const { nearbyLayer: nl, addressOf, lookupUrl } = await import("../lib/nearby-places.mjs");
  const els = [
    { type: "node", id: 1, lat: 29.905, lon: -90.0995, tags: { amenity: "restaurant", name: "Corner Cafe", cuisine: "cajun", opening_hours: "Mo-Su 11:00-22:00", "addr:housenumber": "12", "addr:street": "Main Street" } },
    { type: "node", id: 2, lat: 29.905, lon: -90.0996, tags: { amenity: "bar" } },
  ];
  const p = nl(els, line, 500, "x").features.map((f) => f.properties);
  const r = p.find((x) => x.kind === "restaurant");
  assert.equal(r.hours, "Mo-Su 11:00-22:00");
  assert.equal(r.address, "12 Main Street");
  assert.equal(r.cuisine, "cajun");
  assert.match(r.lookup, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Corner%20Cafe%2012%20Main%20Street$/);
  assert.equal(p.find((x) => x.kind === "bar").lookup, null);
  assert.equal(addressOf({}), null);
  assert.match(lookupUrl("A", null, [-90.1, 29.9]), /29\.90000%2C-90\.10000$/);
});

test("a club tagged as a bar is found by its name, and the rare kinds reach farther than 500 feet", async () => {
  const { kindOf: k, nearbyLayer: nl, KINDS: K } = await import("../lib/nearby-places.mjs");
  assert.equal(k({ amenity: "bar", name: "Rick's Cabaret" }), "stripclub");
  assert.equal(k({ amenity: "bar", name: "Showcase Gentlemen's Club" }), "stripclub");
  assert.equal(k({ amenity: "stripclub", name: "Hustler Club" }), "stripclub");
  assert.equal(k({ amenity: "nightclub", club: "stripclub" }), "stripclub");
  assert.equal(k({ amenity: "bar", name: "The Corner Bar" }), "bar", "an ordinary bar stays a bar");
  assert.equal(k({ amenity: "bar", name: "Stripes Sports Pub" }), "bar", "a word that only starts with strip is not a club");
  const els = [
    { type: "node", id: 1, lat: 29.905, lon: -90.0983, tags: { amenity: "stripclub", name: "Far Club" } },
    { type: "node", id: 2, lat: 29.905, lon: -90.0983, tags: { amenity: "restaurant", name: "Far Cafe" } },
  ];
  const kinds = nl(els, line, 500, "x").features.map((f) => f.properties.kind);
  assert.deepEqual(kinds, ["stripclub"], "about 550 feet away: the club is kept, the restaurant is not");
  assert.ok(K.stripclub.feet >= 1500 && K.restaurant.feet === undefined);
});

test("parking carries what the map says about it, and silence stays null, never free or public", async () => {
  const { nearbyLayer: nl, parkingFacts } = await import("../lib/nearby-places.mjs");
  assert.deepEqual(parkingFacts({ parking: "multi-storey", fee: "yes", access: "customers", capacity: "250", maxstay: "3 hours" }), { parkingType: "Garage", fee: "Fee", access: "customers", capacity: 250, maxstay: "3 hours" });
  assert.deepEqual(parkingFacts({}), { parkingType: null, fee: null, access: null, capacity: null, maxstay: null });
  assert.equal(parkingFacts({ capacity: "many" }).capacity, null);
  const line = [[-90.1, 29.9], [-90.09, 29.91]];
  const els = [
    { type: "way", id: 7, center: { lat: 29.905, lon: -90.0951 }, tags: { amenity: "parking", fee: "no" } },
    { type: "node", id: 8, lat: 29.905, lon: -90.0949, tags: { amenity: "toilets" } },
  ];
  const f = nl(els, line, 500, "a").features;
  const park = f.find((x) => x.properties.kind === "parking").properties;
  assert.equal(park.group, "Parking");
  assert.equal(park.fee, "No fee");
  assert.equal(park.access, null);
  assert.equal(f.find((x) => x.properties.kind === "toilets").properties.fee, undefined);
});

