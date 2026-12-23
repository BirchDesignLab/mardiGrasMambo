import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { featurePacks, installHint, needsReload, packsToSave, bytesToFetch, listDate, mapPackOf, seriesNeeds, linkSave, wireBytes } from "../lib/offline.mjs";
import { gzipSync } from "node:zlib";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { savedList } from "../lib/ready.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { needsFor } from "../lib/packs.mjs";
import { seasonRoutes } from "../lib/occurrences.mjs";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

test("installHint: iPhone and iPad Safari in a tab", () => {
  assert.equal(installHint({ userAgent: IPHONE, standalone: false }), "ios");
  assert.equal(installHint({ userAgent: IPAD, standalone: undefined }), "ios");
});

test("installHint: nothing once on the home screen", () => {
  assert.equal(installHint({ userAgent: IPHONE, standalone: true }), null);
});

test("installHint: nothing on Android or desktop", () => {
  assert.equal(installHint({ userAgent: ANDROID, standalone: false }), null);
  assert.equal(installHint({ userAgent: DESKTOP, standalone: false }), null);
  assert.equal(installHint({ userAgent: undefined, standalone: false }), null);
});

test("needsReload", () => {
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: "b" }), true);
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: "a" }), false);
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: null }), false);
  assert.equal(needsReload({ currentVersion: undefined, fetchedVersion: "b" }), false);
  assert.equal(needsReload({ currentVersion: "", fetchedVersion: "b" }), false);
});

// A build in shape S1: packs of [path, sha256, bytes]. `needs` is what each series needs, as seriesNeeds gives it
// (build.json lists the maps per division).
const build = {
  version: "aaaaaaaaaaaa", built: "2026-01-30T15:00:00.000Z",
  packs: {
    core: { files: [["index.html", "h0", 100]] },
    "region:ms-coast": { files: [["data/r/ms-coast/events.json", "h1", 4000], ["data/r/ms-coast/routes.json", "h2", 1000]] },
    "region:la-nola": { files: [["data/r/la-nola/events.json", "h3", 5000]] },
    "map:biloxi-main": { files: [["map/g/biloxi-main.1a2b3c4d.pmtiles", "h4", 240000]] },
    "map:gulfport": { files: [["map/g/gulfport.0f0f0f0f.pmtiles", "h5", 300000]] },
    mapcode: { files: [["map.mjs", "h6", 9000], ["vendor/maplibre/maplibre-gl.mjs", "h7", 1100000]] },
    admin: { files: [["admin/app.mjs", "h8", 21000]] },
  },
};
const needs = {
  "biloxi-kings": ["region:ms-coast", "map:biloxi-main", "mapcode"],
  "no-route": ["region:ms-coast"],
  rex: ["region:la-nola"],
};
const kings = { id: "biloxi-kings", routeGroup: "biloxi-main" };

const LINK = { region: "ms-coast", needs: ["region:ms-coast", "map:biloxi", "mapcode"], packs: { "region:ms-coast": { files: [["data/r/ms-coast/events.json", "h", 4000]] }, "map:biloxi": { files: [["map/g/biloxi.0.pmtiles", "h", 1000]] }, mapcode: { files: [["map.mjs", "h", 100]] } } };

test("linkSave: a parade's link offers its region's guide first, then its streets; a list's link the guide alone", () => {
  const offer = linkSave(LINK);
  assert.deepEqual([offer.state, offer.left, offer.map], ["offer", ["region:ms-coast", "map:biloxi", "mapcode"], true]);
  assert.equal(offer.bytes, 4000 * 0.25 + 1000 + 100 * 0.32);
  const list = linkSave({ ...LINK, needs: [] });
  assert.deepEqual([list.state, list.left, list.map], ["offer", ["region:ms-coast"], false]);
});

test("linkSave: the guide is saved only when the worker says so or has gone on to the streets", () => {
  const all = ["region:ms-coast", "map:biloxi", "mapcode"];
  const at = (x) => linkSave({ ...LINK, ...x }).state;
  assert.equal(at({ saving: all }), "guide");
  assert.equal(at({ saving: all, progress: { pack: "region:ms-coast", done: 1, total: 5 } }), "guide");
  assert.equal(at({ saving: all, progress: { pack: "feature:weather", done: 1, total: 1 } }), "guide", "another save's progress says nothing about the guide");
  assert.equal(at({ saving: all, progress: { pack: "map:biloxi", done: 0, total: 1 } }), "streets");
  assert.equal(at({ saved: all }), "saved");
  for (const trouble of ["failed", "full", "unknown"]) {
    assert.equal(at({ trouble }), trouble);
    assert.equal(at({ trouble, saved: ["region:ms-coast"] }), "guide-only", "a lost map never takes back the guide");
  }
  assert.equal(at({ saved: ["region:ms-coast"] }), "guide-saved", "streets nobody asked for did not fail");
  assert.deepEqual(linkSave({ ...LINK, saved: ["region:ms-coast"], trouble: "full" }).left, ["map:biloxi", "mapcode"], "the retry asks for the streets alone");
  assert.equal(at({ canStore: false }), "cannot");
  assert.equal(at({ canStore: false, saved: all }), "saved");
});

