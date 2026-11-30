// Builds a tiny .osm.pbf in memory and reads it back. No file, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { extractLots, blobs, readWays, readNodes, readPlaces, extractRoads, extractStreets, streetsNamed, applyAliases, namesWithAliases, bridgeGaps, onewayOf } from "../lib/osm-pbf.mjs";

// ---- a minimal encoder, for the test only ---------------------------------------------------
function varint(n) {
  const out = [];
  while (n >= 128) {
    out.push((n % 128) + 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}
const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const key = (field, wire) => varint(field * 8 + wire);
const vfield = (field, n) => Buffer.concat([key(field, 0), varint(n)]);
const bfield = (field, buf) => Buffer.concat([key(field, 2), varint(buf.length), buf]);
const packedField = (field, nums) => bfield(field, Buffer.concat(nums.map(varint)));
const delta = (nums) => nums.map((n, i) => zig(n - (i ? nums[i - 1] : 0)));

function blob(type, data, { raw = false } = {}) {
  const body = raw ? bfield(1, data) : Buffer.concat([vfield(2, data.length), bfield(3, deflateSync(data))]);
  const header = Buffer.concat([bfield(1, Buffer.from(type)), vfield(3, body.length)]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(header.length);
  return Buffer.concat([len, header, body]);
}

function block({ strings, nodes = [], ways = [], plainNodes = [] }) {
  const table = Buffer.concat(strings.map((s) => bfield(1, Buffer.from(s))));
  const groups = [];
  if (nodes.length) {
    const unit = (deg) => Math.round(deg * 1e7); // granularity 100 nanodegrees
    const dense = Buffer.concat([
      packedField(1, delta(nodes.map((n) => n.id))),
      packedField(8, delta(nodes.map((n) => unit(n.lat)))),
      packedField(9, delta(nodes.map((n) => unit(n.lon)))),
      ...(nodes.some((n) => n.tags)
        ? [packedField(10, nodes.flatMap((n) => [...(n.tags ?? []).flatMap(([k, v]) => [strings.indexOf(k), strings.indexOf(v)]), 0]))]
        : []),
    ]);
    groups.push(bfield(2, bfield(2, dense)));
  }
  for (const n of plainNodes) {
    const node = Buffer.concat([
      vfield(1, zig(n.id)),
      packedField(2, n.tags.map(([k]) => strings.indexOf(k))),
      packedField(3, n.tags.map(([, v]) => strings.indexOf(v))),
      vfield(8, zig(Math.round(n.lat * 1e7))),
      vfield(9, zig(Math.round(n.lon * 1e7))),
    ]);
    groups.push(bfield(2, bfield(1, node)));
  }
  for (const w of ways) {
    const way = Buffer.concat([
      vfield(1, w.id),
      packedField(2, w.tags.map(([k]) => strings.indexOf(k))),
      packedField(3, w.tags.map(([, v]) => strings.indexOf(v))),
      packedField(8, delta(w.refs)),
    ]);
    groups.push(bfield(2, bfield(3, way)));
  }
  return Buffer.concat([bfield(1, table), ...groups]);
}

// A big id proves ids past 32 bits survive. Coordinates are near the Mississippi coast.
const BIG = 12_345_678_901;
const nodes = [
  { id: 1, lon: -88.83, lat: 30.41 },
  { id: 2, lon: -88.82, lat: 30.41 },
  { id: 3, lon: -88.82, lat: 30.42 },
  { id: BIG, lon: -88.81, lat: 30.42 },
  { id: BIG + 5, lon: -80.0, lat: 35.0 },
  { id: BIG + 6, lon: -80.1, lat: 35.0 },
];
const strings = ["", "highway", "residential", "name", "First Street", "Second Street", "ref", "US 90;MS 1", "building", "yes", "Far Road"];
const ways = [
  { id: 100, tags: [["highway", "residential"], ["name", "First Street"]], refs: [1, 2] },
  { id: 101, tags: [["highway", "residential"], ["name", "Second Street"], ["ref", "US 90;MS 1"]], refs: [2, 3, BIG] },
  { id: 102, tags: [["building", "yes"], ["name", "First Street"]], refs: [1, 2, 3] },
  { id: BIG + 9, tags: [["highway", "residential"], ["name", "Far Road"]], refs: [BIG + 5, BIG + 6] },
];
const file = Buffer.concat([
  blob("OSMHeader", Buffer.alloc(0), { raw: true }),
  blob("OSMData", block({ strings, nodes })),
  blob("OSMData", block({ strings, ways })),
]);
const coast = [30.0, -89.8, 30.8, -88.3];

test("blobs: header and data blobs, compressed and raw", () => {
  assert.deepEqual([...blobs(file)].map((b) => b.type), ["OSMHeader", "OSMData", "OSMData"]);
});

test("readNodes: ids and positions, including ids past 32 bits", () => {
  const seen = [];
  readNodes(file, (id, lon, lat) => seen.push([id, lon, lat]));
  assert.equal(seen.length, 6);
  assert.deepEqual(seen[0], [1, -88.83, 30.41]);
  assert.deepEqual(seen[3], [BIG, -88.81, 30.42]);
});

test("readWays: tags and node references", () => {
  const seen = [];
  readWays(file, (w) => seen.push(w));
  assert.equal(seen.length, 4);
  assert.deepEqual(seen[1], { id: 101, tags: { highway: "residential", name: "Second Street", ref: "US 90;MS 1" }, refs: [2, 3, BIG] });
  assert.equal(seen[3].id, BIG + 9);
});

test("extractStreets: named highways in the box, with geometry; buildings and far roads left out", () => {
  const streets = extractStreets(file, coast);
  assert.deepEqual(streets.map((s) => s.id), [100, 101]);
  assert.deepEqual(streets[1].nodes, [2, 3, BIG]);
  assert.deepEqual(streets[1].geometry, [[-88.82, 30.41], [-88.82, 30.42], [-88.81, 30.42]]);
  assert.equal(streets[1].ref, "US 90;MS 1");
});

test("streetsNamed: by name ignoring case, and by highway number", () => {
  const streets = extractStreets(file, coast);
  assert.deepEqual(streetsNamed(streets, [" first street "], coast).map((s) => [s.id, s.name]), [[100, " first street "]]);
  const byRef = streetsNamed(streets, ["US 90", "Second Street"], coast);
  assert.deepEqual(byRef.map((s) => [s.id, s.name]).sort(), [[101, "Second Street"], [101, "US 90"]]);
  assert.deepEqual(streetsNamed(streets, ["First Street"], [10, -10, 11, -9]), []);
});

test("aliases: a street that changes name is walked as one", () => {
  const waysIn = [
    { id: 1, name: "West Howard Avenue", nodes: [1, 2], geometry: [] },
    { id: 2, name: "Howard Avenue", nodes: [2, 3], geometry: [] },
    { id: 3, name: "Main Street", nodes: [3, 4], geometry: [] },
  ];
  const aliases = { "Howard Avenue": ["west howard avenue ", "East Howard Avenue"] };
  assert.deepEqual(applyAliases(waysIn, aliases).map((w) => w.name), ["Howard Avenue", "Howard Avenue", "Main Street"]);
  assert.equal(waysIn[0].name, "West Howard Avenue");
  assert.deepEqual(applyAliases(waysIn).map((w) => w.name), waysIn.map((w) => w.name));
  assert.deepEqual(
    namesWithAliases(["Howard Avenue", "Main Street"], aliases),
    ["Howard Avenue", "Main Street", "west howard avenue ", "East Howard Avenue"],
  );
});

test("bridgeGaps: joins two pieces of one street that end close together, and nothing else", () => {
  const near = 0.0001; // about 11 metres of latitude
  const waysIn = [
    { id: 1, name: "Oak Street", nodes: [1, 2], geometry: [[0, 0], [0, 0.001]] },
    { id: 2, name: "Oak Street", nodes: [3, 4], geometry: [[0, 0.001 + near], [0, 0.002]] },
    { id: 3, name: "Oak Street", nodes: [4, 5], geometry: [[0, 0.002], [0, 0.003]] },
    { id: 4, name: "Elm Street", nodes: [6, 7], geometry: [[0, 0.001 + near], [0.001, 0.001]] },
    { id: 5, name: "Oak Street", nodes: [8, 9], geometry: [[0.01, 0], [0.01, 0.001]] },
  ];
  const out = bridgeGaps(waysIn, 30);
  const added = out.slice(waysIn.length);
  assert.equal(added.length, 1);
  assert.deepEqual(added[0].nodes, [2, 3]);
  assert.equal(added[0].name, "Oak Street");
  assert.deepEqual(bridgeGaps(waysIn, 5), waysIn);
  assert.equal(bridgeGaps(waysIn, 0), waysIn);
});

test("a truncated file is refused", () => {
  assert.throws(() => [...blobs(file.subarray(0, 3))], /truncated/);
});

// ---- places and roads -----------------------------------------------------------------------
const pStrings = ["", "place", "city", "town", "name", "Biloxi", "Gulfport", "Ocean Springs", "highway", "residential", "motorway", "footway", "maxspeed", "45 mph", "oneway", "yes", "-1", "building"];
const pNodes = [
  { id: 10, lon: -88.88, lat: 30.39, tags: [["place", "city"], ["name", "Biloxi"]] },
  { id: 11, lon: -89.09, lat: 30.37, tags: [["place", "town"]] }, // no name
  { id: 12, lon: -89.1, lat: 30.38, tags: [["name", "Gulfport"]] }, // no place
  { id: 13, lon: -88.9, lat: 30.4, tags: [["highway", "residential"]] },
  { id: 14, lon: -88.89, lat: 30.4 }, // no tags at all
];
const pPlain = [{ id: 15, lon: -88.83, lat: 30.41, tags: [["place", "town"], ["name", "Ocean Springs"]] }];
const roadWays = [
  { id: 200, tags: [["highway", "residential"], ["maxspeed", "45 mph"], ["oneway", "yes"]], refs: [10, 13] },
  { id: 201, tags: [["highway", "motorway"], ["oneway", "-1"]], refs: [13, 14] },
  { id: 202, tags: [["highway", "footway"]], refs: [10, 14] },
  { id: 203, tags: [["building", "yes"]], refs: [10, 14] },
  { id: 204, tags: [["highway", "residential"]], refs: [14, 15] },
];
const pFile = Buffer.concat([
  blob("OSMHeader", Buffer.alloc(0), { raw: true }),
  blob("OSMData", block({ strings: pStrings, nodes: pNodes, plainNodes: pPlain })),
  blob("OSMData", block({ strings: pStrings, ways: roadWays })),
]);

test("readPlaces: dense and plain nodes with both a place and a name", () => {
  const seen = [];
  readPlaces(pFile, (p) => seen.push(p));
  assert.deepEqual(seen.map((p) => [p.id, p.name, p.place]), [
    [10, "Biloxi", "city"],
    [15, "Ocean Springs", "town"],
  ]);
  assert.ok(Math.abs(seen[0].lon - -88.88) < 1e-6 && Math.abs(seen[0].lat - 30.39) < 1e-6);
  assert.ok(Math.abs(seen[1].lon - -88.83) < 1e-6 && Math.abs(seen[1].lat - 30.41) < 1e-6);
});

test("readPlaces: a file with no tagged nodes yields nothing", () => {
  const seen = [];
  readPlaces(file, (p) => seen.push(p));
  assert.deepEqual(seen, []);
});

test("extractRoads: drivable ways only, with tags and geometry", () => {
  const roads = extractRoads(pFile, coast);
  assert.deepEqual(roads.map((r) => r.id), [200, 201, 204]);
  const [a, b, c] = roads;
  assert.equal(a.highway, "residential");
  assert.equal(a.maxspeed, "45 mph");
  assert.equal(a.oneway, "yes");
  assert.deepEqual(a.nodes, [10, 13]);
  assert.equal(a.geometry.length, 2);
  assert.ok(Math.abs(a.geometry[0][0] - -88.88) < 1e-6);
  assert.equal(b.oneway, "-1");
  assert.equal(b.maxspeed, "");
  assert.equal(c.oneway, "");
});

test("extractRoads: a way with no node in the box is left out", () => {
  assert.deepEqual(extractRoads(pFile, [40, -80, 41, -79]), []);
});

test("onewayOf: roundabouts are one-way unless tagged otherwise", () => {
  assert.equal(onewayOf({ oneway: "yes" }), "yes");
  assert.equal(onewayOf({ oneway: "-1" }), "-1");
  assert.equal(onewayOf({}), "");
  assert.equal(onewayOf({ junction: "roundabout" }), "yes");
  assert.equal(onewayOf({ junction: "circular" }), "yes");
  assert.equal(onewayOf({ junction: "roundabout", oneway: "no" }), "");
  assert.equal(onewayOf({ junction: "roundabout", oneway: "-1" }), "-1");
});

// ---- parking lots ---------------------------------------------------------------------------
const lotStrings = ["", "amenity", "parking", "name", "City Lot", "access", "private", "customers", "fee", "yes", "no", "capacity", "120", "many", "parking", "underground", "highway", "Far Lot", "surface", "Point Lot", "residential"];
const lotNodes = [
  { id: 10, lon: -88.80, lat: 30.40 },
  { id: 11, lon: -88.79, lat: 30.40 },
  { id: 12, lon: -88.79, lat: 30.41 },
  { id: 13, lon: -88.80, lat: 30.41 },
  { id: 20, lon: -88.70, lat: 30.40 },
  { id: 21, lon: -88.69, lat: 30.40 },
  { id: 22, lon: -88.69, lat: 30.41 },
  { id: 30, lon: -80.0, lat: 35.0 },
  { id: 31, lon: -80.01, lat: 35.0 },
  { id: 32, lon: -80.01, lat: 35.01 },
  { id: 40, lon: -88.60, lat: 30.40, tags: [["amenity", "parking"], ["name", "Point Lot"]] },
  { id: 41, lon: -88.61, lat: 30.40, tags: [["amenity", "parking"], ["access", "private"]] },
];
const lotWays = [
  { id: 200, tags: [["amenity", "parking"], ["name", "City Lot"], ["fee", "yes"], ["capacity", "120"]], refs: [10, 11, 12, 13, 10] },
  { id: 201, tags: [["amenity", "parking"], ["access", "private"]], refs: [20, 21, 22, 20] },
  { id: 202, tags: [["amenity", "parking"], ["parking", "underground"]], refs: [20, 21, 22, 20] },
  { id: 203, tags: [["amenity", "parking"], ["name", "Far Lot"]], refs: [30, 31, 32, 30] },
  { id: 204, tags: [["amenity", "parking"], ["capacity", "many"]], refs: [10, 11] },
  { id: 205, tags: [["highway", "residential"]], refs: [10, 11, 12, 10] },
];
const lotFile = Buffer.concat([
  blob("OSMHeader", Buffer.alloc(0), { raw: true }),
  blob("OSMData", block({ strings: lotStrings, nodes: lotNodes })),
  blob("OSMData", block({ strings: lotStrings, ways: lotWays })),
]);

test("extractLots: parking outlines and points in the box; private, underground, far and too-short ones left out", () => {
  const lots = extractLots(lotFile, coast);
  assert.deepEqual(lots.map((l) => l.id).sort((a, b) => a - b), [40, 200]);
  const way = lots.find((l) => l.id === 200);
  assert.ok(way.area > 0);
  assert.deepEqual({ ...way, area: undefined }, { id: 200, at: [-88.795, 30.405], area: undefined, name: "City Lot", fee: "yes", capacity: 120, access: "" });
  const point = lots.find((l) => l.id === 40);
  assert.deepEqual(point, { id: 40, at: [-88.6, 30.4], area: 0, name: "Point Lot", fee: "", capacity: null, access: "" });
});
