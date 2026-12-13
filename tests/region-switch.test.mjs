import { test } from "node:test";
import assert from "node:assert/strict";
import { regionPacks } from "../lib/offline.mjs";
import { regionsView } from "../lib/views.mjs";

const needs = {
  a: ["region:coast", "map:g1", "mapcode"],
  b: ["region:coast"],
  c: ["region:nola", "map:g2", "mapcode"],
};
const index = { a: "coast", b: "coast", c: "nola" };
const packs = {
  "region:coast": { files: [["data/r/coast/events.json", "h", 3000]] },
  "region:nola": { files: [["data/r/nola/events.json", "h", 2000]] },
  "map:g1": { files: [["map/g/g1.aaaaaaaa.pmtiles", "h", 1500000]] },
  "map:g2": { files: [["map/g/g2.bbbbbbbb.pmtiles", "h", 2500000]] },
  mapcode: { files: [["map.mjs", "h", 600000]] },
};
const regions = [
  { id: "coast", slug: "coast", name: "Mississippi Coast", count: 2, first: null, last: null },
  { id: "nola", slug: "nola", name: "New Orleans area", count: 1, first: null, last: null },
];
const view = (over = {}) => regionsView({ regions, current: "coast", config: { name: "Mambo" }, packs, needs, index, built: "2027-01-10T12:00:00Z", timeZone: "America/Chicago", ...over });

test("regionPacks: a region's list first, then its route maps and the map code, each once", () => {
  assert.deepEqual(regionPacks({ needs, index, id: "coast" }), ["region:coast", "map:g1", "mapcode"]);
  assert.deepEqual(regionPacks({ needs, index, id: "nola" }), ["region:nola", "map:g2", "mapcode"]);
  assert.deepEqual(regionPacks({ needs, index, id: "none" }), []);
  assert.deepEqual(regionPacks({}), []);
});

test("picker: a place not saved says so and offers Save for no signal with its size; Show this region stays", () => {
  const h = view();
  assert.match(h, /Not saved on this phone\./);
  assert.match(h, /data-action="save-packs" data-region="nola" data-packs="region:nola map:g2 mapcode">Save for no signal, 3.1 MB<\/button>/);
  assert.match(h, /Showing now/);
  assert.match(h, /Show this region/);
  assert.match(h, /href="#\/r\/nola"/);
});

test("picker: the list saved but not its maps offers the maps only", () => {
  const h = view({ saved: ["region:coast"] });
  assert.match(h, /The list is saved\. The route maps are not\./);
  assert.match(h, /data-packs="map:g1 mapcode">Save the maps for no signal, 2.1 MB<\/button>/);
});

test("picker: everything saved says all saved, with the size and the list's date, and no button for it", () => {
  const h = view({ saved: ["region:coast", "map:g1", "mapcode"] });
  assert.match(h, /All saved on this phone, 2.1 MB, list from Sun, Jan 10\./);
  assert.doesNotMatch(h, /data-region="coast"/);
});

test("picker: a place being saved says so and has no button", () => {
  const h = view({ saving: ["map:g2"] });
  assert.match(h, /Saving for no signal\./);
  assert.doesNotMatch(h, /data-region="nola"/);
});

test("picker: no em dash, no metres", () => {
  const h = view();
  assert.ok(!h.includes(String.fromCharCode(0x2014)));
});

test("picker: one saved line per place, the list and the maps in the same words", () => {
  const h = view({ saved: ["region:coast"] });
  assert.doesNotMatch(h, /saved on this phone<\/span>/, "the card's own line no longer says saved when the status line does");
  assert.equal((h.match(/class="sub region-keep"/g) ?? []).length, 2);
  assert.match(view(), /Picking a place saves its list, so it opens with no signal\. Its route maps are saved with Save for no signal\./);
});

test("picker: progress while saving says about how much is left", () => {
  const h = view({ saving: ["map:g2"], progress: { pack: "map:g2", done: 1, total: 3, bytesLeft: 1500000 } });
  assert.match(h, /Saving for no signal\. About 1\.5 MB left\./);
  assert.match(view({ saving: ["map:g2"], progress: { pack: "map:g1", bytesLeft: 9 } }), /Saving for no signal\.<\/p>/);
});
