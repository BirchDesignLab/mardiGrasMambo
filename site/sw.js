// Service worker template. The build fills the two markers below.
//
// The one rule: only a complete, hash-checked copy is ever installed. A new version's install
// fills its own cache with the core and every pack this phone has saved, each file checked against
// build.json; any failure fails the install and the old copy stays in use, untouched. The new
// version takes over at the next cold start, or when the page asks ("skip-waiting").
const VERSION = /*VERSION*/;
const PREFIX = /*PREFIX*/;
const CACHE = PREFIX + VERSION;
const SAVED = PREFIX + "saved"; // the saved set (./saved.json), shared by every version, never deleted
const WEEKEND = PREFIX + "weekend"; // the last weekend lists seen (flag "embed"), shared by every version
const SAVED_KEY = "./saved.json";
const PICKED = "./__picked-regions"; // an older worker's picked regions, migrated at install
const BASE = new URL("./", self.location.href).href;

// Other caches under the prefix (the saved set, a page's probe) are not versions.
const isVersion = (name) => name.startsWith(PREFIX) && /^[0-9a-f]{12}$/.test(name.slice(PREFIX.length));

let build = null; // this version's build.json
let index = null; // path -> { want, pack }
const inflight = new Map(); // downloads in progress, shared by saves and the page's requests
const saving = new Set();
let queue = Promise.resolve(); // saves and removals run one at a time

class Failed extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

// The first 32 hex of the SHA-256, the length build.json lists. A listed hash of any other length
// (empty, short or full) never equals it, so it never matches.
async function sha256(buf) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  let out = "";
  for (const b of d.subarray(0, 16)) out += b.toString(16).padStart(2, "0");
  return out;
}

// build.json from the server, past the browser's HTTP cache. A server already on another version
// stops the install.
async function manifest() {
  const res = await fetch(new URL("build.json", BASE), { cache: "reload" });
  const text = res.ok ? await res.text() : "";
  const got = text ? JSON.parse(text) : null;
  if (got?.version !== VERSION) throw new Error("the server holds another version");
  build = got;
  index = null;
  return { got, text };
}

// This version's build.json as installed (the worker may have been stopped since).
async function ownBuild() {
  if (build) return build;
  const hit = await (await caches.open(CACHE)).match("build.json");
  return hit ? (build = await hit.json()) : null;
}

function fileIndex(b) {
  if (!index) {
    index = new Map();
    for (const [pack, { files }] of Object.entries(b.packs)) for (const [path, want] of files) index.set(path, { want, pack });
  }
  return index;
}

const filesOf = (b, ids) => [...new Map(ids.flatMap((id) => b.packs[id]?.files ?? []).map((f) => [f[0], f])).values()];

async function readSaved() {
  if (!(await caches.has(SAVED))) return null;
  const hit = await (await caches.open(SAVED)).match(SAVED_KEY);
  return hit ? hit.json() : null;
}

async function writeSaved(packs, savedAt, mapReasons = {}) {
  const set = { packs: [...new Set(packs)].sort(), savedAt: {} };
  for (const id of set.packs) {
    set.savedAt[id] = savedAt[id];
    if (mapReasons[id]) {
      set.mapReasons ??= {};
      set.mapReasons[id] = mapReasons[id].filter((why) => why === "parade" || why === "legacy" || set.packs.includes(why));
    }
  }
  await (await caches.open(SAVED)).put(SAVED_KEY, new Response(JSON.stringify(set), { headers: { "content-type": "application/json" } }));
  return set;
}

async function olderCaches() {
  const names = (await caches.keys()).filter((k) => isVersion(k) && k !== CACHE);
  return Promise.all(names.map((n) => caches.open(n)));
}

// A response rebuilt from decoded bytes: a length or encoding the server sent for a compressed body
// would no longer be true of them.
function rebuilt(buf, from) {
  const headers = new Headers(from);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(buf, { headers });
}

// A cached copy whose bytes are the listed ones, as a fresh response; otherwise null.
async function cachedCopy(cache, path, want) {
  const hit = await cache.match(path);
  if (!hit) return null;
  const buf = await hit.arrayBuffer();
  return (await sha256(buf)) === want ? rebuilt(buf, hit.headers) : null;
}

async function get(path, want, cache) {
  let res, buf;
  try {
    res = await fetch(new URL(path, BASE), { cache });
    buf = res.ok && (await res.arrayBuffer());
  } catch { /* no answer, or cut off half way */ }
  if (!buf) throw new Failed("network");
  if ((await sha256(buf)) !== want) throw new Failed("hash");
  return { buf, headers: res.headers };
}

