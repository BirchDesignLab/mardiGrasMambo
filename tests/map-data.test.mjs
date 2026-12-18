import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeBounds, inBounds, routeMarks, routeLayers, mapStyle, positionNote } from "../lib/map-data.mjs";
import { isLoop, mapLegend } from "../lib/map-legend.mjs";

const line = (coords, props = {}) => ({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
const open = [[-88.9, 30.39], [-88.89, 30.4], [-88.88, 30.4]];
const loop = [[-88.9, 30.39], [-88.89, 30.4], [-88.9, 30.39]];
const EM = String.fromCharCode(0x2014);

test("routeBounds: tight box, then padded", () => {
  assert.deepEqual(routeBounds(open), [[-88.9, 30.39], [-88.88, 30.4]]);
  const [[w, s], [e, n]] = routeBounds(open, 1.5);
  assert.ok(Math.abs((30.39 - s) * 111.32 - 1.5) < 0.001);
  assert.ok(Math.abs((n - 30.4) * 111.32 - 1.5) < 0.001);
  assert.ok(w < -88.9 && e > -88.88);
  // a degree of longitude is shorter than a degree of latitude here, so the pad is wider in degrees
  assert.ok(-88.9 - w > 30.39 - s);
});

test("inBounds", () => {
  const b = routeBounds(open, 1);
  assert.equal(inBounds(b, -88.89, 30.395), true);
  assert.equal(inBounds(b, -89.5, 30.395), false);
  assert.equal(inBounds(b, -88.89, 31), false);
});

test("isLoop", () => {
  assert.equal(isLoop(open), false);
  assert.equal(isLoop(loop), true);
});

test("routeMarks: an open route has a start and an end", () => {
  const fc = routeMarks(line(open));
  assert.deepEqual(fc.features.map((f) => f.properties.kind), ["line", "start", "end"]);
  assert.deepEqual(fc.features[1].geometry.coordinates, open[0]);
  assert.deepEqual(fc.features[2].geometry.coordinates, open[2]);
  assert.equal(fc.features[1].properties.label, "Start");
  assert.equal(fc.features[2].properties.label, "End");
});

test("routeMarks: a loop has one mark", () => {
  const fc = routeMarks(line(loop));
  assert.deepEqual(fc.features.map((f) => f.properties.kind), ["line", "start-end"]);
  assert.equal(fc.features[1].properties.label, "Start and end");
});

test("mapLegend never claims a direction the source does not show", () => {
  const known = mapLegend(line(open, { directionKnown: true }));
  assert.match(known, /green dot is the start, the red dot the end/);
  assert.match(known, /Arrows show the way it rolls/);
  const unknown = mapLegend(line(loop, { directionKnown: false }));
  assert.match(unknown, /starts and ends/);
  assert.match(unknown, /No arrows are drawn/);
  assert.ok(!unknown.includes("Arrows show"));
  assert.ok(!(known + unknown).includes(EM));
});

test("routeLayers: arrows only where the direction is known", () => {
  const ids = (o) => routeLayers({ source: "route", font: "noto", ...o }).map((l) => l.id);
  assert.ok(ids({ directionKnown: true }).includes("route-arrows"));
  assert.ok(!ids({ directionKnown: false }).includes("route-arrows"));
  for (const l of routeLayers({ source: "route", font: "noto", directionKnown: true, dark: true })) {
    assert.equal(l.source, "route");
    if (l.type === "symbol") assert.deepEqual(l.layout["text-font"], ["noto"]);
  }
  const light = routeLayers({ source: "r", font: "f", directionKnown: true, dark: false }).find((l) => l.id === "route-line");
  const dark = routeLayers({ source: "r", font: "f", directionKnown: true, dark: true }).find((l) => l.id === "route-line");
  assert.notEqual(light.paint["line-color"], dark.paint["line-color"]);
});

test("mapStyle", () => {
  const s = mapStyle({ baseLayers: [{ id: "a" }], glyphs: "g/{fontstack}/{range}.pbf", tilesUrl: "pmtiles://band", attribution: "credit" });
  assert.equal(s.version, 8);
  assert.equal(s.glyphs, "g/{fontstack}/{range}.pbf");
  assert.deepEqual(s.sources.basemap, { type: "vector", url: "pmtiles://band", attribution: "credit" });
  assert.deepEqual(s.layers, [{ id: "a" }]);
});

test("positionNote", () => {
  assert.match(positionNote({ inside: true, accuracy: 12.4 }), /good to about 40 feet/);
  assert.match(positionNote({ inside: true, accuracy: 12.4 }), /never leaves your phone/);
  assert.ok(!positionNote({ inside: true, accuracy: NaN }).includes("NaN"));
  assert.match(positionNote({ inside: false, accuracy: 5 }), /outside this map/);
});

test("the committed style layers use only the one font and no icons", () => {
  for (const flavor of ["light", "dark"]) {
    const layers = JSON.parse(readFileSync(new URL(`../site/map/layers-${flavor}.json`, import.meta.url), "utf8"));
    assert.ok(layers.length > 20);
    for (const l of layers) {
      if (l.source !== undefined) assert.equal(l.source, "basemap");
      for (const k of Object.keys(l.layout ?? {})) assert.ok(!k.startsWith("icon-"), `${l.id} ${k}`);
      if (l.layout?.["text-font"]) assert.deepEqual(l.layout["text-font"], ["noto"]);
    }
  }
});

test("every traced route gives marks and a legend", () => {
  const dir = new URL("../data/routes/", import.meta.url);
  for (const id of ["biloxi-main", "second-liners", "nereids"]) {
    const f = JSON.parse(readFileSync(new URL(`${id}.geojson`, dir), "utf8"));
    assert.ok(routeMarks(f).features.length >= 2);
    assert.ok(mapLegend(f).length > 10);
  }
});

test("routeBox: holds the padded box and is roomy both ways", async () => {
  const { routeBox, MAP_PAD_KM } = await import("../lib/map-data.mjs");
  const km = (b) => {
    const [[w, s], [e, n]] = b;
    return [(e - w) * 111.32 * Math.cos((((s + n) / 2) * Math.PI) / 180), (n - s) * 111.32];
  };
  for (const coords of [open, [[-88.84, 30.41], [-88.81, 30.413]], [[-88.9, 30.3], [-88.9, 30.36]]]) {
    const padded = routeBounds(coords, MAP_PAD_KM);
    const box = routeBox(coords);
    assert.ok(box[0][0] <= padded[0][0] + 1e-12 && box[0][1] <= padded[0][1] + 1e-12);
    assert.ok(box[1][0] >= padded[1][0] - 1e-12 && box[1][1] >= padded[1][1] - 1e-12);
    // room for an upright view (1.25 high per wide) and a wide view (1.6 wide per high) of the padded route
    const [wide, high] = km(box);
    const [pWide, pHigh] = km(padded);
    assert.ok(high >= Math.max(pHigh, pWide * 1.25) - 1e-6, `${wide} x ${high}`);
    assert.ok(wide >= Math.max(pWide, pHigh * 1.6) - 1e-6, `${wide} x ${high}`);
  }
});

test("mapLegend leaves the rings to the page, which can take that sentence away", () => {
  const text = mapLegend(line(open, { directionKnown: true }));
  assert.ok(!text.includes("rings"));
  assert.ok(!text.includes(EM));
});

test("ringLayers: a thin dashed line and a label along it, both from the ring source", async () => {
  const { ringLayers } = await import("../lib/map-data.mjs");
  const layers = ringLayers({ source: "rings", font: "noto", dark: false });
  assert.deepEqual(layers.map((l) => l.id), ["ring-lines", "ring-labels"]);
  for (const l of layers) assert.equal(l.source, "rings");
  const [lines, labels] = layers;
  assert.equal(lines.type, "line");
  assert.ok(Array.isArray(lines.paint["line-dasharray"]));
  assert.ok(lines.paint["line-width"] <= 2);
  assert.equal(labels.type, "symbol");
  assert.equal(labels.layout["symbol-placement"], "line");
  assert.deepEqual(labels.layout["text-field"], ["get", "label"]);
  assert.deepEqual(labels.layout["text-font"], ["noto"]);
  const dark = ringLayers({ source: "rings", font: "noto", dark: true });
  assert.notEqual(dark[0].paint["line-color"], lines.paint["line-color"]);
  assert.ok(!JSON.stringify(layers).includes(EM));
});

import { lotMarks, lotLayers } from "../lib/map-data.mjs";
import { mapLegend as legendOf, dropLotsLegend } from "../lib/map-legend.mjs";

test("lotMarks: a point per lot with its name; null when none", () => {
  const f = { geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] }, properties: { lots: { list: [{ id: 1, at: [1, 2], name: "A", metres: 40 }, { id: 2, at: [3, 4], name: "", metres: 90 }] } } };
  const m = lotMarks(f);
  assert.equal(m.features.length, 2);
  assert.deepEqual(m.features[1].geometry.coordinates, [3, 4]);
  assert.equal(m.features[0].properties.label, "A");
  assert.equal(lotMarks({ properties: {} }), null);
});