test("wireBytes: about what each region costs to download, never much under", () => {
  const { files } = planBuild({ ...readBuildInputs("."), builtIso: "2026-12-22T12:00:00Z" });
  const { packs } = JSON.parse(files.get("build.json"));
  for (const id of Object.keys(packs).filter((p) => p.startsWith("region:"))) {
    const real = packs[id].files.reduce((n, [p]) => n + gzipSync(files.get(p)).length, 0);
    const about = wireBytes([id], packs);
    if (real > 4000) assert.ok(about > real * 0.9 && about < real * 2, `${id}: ${about} for ${real}`);
  }
});

test("packsToSave: a pick saves the region's data, and nothing it already has", () => {
  assert.deepEqual(packsToSave({ via: "pick", region: "ms-coast", saved: [] }), ["region:ms-coast"]);
  assert.deepEqual(packsToSave({ via: "pick", region: "ms-coast", saved: ["region:ms-coast"] }), []);
});

test("packsToSave: opening a parade in the home region saves its map and the map code", () => {
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: kings, needs, saved: ["region:ms-coast"] }), ["map:biloxi-main", "mapcode"]);
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: kings, needs, saved: ["region:ms-coast", "mapcode"] }), ["map:biloxi-main"]);
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: kings, needs, saved: ["map:biloxi-main", "mapcode"] }), []);
  // Never the region itself: a removed region stays removed.
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: kings, needs, saved: [] }), ["map:biloxi-main", "mapcode"]);
  assert.deepEqual(packsToSave({ via: "only", region: "ms-coast", row: kings, needs, saved: [] }), ["map:biloxi-main", "mapcode"]);
  // A series with no map, or one the build does not list, saves nothing.
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: { id: "no-route" }, needs, saved: [] }), []);
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: { id: "unknown" }, needs, saved: [] }), []);
  assert.deepEqual(packsToSave({ via: "home", region: "ms-coast", row: kings, needs: undefined, saved: [] }), []);
});

test("packsToSave: a parade in a place saved earlier (not home) saves its map too", () => {
  assert.deepEqual(packsToSave({ via: "link", region: "ms-coast", row: kings, needs, saved: ["region:ms-coast"] }), ["map:biloxi-main", "mapcode"]);
});

test("packsToSave: anything reached by a link saves nothing", () => {
  assert.deepEqual(packsToSave({ via: "link", region: "ms-coast", row: kings, needs, saved: [] }), []);
  assert.deepEqual(packsToSave({ via: "link", region: "ms-coast", saved: [] }), []);
  assert.deepEqual(packsToSave({ via: "link", region: "la-nola", row: kings, needs, saved: ["region:ms-coast"] }), []);
});

test("featurePacks: the left-out feature packs of flags on for this phone", () => {
  const packs = { core: {}, "feature:my-block": {}, "feature:display": {}, "region:a": {} };
  assert.deepEqual(featurePacks({ packs, flags: { "my-block": true, display: false } }), ["feature:my-block"]);
  assert.deepEqual(featurePacks({ packs, flags: { "my-block": true, display: true } }), ["feature:display", "feature:my-block"]);
  assert.deepEqual(featurePacks({ packs: { core: {} }, flags: { "my-block": true } }), []);
  assert.deepEqual(featurePacks({ packs, flags: {} }), []);
});

test("bytesToFetch: the bytes of packs not yet saved, a shared file counted once", () => {
  assert.equal(bytesToFetch(["map:biloxi-main", "mapcode"], build.packs, []), 240000 + 9000 + 1100000);
  assert.equal(bytesToFetch(["map:biloxi-main", "mapcode"], build.packs, ["mapcode"]), 240000);
  assert.equal(bytesToFetch(["map:biloxi-main"], build.packs, ["map:biloxi-main"]), 0);
  const shared = { a: { files: [["x", "h", 10], ["y", "h", 5]] }, b: { files: [["x", "h", 10], ["z", "h", 1]] }, c: { files: [["z", "h", 1]] } };
  assert.equal(bytesToFetch(["a", "b"], shared, []), 16);
  assert.equal(bytesToFetch(["a", "b"], shared, ["c"]), 15, "a file a saved pack already holds is not fetched again");
  assert.equal(bytesToFetch(["nope"], build.packs, []), 0);
  assert.equal(bytesToFetch(["mapcode"], undefined, []), 0);
});

