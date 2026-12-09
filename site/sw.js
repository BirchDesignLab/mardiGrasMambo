// Service worker template. The build fills the four markers below.
//
// One version at a time per page: a page loaded under a version gets every file from that
// version's cache until it reloads. A new worker installs beside the old one and waits; it takes
// over only when the visitor taps Reload (the page sends "skip-waiting"), or when every page of
// the old version has closed.
const VERSION = /*VERSION*/;
const PRECACHE = /*PRECACHE*/;
// The map and the code that draws it, as [path, SHA-256 of its bytes]. Saved one by one after the
// core files: a failure here (a weak signal part way through a large file) must not stop the page
// working with no signal. The hash lets an unchanged file (the map is about 7 MB) be carried over
// from the older cache, and keeps a newer build's copy out of this version.
const EXTRA = /*EXTRA*/;
// Each region's data and map, { regionId: [[path, SHA-256], ...] }, data first. Saved only for the
// regions the page says were picked, so a phone keeps the places its owner uses and no others.
const REGIONS = /*REGIONS*/;
const PREFIX = "mambo-";
const CACHE = PREFIX + VERSION;
const PICKED = "./__picked-regions"; // the picked region ids, kept in this version's cache
const everyHashed = [...EXTRA, ...Object.values(REGIONS).flat()];
const extraHash = new Map(everyHashed.map(([path, hash]) => [new URL(path, self.location.href).href, hash]));

// A new version must be filled from the network, never from an older copy the browser kept.
const fresh = (path) => new Request(path, { cache: "reload" });

async function sha256(buf) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}

// The response as a fresh copy when its bytes are the ones this version lists, otherwise null.
async function checked(res, want) {
  if (!res || !res.ok) return null;
  const buf = await res.arrayBuffer();
  if ((await sha256(buf)) !== want) return null;
  return new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// Only this version's cache is ever read: caches.match without a name searches every cache,
// which would hand a page another version's file.
const own = (req) => caches.open(CACHE).then((cache) => cache.match(req, { ignoreSearch: true }));

// The regions picked so far: read from this version's cache, else carried from an older one.
async function picked(cache) {
  for (const name of [CACHE, ...(await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE)]) {
    const hit = await (name === CACHE ? cache : await caches.open(name)).match(PICKED);
    if (hit) {
      const ids = (await hit.json()).filter((id) => Object.hasOwn(REGIONS, id));
      if (name !== CACHE) await cache.put(PICKED, new Response(JSON.stringify(ids)));
      return ids;
    }
  }
  return [];
}

// Extras whose bytes did not change are copied from an older version's cache, not downloaded.
// So are the picked regions' files.
async function carryOver(cache) {
  const older = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
  const regionFiles = (await picked(cache)).flatMap((id) => REGIONS[id]);
  for (const [path, want] of [...regionFiles, ...EXTRA]) {
    try {
      if (await cache.match(path)) continue;
      for (const name of older) {
        const copy = await checked(await (await caches.open(name)).match(path), want);
        if (copy) { await cache.put(path, copy); break; }
      }
    } catch { /* downloaded after activation instead */ }
  }
}

async function saveFiles(cache, list) {
  for (const [path, want] of list) {
    try {
      if (await cache.match(path)) continue;
      const copy = await checked(await fetch(fresh(path)), want);
      if (copy) await cache.put(path, copy);
    } catch { /* fetched and saved later, when the page next asks for it */ }
  }
}

// A picked region: remember it, then save its data and its map.
async function saveRegion(id) {
  if (!Object.hasOwn(REGIONS, id)) return;
  const cache = await caches.open(CACHE);
  const ids = await picked(cache);
  if (!ids.includes(id)) await cache.put(PICKED, new Response(JSON.stringify([...ids, id])));
  await saveFiles(cache, REGIONS[id]);
}

// After a new version takes over: the picked regions' data, then the map code, then their maps.
async function saveExtras() {
  const cache = await caches.open(CACHE);
  const ids = await picked(cache);
  const isMap = ([p]) => p.startsWith("map/");
  for (const id of ids) await saveFiles(cache, REGIONS[id].filter((f) => !isMap(f)));
  await saveFiles(cache, EXTRA);
  for (const id of ids) await saveFiles(cache, REGIONS[id].filter(isMap));
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map(fresh)).then(() => carryOver(cache))));
});

// Sent by the page when the visitor taps Reload, and when a region's parades are shown.
self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
  if (event.data?.type === "region" && typeof event.data.id === "string") event.waitUntil(saveRegion(event.data.id));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => { saveExtras(); }),
  );
});

async function fromNetwork(req) {
  const res = await fetch(req);
  const want = extraHash.get(req.url.split("?")[0]);
  if (want === undefined || !res.ok) return res;
  // After a new build the server holds the next version's bytes: never mix them into this one.
  const copy = await checked(res, want);
  if (!copy) return Response.error();
  const saved = copy.clone();
  caches.open(CACHE).then((cache) => cache.put(req, saved)).catch(() => {});
  return copy;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The update check (fetch with cache: no-store) asks the network first. The page's own load of
  // build.json is answered from the cache like everything else, so it matches the cached page version.
  if (url.pathname.endsWith("/build.json") && req.cache === "no-store") {
    event.respondWith(fetch(req).catch(() => own(req)).then((res) => res ?? Response.error()));
    return;
  }
  event.respondWith(
    own(req).then((hit) => {
      if (hit) return hit;
      return fromNetwork(req).catch(() => (req.mode === "navigate" ? own("./index.html") : Response.error()));
    }),
  );
});