test("lotLayers: icon layer plus labels from zoom 15; dark differs", () => {
  const light = lotLayers({ source: "lots", font: "F", dark: false });
  const dark = lotLayers({ source: "lots", font: "F", dark: true });
  assert.equal(light.find((l) => l.id === "lot-labels").minzoom, 15);
  assert.equal(light[0].layout["icon-image"], "lot-square");
  assert.notDeepEqual(light, dark);
});

test("mapLegend names the lots, and the page can take that sentence away", () => {
  const f = { geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] }, properties: { directionKnown: true, lots: { list: [{ id: 1, at: [1, 1], name: "", metres: 40 }] } } };
  const text = legendOf(f);
  assert.ok(text.includes("P: parking lots in open map data (not checked)"));
  assert.ok(!dropLotsLegend(text).includes("parking lots"));
});

// The legend words stay in core (lib/map-legend.mjs); these are the sentences as they were.
test("map-legend gives the legend text it always has, for a loop and for a route with lots", () => {
  assert.equal(mapLegend(line(loop, { directionKnown: true })), "The green dot is where it starts and ends. Arrows show the way it rolls.");
  assert.equal(mapLegend(line(open, { directionKnown: false })), "The green dot is the start, the red dot the end. No arrows are drawn: which way round it runs is not published.");
  const lots = line(open, { directionKnown: true, boxedIn: { streets: [1] }, lots: { list: [{ id: 1 }] } });
  assert.equal(mapLegend(lots, { closures: true }),
    "The green dot is the start, the red dot the end. Arrows show the way it rolls. Orange streets are boxed in while the parade runs (an estimate)."
    + " Red dashes: other streets the city posted as closed or narrowed. P: parking lots in open map data (not checked).");
});

test("map-data no longer holds the legend words or isLoop", async () => {
  const data = await import("../lib/map-data.mjs");
  for (const n of ["isLoop", "mapLegend", "dropBoxedLegend", "dropClosureLegend", "dropLotsLegend", "CLOSURE_LEGEND", "LOTS_LEGEND"]) assert.equal(n in data, false, n);
});
