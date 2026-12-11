import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { waitStretches, waitInfo } from "../lib/view-model.mjs";
import { sliceAlong, legSpans } from "../lib/along.mjs";
import { waitLayers } from "../lib/map-data.mjs";
import { paradeRows, routeInfo } from "../lib/view-model.mjs";
import { paradeView } from "../lib/views.mjs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const biloxi = read("data/routes/biloxi-main.geojson");
const legs = [{ along: "Main Street", to: "Beach Boulevard", lengthMiles: 1 }, { along: "Beach Boulevard", to: "Lee Street", lengthMiles: 1 }];
const line = (coords, over = {}) => ({ type: "Feature", properties: { directionKnown: true, legs, ...over }, geometry: { type: "LineString", coordinates: coords } });
const straight = line([[-89, 30], [-89, 30.0145], [-88.9833, 30.0145]]); // about 1 mile north, then 1 mile east

test("waitStretches: first and last stretch, at most 0.3 miles or a fifth of the route", () => {
  assert.deepEqual(waitStretches(straight), { first: [0, 0.3], last: [1.7, 2], miles: 0.3 });
  const short = line(straight.geometry.coordinates, { legs: [{ along: "A", to: "B", lengthMiles: 1 }] });
  assert.equal(waitStretches(short).miles, 0.2);
  assert.equal(waitStretches(line(straight.geometry.coordinates, { legs: [{ along: "A", to: "B", lengthMiles: 0.4 }] })), null, "too short to choose");
  assert.equal(waitStretches(line(straight.geometry.coordinates, { directionKnown: false })), null, "which way round is not published");
});

test("waitInfo: words with street names, labeled order not time, map line only with a map", () => {
  const w = waitInfo(straight, true);
  assert.equal(w.heading, "Shortest wait");
  assert.match(w.lines[0], /^Shortest wait: the first stretch, along Main Street from the start \(roughly the first 0\.3 miles\)\./);
  assert.match(w.lines[1], /^Most time if you are running late: the last stretch, along Beach Boulevard to Lee Street\. The parade reaches it last\./);
  assert.match(w.lines.at(-1), /the order holds but the wait does not/);
  assert.ok(!w.lines.join(" ").match(/\d{1,2}:\d{2}|\b(am|pm)\b/i), "no clock times");
  assert.match(w.mapText, /green band is the shortest wait and the blue band the most time if late/);
  assert.equal(waitInfo(straight, false).mapText, null);
  const loop = waitInfo(line([[-89, 30], [-89, 30.0145], [-88.9833, 30.0145], [-89, 30]]), true);
  assert.match(loop.lines.join(" "), /starts and ends near the same spot/);
  assert.ok(waitInfo(biloxi, true), "a real route gets it");
});

test("sliceAlong: a stretch follows the line, scaled like the legs, clamped to the ends", () => {
  const c = straight.geometry.coordinates;
  const a = sliceAlong(c, legs, 0, 0.5);
  assert.deepEqual(a[0], c[0]);
  assert.ok(Math.abs(a.at(-1)[1] - 30.00725) < 1e-4 && a.at(-1)[0] === -89, "half way up the first leg");
  const b = sliceAlong(c, legs, 0.5, 1.5);
  assert.deepEqual(b[1], c[1], "the corner is kept");
  assert.ok(Math.abs(b.at(-1)[0] - -88.99165) < 1e-3);
  const all = sliceAlong(c, legs, -1, 9);
  assert.deepEqual([all[0], all.at(-1)], [c[0], c.at(-1)]);
  const real = biloxi.geometry.coordinates;
  const total = legSpans(biloxi.properties.legs).at(-1).to;
  assert.ok(sliceAlong(real, biloxi.properties.legs, total - 0.3, total).length >= 2);
});

test("waitLayers: one wide pale line coloured by stretch, light and dark", () => {
  for (const dark of [false, true]) {
    const [l] = waitLayers({ source: "wait", dark });
    assert.equal(l.type, "line");
    assert.equal(l.paint["line-opacity"], 0.5);
    assert.equal(l.paint["line-color"][0], "match");
  }
});

test("parade page: the fold says it is an estimate", () => {
  const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
  const row = paradeRows(data, "2027", "2026-11-30").find((r) => r.id === "gcca");
  const h = paradeView({ row, routeInfo: routeInfo(row, biloxi, "2027", { hasMap: true }), config: read("data/edition.json"), spot: null, mapLegend: "x" });
  assert.match(h, /Shortest wait[\s\S]*An estimate/);
  assert.match(h, /data-wait-map/);
  assert.match(h, /<li class="k-wait1" data-wait-map>Shortest wait<\/li><li class="k-wait2" data-wait-map>Most time if late/);
});
