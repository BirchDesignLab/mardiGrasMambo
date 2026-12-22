import { test } from "node:test";
import assert from "node:assert/strict";
import { parkedMap } from "../lib/offline.mjs";
import { parkedLive, parkedView, readSpot, fixAgeText, fixAgeLine, STALE_FIX_MS } from "../lib/tools.mjs";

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

test("My car: one map host, the pin tools, and nothing that says a tap moves the car", () => {
  const html = parkedView({ spot: car, map: ready, here: { lat: 30.401, lon: -88.9, accuracy: 10 } });
  assert.equal(html.split('data-map-host="car"').length, 2);
  assert.ok(html.includes("Spot saved") && html.includes('data-action="park-here"') && html.includes('data-action="park-clear"'));
  assert.ok(!/tap the map/i.test(html));
});

test("My car: no car yet, the map is still there to pin by hand", () => {
  const html = parkedView({ spot: null, map: ready });
  assert.ok(html.includes('data-map-host="car"') && html.includes("Use Pin my car under the map"));
  assert.ok(!html.includes("park-clear"));
});

test("My car: the reminder goes with the pin, escaped, and only a string is read back", () => {
  assert.match(parkedView({ spot: car, note: 'Level 2 "B"' }), /value="Level 2 &quot;B&quot;"/);
  assert.equal(readSpot({ lat: 30, lon: -88, note: "Level 2" }).note, "Level 2");
  assert.ok(!("note" in readSpot({ lat: 30, lon: -88, note: 7 })));
});

test("My car: an unsaved region links to the picker and keeps the map, distance and arrow", () => {
  const html = parkedView({ spot: car, map: { state: "unsaved" }, here: { lat: 30.41, lon: -88.9, accuracy: 10 } });
  assert.ok(html.includes('data-map-unsaved') && html.includes('href="#/regions"') && html.includes("Save this region for the map"));
  assert.ok(html.includes('data-map-host="car"') && html.includes("in a straight line"));
});

test("My car: no permission keeps the car and its map; the panel says the pin works by hand", () => {
  const html = parkedView({ spot: car, map: ready, problem: "denied" });
  assert.ok(html.includes("Spot saved") && html.includes('data-map-host="car"'));
  assert.ok(html.includes("You can still pin your car on the map by hand."));
});

test("My car: a reading too broad for the distance points nowhere", () => {
  const near = { lat: 30.4005, lon: -88.9 };
  assert.match(parkedLive({ spot: car, here: { ...near, accuracy: 600 } }), /too broad to point the way/);
  assert.ok(!parkedLive({ spot: car, here: { ...near, accuracy: 600 }, heading: 10 }).includes("parked-arrow"));
  assert.match(parkedLive({ spot: car, here: { lat: 31.5, lon: -88.9, accuracy: 600 } }), /in a straight line/);
});

test("My car: an old reading keeps its age and loses the arrow", () => {
  const here = { lat: 30.41, lon: -88.9, accuracy: 10 };
  assert.ok(parkedLive({ spot: car, here, heading: 10 }).includes("parked-arrow"));
  const old = parkedLive({ spot: car, here, heading: 10, fixAge: 5 * 60000 });
  assert.ok(!old.includes("parked-arrow") && old.includes("about 5 minutes ago"));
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

test("My car: Put the pin back shows only after a change", () => {
  assert.ok(parkedView({ spot: car, map: ready, undo: true }).includes('data-action="park-undo"'));
  assert.ok(!parkedView({ spot: car, map: ready }).includes("park-undo"));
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
  assert.ok(parkedView({ spot: car, map: { state: "unsaved" } }).includes("The streets here are not saved on this phone."));
  const out = parkedView({ spot: car, map: { state: "none", outside: true } });
  assert.ok(out.includes("outside the areas the maps cover") && !out.includes("Save this region"));
});