// One download per file at a time: a save and the page asking for the same file share it. The
// response is rebuilt from its bytes, so a redirect on the way leaves no mark a navigation would refuse.
// The browser's own copy will do when its bytes are the listed ones: on a first visit the page has just
// loaded most of the core, and a crowded network should not carry it twice. Other bytes: ask the server.
function download(path, want) {
  const key = `${path} ${want}`;
  if (!inflight.has(key)) {
    const job = get(path, want, "force-cache").catch((err) => {
      if (err.reason !== "hash") throw err;
      return get(path, want, "reload");
    });
    inflight.set(key, job);
    job.then(() => inflight.delete(key), () => inflight.delete(key));
  }
  return inflight.get(key).then(({ buf, headers }) => rebuilt(buf, headers));
}

// Every file of an install or a save, six at a time: with a slow signal the wait for each answer is the
// cost, not its size. A file that did not arrive is asked for twice more. The first real failure stops the
// rest, and is thrown once nothing is still being written.
async function each(files, keep) {
  const left = [...files];
  let failed = null;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (left.length && !failed) {
      const file = left.shift();
      for (let again = 0; !failed; again++) {
        try { await keep(file); break; } catch (err) {
          if (again === 2 || err.reason !== "network" || self.navigator?.onLine === false) failed ??= err;
          else await new Promise((r) => setTimeout(r, 500 * 3 ** again));
        }
      }
    }
  }));
  if (failed) throw failed;
}

async function broadcast(msg) {
  // Uncontrolled too: a waiting worker controls no page, and a first visit is not yet controlled.
  for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) client.postMessage(msg);
}

async function status(req) {
  const b = await ownBuild();
  return { type: "status", req, version: VERSION, built: b?.built ?? null, saved: (await readSaved())?.packs ?? [], saving: [...saving] };
}

// The regions an older worker kept, as region packs.
async function picked(olders) {
  for (const cache of olders) {
    const hit = await cache.match(PICKED);
    const ids = hit ? await hit.json().catch(() => null) : null;
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === "string").map((id) => `region:${id}`);
  }
  return [];
}

