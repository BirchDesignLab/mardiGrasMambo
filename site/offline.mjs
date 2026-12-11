// The page's side of saving for no signal. The only module that touches the service worker and
// Cache Storage; what to save is decided in lib/offline.mjs. Messages follow the worker's shape:
// each ask carries a `req` id, and every reply is sent to every open page of this site.
import { needsReload } from "./lib/offline.mjs";

const state = {
  controlled: false, // a worker answers this page's requests
  saved: [], // pack ids this phone holds
  saving: [], // pack ids being saved now
  progress: null, // the last { pack, done, total, bytesLeft } of a save
  verified: null, // the last verify reply: { version, at, packs }
  waiting: null, // a complete newer copy waiting to take over: { version, built }
  newer: false, // build.json names a newer version that no waiting copy holds yet
  persisted: null,
  standalone: false,
  canStore: true,
};
let build = null;
let changed = () => {};
let reg = null;
let fetchedVersion = null;
const pending = new Map(); // req id -> resolve, for the reply that ends the ask
// Replies go to every page of the site, so a req id must not repeat across tabs.
const tab = Math.random().toString(36).slice(2, 8);
let count = 0;
const nextReq = () => `${tab}-${++count}`;

const sws = () => ("serviceWorker" in navigator ? navigator.serviceWorker : null);

export function initOffline({ build: b, onChange }) {
  build = b;
  changed = () => onChange?.(state);
  state.standalone = window.matchMedia?.("(display-mode: standalone)").matches === true || navigator.standalone === true;
  navigator.storage?.persisted?.().then((p) => { state.persisted = p; changed(); }).catch(() => {});
  const sw = sws();
  if (!sw) { state.canStore = false; return state; }
  state.controlled = Boolean(sw.controller);
  sw.addEventListener("message", (e) => heard(e.data));
  sw.addEventListener("controllerchange", () => { state.controlled = true; changed(); });
  sw.register("sw.js").then((r) => {
    reg = r;
    watchWaiting();
    packStatus();
  }).catch(() => { state.canStore = false; changed(); });
  return state;
}

// A newer copy that finished installing waits beside this one. Its own status reply says which
// version it is and when it was built, for the update bar.
function watchWaiting() {
  const ask = () => {
    const w = reg?.waiting;
    if (!w) return;
    const req = nextReq();
    pending.set(req, (reply) => {
      if (reply.version && reply.version !== build?.version) {
        state.waiting = { version: reply.version, built: reply.built };
        state.newer = Boolean(fetchedVersion) && fetchedVersion !== reply.version;
        changed();
      }
    });
    w.postMessage({ type: "pack-status", req });
  };
  const watched = new WeakSet();
  const watch = (sw) => {
    if (!sw || watched.has(sw)) return;
    watched.add(sw);
    sw.addEventListener("statechange", () => { if (sw.state === "installed") ask(); });
  };
  ask();
  // A copy may already be installing when register resolves: no updatefound comes for it.
  watch(reg.installing);
  reg.addEventListener("updatefound", () => watch(reg.installing));
}

function heard(m) {
  if (!m || typeof m !== "object") return;
  const done = pending.get(m.req);
  const drop = (ids) => ids.filter((id) => !(m.packs ?? [m.pack]).includes(id));
  if (m.type === "progress") state.progress = { pack: m.pack, done: m.done, total: m.total, bytesLeft: m.bytesLeft };
  else if (m.type === "saved") { state.saved = [...new Set([...state.saved, ...m.packs])]; state.saving = drop(state.saving); state.progress = null; }
  else if (m.type === "save-failed") { state.saving = drop(state.saving); state.progress = null; }
  else if (m.type === "removed") state.saved = drop(state.saved);
  else if (m.type === "verified") state.verified = { version: m.version, at: m.at, packs: m.packs };
  else if (m.type === "status" && !done) { state.saved = m.saved ?? []; state.saving = m.saving ?? []; }
  else if (m.type !== "status") return;
  // A status reply to this page's own ask is handled by whoever asked.
  if (done && m.type !== "progress") { pending.delete(m.req); done(m); }
  changed();
}

// The worker that answers: the page's controller, or before the page is controlled, the active one.
async function worker() {
  const sw = sws();
  if (!sw) return null;
  if (sw.controller) return sw.controller;
  return (await sw.ready).active;
}

// Sends one ask and resolves with the reply that ends it. Without a worker, null at once.
async function ask(msg) {
  if (!state.canStore) return null;
  const w = await worker().catch(() => null);
  if (!w) return null;
  const req = nextReq();
  return new Promise((resolve) => {
    pending.set(req, resolve);
    try { w.postMessage({ ...msg, req }); } catch { pending.delete(req); resolve(null); }
  });
}

const askStatus = (reply) => {
  if (reply?.type === "status") { state.saved = reply.saved ?? []; state.saving = reply.saving ?? []; changed(); }
  return reply;
};

export function savePacks(ids) {
  if (ids.length === 0) return Promise.resolve(null);
  state.saving = [...new Set([...state.saving, ...ids])];
  changed();
  return ask({ type: "save-pack", packs: ids }).then((reply) => {
    // A failed pack names only itself: the rest of this ask is no longer being saved either.
    state.saving = state.saving.filter((id) => !ids.includes(id));
    changed();
    return reply;
  });
}

export const removePacks = (ids) => ask({ type: "remove-pack", packs: ids });
export const verifyPacks = (ids) => ask({ type: "verify", packs: ids });
export const packStatus = () => ask({ type: "pack-status" }).then(askStatus);

// Asked on resume, every 15 minutes and at midnight. A newer build.json starts the browser's own
// update, which installs the new copy beside this one; the bar comes only once it is complete.
export async function checkForUpdate() {
  try {
    const res = await fetch("build.json", { cache: "no-store" });
    if (!res.ok) return;
    fetchedVersion = (await res.json())?.version ?? null;
    if (!needsReload({ currentVersion: build?.version, fetchedVersion })) return;
    state.newer = state.waiting?.version !== fetchedVersion;
    changed();
    await reg?.update();
  } catch { /* no signal: stay quiet */ }
}

// Switch now: the waiting copy takes over, and once it controls the page, the page reloads, so
// every file comes from the new copy.
export async function switchNow() {
  try {
    const sw = sws();
    const next = reg?.waiting ?? reg?.installing;
    if (sw && next) {
      await new Promise((done) => {
        const timer = setTimeout(done, 8000);
        const finish = () => { clearTimeout(timer); done(); };
        sw.addEventListener("controllerchange", finish, { once: true });
        const step = () => {
          if (next.state === "installed") next.postMessage("skip-waiting");
          else if (next.state === "redundant") finish();
        };
        next.addEventListener("statechange", step);
        step();
      });
    }
  } catch { /* no worker: a plain reload is all there is */ }
  location.reload();
}
