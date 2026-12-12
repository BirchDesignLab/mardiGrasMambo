import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readiness, dayReadiness, savedList, sizeText, saveFailLine, STORAGE_KEPT, STORAGE_NOT_KEPT } from "../lib/offline.mjs";

// A build in shape S1: packs of [path, sha256, bytes], and what each series needs.
const packs = {
  core: { files: [["index.html", "c1", 100000], ["app.mjs", "c2", 50000]] },
  "region:ms-coast": { files: [["data/r/ms-coast/events.json", "r1", 700000], ["data/r/ms-coast/routes.json", "r2", 100000]] },
  "map:biloxi-main": { files: [["map/g/biloxi-main.1a2b3c4d.pmtiles", "m1", 240000]] },
  "map:gulfport": { files: [["map/g/gulfport.0f0f0f0f.pmtiles", "m2", 300000]] },
  mapcode: { files: [["map.mjs", "k1", 9000], ["vendor/maplibre/maplibre-gl.mjs", "k2", 1100000]] },
};
const NEED = ["region:ms-coast", "map:biloxi-main", "mapcode"];
const answers = (ids, over = {}) => ({
  version: "v1", at: "2026-01-30T23:42:00.000Z",
  packs: Object.fromEntries(ids.map((id) => [id, over[id] ?? { ok: true, missing: [], bad: [] }])),
});
const base = {
  need: NEED, packs, saved: NEED, saving: [], progress: null, verified: answers(["core", ...NEED]),
  controlled: true, canStore: true, inApp: false, platform: { os: "other", browser: "chrome" }, standalone: false,
  persisted: true, newer: false, waiting: null, built: "2026-01-30T15:00:00.000Z", timeZone: "America/Chicago", isParadeDay: false,
};
const ready = (over = {}) => readiness({ ...base, ...over });
const SAFARI = { os: "ios", browser: "safari" };

test("sizeText: decimal sizes from the manifest, one decimal under 10 MB", () => {
  assert.equal(sizeText(0), "0 KB");
  assert.equal(sizeText(400), "1 KB");
  assert.equal(sizeText(240000), "240 KB");
  assert.equal(sizeText(1100000), "1.1 MB");
  assert.equal(sizeText(2449000), "2.4 MB");
  assert.equal(sizeText(2000000), "2 MB");
  assert.equal(sizeText(12345678), "12 MB");
});

test("Ready: every file of the page and of each needed pack verified", () => {
  const r = ready();
  assert.equal(r.state, "ready");
  assert.equal(r.line, "Ready for no signal. List from Fri, Jan 30.");
  assert.equal(r.action, null);
  assert.deepEqual(r.parts, [
    { label: "The page", ok: true }, { label: "Parades and notices", ok: true },
    { label: "Route map", ok: true }, { label: "Map drawing code", ok: true },
  ]);
  assert.equal(ready({ built: undefined }).line, "Ready for no signal.", "no date to name");
});

test("Cannot save: no way to keep a copy, or an in-app browser", () => {
  for (const over of [{ canStore: false }, { inApp: true }]) {
    const r = ready(over);
    assert.equal(r.state, "cannot-save");
    assert.equal(r.line, "This browser will not keep a copy for no signal. Open this page in Safari or Chrome.");
    assert.deepEqual(r.action, { kind: "copy-link", label: "Copy link" });
  }
});

test("Saving: a needed pack is being saved", () => {
  const s = ready({ saving: ["map:biloxi-main"], progress: { pack: "map:biloxi-main", done: 2, total: 4, bytesLeft: 1100000 } });
  assert.equal(s.state, "saving");
  assert.equal(s.line, "Saving for no signal: 2 of 4 files, 1.1 MB left.");
  assert.equal(s.action, null);
  assert.equal(ready({ saving: ["map:biloxi-main"] }).line, "Saving for no signal.", "before the first progress");
  const early = ready({ controlled: false, saving: ["region:ms-coast"] });
  assert.equal(early.state, "saving", "not yet under the worker, and a needed pack is being saved");
  assert.equal(early.line, "Saving for no signal.");
  assert.equal(ready({ saving: ["map:gulfport"] }).state, "ready", "a pack this page does not need does not count");
});

