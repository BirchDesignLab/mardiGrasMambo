import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KINDS } from "../lib/nearby-places.mjs";

// The QGIS plugin has its own copy of the kinds of place (plain Python, no shared code). Keep the two lists the same.
test("the plugin's kinds are the same kinds, in the same order, with the same labels and groups as the page's", () => {
  const py = readFileSync(new URL("../qgis/plugin/mardi_gras_tools/core.py", import.meta.url), "utf8");
  const block = py.slice(py.indexOf("KINDS = {"), py.indexOf("SERVERS = ["));
  const found = [...block.matchAll(/^    "([a-z]+)": \("([^"]+)", "([^"]+)"/gm)].map((m) => ({ kind: m[1], label: m[2], group: m[3] }));
  const js = Object.entries(KINDS).map(([kind, v]) => ({ kind, label: v.label, group: v.group }));
  assert.deepEqual(found, js);
});
