import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The worker's interim region saving (until the packs worker lands): a picked region's pack is
// saved from build.json with a hash check, kept across versions, and a miss never takes the next
// version's bytes. A small stand-in for the browser, as in offline.test.mjs.
const ORIGIN = "https://example.test";
const abs = (r) => (typeof r === "string" ? new URL(r, ORIGIN + "/").href : r.url).split("?")[0];
const flush = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
const sha = (text) => createHash("sha256").update(text).digest("hex");

function browser() {
  const server = new Map();
  const stores = new Map();
  const fetch = async (req) => {
    const url = abs(req);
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
  };
  return { server, stores, fetch, caches };
}

function version(world, v, files) {
  const packs = {
    core: { files: [["index.html", sha("page " + v), 10]] },
    "region:r1": { files: Object.entries(files).map(([p, body]) => [p, sha(body), body.length]) },
  };
  const build = JSON.stringify({ version: v, packs });
  world.server.clear();
  world.server.set(`${ORIGIN}/build.json`, build);
  world.server.set(`${ORIGIN}/`, "page " + v);
  world.server.set(`${ORIGIN}/index.html`, "page " + v);
  for (const [p, body] of Object.entries(files)) world.server.set(`${ORIGIN}/${p}`, body);
  return readFileSync(new URL("../site/sw.js", import.meta.url), "utf8")
    .replace("/*VERSION*/", JSON.stringify(v)).replace("/*PREFIX*/", '"mambo-"');
}

function start(world, swText) {
  const on = {};
  const self = {
    location: { origin: ORIGIN, href: ORIGIN + "/sw.js" },
    addEventListener: (t, f) => { on[t] = f; },
    skipWaiting: async () => {},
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
    async get(path) {
      let p;
      on.fetch({ request: { method: "GET", url: ORIGIN + "/" + path, cache: "default", mode: "cors" }, respondWith: (x) => { p = x; } });
      const res = await p;
      return res.type === "error" ? null : Buffer.from(await res.arrayBuffer()).toString();
    },
  };
}

const FILES = { "data/r/r1/events.json": "events A", "data/r/r1/routes.json": "routes A" };

test("sw: a picked region's pack is saved, so its parades load with no signal", async () => {
  const world = browser();
  const sw = start(world, version(world, "v1", FILES));
  await sw.install();
  await sw.activate();
  await sw.message({ type: "region", id: "r1" });
  world.server.clear();
  assert.equal(await sw.get("data/r/r1/events.json"), "events A");
  assert.equal(await sw.get("data/r/r1/routes.json"), "routes A");
});

test("sw: a region that is not in build.json is ignored", async () => {
  const world = browser();
  const sw = start(world, version(world, "v1", FILES));
  await sw.install();
  await sw.activate();
  await sw.message({ type: "region", id: "nowhere" });
  assert.deepEqual([...world.stores.get("mambo-v1").keys()].filter((k) => k.includes("nowhere")), []);
});

test("sw: a cache miss never takes the next version's bytes", async () => {
  const world = browser();
  const sw = start(world, version(world, "v1", FILES));
  await sw.install();
  await sw.activate();
  // The server moved on: it holds other bytes at a path this version lists.
  world.server.set(`${ORIGIN}/data/r/r1/events.json`, "events B");
  assert.equal(await sw.get("data/r/r1/events.json"), null);
});

test("sw: a picked region is carried to the next version, saved from that version's pack", async () => {
  const world = browser();
  const a = start(world, version(world, "v1", FILES));
  await a.install();
  await a.activate();
  await a.message({ type: "region", id: "r1" });
  const b = start(world, version(world, "v2", { ...FILES, "data/r/r1/events.json": "events B" }));
  await b.install();
  await b.activate();
  world.server.clear();
  assert.equal(await b.get("data/r/r1/events.json"), "events B");
  assert.equal(await b.get("data/r/r1/routes.json"), "routes A");
});
