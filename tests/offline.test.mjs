import { test } from "node:test";
import assert from "node:assert/strict";
import { installHint, needsReload } from "../lib/offline.mjs";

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

test("sw: build.json goes network-first only for the no-store update check", async () => {
  const { readFileSync } = await import("node:fs");
  const vm = await import("node:vm");
  const src = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8")
    .replace("/*VERSION*/", '"v1"').replace("/*PRECACHE*/", "[]").replace("/*EXTRA*/", "[]").replace("/*REGIONS*/", "{}");
  let handler;
  const origin = "https://example.test";
  const cached = new Response("cached");
  const fetched = new Response("network");
  const sandbox = {
    URL, Response,
    self: { location: { origin, href: origin + "/sw.js" }, addEventListener: (t, f) => { if (t === "fetch") handler = f; } },
    caches: { open: async () => ({ match: async () => cached }) },
    fetch: async () => fetched,
  };
  vm.runInNewContext(src, sandbox);
  const ask = async (cache) => {
    let p;
    handler({ request: { method: "GET", url: origin + "/build.json", cache, mode: "cors" }, respondWith: (x) => { p = x; } });
    return p;
  };
  assert.equal(await ask("no-store"), fetched);
  assert.equal(await ask("default"), cached);
});

// A small stand-in for the browser around a service worker: one origin, one server whose files
// can change, Cache Storage shared by every worker, and the install/activate/fetch/message events.
const ORIGIN = "https://example.test";
const abs = (r) => (typeof r === "string" ? new URL(r, ORIGIN + "/").href : r.url).split("?")[0];
const flush = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

function browser() {
  const server = new Map();
  const asked = [];
  const stores = new Map();
  const fetch = async (req) => {
    const url = abs(req);
    asked.push(url.slice(ORIGIN.length + 1));
    if (!server.has(url)) throw new TypeError("no signal or no file");
    return new Response(server.get(url));
  };
  const cacheOf = (store) => ({
    match: async (req) => { const b = store.get(abs(req)); return b === undefined ? undefined : new Response(b); },
    put: async (req, res) => { store.set(abs(req), new Uint8Array(await res.arrayBuffer())); },
    async add(req) { const res = await fetch(req); if (!res.ok) throw new TypeError("bad"); await this.put(req, res); },
    async addAll(reqs) { for (const r of reqs) await this.add(r); },
  });
  const caches = {
    open: async (name) => { if (!stores.has(name)) stores.set(name, new Map()); return cacheOf(stores.get(name)); },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (req) => { for (const s of stores.values()) if (s.has(abs(req))) return new Response(s.get(abs(req))); },
  };
  return { server, asked, stores, fetch, caches };
}

async function startWorker(world, swText) {
  const vm = await import("node:vm");
  const on = {};
  let skipped = 0;
  const self = {
    location: { origin: ORIGIN, href: ORIGIN + "/sw.js" },
    addEventListener: (t, f) => { on[t] = f; },
    skipWaiting: async () => { skipped++; },
    clients: { claim: async () => {} },
  };
  const Request = function (input, init = {}) { return { url: new URL(input, ORIGIN + "/").href, method: "GET", mode: "cors", ...init }; };
  vm.runInNewContext(swText, { self, caches: world.caches, fetch: world.fetch, URL, Response, Request, crypto: globalThis.crypto, Uint8Array });
  const life = async (type, extra = {}) => {
    const waits = [];
    on[type]?.({ waitUntil: (p) => waits.push(p), ...extra });
    await Promise.all(waits);
  };
  return {
    install: () => life("install"),
    activate: async () => { await life("activate"); await flush(); },
    message: (data) => life("message", { data }),
    skipped: () => skipped,
    async get(path, mode = "cors") {
      let p;
      on.fetch({ request: { method: "GET", url: ORIGIN + "/" + path, cache: "default", mode }, respondWith: (x) => { p = x; } });
      const res = await p;
      return res.type === "error" ? null : Buffer.from(await res.arrayBuffer()).toString();
    },
  };
}

async function buildVersion(change) {
  const { readFileSync } = await import("node:fs");
  const { planBuild, BROWSER_LIBS } = await import("../lib/build-site.mjs");
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const i = {
    siteFiles: {
      "index.html": "<!doctype html><title>{{name}}</title><p>{{tagline}}</p>",
      "app.css": "", "app.mjs": "app", "map.mjs": "map", "icon.svg": "<svg/>",
      "sw.js": read("site/sw.js"), "manifest.webmanifest": read("site/manifest.webmanifest"),
    },
    libFiles: Object.fromEntries(BROWSER_LIBS.map((n) => [n, "export {};\n"])),
    model: { regions: {}, events: [], notices: [], sources: {}, organisers: {} }, routeFeatures: {},
    edition: { name: "Parade Day", tagline: "t", origin: null, corrections: null, timeZone: "America/Chicago" },
    builtIso: "2026-11-23T00:00:00.000Z",
    extraFiles: { "map/band.pmtiles": "the big map", "map/layers-light.json": "layers", "vendor/lib.mjs": "library" },
  };
  change?.(i);
  return planBuild(i);
}

