import { test } from "node:test";
import assert from "node:assert/strict";
import { tintColour, tintDark } from "../lib/map-tint.mjs";

test("tintColour: greys turn purple at the same lightness; colours, black and see-through stay", () => {
  assert.equal(tintColour("#1f1f1f"), "#1e1826");
  assert.equal(tintColour("#30C573"), "#30c573");
  assert.equal(tintColour("#000000"), "#000000");
  assert.equal(tintColour("rgba(0, 0, 0, 0.5)"), "rgba(0, 0, 0, 0.5)");
  assert.equal(tintColour("grassland"), "grassland");
});

test("tintColour: dim label text is lifted so it reads at night", () => {
  const lifted = tintColour("#525252", true);
  assert.notEqual(lifted, tintColour("#525252"));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(lifted.slice(i, i + 2), 16));
  assert.ok((Math.max(r, g, b) + Math.min(r, g, b)) / 510 >= 0.6);
});

test("tintDark: only paint colours change, inside expressions too", () => {
  const layers = [
    { id: "earth", type: "fill", paint: { "fill-color": "#1f1f1f", "fill-opacity": 1 } },
    { id: "roads", type: "line", filter: ["==", "kind", "minor"], paint: { "line-color": ["interpolate", ["linear"], ["zoom"], 11, "#3d3d3d", 16, "#333333"] } },
    { id: "label", type: "symbol", layout: { "text-field": "name" }, paint: { "text-color": "#525252", "text-halo-color": "#1f1f1f" } },
    { id: "bare", type: "background" },
  ];
  const out = tintDark(layers);
  assert.equal(out[0].paint["fill-color"], "#1e1826");
  assert.equal(out[0].paint["fill-opacity"], 1);
  assert.deepEqual(out[1].filter, layers[1].filter);
  assert.deepEqual(out[1].paint["line-color"].slice(0, 4), ["interpolate", ["linear"], ["zoom"], 11]);
  assert.notEqual(out[1].paint["line-color"][4], "#3d3d3d");
  assert.notEqual(out[2].paint["text-color"], tintColour("#525252"));
  assert.equal(out[2].paint["text-halo-color"], "#1e1826");
  assert.deepEqual(out[3], layers[3]);
});
