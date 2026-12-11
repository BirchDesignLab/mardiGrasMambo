// Service worker template. The build fills the two markers below.
//
// One version at a time per page: a page loaded under a version gets every file from that
// version's cache until it reloads. A new worker installs beside the old one and waits; it takes
// over only when the visitor taps Reload (the page sends "skip-waiting"), or when every page of
// the old version has closed.
const VERSION = /*VERSION*/;
const PREFIX = /*PREFIX*/;
const CACHE = PREFIX + VERSION;
const PICKED = "./__picked-regions"; // the picked region ids, kept in this version's cache

// A new version must be filled from the network, never from an older copy the browser kept.
const fresh = (path) => new Request(path, { cache: "reload" });

// Only this version's cache is ever read: caches.match without a name searches every cache,
// which would hand a page another version's file.
const own = (req) => caches.open(CACHE).then((cache) => cache.match(req, { ignoreSearch: true }));

// The core list comes from build.json, the one record of what each pack holds. A server already
// on another version stops this install, so the older copy stays in use.
async function sha256(buf) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}

// The response as a fresh copy when its bytes are the ones build.json lists, otherwise null.
async function checked(res, want) {
  if (!res || !res.ok) return null;
  const buf = await res.arrayBuffer();
  if ((await sha256(buf)) !== want) return null;
  return new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// This version's build.json, as saved at install.
async function savedBuild(cache) {
  const hit = await cache.match("build.json");
  return hit ? hit.json() : null;
}

// The regions picked so far: read from this version's cache, else carried from an older one.
async function picked(cache) {
  for (const name of [CACHE, ...(await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE)]) {
    const hit = await (name === CACHE ? cache : await caches.open(name)).match(PICKED);
    if (hit) {
      const ids = await hit.json();
      if (name !== CACHE) await cache.put(PICKED, new Response(JSON.stringify(ids)));
      return ids;
    }
  }
  return [];
}

// One region's pack, file by file, each checked against its hash. A failure on one file (a weak
// signal) leaves it to be fetched later; it must not stop the page working.
async function saveFiles(cache, build, id) {
  for (const [path, want] of build?.packs?.[`region:${id}`]?.files ?? []) {
    try {
      if (await cache.match(path)) continue;
      const copy = await checked(await fetch(fresh(path)), want);
      if (copy) await cache.put(path, copy);
    } catch { /* fetched and saved later, when the page next asks for it */ }
  }
}

// A picked region: remember it, then save its pack.
async function saveRegion(id) {
  const cache = await caches.open(CACHE);
  const build = await savedBuild(cache);
  if (!build?.packs?.[`region:${id}`]) return;
  const ids = await picked(cache);
  if (!ids.includes(id)) await cache.put(PICKED, new Response(JSON.stringify([...ids, id])));
  await saveFiles(cache, build, id);
}

async function installCore() {
  const res = await fetch(fresh("build.json"));
  const build = res.ok ? await res.clone().json() : null;
  if (build?.version !== VERSION) throw new Error("the server holds another version");
  const cache = await caches.open(CACHE);
  await cache.addAll(["./", ...build.packs.core.files.map(([path]) => path)].map(fresh));
  await cache.put("build.json", res);
  for (const id of await picked(cache)) await saveFiles(cache, build, id);
}

self.addEventListener("install", (event) => {
  event.waitUntil(installCore());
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
      .then(() => self.clients.claim()),
  );
});

// A file this version lists comes from the network only if its bytes are the listed ones (after a
// new build the server holds the next version's), and is then kept. Files build.json does not list
// pass through.
async function fromNetwork(req) {
  const res = await fetch(req);
  if (!res.ok) return res;
  const cache = await caches.open(CACHE);
  const path = new URL(req.url).pathname.replace(/^\//, "");
  const listed = Object.values((await savedBuild(cache))?.packs ?? {}).flatMap((p) => p.files).find(([f]) => f === path);
  if (!listed) return res;
  const copy = await checked(res, listed[1]);
  if (!copy) return Response.error();
  await cache.put(req, copy.clone());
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
    own(req).then((hit) => hit ?? fromNetwork(req)).catch(() => (req.mode === "navigate" ? own("./index.html").then((res) => res ?? Response.error()) : Response.error())),
  );
});