test("Checking: a page the worker does not control, with nothing saving, does not claim to be saving", () => {
  const r = ready({ controlled: false, saving: [] });
  assert.equal(r.state, "checking");
  assert.equal(r.line, "Checking what this phone has saved.");
  assert.equal(r.action, null);
  assert.equal(ready({ controlled: false, saving: ["map:gulfport"] }).state, "checking", "a pack this page does not need is not filling");
});

test("Not saved: a needed pack is not in the saved set; the action counts only what is still to fetch", () => {
  const r = ready({ saved: ["region:ms-coast"], verified: answers(["core", "region:ms-coast"]) });
  assert.equal(r.state, "not-saved");
  assert.equal(r.line, "Not saved for no signal.");
  assert.deepEqual(r.action, { kind: "save", label: "Save for no signal (1.3 MB)", packs: ["map:biloxi-main", "mapcode"] });
  const shared = ready({ saved: ["region:ms-coast", "mapcode"], verified: answers(["core", "region:ms-coast", "mapcode"]) });
  assert.equal(shared.action.label, "Save for no signal (240 KB)", "the code a saved map already holds is not counted");
  assert.deepEqual(shared.action.packs, ["map:biloxi-main"]);
  assert.deepEqual(r.parts.map((p) => p.ok), [true, true, false, false]);
});

test("Not saved: a verify that found a file missing or wrong, even in a saved pack", () => {
  const bad = answers(["core", ...NEED], { "map:biloxi-main": { ok: false, missing: [], bad: ["map/g/biloxi-main.1a2b3c4d.pmtiles"] } });
  const r = ready({ verified: bad });
  assert.equal(r.state, "not-saved");
  assert.deepEqual(r.action, { kind: "save", label: "Save for no signal (240 KB)", packs: ["map:biloxi-main"] });
  const lost = answers(["core", ...NEED], { core: { ok: false, missing: ["app.mjs"], bad: [] } });
  const c = ready({ verified: lost });
  assert.equal(c.state, "not-saved");
  assert.equal(c.action, null, "the page itself is not something a save can fix");
});

test("Checking: saved but not read back yet is not Ready", () => {
  const r = ready({ verified: null });
  assert.equal(r.state, "checking");
  assert.equal(r.line, "Checking what this phone has saved.");
  assert.equal(r.action, null);
  assert.equal(ready({ verified: answers(["core", "region:ms-coast"]) }).state, "checking", "a needed pack the check did not cover");
});

test("Stale: verified, but a newer version is known and no complete copy of it waits", () => {
  const r = ready({ newer: true });
  assert.equal(r.state, "stale");
  assert.equal(r.line, "A newer parade list exists. Get a signal to update it.");
  assert.equal(r.action, null);
});

test("a complete waiting copy makes it Ready: the bar offers Switch", () => {
  const r = ready({ newer: true, waiting: { version: "v2", built: "2026-01-31T15:00:00.000Z" } });
  assert.equal(r.state, "ready");
});

test("At risk: iPhone or iPad Safari in a tab, storage not kept; never anywhere else", () => {
  const r = ready({ platform: SAFARI, persisted: false });
  assert.equal(r.state, "at-risk");
  assert.equal(r.line, "Saved, but Safari clears saved pages after a week without a visit. Add this page to your Home Screen to keep it.");
  assert.deepEqual(r.action, { kind: "steps", label: "Add to Home Screen", text: "Tap Share, then Add to Home Screen. If you do not see it, tap Edit Actions." });
  assert.equal(ready({ platform: SAFARI, persisted: true }).state, "ready");
  assert.equal(ready({ platform: SAFARI, persisted: null }).state, "ready", "not asked yet is not known to be at risk");
  assert.equal(ready({ platform: SAFARI, persisted: false, standalone: true }).state, "ready", "never on the Home Screen");
  assert.equal(ready({ platform: { os: "ios", browser: "chrome" }, persisted: false }).state, "ready");
  assert.equal(ready({ platform: { os: "android", browser: "chrome" }, persisted: false }).state, "ready");
  assert.equal(ready({ platform: { os: "other", browser: "chrome" }, persisted: false }).state, "ready");
  assert.equal(ready({ platform: null, persisted: false }).state, "ready");
});

