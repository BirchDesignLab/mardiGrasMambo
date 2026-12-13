import { test } from "node:test";
import assert from "node:assert/strict";
import { parkedMap } from "../lib/offline.mjs";
import { parkedView, fixAgeText, fixAgeLine, STALE_FIX_MS } from "../lib/tools.mjs";

const build = {
  mapBounds: { east: [-88.95, 30.35, -88.8, 30.45], west: [-89.2, 30.3, -89.0, 30.4] },
  packs: { "map:east": { files: [["map/g/east.aaaaaaaa.pmtiles", "x", 1]] }, "map:west": { files: [["map/g/west.bbbbbbbb.pmtiles", "x", 1]] } },
};
const car = { lat: 30.4, lon: -88.9 };

test("parkedMap: the saved pack that holds the car is ready, with its bounds and file", () => {
  const m = parkedMap({ build, saved: ["map:east", "mapcode"], point: car });
  assert.deepEqual(m, { state: "ready", group: "east", bounds: build.mapBounds.east, path: "map/g/east.aaaaaaaa.pmtiles" });
});

test("parkedMap: a pack that holds the car but is not saved (or has no map code) is unsaved, never ready", () => {
  assert.equal(parkedMap({ build, saved: [], point: car }).state, "unsaved");
  assert.equal(parkedMap({ build, saved: ["map:east"], point: car }).state, "unsaved");
  assert.equal(parkedMap({ build, saved: ["map:west", "mapcode"], point: car }).state, "unsaved");
});

test("parkedMap: no pack holds the car, or the build has no map: none", () => {
  assert.equal(parkedMap({ build, saved: ["map:east", "mapcode"], point: { lat: 40, lon: -100 } }).state, "none");
  assert.equal(parkedMap({ build: {}, saved: ["map:east", "mapcode"], point: car }).state, "none");
});

test("parkedMap: with no car and no position, a saved pack shows only when the position cannot be found (a tap saves the car)", () => {
  assert.equal(parkedMap({ build, saved: ["map:west", "mapcode"] }).state, "none");
  assert.equal(parkedMap({ build, saved: ["map:west", "mapcode"], any: true }).group, "west");
  assert.equal(parkedMap({ build, saved: [], any: true }).state, "none");
});

const ready = { state: "ready", bounds: build.mapBounds.east };

test("parkedView: a ready map has the block, both center buttons and the tap line", () => {
  const html = parkedView({ spot: car, map: ready, here: { lat: 30.401, lon: -88.9, accuracy: 10 } });
  assert.ok(html.includes("data-parked-map"));
  assert.ok(html.includes('data-action="map-me"') && html.includes('data-action="map-car"'));
  assert.ok(html.includes("Tap the map to move the car pin."));
  assert.ok(html.includes("Spot saved"));
});

test("parkedView: no car yet, the map says to tap where it is; the car button is off", () => {
  const html = parkedView({ spot: null, map: ready });
  assert.ok(html.includes("Tap the map where your car is to save it."));
  assert.match(html, /data-action="map-car" disabled/);
});

test("parkedView: an unsaved region links to the picker and keeps the distance and arrow; no empty map", () => {
  const html = parkedView({ spot: car, map: { state: "unsaved" }, here: { lat: 30.41, lon: -88.9, accuracy: 10 } });
  assert.ok(html.includes('href="#/regions"') && html.includes("Save this region for the map"));
  assert.ok(!html.includes("data-parked-map"));
  assert.ok(html.includes("in a straight line"));
});

test("parkedView: no permission keeps the car and says the position is not on the map; the help panel can promise the pin", () => {
  const html = parkedView({ spot: car, map: ready, problem: "denied" });
  assert.ok(html.includes("data-parked-map"));
  assert.ok(html.includes("Your position is not shown on the map."));
  assert.ok(html.includes("You can still save the spot by tapping the map."));
  assert.ok(!parkedView({ spot: null, problem: "denied" }).includes("tapping the map"));
});

test("parkedView: a position outside the saved map is said, not drawn", () => {
  assert.ok(parkedView({ spot: car, map: ready, here: { lat: 31.5, lon: -88.9, accuracy: 10 } }).includes("outside the saved map"));
});

test("parkedView: a stale fix shows its age; a fresh one says nothing", () => {
  const here = { lat: 30.401, lon: -88.9, accuracy: 10 };
  assert.match(parkedView({ spot: car, here, fixAge: 5 * 60000 }), /class="warn" data-fix-age>Position found about 5 minutes ago\. Distances may be off/);
  assert.match(parkedView({ spot: car, here, fixAge: STALE_FIX_MS - 1 }), /class="credit" data-fix-age>Position found 60 seconds ago\./);
  assert.match(parkedView({ spot: car, here, fixAge: 3000 }), /Position found just now\./);
  assert.equal(fixAgeLine(25000), "Position found 25 seconds ago.");
  assert.equal(fixAgeText(60000), "1 minute");
  assert.equal(fixAgeText(2 * 3600000), "2 hours");
});

test("parkedView: undo shows after a pin; a failed map says so and keeps the page", () => {
  assert.ok(parkedView({ spot: car, map: ready, undo: true }).includes('data-action="park-undo"'));
  assert.ok(!parkedView({ spot: car, map: ready }).includes("park-undo"));
  const failed = parkedView({ spot: car, map: { state: "failed" } });
  assert.ok(failed.includes("The map could not be loaded") && !failed.includes("data-parked-map"));
});

test("parkedMap: with no position, a tap starts in the person's own region when its map is saved", () => {
  const saved = ["map:east", "map:west", "mapcode"];
  assert.equal(parkedMap({ build, saved, any: true }).group, "east");
  assert.equal(parkedMap({ build, saved, any: true, prefer: ["west"] }).group, "west");
  assert.equal(parkedMap({ build, saved: ["map:east", "mapcode"], any: true, prefer: ["west"] }).group, "east", "an unsaved preferred pack is passed over");
});

test("parkedMap: a spot no map holds is outside, not unsaved; no maps at all is plain none", () => {
  const far = parkedMap({ build, saved: [], point: { lat: 40, lon: -100 } });
  assert.deepEqual(far, { state: "none", outside: true });
  assert.deepEqual(parkedMap({ build: {}, saved: [], point: car }), { state: "none" });
});

test("parkedView: unsaved says the map for this area is not saved; outside says no map covers it", () => {
  assert.ok(parkedView({ spot: car, map: { state: "unsaved" } }).includes("The map for this area is not saved on this phone."));
  const out = parkedView({ spot: car, map: { state: "none", outside: true } });
  assert.ok(out.includes("outside the areas the maps cover") && !out.includes("Save this region"));
});

test("parkedView: the ring is labeled with the real accuracy in feet, and drawn at a visible minimum", () => {
  const html = parkedView({ spot: car, map: ready, here: { lat: 30.401, lon: -88.9, accuracy: 8 } });
  assert.match(html, /The ring on the map shows how sure your phone is: within about 30 feet\. It is never drawn smaller than a thumb/);
  assert.ok(!parkedView({ spot: car, map: ready, here: { lat: 31.5, lon: -88.9, accuracy: 8 } }).includes("The ring on the map"), "no ring label when the position is off the map");
});
