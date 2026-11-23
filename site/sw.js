// Service worker template. The build fills the three markers below.
const VERSION = /*VERSION*/;
const PRECACHE = /*PRECACHE*/;
// The map and the code that draws it. Saved one by one after the core files: a failure here
// (a weak signal part way through a large file) must not stop the page working with no signal.
const EXTRA = /*EXTRA*/;
const PREFIX = "parade-day-";
const CACHE = PREFIX + VERSION;
const extraUrls = new Set(EXTRA.map((p) => new URL(p, self.location.href).href));

// A new version must be filled from the network, never from an older copy the browser kept.
const fresh = (path) => new Request(path, { cache: "reload" });

async function saveExtras() {
  const cache = await caches.open(CACHE);
  for (const path of EXTRA) {
    try {
      if (!(await cache.match(path))) await cache.add(fresh(path));
    } catch { /* fetched and saved later, when the map is first opened */ }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map(fresh))).then(() => self.skipWaiting()));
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
  if (res.ok && extraUrls.has(req.url.split("?")[0])) {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The update check (fetch with cache: no-store) asks the network first. The page's own load of
  // build.json is answered from the cache like everything else, so it matches the cached page version.
  if (url.pathname.endsWith("/build.json") && req.cache === "no-store") {
    event.respondWith(fetch(req).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fromNetwork(req).catch(() => (req.mode === "navigate" ? caches.match("./index.html") : Response.error()));
    }),
  );
});
