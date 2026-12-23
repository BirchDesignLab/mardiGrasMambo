import { test } from "node:test";
import assert from "node:assert/strict";
import { regionPacks } from "../lib/offline.mjs";
import { regionsView } from "../lib/views.mjs";

// build.json lists a division's maps and the map code; its own data pack is implied by its id.
const needs = {
  coast: ["map:g1", "mapcode"],
  nola: ["map:g2", "mapcode"],
};
const packs = {
  "region:plain": { files: [["data/r/plain/events.json", "h", 1000]] },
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
const view = (over = {}) => regionsView({ regions, current: "coast", config: { name: "Mambo" }, packs, needs, built: "2027-01-10T12:00:00Z", timeZone: "America/Chicago", ...over });

test("regionPacks: a region's list first, then its route maps and the map code, each once", () => {
  assert.deepEqual(regionPacks({ needs, packs, id: "coast" }), ["region:coast", "map:g1", "mapcode"]);
  assert.deepEqual(regionPacks({ needs, packs, id: "nola" }), ["region:nola", "map:g2", "mapcode"]);
  assert.deepEqual(regionPacks({ needs, packs, id: "plain" }), ["region:plain"], "a division with parades and no map");
  assert.deepEqual(regionPacks({ needs, packs, id: "none" }), []);
  assert.deepEqual(regionPacks({}), []);
});

test("picker: a place not saved says so and offers Save for no signal with its size, beside the link to its towns", () => {
  const h = view();
  assert.match(h, /Not saved on this phone\./);
  assert.match(h, /data-action="save-packs" data-region="nola" data-packs="region:nola map:g2 mapcode">Save for no signal, 3.1 MB<\/button>/);
  assert.match(h, /href="#\/r\/coast\/towns" aria-current="true"/);
  assert.match(h, /href="#\/r\/nola\/towns">/);
});

test("picker: the list saved but not its maps offers the maps only", () => {
  const h = view({ saved: ["region:coast"] });
  assert.match(h, /The list is saved\. The route maps are not\./);
  assert.match(h, /aria-label="Save the maps for no signal, 2\.1 MB, Mississippi Coast"/);
  assert.match(h, /data-packs="map:g1 mapcode">Save the maps for no signal, 2.1 MB<\/button>/);
});

test("picker: a saved street map counts only for its own region, and the next save skips it", () => {
  const saved = ["region:coast", "map:g1", "mapcode", "region:nola"];
  const h = view({ saved, needs: { ...needs, coast: ["map:g1", "map:g2", "mapcode"] } });
  assert.match(h, /The list is saved\. Not all maps are saved\.[\s\S]*?data-region="coast" data-packs="map:g2"/);
  assert.match(h, /The list is saved\. The route maps are not\.[\s\S]*?data-region="nola" data-packs="map:g2"/);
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
  assert.match(view(), /Choose a region to save its schedule on this phone\. Save maps separately for no signal\./);
});

test("picker: progress while saving says about how much is left", () => {
  const h = view({ saving: ["map:g2"], progress: { pack: "map:g2", done: 1, total: 3, bytesLeft: 1500000 } });
  assert.match(h, /Saving for no signal\. About 1\.5 MB left\./);
  assert.match(view({ saving: ["map:g2"], progress: { pack: "map:g1", bytesLeft: 9 } }), /Saving for no signal\.<\/p>/);
});

import { guessRegion, suggestion } from "../lib/regions.mjs";
import { regionBoxes } from "../lib/region-split.mjs";

const boxed = [
  { id: "coast", slug: "coast", name: "Mississippi Coast", count: 2, box: [-89.4, 30.2, -88.4, 30.6] },
  { id: "mobile", slug: "mobile", name: "Mobile and Baldwin County", count: 1, box: [-88.2, 30.2, -87.6, 30.8] },
  { id: "bare", slug: "bare", name: "No Box", count: 1 },
];

test("guessRegion: the region whose box holds the position; else the nearest within 40 miles; else nothing", () => {
  const inMobile = guessRegion({ regions: boxed, lat: 30.69, lon: -88.05 });
  assert.equal(inMobile.region.id, "mobile");
  assert.equal(inMobile.inside, true);
  const near = guessRegion({ regions: boxed, lat: 30.69, lon: -88.0 + 0.62 }); // just east of Mobile's box
  assert.equal(near.region.id, "mobile");
  assert.equal(near.inside, false);
  assert.ok(near.miles > 0 && near.miles <= 40);
  assert.equal(guessRegion({ regions: boxed, lat: 40.7, lon: -74 }), null);
  assert.equal(guessRegion({ regions: [boxed[2]], lat: 30.4, lon: -88.9 }), null, "a region with no box is never guessed");
});

test("suggestion: in, near and none, in feet-and-miles words, offered not forced", () => {
  assert.deepEqual(suggestion(guessRegion({ regions: boxed, lat: 30.69, lon: -88.05 })), { kind: "offer", path: "mobile", name: "Mobile and Baldwin County", text: "You look to be in Mobile and Baldwin County. Show Mobile and Baldwin County?" });
  const near = suggestion({ region: boxed[1], inside: false, miles: 12.3 });
  assert.match(near.text, /^You look to be about 12\.3 miles from Mobile and Baldwin County\. Show Mobile and Baldwin County\?$/);
  assert.equal(suggestion(null).kind, "none");
});

test("picker: Suggest my place appears only when regions have boxes; the offer has Yes and No and never switches", () => {
  const withBoxes = regionsView({ regions: boxed.slice(0, 2), current: "coast", config: { name: "Mambo" } });
  assert.match(withBoxes, /data-action="suggest-region">Suggest my place/);
  assert.match(withBoxes, /stays on this phone and works with no signal/);
  assert.doesNotMatch(regionsView({ regions: [boxed[2]], current: null, config: { name: "Mambo" } }), /Suggest my place/);
  const offer = regionsView({ regions: boxed.slice(0, 2), current: "coast", config: { name: "Mambo" }, suggest: suggestion(guessRegion({ regions: boxed, lat: 30.69, lon: -88.05 })) });
  assert.match(offer, /You look to be in Mobile and Baldwin County\. Show Mobile and Baldwin County\?/);
  assert.match(offer, /data-action="suggest-yes" data-path="mobile">Yes, show Mobile and Baldwin County<\/button><button type="button" data-action="suggest-no">No<\/button>/);
});

test("regionBoxes: each region's routes padded about 3.5 miles; a region with no drawn route has none", () => {
  const events = [{ id: "a", region: "r1", route: { group: "g" }, seasons: {} }, { id: "b", region: "r2", route: { group: "none" }, seasons: {} }];
  const routeFeatures = { g: { geometry: { coordinates: [[-88.9, 30.39], [-88.8, 30.41]] } } };
  assert.deepEqual(regionBoxes(events, routeFeatures), { r1: [-88.95, 30.34, -88.75, 30.46] });
});