async function install() {
  const { got: b, text } = await manifest();
  const known = (id) => id !== "core" && Object.hasOwn(b.packs, id);
  const cache = await caches.open(CACHE);
  try {
    const olders = await olderCaches();
    const saved = await readSaved();
    const migrated = saved ? [] : await picked(olders);
    await each(filesOf(b, ["core", ...[...(saved?.packs ?? []), ...migrated].filter(known)]), async ([path, want]) => {
      if (await cachedCopy(cache, path, want)) return;
      let copy = null;
      for (const old of olders) if ((copy = await cachedCopy(old, path, want))) break;
      await cache.put(path, copy ?? (await download(path, want)));
    });
    await cache.put("build.json", new Response(text, { headers: { "content-type": "application/json" } }));
    // Checked last, after every await: an older version activating meanwhile deletes every other
    // version's cache, this one included, while the held object still takes writes. Installing on
    // would leave a version with no copy. The saved set is written only after it passes, so a failed
    // install leaves the set the version in use has.
    if (!(await caches.has(CACHE)) || !(await (await caches.open(CACHE)).match("build.json"))) throw new Error("this version's cache was deleted during the install");
    // Read again: the page may have saved a pack on the old version meanwhile; activation tops it up.
    const now = (await readSaved()) ?? { packs: [], savedAt: {} };
    const at = new Date().toISOString();
    const packs = [...now.packs, ...migrated].filter(known);
    await writeSaved(packs, Object.fromEntries(packs.map((id) => [id, now.savedAt?.[id] ?? at])), now.mapReasons);
    // Again after the write's awaits; if the cache went meanwhile, the set in use is put back.
    if (!(await caches.has(CACHE))) {
      await writeSaved(now.packs, now.savedAt ?? {}, now.mapReasons);
      throw new Error("this version's cache was deleted during the install");
    }
  } catch (err) {
    await caches.delete(CACHE);
    throw err;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

// Deletes the files of packs no longer saved, except files a kept pack or the core lists.
async function dropFiles(cache, b, gone, kept) {
  const keep = new Set(filesOf(b, ["core", ...kept]).map((f) => f[0]));
  for (const [path] of filesOf(b, gone)) if (!keep.has(path)) await cache.delete(path);
}

// No network here: a pack saved on the old version after this one installed is copied from the old
// cache when its bytes are this version's, otherwise it leaves the saved set and the page is told.
async function activate() {
  const b = await ownBuild();
  const cache = await caches.open(CACHE);
  const set = await readSaved();
  if (b && set) {
    const olders = await olderCaches();
    const dropped = [];
    for (const id of set.packs) {
      let whole = Object.hasOwn(b.packs, id) && id !== "core";
      for (const [path, want] of whole ? b.packs[id].files : []) {
        if (await cache.match(path)) continue;
        let copy = null;
        for (const old of olders) if ((copy = await cachedCopy(old, path, want))) break;
        if (!copy) { whole = false; break; }
        await cache.put(path, copy);
      }
      if (!whole) dropped.push(id);
    }
    if (dropped.length) {
      const kept = set.packs.filter((id) => !dropped.includes(id));
      await dropFiles(cache, b, dropped, kept);
      await writeSaved(kept, set.savedAt ?? {}, set.mapReasons);
      await broadcast(await status(null));
    }
  }
  await Promise.all((await caches.keys()).filter((k) => isVersion(k) && k !== CACHE).map((k) => caches.delete(k)));
  await self.clients.claim();
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

// One pack, file by file, each checked. A failure removes what this save added.
async function savePack(cache, b, id, req, reason) {
  const files = b.packs[id].files;
  let bytesLeft = files.reduce((n, f) => n + f[2], 0);
  const added = [];
  let done = 0;
  try {
    await each(files, async ([path, want, bytes]) => {
      if (!(await cachedCopy(cache, path, want))) {
        await cache.put(path, await download(path, want));
        added.push(path);
      }
      bytesLeft -= bytes;
      await broadcast({ type: "progress", req, pack: id, done: ++done, total: files.length, bytesLeft });
    });
  } catch (err) {
    for (const path of added) await cache.delete(path);
    throw err;
  }
  const set = (await readSaved()) ?? { packs: [], savedAt: {} };
  // A pack saved before and found whole keeps its first saved time; a save that added files dates it again.
  const kept = set.packs.includes(id) && added.length === 0 && set.savedAt?.[id];
  const packs = [...set.packs, id];
  const reasons = set.mapReasons ?? {};
  // The picker asks only for missing packs. Credit its division for shared maps already here too.
  let maps = [];
  if (reason === "parade") maps = [id];
  else if (typeof reason === "string" && reason.startsWith("region:")) maps = b.needs?.[reason.slice("region:".length)] ?? [];
  for (const map of maps) {
    if (!map.startsWith("map:") || !packs.includes(map)) continue;
    // A new division credit cannot tell us why an older map was saved.
    const prior = reasons[map] ?? (set.packs.includes(map) && reason !== "parade" ? ["legacy"] : []);
    reasons[map] = [...new Set([...prior, reason])];
  }
  await writeSaved(packs, { ...set.savedAt, [id]: kept || new Date().toISOString() }, reasons);
}

async function savePacks(ids, req, saveReason) {
  const b = await ownBuild();
  const cache = await caches.open(CACHE);
  const done = [];
  // One closing reply per ask: the first failure ends it (with no signal the rest would fail too),
  // and names the packs that did save before it.
  try {
    for (const id of ids) {
      try {
        if (!b || id === "core" || !Object.hasOwn(b.packs, id)) throw new Failed("unknown-pack");
        await savePack(cache, b, id, req, saveReason);
        done.push(id);
      } catch (err) {
        const reason = err instanceof Failed ? err.reason : err?.name === "QuotaExceededError" ? "quota" : "network";
        await broadcast({ type: "save-failed", req, pack: id, reason, saved: done });
        return;
      }
    }
    await broadcast({ type: "saved", req, packs: done });
  } finally {
    for (const id of ids) saving.delete(id);
  }
}

// A parade save stands on its own. For maps of unknown origin, keep the original rule:
// every division listing the map must be removed in the same call.
async function removePacks(ids, req) {
  const b = await ownBuild();
  const set = (await readSaved()) ?? { packs: [], savedAt: {} };
  const gone = new Set(ids.filter((id) => id !== "core"));
  for (const id of Object.keys(b?.packs ?? {}).filter((k) => k.startsWith("map:"))) {
    const users = Object.keys(b.needs ?? {}).filter((region) => b.needs[region].includes(id)).map((region) => `region:${region}`);
    const reasons = set.mapReasons?.[id];
    if (reasons?.includes("parade")) continue;
    if (!reasons || reasons.includes("legacy")) {
      if (users.length && users.every((region) => gone.has(region))) gone.add(id);
      continue;
    }
    const affected = [...users, ...reasons].some((region) => gone.has(region));
    const stillNeeded = users.some((region) => set.packs.includes(region) && !gone.has(region));
    if (affected && !stillNeeded) gone.add(id);
  }
  let kept = set.packs.filter((id) => !gone.has(id));
  if (!kept.some((id) => id.startsWith("map:"))) {
    gone.add("mapcode");
    kept = kept.filter((id) => id !== "mapcode");
  }
  if (b) await dropFiles(await caches.open(CACHE), b, [...gone], kept);
  await writeSaved(kept, set.savedAt ?? {}, set.mapReasons);
  await broadcast({ type: "removed", req, packs: [...gone].filter((id) => ids.includes(id) || set.packs.includes(id)).sort() });
}

async function verifyPacks(ids, req) {
  const b = await ownBuild();
  const cache = await caches.open(CACHE);
  const packs = {};
  for (const id of ids) {
    const missing = [];
    const bad = [];
    for (const [path, want] of b?.packs[id]?.files ?? []) {
      const hit = await cache.match(path);
      if (!hit) missing.push(path);
      else if ((await sha256(await hit.arrayBuffer())) !== want) bad.push(path);
    }
    packs[id] = { ok: Boolean(b?.packs[id]) && !missing.length && !bad.length, missing, bad };
  }
  await broadcast({ type: "verified", req, version: VERSION, at: new Date().toISOString(), packs });
}

function enqueue(job) {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}

const packList = (packs) => (Array.isArray(packs) ? packs.filter((id) => typeof id === "string") : []);

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "skip-waiting") {
    self.skipWaiting();
    return;
  }
  if (!data || typeof data !== "object") return;
  const ids = packList(data.packs);
  if (data.type === "save-pack") {
    // While a new version waits, it is the copy that will be used: it saves the pack in its own
    // cache, and answers. The copy in use saves it too (silently, one pack at a time), because the
    // page checks that copy until the update takes over. The mark stops a waiting worker forwarding
    // to itself again.
    const waiting = self.registration?.waiting;
    let req = data.req;
    if (waiting && !data.forwarded && waiting !== self.serviceWorker) {
      waiting.postMessage({ ...data, forwarded: true });
      req = null;
    }
    for (const id of ids) saving.add(id);
    event.waitUntil(enqueue(() => savePacks(ids, req, data.reason)));
  } else if (data.type === "remove-pack") {
    event.waitUntil(enqueue(() => removePacks(ids, data.req)));
  } else if (data.type === "pack-status") {
    event.waitUntil(status(data.req).then(broadcast));
  } else if (data.type === "verify") {
    event.waitUntil(verifyPacks(ids, data.req));
  }
});

