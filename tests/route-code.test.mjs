import test from "node:test";
import assert from "node:assert/strict";
import { decodeDrive, decodeEvents, decodeLine, decodeRoutes, encodeDrive, encodeEvents, encodeLine, encodeRoutes } from "../lib/route-code.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { slimRoutes } from "../lib/slim-routes.mjs";
import { regionData } from "../lib/region-split.mjs";

const round5 = (v) => Math.round(v * 1e5) / 1e5;

test("encodeLine: the encoded polyline alphabet, steps from the point before", () => {
  // The reference polyline example with each pair written lon first: steps -0.75 and +2.2 give nnqC and _ulL.
  assert.equal(encodeLine([[-120.2, 38.5], [-120.95, 40.7]]), "~ps|U_p~iFnnqC_ulL");
  assert.equal(encodeLine([]), "");
  assert.deepEqual(decodeLine(""), []);
});

test("decodeLine: exactly the 5-decimal positions, signs and big steps included", () => {
  const line = [[-88.88942, 30.3976], [-88.88872, 30.39356], [0, 0], [179.99999, -89.99999], [-180, 90], [-88.000001, 30.123456]];
  assert.deepEqual(decodeLine(encodeLine(line)), line.map(([x, y]) => [round5(x), round5(y)]));
});

test("decodeLine: refuses a cut or foreign string", () => {
  assert.throws(() => decodeLine("~ps|U_p~iF~"), /part way/);
  assert.throws(() => decodeLine("~ps|U_p~iF ?"), /alphabet/);
});

test("the phone's routes decode to exactly what the build wrote before encoding", () => {
  const { routeFeatures } = readBuildInputs(".");
  const slim = (k, v) => (k === "defHash" ? undefined : typeof v === "number" && !Number.isInteger(v) ? round5(v) : v);
  const before = JSON.parse(JSON.stringify(slimRoutes(routeFeatures), slim));
  const sent = JSON.parse(JSON.stringify(encodeRoutes(slimRoutes(routeFeatures)), slim));
  assert.ok(Object.keys(before).length > 10);
  assert.equal(typeof Object.values(sent)[0].geometry.coordinates, typeof (Object.values(sent)[0].geometry.type === undefined ? "" : []));
  assert.deepEqual(decodeRoutes(sent), before);
  assert.ok(JSON.stringify(sent).length < JSON.stringify(before).length * 0.8);
});

test("a leg names its street only when it is not the one the last leg ended on", () => {
  const legs = [{ along: "A St", to: "B St", lengthMiles: 0.5 }, { along: "B St", to: "C St", lengthMiles: 0.2 }, { along: "D St", to: "A St", lengthMiles: 1 }];
  const routes = { g: { type: "Feature", properties: { group: "g", attribution: "© OpenStreetMap contributors", review: "developer-reviewed", legs }, geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] } } };
  const sent = encodeRoutes(routes);
  assert.deepEqual(sent.g.properties, { review: "developer-reviewed", legs: [["B St", 0.5, "A St"], ["C St", 0.2], ["A St", 1, "D St"]] });
  assert.deepEqual(decodeRoutes(sent), routes);
});

test("every region's events decode to exactly what the build had, and a file written out in full decodes to itself", () => {
  const { model } = readBuildInputs(".");
  for (const id of new Set(model.events.map((e) => e.region))) {
    const before = JSON.parse(JSON.stringify({ ...regionData(model, id), region: { id } }));
    const sent = JSON.parse(JSON.stringify(encodeEvents(before)));
    // Sources go by their place in the list: named again, everything is as it was.
    const names = Object.keys(before.sources);
    const back = decodeEvents(sent);
    assert.deepEqual(back.sources, Object.values(before.sources), id);
    const named = JSON.parse(JSON.stringify({ ...back, sources: before.sources }, (k, v) => (k === "sources" && Array.isArray(v) ? v.map((n) => { assert.ok(names[n], `${id}: no source ${n}`); return names[n]; }) : v)));
    assert.deepEqual(named, before, id);
    assert.deepEqual(decodeEvents(before), before, id);
    assert.ok(JSON.stringify(sent).length < JSON.stringify(before).length, id);
  }
  const index = { index: { a: "r1" }, former: {} };
  assert.equal(decodeEvents(index), index, "any other file passes through");
});

test("boxed-in streets, lots and seats pack small and come back exactly", () => {
  const boxedIn = { streets: [[[-88.88, 30.4], [-88.8801, 30.40012]], [[-88.8804, 30.4002], [-88.881, 30.4]]], metres: 120, review: "unreviewed" };
  const lots = { list: [{ at: [-88.88123, 30.40001], metres: 80, name: "Lot B", fee: "yes" }, { at: [-88.88, 30.41], metres: 790, boxedIn: true }, { at: [-88.87, 30.41], metres: 0 }], review: "developer-reviewed" };
  const sitDown = { benches: [{ at: [-88.88001, 30.4], leg: 2 }], places: [{ kind: "park", name: "Green", at: [-88.88555, 30.40777], metres: 45, leg: 0 }] };
  const routes = { g: { type: "Feature", properties: { group: "g", attribution: "© OpenStreetMap contributors", review: "unreviewed", boxedIn, lots, sitDown }, geometry: { type: "LineString", coordinates: [[-88.87999, 30.39999], [-88.9, 30.4]] } } };
  const { properties } = encodeRoutes(routes).g;
  assert.equal(typeof properties.boxedIn.streets, "string");
  assert.equal(properties.boxedIn.streets.split(" ").length, 2);
  assert.equal(properties.boxedIn.review, undefined);
  assert.equal(properties.lots.review, "developer-reviewed");
  assert.deepEqual(properties.lots.list.slice(1), [[8, 79, 0], [{ name: "Lot B", fee: "yes" }, { boxedIn: true }, 0]]);
  assert.deepEqual(properties.sitDown.benches, [2]);
  assert.deepEqual(decodeRoutes(JSON.parse(JSON.stringify(encodeRoutes(routes)))), routes);
});

test("decodeRoutes leaves a file from before encoding as it is", () => {
  const routes = { g: { type: "Feature", properties: { group: "g", attribution: "© OpenStreetMap contributors", review: "unreviewed", boxedIn: { review: "unreviewed", streets: [[[1, 2], [3, 4]], [[3.00001, 4], [5, 6]]] }, lots: { review: "unreviewed", list: [{ at: [1, 2], metres: 25 }] }, sitDown: { benches: [{ at: [1, 2], leg: 0, name: "x" }] } }, geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] } } };
  assert.deepEqual(decodeRoutes(routes), routes);
  assert.deepEqual(decodeRoutes(encodeRoutes(routes)), routes);
});

test("drive times pack as towns and two lists, and come back exactly", () => {
  const pairs = { "A|B": { miles: 1.5, minutes: 5 }, "A|C": { miles: 20, minutes: 30 }, "B|D": { miles: 7, minutes: 15 } };
  assert.deepEqual(decodeDrive(JSON.parse(JSON.stringify(encodeDrive({ pairs })))), { pairs }, "a missing pair stays missing");
  assert.deepEqual(encodeDrive({ pairs: {} }), { towns: [], miles: [], minutes: [] });
  assert.deepEqual(decodeDrive({ pairs }), { pairs }, "a file from before is left as it is");
  assert.equal(decodeDrive(null), null);
  const { driveTimes } = readBuildInputs(".");
  assert.deepEqual(decodeDrive(encodeDrive(driveTimes)).pairs, driveTimes.pairs);
});