test("precedence: Cannot save, Saving, Not saved, Checking, Stale, At risk, Ready", () => {
  const all = {
    canStore: false, saving: ["map:biloxi-main"], saved: ["region:ms-coast"], verified: null, newer: true, platform: SAFARI, persisted: false,
  };
  const order = ["cannot-save", "saving", "not-saved", "checking", "stale", "at-risk", "ready"];
  let over = { ...all };
  assert.equal(ready(over).state, order[0]);
  over = { ...over, canStore: true };
  assert.equal(ready(over).state, order[1]);
  over = { ...over, saving: [] };
  assert.equal(ready(over).state, order[2]);
  over = { ...over, saved: NEED };
  assert.equal(ready(over).state, order[3]);
  over = { ...over, verified: base.verified };
  assert.equal(ready(over).state, order[4]);
  over = { ...over, newer: false };
  assert.equal(ready(over).state, order[5]);
  over = { ...over, persisted: true };
  assert.equal(ready(over).state, order[6]);
});

test("parts: the map and its code only when needed", () => {
  const r = ready({ need: ["region:ms-coast"], saved: ["region:ms-coast"] });
  assert.deepEqual(r.parts.map((p) => p.label), ["The page", "Parades and notices"]);
  const withMap = ready({ need: ["region:ms-coast", "map:biloxi-main", "mapcode"] });
  assert.deepEqual(withMap.parts.map((p) => p.label), ["The page", "Parades and notices", "Route map", "Map drawing code"]);
});

test("notes: when it was checked, whether storage is kept, and the parade-day reminder", () => {
  const r = ready({ isParadeDay: true });
  assert.deepEqual(r.notes, [
    "Checked on this phone at 5:42 pm.",
    STORAGE_KEPT,
    "Parades get moved: check the source when you get a signal.",
  ]);
  assert.equal(STORAGE_KEPT, "Kept: this phone will not clear it on its own.");
  assert.equal(STORAGE_NOT_KEPT, "Not kept: the phone may clear it if space runs low.");
  const n = ready({ persisted: false, verified: { ...base.verified, at: Date.parse("2026-01-30T15:05:00.000Z") } });
  assert.deepEqual(n.notes, ["Checked on this phone at 9:05 am.", STORAGE_NOT_KEPT]);
  assert.deepEqual(ready({ persisted: null, verified: null, saved: [] }).notes, []);
});

// Day and Today: several series at once.
const ROWS = ["a", "b", "c", "d"].map((id) => ({ id, name: `Parade ${id}` }));
const needs = {
  a: ["region:ms-coast", "map:biloxi-main", "mapcode"], b: ["region:ms-coast", "map:biloxi-main", "mapcode"],
  c: ["region:ms-coast", "map:biloxi-main", "mapcode"], d: ["region:ms-coast", "map:gulfport", "mapcode"],
};
const day = (rows, over = {}) => {
  const { need: _need, ...rest } = base;
  return dayReadiness(rows, { ...rest, needs, ...over });
};

test("dayReadiness: how many of the day's parades are ready", () => {
  const r = day(ROWS, { saved: NEED, verified: answers(["core", ...NEED, "map:gulfport"]) });
  assert.equal(r.state, "not-saved");
  assert.equal(r.line, "Ready for no signal: 3 of 4 parades.");
  assert.deepEqual(r.action, { kind: "save", label: "Save my day (1 parade, 1 map, 300 KB)", packs: ["map:gulfport"] });
  assert.equal(day(ROWS.slice(0, 3), { saved: NEED }).line, "Ready for no signal. List from Fri, Jan 30.", "all of them");
});

