import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { BROWSER_LIBS } from "../lib/build-site.mjs";
import { edition, series, source } from "./fixtures/build.mjs";

// Load the page with the same relative imports as the build, without depending on dist/.
async function parkedPage(t, index = { regions: [{ id: "coast", name: "Coast", count: 1 }, { id: "city", name: "City", count: 1 }] }) {
  const dir = mkdtempSync(join(tmpdir(), "app-navigation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["app", "chart", "guide", "live", "locate", "location-help", "meet", "offline", "report", "status"]) {
    copyFileSync(new URL(`../site/${name}.mjs`, import.meta.url), join(dir, name + ".mjs"));
  }
  for (const file of BROWSER_LIBS) {
    const dest = join(dir, "lib", file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(new URL(`../lib/${file}`, import.meta.url), dest);
  }

  const noop = () => {};
  const app = { querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, append: noop, setAttribute: noop, focus: t.mock.fn() };
  const window = new EventTarget();
  window.scrollTo = noop;
  const document = {
    getElementById: () => app, querySelector: () => null, querySelectorAll: () => [], body: app,
    createElement: () => ({ setAttribute: noop, dataset: {}, close: noop }),
    addEventListener: noop, documentElement: { classList: { remove: noop }, getAttribute: () => null },
  };
  const location = { pathname: "/", hash: "#/parked" };
  const saved = { "mambo-parked": { lat: 30, lon: -89 }, "mambo-location-ok": true };
  const localStorage = { getItem: (key) => JSON.stringify(saved[key]) ?? null, removeItem: noop };
  const cleared = [];
  let watch = 0;
  const geolocation = { watchPosition: () => ++watch, clearWatch: (id) => cleared.push(id) };
  const navigator = { onLine: false, geolocation };
  const files = {
    "data/edition.json": edition({ name: "Mambo", timeZone: "UTC" }),
    "data/regions.json": index,
    "build.json": { flags: { "offline-ui": false, "preview-note": false, weather: false, reports: false } },
  };
  const fetch = async (path) => ({ ok: path in files, json: () => files[path] });
  const intervals = new Set();
  const timers = {
    setTimeout: noop,
    setInterval(fn) { intervals.add(fn); return fn; },
    clearInterval(fn) { intervals.delete(fn); },
  };
  const history = { state: null, replaceState(state) { this.state = state; } };
  for (const [key, value] of Object.entries({ window, history, document, location, localStorage, navigator, fetch, MutationObserver: class { observe() {} disconnect() {} }, ...timers })) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else delete globalThis[key];
    });
  }
  await import(pathToFileURL(join(dir, "app.mjs")));
  await tick();
  assert.match(app.innerHTML, /My car/);
  assert.equal(watch, 1);
  const visit = async (hash) => {
    location.hash = hash;
    window.dispatchEvent(new Event("hashchange"));
    await tick();
  };
  return { app, cleared, visit, navigator, files, intervals, watch: () => watch };
}

for (const hash of ["#/p/unknown", "#/r/city"]) {
  test(`offline failure at ${hash} stops the parked watch and focuses the message`, async (t) => {
    const { app, cleared, visit } = await parkedPage(t);
    const before = app.focus.mock.callCount();
    await visit(hash);
    assert.match(app.innerHTML, /This place is not saved on this phone/);
    assert.deepEqual(cleared, [1]);
    assert.equal(document.title, "Mambo");
    assert.equal(app.focus.mock.callCount(), before + 1);
  });
}

test("opening the region picker stops the parked watch", async (t) => {
  const { cleared, visit } = await parkedPage(t);
  await visit("#/regions");
  assert.deepEqual(cleared, [1]);
});

test("a state chosen in the picker shows its regions, and going back shows the states", async (t) => {
  const { app, visit } = await parkedPage(t, {
    states: [{ id: "so", slug: "south", name: "South", regions: ["coast"], count: 1 }, { id: "no", slug: "north", name: "North", regions: ["city"], count: 1 }],
    regions: [{ id: "coast", name: "Coast", state: "SO", path: "south/coast", count: 1 }, { id: "city", name: "City", state: "NO", path: "north/city", count: 1 }],
  });
  await visit("#/regions");
  assert.match(app.innerHTML, /href="#\/s\/south"/);
  await visit("#/s/south");
  assert.match(app.innerHTML, /href="#\/r\/south\/coast\/towns"/);
  assert.doesNotMatch(app.innerHTML, /north\/city/);
  await visit("#/regions");
  assert.match(app.innerHTML, /href="#\/s\/north"/);
});

test("an unresolved offline parade link stops the last parade's live refresh", async (t) => {
  const { app, visit, navigator, files, intervals } = await parkedPage(t);
  navigator.onLine = true;
  files["data/index.json"] = { index: { p1: "coast" } };
  files["data/r/coast/events.json"] = { events: [series({ region: "coast" })], sources: { org: source() } };
  files["data/r/coast/routes.json"] = {};
  await visit("#/p/p1");
  assert.match(app.innerHTML, /Parade one/);
  assert.equal(intervals.size, 1);
  navigator.onLine = false;
  await visit("#/p/unknown");
  assert.match(app.innerHTML, /This place is not saved on this phone/);
  assert.equal(intervals.size, 0);
});

test("a late lookup failure leaves the newer parked screen and its watch alone", async (t) => {
  const { app, cleared, visit, navigator, files, watch } = await parkedPage(t);
  navigator.onLine = true;
  const index = Promise.withResolvers();
  files["data/index.json"] = index.promise;
  await visit("#/p/unknown");
  await visit("#/parked");
  assert.equal(watch(), 2);
  index.reject(new Error("signal lost"));
  await tick();
  assert.match(app.innerHTML, /My car/);
  assert.deepEqual(cleared, [1]);
});