function deploy(world, plan) {
  world.server.clear();
  for (const [p, body] of plan.files) world.server.set(`${ORIGIN}/${p}`, body);
  world.server.set(`${ORIGIN}/`, plan.files.get("index.html"));
}

test("sw update: a page loaded under one version keeps getting that version until it reloads", async () => {
  const world = browser();
  const a = await buildVersion();
  const b = await buildVersion((i) => {
    i.siteFiles["app.mjs"] = "app B";
    i.siteFiles["map.mjs"] = "map B";
    i.libFiles["walk-rings.mjs"] = "export const changed = 1;\n";
    i.extraFiles["map/layers-light.json"] = "layers B";
  });
  deploy(world, a);
  const swA = await startWorker(world, a.files.get("sw.js"));
  await swA.install();
  await swA.activate();
  assert.equal(await swA.get("map.mjs"), "map");

  // Version B goes up. The browser fetches the new sw.js and installs it while the page under A is open.
  deploy(world, b);
  const swB = await startWorker(world, b.files.get("sw.js"));
  world.asked.length = 0;
  await swB.install();
  assert.equal(swB.skipped(), 0, "the new worker waits for the visitor's Reload");
  assert.ok(!world.asked.includes("map/band.pmtiles"), "the unchanged map file is not downloaded again");

  // The page under A, still controlled by the old worker, gets A's files, never B's.
  assert.equal(await swA.get("map.mjs"), "map");
  assert.equal(await swA.get("lib/walk-rings.mjs"), "export {};\n");
  assert.equal(await swA.get("map/layers-light.json"), "layers");
  // An extra missing from A's copy is not filled with B's bytes from the network.
  world.stores.get(`mambo-${a.version}`).delete(`${ORIGIN}/map/layers-light.json`);
  assert.equal(await swA.get("map/layers-light.json"), null);
  world.stores.get(`mambo-${a.version}`).delete(`${ORIGIN}/vendor/lib.mjs`);
  assert.equal(await swA.get("vendor/lib.mjs"), "library", "an unchanged extra is still fine from the network");

  // Reload: the page asks the waiting worker to take over, then reloads under B.
  await swB.message("skip-waiting");
  assert.equal(swB.skipped(), 1);
  world.asked.length = 0;
  await swB.activate();
  assert.deepEqual([...world.stores.keys()], [`mambo-${b.version}`]);
  assert.ok(!world.asked.includes("map/band.pmtiles"), "the map file is carried over, not fetched");
  assert.equal(await swB.get("map.mjs"), "map B");
  assert.equal(await swB.get("lib/walk-rings.mjs"), "export const changed = 1;\n");
  assert.equal(await swB.get("map/layers-light.json"), "layers B");
  assert.equal(await swB.get("map/band.pmtiles"), "the big map");

  // With no signal, everything still comes from the saved copy.
  world.server.clear();
  assert.equal(await swB.get("map/band.pmtiles"), "the big map");
  assert.equal(await swB.get("vendor/lib.mjs"), "library");
  assert.equal(await swB.get("some/page", "navigate"), "<!doctype html><title>Parade Day</title><p>t</p>");
});

test("sw first install: saves the core, then the extras", async () => {
  const world = browser();
  const a = await buildVersion();
  deploy(world, a);
  const sw = await startWorker(world, a.files.get("sw.js"));
  await sw.install();
  await sw.activate();
  // The extras are saved in the background after activation, hashing off the main thread, so a
  // fixed number of ticks is not enough on a slow machine: wait for them, up to two seconds.
  const store = world.stores.get(`mambo-${a.version}`);
  for (let i = 0; i < 200 && !store.has(`${ORIGIN}/vendor/lib.mjs`); i++) await new Promise((r) => setTimeout(r, 10));
  for (const p of ["index.html", "map.mjs", "map/band.pmtiles", "vendor/lib.mjs"]) {
    assert.ok(world.stores.get(`mambo-${a.version}`).has(`${ORIGIN}/${p}`), p);
  }
});

test("page glue: Reload hands over to the waiting worker; the map is not loaded from a newer version", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
  assert.match(app, /postMessage\("skip-waiting"\)/);
  assert.match(app, /controllerchange/);
  const startMap = app.slice(app.indexOf("function startMap"), app.indexOf("function render("));
  const guard = startMap.indexOf("sameVersionServed");
  assert.ok(guard >= 0 && guard < startMap.indexOf('import("./map.mjs")'));
});