test("dayReadiness: Save my day counts the parades to save, each map once, and each shared file once", () => {
  const none = { saved: [], verified: answers(["core"]) };
  const three = [ROWS[0], ROWS[1], ROWS[3]];
  const r = day(three, none);
  assert.equal(r.line, "Not saved for no signal.");
  assert.deepEqual(r.action, {
    kind: "save", label: "Save my day (3 parades, 2 maps, 2.4 MB)",
    packs: ["region:ms-coast", "map:biloxi-main", "mapcode", "map:gulfport"],
  });
  assert.match(day(ROWS.slice(0, 1), none).action.label, /^Save my day \(1 parade, 1 map, /);
  const noMaps = day([{ id: "x" }], { ...none, needs: { x: ["region:ms-coast"] } });
  assert.equal(noMaps.action.label, "Save my day (1 parade, 800 KB)", "no maps clause when there is none");
});

test("dayReadiness: the most pressing state of any parade shows, and the parts cover them all", () => {
  assert.equal(day(ROWS, { canStore: false }).state, "cannot-save");
  const saving = day(ROWS, { saving: ["map:gulfport"], saved: NEED });
  assert.equal(saving.state, "saving");
  assert.equal(saving.action, null);
  const r = day(ROWS, { saved: NEED, verified: answers(["core", ...NEED, "map:gulfport"]) });
  assert.deepEqual(r.parts.map((p) => [p.label, p.ok]), [["The page", true], ["Parades and notices", true], ["Route map", false], ["Map drawing code", true]]);
  assert.equal(dayReadiness([], { ...base, needs }), null, "no parades, no strip");
});

test("savedList: regions, maps with their parades, and the map drawing code", () => {
  const saved = ["map:gulfport", "region:ms-coast", "mapcode", "map:biloxi-main", "admin"];
  const list = savedList({
    saved, packs, needs, rows: ROWS.map((r) => ({ ...r })),
    regions: [{ id: "ms-coast", name: "Mississippi Gulf Coast", count: 57 }],
  });
  assert.deepEqual(list, [
    { kind: "region", id: "region:ms-coast", title: "Mississippi Gulf Coast", detail: "57 parades, 800 KB", bytes: 800000, packs: ["region:ms-coast"] },
    { kind: "map", id: "map:biloxi-main", title: "Route map: Parade a, Parade b, Parade c", detail: "240 KB", bytes: 240000, packs: ["map:biloxi-main"] },
    { kind: "map", id: "map:gulfport", title: "Route map: Parade d", detail: "300 KB", bytes: 300000, packs: ["map:gulfport"] },
    { kind: "code", id: "mapcode", title: "Map drawing code", detail: "1.1 MB, needed by every saved map", bytes: 1109000, packs: [] },
  ]);
  assert.deepEqual(savedList({ saved: [], packs, needs, rows: ROWS }), []);
  const bare = savedList({ saved: ["region:ms-coast", "map:biloxi-main"], packs, needs, rows: [] });
  assert.equal(bare[0].title, "ms-coast", "a place with no name on hand is named by its id");
  assert.equal(bare[0].detail, "4 parades, 800 KB", "counted from the build's needs when the index is not on hand");
  assert.equal(bare[1].title, "Route map: biloxi-main", "a map no parade on hand names is named by its group");
});

test("saveFailLine: one plain sentence for each reason the worker gives", () => {
  assert.equal(saveFailLine("network"), "Could not save: no signal. Try again with a signal.");
  assert.equal(saveFailLine("hash"), "Could not save: a file did not arrive whole. Try again.");
  assert.equal(saveFailLine("quota"), "Could not save: this phone is out of space.");
  assert.equal(saveFailLine("unknown-pack"), "Could not save this. Reload the page and try again.");
  assert.equal(saveFailLine(undefined), "Could not save this. Reload the page and try again.");
});

// ---- the page side: site/offline.mjs ----

const pageSource = readFileSync(new URL("../site/offline.mjs", import.meta.url), "utf8");
async function loadPageOffline() {
  const lib = new URL("../lib/offline.mjs", import.meta.url).href;
  const src = pageSource.replace('"./lib/offline.mjs"', JSON.stringify(lib));
  return import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}#${Math.random()}`);
}

