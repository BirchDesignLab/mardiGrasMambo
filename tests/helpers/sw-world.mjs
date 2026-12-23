// A fake browser around one service worker scope, for tests/sw.test.mjs: a server whose files can
// change, a "no signal" switch, every request counted, requests that can be held open, Cache
// Storage shared by every worker, one window that receives the workers' messages, and the
// registration's waiting and active workers. Paths are relative to the scope (https://example.test/).
import vm from "node:vm";

export const ORIGIN = "https://example.test";

const relOf = (input) => {
  const href = typeof input === "string" ? new URL(input, ORIGIN + "/").href : String(input.url ?? input);
  return href.split("?")[0].slice(ORIGIN.length + 1);
};
const bytesOf = (body) => (typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body));
const flush = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

export function makeWorld() {
  const world = {
    server: new Map(), // path -> { body, status, headers }
    signal: true,
    asked: [], // every network request, by path, in order
    modes: new Map(), // path -> the cache mode of its last request ("reload" asks the network, not the browser's copy)
    browser: new Map(), // path -> { body } in the browser's own cache, which only "force-cache" reads
    cuts: new Map(), // path -> how many more requests for it are cut off
    open: 0, // requests in progress, and the most there have been at once
    most: 0,
    held: new Map(), // path -> promise a request for it waits on
    stores: new Map(), // cache name -> Map(path -> { body: Uint8Array, headers })
    page: [], // messages the window received
    registration: { installing: null, waiting: null, active: null },
    pending: new Set(),
  };

  world.fetch = async (input, init) => {
    world.most = Math.max(world.most, ++world.open);
    try { return await answer(input, init); } finally { world.open--; }
  };
  const answer = async (input, init) => {
    const path = relOf(input);
    if (init?.cache === "force-cache" && world.browser.has(path)) return new Response(bytesOf(world.browser.get(path).body), { headers: { "x-from": "browser" } });
    world.asked.push(path);
    world.modes.set(path, init?.cache ?? input?.cache ?? "default");
    if (!world.signal) throw new TypeError("Failed to fetch");
    if (world.cuts.get(path) > 0) { world.cuts.set(path, world.cuts.get(path) - 1); await flush(); throw new TypeError("Failed to fetch"); }
    if (world.held.has(path)) await world.held.get(path);
    if (!world.signal) throw new TypeError("Failed to fetch");
    const entry = world.server.get(path);
    if (!entry) return new Response("not found", { status: 404 });
    return new Response(bytesOf(entry.body), { status: entry.status ?? 200, headers: { "x-from": "server", ...entry.headers } });
  };

  // A request for `path` waits until the returned function is called.
  world.hold = (path) => {
    let release;
    world.held.set(path, new Promise((r) => { release = r; }));
    return () => { world.held.delete(path); release(); };
  };

  const cacheOf = (store) => ({
    async addAll(reqs) {
      const got = [];
      for (const req of reqs) {
        const res = await world.fetch(req);
        if (!res.ok) throw new TypeError("addAll: a request failed");
        got.push([req, res]);
      }
      for (const [req, res] of got) await this.put(req, res);
    },
    match: async (req) => {
      const e = store.get(relOf(req));
      return e ? new Response(e.body, { headers: e.headers }) : undefined;
    },
    put: async (req, res) => { store.set(relOf(req), { body: new Uint8Array(await res.arrayBuffer()), headers: [...res.headers] }); },
    delete: async (req) => store.delete(relOf(req)),
    keys: async () => [...store.keys()].map((p) => ({ url: `${ORIGIN}/${p}` })),
  });
  world.caches = {
    open: async (name) => {
      if (!world.stores.has(name)) world.stores.set(name, new Map());
      return cacheOf(world.stores.get(name));
    },
    has: async (name) => world.stores.has(name),
    keys: async () => [...world.stores.keys()],
    delete: async (name) => world.stores.delete(name),
  };

  world.put = (name, path, body) => {
    if (!world.stores.has(name)) world.stores.set(name, new Map());
    world.stores.get(name).set(path, { body: bytesOf(body), headers: [] });
  };
  world.text = (name, path) => {
    const e = world.stores.get(name)?.get(path);
    return e ? Buffer.from(e.body).toString() : undefined;
  };
  world.said = (type) => world.page.filter((m) => m.type === type);

  // Every waitUntil promise any worker was given, including forwarded messages, has settled.
  world.settle = async () => {
    while (world.pending.size) await Promise.all([...world.pending]);
    await flush();
  };

  // Puts a build on the server, as a deploy does.
  world.deploy = (plan) => {
    world.server.clear();
    for (const [path, body] of plan.files) world.server.set(path, { body });
  };
  return world;
}

// Runs the filled sw.js in its own context, as the browser would after fetching it.
export function startWorker(world, swText) {
  const on = {};
  const worker = { skipped: 0, claimed: 0 };
  const self = {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` },
    addEventListener: (type, fn) => { on[type] = fn; },
    skipWaiting: async () => { worker.skipped++; },
    registration: world.registration,
    clients: {
      claim: async () => { worker.claimed++; },
      // postMessage clones, as the browser does, so the test sees plain objects of its own realm.
      matchAll: async () => [{ type: "window", postMessage: (m) => world.page.push(structuredClone(m)) }],
    },
  };
  // Node's Request has no base URL for relative paths; this one resolves against the scope.
  const Request = function (input, init = {}) { return { url: new URL(String(input.url ?? input), `${ORIGIN}/`).href, method: "GET", mode: "cors", cache: "default", ...init }; };
  vm.runInNewContext(swText, { self, caches: world.caches, fetch: world.fetch, URL, Request, Response, Headers, crypto: globalThis.crypto, TextEncoder,
    setTimeout: (fn) => setTimeout(fn, 0) }); // waits between tries are not waited out

  const dispatch = (type, extra = {}) => {
    const waits = [];
    on[type]?.({ waitUntil: (p) => { waits.push(p); }, ...extra });
    const all = Promise.all(waits);
    const tracked = all.then(() => {}, () => {});
    world.pending.add(tracked);
    tracked.then(() => world.pending.delete(tracked));
    return all;
  };

  // A failed install leaves the registration as it was; a good one makes this worker the waiting one.
  worker.install = async () => {
    world.registration.installing = worker;
    try {
      await dispatch("install");
      world.registration.waiting = worker;
    } finally {
      if (world.registration.installing === worker) world.registration.installing = null;
    }
  };
  worker.activate = async () => {
    if (world.registration.waiting === worker) world.registration.waiting = null;
    world.registration.active = worker;
    await dispatch("activate");
  };
  // What the page (or another worker) does with this worker's ServiceWorker object.
  worker.postMessage = (data) => dispatch("message", { data: structuredClone(data) });
  worker.message = worker.postMessage;

  // A request from the page this worker controls; no respondWith means the browser goes to the network.
  worker.fetch = async (path, { mode = "cors", cache = "default" } = {}) => {
    const request = { method: "GET", url: `${ORIGIN}/${path}`, mode, cache };
    let answer = null;
    on.fetch?.({ request, respondWith: (p) => { answer = p; } });
    return answer ? await answer : world.fetch(request);
  };
  // The body as text, or null for a network error.
  worker.get = async (path, opts) => {
    const res = await worker.fetch(path, opts);
    return res.type === "error" ? null : Buffer.from(await res.arrayBuffer()).toString();
  };
  return worker;
}
