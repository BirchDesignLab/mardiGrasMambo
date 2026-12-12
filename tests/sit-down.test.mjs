import { test } from "node:test";
import assert from "node:assert/strict";
import { sitDownSpots, carrySitDown } from "../lib/sit-down.mjs";
import { sitPlaceKind, isBench } from "../lib/osm-pbf.mjs";
import { routeInfo } from "../lib/view-model.mjs";
import { paradeView } from "../lib/views.mjs";
import { sitDownMarks, sitDownLayers } from "../lib/map-data.mjs";

// A straight east-west route about 1.9 km long at 30.4 N, in two legs of equal length.
const route = [[-88.9, 30.4], [-88.89, 30.4], [-88.88, 30.4]];
const legs = [{ along: "Main Street", to: "Oak Street", lengthMiles: 0.6 }, { along: "Beach Boulevard", to: "Elm Street", lengthMiles: 0.6 }];
const M = 1 / 111320; // about a metre of latitude
const square = (lon, lat, half) => [[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half], [lon - half, lat - half]];

test("sitPlaceKind and isBench: what counts", () => {
  assert.equal(sitPlaceKind({ leisure: "park" }), "park");
  assert.equal(sitPlaceKind({ place: "square" }), "square");
  assert.equal(sitPlaceKind({ highway: "pedestrian", area: "yes" }), "plaza");
  assert.equal(sitPlaceKind({ highway: "pedestrian" }), null);
  assert.equal(sitPlaceKind({ leisure: "pitch" }), null);
  assert.ok(isBench({ amenity: "bench" }));
  assert.ok(isBench({ highway: "bus_stop", bench: "yes" }));
  assert.ok(!isBench({ highway: "bus_stop", bench: "no" }));
});

test("sitDownSpots: benches within 30 m, each with its leg", () => {
  const seats = { benches: [
    { id: 1, at: [-88.895, 30.4 + 10 * M] },
    { id: 2, at: [-88.885, 30.4 - 20 * M] },
    { id: 3, at: [-88.885, 30.4 + 60 * M] },
  ], places: [] };
  const out = sitDownSpots(seats, route, legs);
  assert.equal(out.benches.length, 2);
  assert.deepEqual(out.benches.map((b) => b.leg), [0, 1]);
  assert.deepEqual(out.places, []);
});

test("sitDownSpots: named places by edge distance, through the route, deduplicated; unnamed left out", () => {
  const seats = { benches: [], places: [
    { id: 1, kind: "park", name: "Town Green", outline: square(-88.895, 30.4 + 60 * M, 0.0004) }, // edge about 15 m off
    { id: 2, kind: "square", name: "Market Square", outline: square(-88.885, 30.4, 0.0002) }, // the route runs through it
    { id: 3, kind: "park", name: "Far Park", outline: square(-88.885, 30.4 + 400 * M, 0.0005) },
    { id: 4, kind: "park", name: "", outline: square(-88.893, 30.4, 0.0002) },
    { id: 5, kind: "park", name: "Town Green", outline: square(-88.896, 30.4 - 300 * M, 0.0018) }, // a second piece, farther
  ] };
  const out = sitDownSpots(seats, route, legs);
  assert.deepEqual(out.places.map((p) => p.name), ["Market Square", "Town Green"]);
  const [sq, green] = out.places;
  assert.equal(sq.metres, 0);
  assert.equal(sq.leg, 1);
  assert.equal(sq.kind, "square");
  assert.ok(green.metres >= 10 && green.metres <= 20, `edge distance ${green.metres}`);
  assert.equal(green.leg, 0);
  assert.equal(green.at.length, 2);
});

test("carrySitDown: kept only while the route definition is unchanged", () => {
  const sitDown = { benches: [], places: [] };
  assert.deepEqual(carrySitDown({ defHash: "a", sitDown }, { defHash: "a" }), { defHash: "a", sitDown });
  assert.deepEqual(carrySitDown({ defHash: "a", sitDown }, { defHash: "b" }), { defHash: "b" });
  assert.deepEqual(carrySitDown(undefined, { defHash: "a" }), { defHash: "a" });
});

const feature = (sitDown) => ({
  type: "Feature",
  properties: { year: 2026, review: "developer-reviewed", lengthMiles: 1.2, legs, sitDown },
  geometry: { type: "LineString", coordinates: route },
});
const found = { benches: [{ at: [-88.885, 30.4], leg: 1 }, { at: [-88.884, 30.4], leg: 1 }],
  places: [{ kind: "square", name: "Market Square", at: [-88.885, 30.4], metres: 0, leg: 1 }, { kind: "park", name: "Town Green", at: [-88.895, 30.4], metres: 15, leg: 0 }] };

test("routeInfo: places to sit in words, labeled as open map data", () => {
  const s = routeInfo({}, feature(found), 2027, { hasMap: true }).sitDown;
  assert.equal(s.heading, "Places to sit nearby");
  assert.match(s.first, /^From open map data, not checked/);
  assert.deepEqual(s.items, [
    "Market Square, a square: on the route along Beach Boulevard.",
    "Town Green, a park: about 50 feet from the route along Main Street.",
    "2 benches along Beach Boulevard.",
  ]);
  assert.match(s.last, /not always open to the public/);
  assert.match(s.last, /green dots on the map/);
  assert.doesNotMatch(s.lastNoMap, /map\./);
  assert.equal(routeInfo({}, feature(undefined), 2027).sitDown, null);
  assert.equal(routeInfo({}, undefined, 2027).sitDown, null);
});

test("parade page: the list sits in the route section", () => {
  const row = { id: "x", name: "X", city: "Biloxi", tags: [], dateText: "d", timeText: "t", status: "confirmed", statusLabel: "Confirmed", statusMeaning: "", sourceLinks: [], checkedText: null, followedBy: [] };
  const html = paradeView({ row, routeInfo: routeInfo(row, feature(found), 2027), config: {} });
  assert.match(html, /<h3>Places to sit nearby<\/h3>/);
  assert.match(html, /<li>Town Green, a park: about 50 feet from the route along Main Street\.<\/li>/);
  assert.match(html, /data-sit-text data-no-map="/);
});

test("sitDownMarks and sitDownLayers: named dots labeled, benches small", () => {
  const marks = sitDownMarks(feature(found));
  assert.deepEqual(marks.features.map((f) => [f.properties.kind, f.properties.label]), [["place", "Market Square"], ["place", "Town Green"], ["bench", ""], ["bench", ""]]);
  assert.equal(sitDownMarks(feature(undefined)), null);
  const layers = sitDownLayers({ source: "sit", font: "F", dark: false });
  assert.deepEqual(layers.map((l) => l.id), ["sit-dots", "sit-labels"]);
  assert.ok(layers.every((l) => l.source === "sit"));
});