// The weekend lists other sites show (flag "embed") are in no pack, so they cost a phone nothing until
// one is opened. Fresh from the network when there is one; with no signal the last copy this phone saw,
// dated in "x-saved" so the list can say how old it is (site/embed.mjs).
const isWeekend = (req, path) => path.startsWith("embed/") || (req.mode !== "navigate" && /^feed\/v1\/[a-z0-9-]+\/events\.json$/.test(path));

async function weekend(req, path) {
  let res;
  try {
    res = await fetch(req);
  } catch {
    const hit = await (await caches.open(WEEKEND)).match(path);
    if (hit) return hit;
    if (req.mode !== "navigate") return Response.error();
    const region = BASE + path.slice("embed/".length).replace(/(weekend\/)?index\.html$/, "");
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>No signal</title><link rel="stylesheet" href="${BASE}app.css"><main id="app"><article><header class="band"><h1>No signal</h1></header><p>This weekend list is not saved on this phone.</p><p><a href="${region}" target="_blank" rel="noopener">Open the full guide</a></p></article></main></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (res.ok) {
    // A full phone must not cost the reader the list that just arrived.
    try {
      const copy = rebuilt(await res.clone().arrayBuffer(), res.headers);
      copy.headers.set("x-saved", new Date().toISOString());
      await (await caches.open(WEEKEND)).put(path, copy);
    } catch { /* not kept */ }
  }
  return res;
}

// A file this version lists comes from this version's cache. On a miss it comes from the network
// only if its bytes are the listed ones (after a deploy the server holds the next version's), and it
// is kept only if its pack is saved. Files build.json does not list pass through.
async function answer(req, path) {
  try {
    const b = await ownBuild();
    const listed = b && fileIndex(b).get(path);
    if (!listed) return await (b?.flags?.embed && isWeekend(req, path) ? weekend(req, path) : fetch(req));
    const cache = await caches.open(CACHE);
    const hit = await cache.match(path);
    if (hit) return hit;
    const res = await download(path, listed.want);
    if (listed.pack === "core" || (await readSaved())?.packs.includes(listed.pack)) await cache.put(path, res.clone());
    return res;
  } catch (err) {
    if (req.mode === "navigate" && !(err instanceof Failed && err.reason === "hash")) {
      const page = await (await caches.open(CACHE)).match("index.html");
      if (page) return page;
    }
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!url.href.startsWith(BASE)) return;
  let path = (url.origin + url.pathname).slice(BASE.length);
  if (path === "sw.js") return;
  // The update check (cache: no-store) asks the network first. The page's own read of build.json
  // comes from this version's cache, so it matches the version the page runs.
  if (path === "build.json") {
    const own = () => caches.open(CACHE).then((c) => c.match("build.json"));
    event.respondWith(req.cache === "no-store"
      ? fetch(req).catch(() => own()).then((res) => res ?? Response.error())
      : own().then((hit) => hit ?? fetch(req)).catch(() => Response.error()));
    return;
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  event.respondWith(answer(req, path));
});
