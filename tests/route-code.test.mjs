import test from "node:test";
import assert from "node:assert/strict";
import { decodeLine, decodeRoutes, encodeLine, encodeRoutes } from "../lib/route-code.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { slimRoutes } from "../lib/slim-routes.mjs";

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
  assert.equal(typeof Object.values(sent)[0].geometry.coordinates, typeof (Object.values(sent)[0].geometry.type === "LineString" ? "" : []));
  assert.deepEqual(decodeRoutes(sent), before);
  assert.ok(JSON.stringify(sent).length < JSON.stringify(before).length * 0.8);
});

test("decodeRoutes leaves a file from before encoding as it is", () => {
  const routes = { g: { type: "Feature", properties: { boxedIn: { streets: [[[1, 2], [3, 4]]] } }, geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] } } };
  assert.deepEqual(decodeRoutes(routes), routes);
  assert.deepEqual(decodeRoutes(encodeRoutes(routes)), routes);
});