const BUILD = { version: "v1", built: "2026-01-30T15:00:00.000Z", packs, needs };
const CONFIG = { storagePrefix: "test-", timeZone: "America/Chicago" };
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

const GLOBALS = ["navigator", "window", "document", "caches"];
const ORIGINAL = Object.fromEntries(GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

// A browser with a worker that answers nothing by itself: the test sends what the worker would.
async function world(t, { build = BUILD, caches: cacheStub, serviceWorker = true, registerFails = false, standalone = false, persisted = null, visibility = "visible" } = {}) {
  const posted = [];
  const sw = new EventTarget();
  sw.controller = { postMessage: (m) => posted.push(m) };
  sw.register = async () => {
    if (registerFails) throw new Error("refused");
    return Object.assign(new EventTarget(), { waiting: null, installing: null, update: async () => {} });
  };
  sw.ready = new Promise(() => {});
  const events = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: visibility });
  const nav = { storage: { persisted: async () => persisted }, standalone };
  if (serviceWorker) nav.serviceWorker = sw;
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  put("navigator", nav);
  put("window", Object.assign(events, { matchMedia: () => ({ matches: false }) }));
  put("document", doc);
  if (cacheStub) put("caches", cacheStub); else delete globalThis.caches;
  t.after(() => { for (const [k, d] of Object.entries(ORIGINAL)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  const mod = await loadPageOffline();
  const changes = [];
  const state = mod.initOffline({ config: CONFIG, build, onChange: (s, what) => changes.push(what) });
  await flush();
  const send = (data) => { const e = new Event("message"); e.data = data; sw.dispatchEvent(e); };
  return { mod, state, posted, send, changes, events, doc, sw };
}

const goodCaches = () => ({ opened: [], async open(n) { this.opened.push(n); return {}; }, async delete() { return true; } });

test("page: a reply to another page's ask is not this page's: its progress, failure, check and status are ignored", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  w.mod.savePacks(["region:ms-coast"]);
  await flush();
  const mine = w.posted.find((m) => m.type === "save-pack").req;
  w.send({ type: "progress", req: "other-1", pack: "region:ms-coast", done: 1, total: 2, bytesLeft: 5 });
  assert.equal(w.state.progress, null, "another window's progress is not this page's line");
  w.send({ type: "progress", req: mine, pack: "region:ms-coast", done: 1, total: 2, bytesLeft: 5 });
  assert.deepEqual(w.state.progress, { pack: "region:ms-coast", done: 1, total: 2, bytesLeft: 5 });
  w.send({ type: "verified", req: "other-2", version: "v1", at: 1, packs: { core: { ok: true, missing: [], bad: [] } } });
  assert.equal(w.state.verified, null);
  w.send({ type: "status", req: "other-3", version: "v1", built: "x", saved: ["admin"], saving: ["admin"] });
  assert.deepEqual(w.state.saved, []);
  assert.deepEqual(w.state.saving, ["region:ms-coast"]);
  w.send({ type: "save-failed", req: "other-4", pack: "region:ms-coast", reason: "network" });
  assert.deepEqual(w.state.saving, ["region:ms-coast"], "another window's failed save is not this page's");
  // The saved set is one for the phone: another window's saved and removed still change it, never this page's own save.
  w.send({ type: "saved", req: "other-5", packs: ["region:la-nola"] });
  assert.deepEqual(w.state.saved, ["region:la-nola"]);
  assert.deepEqual(w.state.saving, ["region:ms-coast"], "another window's finished save does not end this page's");
  assert.deepEqual(w.state.progress, { pack: "region:ms-coast", done: 1, total: 2, bytesLeft: 5 });
  w.send({ type: "removed", req: "other-6", packs: ["region:la-nola"] });
  assert.deepEqual(w.state.saved, []);
});

test("page: an ask nobody answers ends, and the packs it was saving are not saving for ever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const w = await world(t, { caches: goodCaches() });
  const done = w.mod.savePacks(["map:biloxi-main", "mapcode"]);
  await flush();
  assert.deepEqual(w.state.saving, ["map:biloxi-main", "mapcode"]);
  const req = w.posted.find((m) => m.type === "save-pack").req;
  t.mock.timers.tick(50000);
  w.send({ type: "progress", req, pack: "map:biloxi-main", done: 1, total: 2, bytesLeft: 1 });
  t.mock.timers.tick(50000);
  assert.deepEqual(w.state.saving, ["map:biloxi-main", "mapcode"], "a save that reports progress is still going");
  t.mock.timers.tick(20000);
  assert.equal(await done, null);
  assert.deepEqual(w.state.saving, []);
  assert.equal(w.state.progress, null);
  const check = w.mod.verifyPacks(["core"]);
  await flush();
  t.mock.timers.tick(20000);
  assert.equal(await check, null, "a lost verify reply ends too");
});