test("listDate: the build day where the parades are", () => {
  assert.equal(listDate("2026-01-30T15:00:00.000Z", "America/Chicago"), "Fri, Jan 30");
  assert.equal(listDate("2026-01-31T03:00:00.000Z", "America/Chicago"), "Fri, Jan 30", "evening in Chicago is the next day in UTC");
  assert.equal(listDate("2026-01-31T03:00:00.000Z", "UTC"), "Sat, Jan 31");
  assert.equal(listDate("not a date", "UTC"), "");
  assert.equal(listDate(undefined, "UTC"), "");
});

test("mapPackOf: a series' map is the pack of its route group, when its needs list it", () => {
  assert.deepEqual(mapPackOf(build, kings, needs), { group: "biloxi-main", path: "map/g/biloxi-main.1a2b3c4d.pmtiles" });
  assert.equal(mapPackOf(build, { id: "no-route", routeGroup: "biloxi-main" }, needs), null, "not in its needs");
  assert.equal(mapPackOf(build, { id: "biloxi-kings", routeGroup: "gulfport" }, needs), null, "a group its needs do not list");
  assert.equal(mapPackOf(build, { id: "biloxi-kings", routeGroup: null }, needs), null);
  // A build with no packs or needs (before the pack manifest) has no map.
  assert.equal(mapPackOf({ version: "x", built: "y" }, kings, needs), null);
  assert.equal(mapPackOf({ ...build, packs: {} }, kings, needs), null);
});

// The worker side is tested in tests/sw.test.mjs; the page side is driven in a real browser (scripts/ci/offline-drill.mjs, phone.mjs).
const page = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");

// Loads site/offline.mjs as the built page has it, with its lib import pointed at lib/offline.mjs.
async function loadPageOffline() {
  const lib = new URL("../lib/offline.mjs", import.meta.url).href;
  const src = page("offline.mjs").replace('"./lib/offline.mjs"', JSON.stringify(lib));
  return import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}#${Math.random()}`);
}

test("page: a newer copy already installing when the page registers still brings the update bar", async (t) => {
  const posted = [];
  const installing = new EventTarget();
  installing.state = "installing";
  installing.postMessage = (m) => posted.push(m);
  const reg = new EventTarget();
  reg.installing = installing;
  reg.waiting = null;
  reg.update = async () => {};
  const sw = new EventTarget();
  sw.controller = null;
  sw.register = async () => reg;
  sw.ready = new Promise(() => {});
  const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "navigator", { value: { serviceWorker: sw }, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true, writable: true });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "navigator", saved); else delete globalThis.navigator;
    if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow); else delete globalThis.window;
  });
  const { initOffline } = await loadPageOffline();
  const state = initOffline({ build: { version: "v1" }, onChange: () => {} });
  await new Promise((r) => setTimeout(r, 0));
  // It finishes installing after register resolved: no new updatefound comes.
  installing.state = "installed";
  reg.waiting = installing;
  reg.installing = null;
  installing.dispatchEvent(new Event("statechange"));
  const ask = posted.find((m) => m.type === "pack-status");
  assert.ok(ask, "the waiting copy is asked its version");
  const e = new Event("message");
  e.data = { type: "status", req: ask.req, version: "v2", built: "2026-12-11T00:00:00Z", saved: [], saving: [] };
  sw.dispatchEvent(e);
  assert.deepEqual(state.waiting, { version: "v2", built: "2026-12-11T00:00:00Z" });
});

test("page: a status with no ask (activation dropped packs) changes the saved set", async (t) => {
  const sw = new EventTarget();
  sw.controller = null;
  sw.register = async () => { const reg = new EventTarget(); reg.update = async () => {}; return reg; };
  sw.ready = new Promise(() => {});
  const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "navigator", { value: { serviceWorker: sw }, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true, writable: true });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "navigator", saved); else delete globalThis.navigator;
    if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow); else delete globalThis.window;
  });
  const { initOffline } = await loadPageOffline();
  const seen = [];
  const state = initOffline({ build: { version: "v1" }, onChange: (_s, why) => seen.push(why) });
  await new Promise((r) => setTimeout(r, 0));
  const say = (data) => { const e = new Event("message"); e.data = data; sw.dispatchEvent(e); };
  say({ type: "saved", req: "other", packs: ["region:r1", "region:r2"] });
  assert.deepEqual(state.saved, ["region:r1", "region:r2"]);
  say({ type: "status", req: null, version: "v1", built: null, saved: ["region:r1"], saving: [] });
  assert.deepEqual(state.saved, ["region:r1"]);
  assert.ok(seen.includes("status"));
});

