// Service worker template. The build fills the two markers below.
//
// One version at a time per page: a page loaded under a version gets every file from that
// version's cache until it reloads. A new worker installs beside the old one and waits; it takes
// over only when the visitor taps Reload (the page sends "skip-waiting"), or when every page of
// the old version has closed.
const VERSION = /*VERSION*/;
const PREFIX = /*PREFIX*/;
const CACHE = PREFIX + VERSION;

// A new version must be filled from the network, never from an older copy the browser kept.
const fresh = (path) => new Request(path, { cache: "reload" });

// Only this version's cache is ever read: caches.match without a name searches every cache,
// which would hand a page another version's file.
const own = (req) => caches.open(CACHE).then((cache) => cache.match(req, { ignoreSearch: true }));

// The core list comes from build.json, the one record of what each pack holds. A server already
// on another version stops this install, so the older copy stays in use.
async function installCore() {
  const res = await fetch(fresh("build.json"));
  const build = res.ok ? await res.clone().json() : null;
  if (build?.version !== VERSION) throw new Error("the server holds another version");
  const cache = await caches.open(CACHE);
  await cache.addAll(["./", ...build.packs.core.files.map(([path]) => path)].map(fresh));
  await cache.put("build.json", res);
}

self.addEventListener("install", (event) => {
  event.waitUntil(installCore());
});

// Sent by the page when the visitor taps Reload.
self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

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
    own(req).then((hit) => hit ?? fetch(req)).catch(() => (req.mode === "navigate" ? own("./index.html").then((res) => res ?? Response.error()) : Response.error())),
  );
});