test("page: a worker that never becomes ready does not hold an ask for ever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const w = await world(t, { caches: goodCaches() });
  w.sw.controller = null;
  const p = w.mod.verifyPacks(["core"]);
  await flush();
  t.mock.timers.tick(20000);
  assert.equal(await p, null);
});

test("page: Cannot save when there is no worker, registration is refused, or Cache Storage throws", async (t) => {
  const none = await world(t, { serviceWorker: false, caches: goodCaches() });
  assert.equal(none.state.canStore, false);
  const refused = await world(t, { registerFails: true, caches: goodCaches() });
  assert.equal(refused.state.canStore, false);
  const bad = await world(t, { caches: { open: async () => { throw new Error("denied"); }, delete: async () => true } });
  assert.equal(bad.state.canStore, false, "private modes throw on caches.open");
  const missing = await world(t, {});
  assert.equal(missing.state.canStore, false, "no Cache Storage at all");
  const probe = await world(t, { caches: goodCaches() });
  assert.deepEqual(globalThis.caches.opened, ["test-probe"], "the probe cache is named from the edition's prefix");
  assert.ok(probe.state.canStore);
});

test("page: readyFor checks the cache once for a version and a saved set, and again when either or the page's visibility changes", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  const first = w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  assert.equal(first.state, "not-saved");
  await flush();
  const asks = () => w.posted.filter((m) => m.type === "verify");
  assert.equal(asks().length, 1);
  assert.deepEqual(asks()[0].packs, ["core", "region:ms-coast", "map:biloxi-main", "mapcode"]);
  w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  await flush();
  assert.equal(asks().length, 1, "asked again in the same state: no new check");
  // The worker's answer is kept for the version.
  const ids = ["core", "region:ms-coast", "map:biloxi-main", "mapcode"];
  w.send({ type: "verified", req: asks()[0].req, version: "v1", at: 1769802120000, packs: Object.fromEntries(ids.map((id) => [id, { ok: true, missing: [], bad: [] }])) });
  assert.equal(w.mod.readyFor(["region:ms-coast"], {}).state, "not-saved");
  // A save finishing changes the saved set: ask again, and do not show the old answer for it.
  w.send({ type: "saved", req: "other-9", packs: ["region:ms-coast", "map:biloxi-main", "mapcode"] });
  const after = w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  assert.equal(after.state, "checking");
  await flush();
  assert.equal(asks().length, 2);
  // Coming back to the page asks again.
  w.doc.visibilityState = "hidden";
  w.doc.dispatchEvent(new Event("visibilitychange"));
  w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  await flush();
  assert.equal(asks().length, 2, "hidden: no check");
  w.doc.visibilityState = "visible";
  w.doc.dispatchEvent(new Event("visibilitychange"));
  w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  await flush();
  assert.equal(asks().length, 3);
  w.events.dispatchEvent(new Event("online"));
  w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  w.events.dispatchEvent(new Event("offline"));
  w.mod.readyFor(["region:ms-coast", "map:biloxi-main", "mapcode"], {});
  await flush();
  assert.equal(asks().length, 5, "each of online and offline is a new look");
  assert.ok(w.changes.includes("online") && w.changes.includes("offline"));
});