test("savedList: an unloaded division shows only its size unless the index gives a count", () => {
  const saved = ["region:la-nola"];
  const loaded = { "biloxi-kings": needs["biloxi-kings"], "no-route": needs["no-route"] };
  const detail = (region) => savedList({ saved, packs: build.packs, needs: loaded, regions: [region] })[0].detail;
  assert.equal(detail({ id: "la-nola" }), "5 KB");
  assert.equal(detail({ id: "la-nola", count: 0 }), "0 parades, 5 KB");
});

test("seriesNeeds: a route group named by both the series and a season needs one map", () => {
  const series = {
    region: "ms-coast", route: { group: "biloxi-main" },
    seasons: { "2027": { route: { group: "biloxi-main" } } },
  };
  assert.deepEqual(seriesNeeds(series, build.packs), ["region:ms-coast", "map:biloxi-main", "mapcode"]);
});

test("seriesNeeds: for every series in the real model it gives what each series needed when build.json listed it per series", () => {
  const { events } = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
  // Read the route declarations through seasonRoutes, not routeGroups, so the test stands apart from seriesNeeds.
  const groupsOf = (s) => [s.route?.group, ...seasonRoutes(s).map(([, route]) => route.group)].filter(Boolean);
  const groups = [...new Set(events.flatMap(groupsOf))].sort();
  const available = groups.filter((_, i) => i % 3 !== 0);
  const packs = Object.fromEntries([
    ...[...new Set(events.map((e) => e.region))].map((r) => [`region:${r}`, { files: [] }]),
    ...available.map((g) => [`map:${g}`, { files: [] }]),
    ["mapcode", { files: [] }],
  ]);
  // Each available map belongs in the old list once if any declaration names it.
  const before = (s) => {
    const declared = groupsOf(s);
    const ids = [`region:${s.region}`];
    for (const group of available) if (declared.includes(group)) ids.push(`map:${group}`);
    if (ids.length > 1) ids.push("mapcode");
    return ids;
  };
  assert.ok(events.length > 50 && events.some((s) => before(s).length > 2), "the real model has series with maps");
  for (const s of events) assert.deepEqual(seriesNeeds(s, packs), before(s), s.id);
  // The division list build.json now holds is the maps of its series together.
  const perDivision = needsFor({ series: events, packs });
  for (const region of new Set(events.map((e) => e.region))) {
    const maps = [...new Set(events.filter((e) => e.region === region).flatMap((e) => seriesNeeds(e, packs)).filter((id) => id.startsWith("map:")))].sort();
    assert.deepEqual(perDivision[region] ?? [], maps.length ? [...maps, "mapcode"] : [], region);
  }
});

test("seriesNeeds: no packs or no route group needs only the region", () => {
  assert.deepEqual(seriesNeeds({ id: "a", region: "r", route: { group: "g" } }, {}), ["region:r"]);
  assert.deepEqual(seriesNeeds({ id: "a", region: "r" }, { "map:g": {}, mapcode: {} }), ["region:r"]);
  assert.deepEqual(seriesNeeds({ id: "a", region: "r", route: { group: "g" } }, undefined), ["region:r"]);
});

test("page: a map save tells the worker which division or parade requested it", async (t) => {
  const sw = new EventTarget();
  const posted = [];
  sw.controller = { postMessage(m) {
    posted.push(m);
    const e = new Event("message");
    e.data = { type: "saved", packs: m.packs, req: m.req };
    sw.dispatchEvent(e);
  } };
  sw.register = () => new Promise(() => {});
  for (const [key, value] of Object.entries({ navigator: { serviceWorker: sw }, window: {}, caches: { open: async () => ({}), delete: async () => true } })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
  }
  const { initOffline, savePacks } = await loadPageOffline();
  initOffline({ build: { version: "v1" } });
  await savePacks(["map:g1"], { reason: "region:r1" });
  await savePacks(["map:g2"], { reason: "parade", explicit: false });
  assert.deepEqual(posted.map((m) => m.reason), ["region:r1", "parade"]);
});
