import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeBounds, mapStyle } from "../lib/map-data.mjs";
import { isLoop } from "../lib/map-legend.mjs";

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

test("isLoop", () => {
  assert.equal(isLoop(open), false);
  assert.equal(isLoop(loop), true);
});

test("mapStyle", () => {
  const s = mapStyle({ baseLayers: [{ id: "a" }], glyphs: "g/{fontstack}/{range}.pbf", tilesUrl: "pmtiles://band", attribution: "credit" });
  assert.equal(s.version, 8);
  assert.equal(s.glyphs, "g/{fontstack}/{range}.pbf");
  assert.deepEqual(s.sources.basemap, { type: "vector", url: "pmtiles://band", attribution: "credit" });
  assert.deepEqual(s.layers, [{ id: "a" }]);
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