test("page: a verify with no reply is asked once more, and the strip is told so it draws again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const w = await world(t, { caches: goodCaches() });
  const need = ["region:ms-coast", "map:biloxi-main", "mapcode"];
  assert.equal(w.mod.readyFor(need, {}).state, "not-saved");
  await flush();
  const asks = () => w.posted.filter((m) => m.type === "verify");
  assert.equal(asks().length, 1);
  w.changes.length = 0;
  t.mock.timers.tick(120000);
  await flush();
  assert.ok(w.changes.includes("verified"), "a lost reply tells the page to draw again");
  w.mod.readyFor(need, {});
  await flush();
  assert.equal(asks().length, 2, "asked again after the lost reply");
  // Not for ever: a second lost reply in the same look waits for the next change.
  t.mock.timers.tick(120000);
  await flush();
  w.mod.readyFor(need, {});
  await flush();
  assert.equal(asks().length, 2, "no endless asking of a worker that does not answer");
  w.events.dispatchEvent(new Event("online"));
  w.mod.readyFor(need, {});
  await flush();
  assert.equal(asks().length, 3, "a new look asks again");
});

test("page: a verify waits longer for more bytes to hash", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const w = await world(t, { caches: goodCaches() });
  const need = ["region:ms-coast", "map:biloxi-main", "mapcode"];
  w.mod.readyFor(need, {});
  await flush();
  const asks = () => w.posted.filter((m) => m.type === "verify");
  w.changes.length = 0;
  t.mock.timers.tick(15001);
  await flush();
  assert.ok(!w.changes.includes("verified"), "2.5 MB to hash is not given up on at the plain wait");
  // The answer, a little late, still counts.
  const ids = ["core", ...need];
  w.send({ type: "verified", req: asks()[0].req, version: "v1", at: 1, packs: Object.fromEntries(ids.map((id) => [id, { ok: true, missing: [], bad: [] }])) });
  assert.equal(w.state.verified.version, "v1");
});

test("page: checkSaved reads the cache for core and every saved pack", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  w.mod.checkSaved();
  await flush();
  const asks = () => w.posted.filter((m) => m.type === "verify");
  assert.deepEqual(asks()[0].packs, ["core"]);
  w.send({ type: "saved", req: "other-1", packs: ["region:ms-coast", "mapcode"] });
  w.mod.checkSaved();
  await flush();
  assert.deepEqual(asks()[1].packs, ["core", "region:ms-coast", "mapcode"]);
  w.mod.checkSaved();
  await flush();
  assert.equal(asks().length, 2, "once for a saved set");
  const bare = await world(t, { build: { version: "v1", built: "x" }, caches: goodCaches() });
  bare.mod.checkSaved();
  await flush();
  assert.equal(bare.posted.filter((m) => m.type === "verify").length, 0, "a build with no packs has nothing to check");
});

test("page: a check's answer for another version is not used", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  w.mod.readyFor(["region:ms-coast"], {});
  await flush();
  const ask = w.posted.find((m) => m.type === "verify");
  w.send({ type: "verified", req: ask.req, version: "v0", at: 1, packs: { core: { ok: true, missing: [], bad: [] } } });
  assert.equal(w.state.verified, null);
});

test("page: readyFor says nothing for a build with no packs", async (t) => {
  const w = await world(t, { build: { version: "v1", built: "x" }, caches: goodCaches() });
  assert.equal(w.mod.readyFor(["region:ms-coast"], {}), null);
  assert.equal(w.mod.readyForDay([{ id: "a" }], {}), null);
  assert.equal(w.posted.filter((m) => m.type === "verify").length, 0, "nothing is asked of a worker that has no packs");
});

test("page: saved and removed messages and progress are told to the page with what they were", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  w.mod.savePacks(["region:ms-coast"]);
  await flush();
  const req = w.posted.find((m) => m.type === "save-pack").req;
  w.changes.length = 0;
  w.send({ type: "progress", req, pack: "region:ms-coast", done: 1, total: 2, bytesLeft: 3 });
  w.send({ type: "saved", req, packs: ["region:ms-coast"] });
  w.send({ type: "removed", req: "other-1", packs: ["region:ms-coast"] });
  assert.deepEqual(w.changes, ["progress", "saved", "removed"]);
});

test("page: the cache probe leaves no cache behind", async (t) => {
  const gone = [];
  const c = { async open() { return {}; }, async delete(n) { gone.push(n); return true; } };
  await world(t, { caches: c });
  assert.deepEqual(gone, ["test-probe"]);
});

test("page: no literal prefix in the page's own offline code", () => {
  assert.ok(!pageSource.includes("mambo-"));
});

// ---- the page glue in site/app.mjs: read as text, as the other glue tests do ----

const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("page glue: every new strip and screen sits behind offline-ui, and the saved address shows the list without it", () => {
  assert.match(app, /parsed\.view === "saved" && !state\.on\("offline-ui"\) \? \{ view: "list" \} : parsed/);
  assert.match(app, /if \(!readyScope \|\| !state\.on\("offline-ui"\)\) return null;/);
  assert.match(app, /saved: offline\.saved, saving: offline\.saving/); // the picker shows what is saved with or without the flag (issue 252)
  assert.match(app, /offlineUi: state\.on\("offline-ui"\)/);
  assert.match(app, /if \(!state\.on\("offline-ui"\)\) return;\n  if \(what === "progress"\) refreshReadyLine\(\);/);
});

test("page glue: the saved screen checks what is saved when it draws", () => {
  assert.match(app, /if \(route\.view === "saved"\) \{ refreshEstimate\(\); checkSaved\(\); \}/);
});

test("page glue: admin is not asked for again while it is already being saved", () => {
  assert.match(app, /!offline\.saved\.includes\("admin"\) && !offline\.saving\.includes\("admin"\)/);
});

test("page glue: progress rewrites the line in place; the strip is never drawn for a day with no parades", () => {
  const changed = app.slice(app.indexOf("function offlineChanged"));
  assert.ok(changed.indexOf('what === "progress"') < changed.indexOf("refreshReady()"));
  assert.match(app, /if \(day\.count > 0\) readyScope = \{ kind: "day"/);
});

test("page glue: no cache or key name is written as a literal in the offline code", () => {
  const added = app.slice(app.indexOf("const readyOf") > 0 ? app.indexOf("function readyOf") : 0, app.indexOf("// `filtersOpen`"));
  assert.ok(!added.includes("mambo-"));
});

test("page: a failed save ask that names packs saved before the failure marks those saved", async (t) => {
  const w = await world(t, { caches: goodCaches() });
  const done = w.mod.savePacks(["region:ms-coast", "map:biloxi-main", "mapcode"]);
  await flush();
  const req = w.posted.find((m) => m.type === "save-pack").req;
  w.send({ type: "save-failed", req, pack: "map:biloxi-main", reason: "network", saved: ["region:ms-coast"] });
  const reply = await done;
  assert.equal(reply.type, "save-failed");
  assert.deepEqual(w.state.saved, ["region:ms-coast"]);
  assert.deepEqual(w.state.saving, []);
});
