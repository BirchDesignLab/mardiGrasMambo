// The page's side of saving for no signal. The only module that touches the service worker and
// Cache Storage; what to save is decided in lib/offline.mjs. Messages follow the worker's shape:
// each ask carries a `req` id, and every reply is sent to every open page of this site.
import { needsReload, platformOf } from "./lib/offline.mjs";

const state = {
  controlled: false, // a worker answers this page's requests
  saved: [], // pack ids this phone holds
  saving: [], // pack ids being saved now
  progress: null, // the last { pack, done, total, bytesLeft } of a save
  verified: null, // the last verify reply: { version, at, packs }
  waiting: null, // a complete newer copy waiting to take over: { version, built }
  newer: false, // build.json names a newer version that no waiting copy holds yet
  persisted: null,
  estimate: null, // navigator.storage.estimate(): { usage, quota }
  platform: null, // platformOf(): { os, browser, inApp, installed }
  inApp: false,
  standalone: false,
  canStore: true, // false when this browser cannot keep a copy for no signal
  installEvent: null, // the browser's held beforeinstallprompt event, used once by installApp
  inviteLine: false, // a save of this visit just finished: the invite shows as a line under the strip
};
let config = null;
let build = null;
let changed = () => {};
let reg = null;
let fetchedVersion = null;
let ui = null; // lib/ready-views.mjs, behind offline-ui: the ready check, keeping storage, the install invite and its store
let persistAsked = false; // the browser has been asked to keep storage on this phone
const pending = new Map(); // req id -> { wait, reply }, for the reply that ends the ask
// An ask with no reply and no progress for this long ends with null, so nothing stays "saving"
// for ever when a worker is stopped mid-save. A save gets longer: one file can be a slow download.
const WAIT_MS = 15000;
const SAVE_WAIT_MS = 60000;
const VERIFY_MAX_MS = 90000;
// The cache is read again (verify) when this moves: the saved set changed, the page came back to
// the front, or the signal came or went. `asked` is the generation each pack was last read in.
let gen = 0;
const asked = new Map();
// Replies go to every page of the site, so a req id must not repeat across tabs.
const tab = Math.random().toString(36).slice(2, 8);
let count = 0;
const nextReq = () => `${tab}-${++count}`;

const sws = () => ("serviceWorker" in navigator ? navigator.serviceWorker : null);

// `what` says what changed: a message type, "online", "offline", "visibilitychange", "saving",
// "controlled", "storage", "estimate". The page redraws what it shows for it.
export function initOffline({ config: c, build: b, onChange, ui: given = null }) {
  config = c ?? null;
  build = b;
  ui = given;
  changed = (what) => onChange?.(state, what);
  state.platform = platformOf({
    userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0, standalone: navigator.standalone === true,
    displayStandalone: window.matchMedia?.("(display-mode: standalone)").matches === true,
  });
  state.inApp = state.platform.inApp;
  state.standalone = state.platform.installed;
  if (ui) {
    persistAsked = read("persist") !== null;
    migrateHint();
    window.addEventListener?.("beforeinstallprompt", (e) => { e.preventDefault(); state.installEvent = e; changed("invite"); });
    window.addEventListener?.("appinstalled", () => {
      state.installEvent = null;
      state.inviteLine = false;
      writeStore(ui.nextInviteStore(readStore(), "installed", Date.now()));
      changed("invite");
    });
  }
  if (ui && ui.persistMoment({ explicitSave: false, standalone: state.standalone, asked: persistAsked })) keepStorage();
  else navigator.storage?.persisted?.().then((p) => { state.persisted = p; changed("storage"); }).catch(() => {});
  const look = (what) => { gen++; changed(what); };
  window.addEventListener?.("online", () => look("online"));
  window.addEventListener?.("offline", () => look("offline"));
  globalThis.document?.addEventListener?.("visibilitychange", () => { if (document.visibilityState === "visible") look("visibilitychange"); });
  const sw = sws();
  if (!sw) { state.canStore = false; return state; }
  probeStorage();
  state.controlled = Boolean(sw.controller);
  sw.addEventListener("message", (e) => heard(e.data));
  sw.addEventListener("controllerchange", () => { state.controlled = true; changed("controlled"); });
  register();
  return state;
}

// A worker whose own file did not arrive (a TypeError) can still be had: the next save asks again. Anything else is
// the browser refusing.
function register() {
  return sws().register("sw.js").then((r) => {
    if (reg) return true; // asked again after a cut: already watched
    reg = r;
    watchWaiting();
    packStatus();
    return true;
  }).catch((err) => { if (err?.name !== "TypeError") { state.canStore = false; changed("storage"); } });
}

// Private modes and some in-app browsers refuse Cache Storage: nothing can be kept there.
function probeStorage() {
  const fail = () => { state.canStore = false; changed("storage"); };
  if (typeof caches === "undefined") return fail();
  const name = `${config?.storagePrefix ?? ""}probe`;
  caches.open(name).then(() => caches.delete(name).catch(() => {}), fail);
}

// A newer copy that finished installing waits beside this one. Its own status reply says which
// version it is and when it was built, for the update bar.
function watchWaiting() {
  const ask = () => {
    const w = reg?.waiting;
    if (!w) return;
    const req = nextReq();
    expect(req, (reply) => {
      if (reply?.version && reply.version !== build?.version) {
        state.waiting = { version: reply.version, built: reply.built };
        state.newer = Boolean(fetchedVersion) && fetchedVersion !== reply.version;
        changed("waiting");
      }
    }, WAIT_MS);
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

// Registers the handler for one ask's reply; it gets null when nothing comes for `ms`.
function expect(req, done, ms) {
  let timer = 0;
  const entry = {
    wait() { clearTimeout(timer); timer = setTimeout(() => { pending.delete(req); done(null); }, ms); },
    reply(m) { clearTimeout(timer); pending.delete(req); done(m); },
  };
  pending.set(req, entry);
  entry.wait();
}

// Every reply goes to every open page of the site, so a page keeps only what answers its own ask
// (progress, a failed save, a check, a status). The saved set is one for the phone: a save or a
// removal by any page changes it, and makes this page read the cache again.
function heard(m) {
  if (!m || typeof m !== "object") return;
  const mine = pending.get(m.req);
  const named = m.packs ?? (m.pack ? [m.pack] : []);
  const drop = (ids) => ids.filter((id) => !named.includes(id));
  if (m.type === "progress") {
    if (!mine) return;
    state.progress = { pack: m.pack, done: m.done, total: m.total, bytesLeft: m.bytesLeft };
    mine.wait();
  } else if (m.type === "saved") {
    state.saved = [...new Set([...state.saved, ...named])];
    forget(named);
    if (mine) { state.saving = drop(state.saving); state.progress = null; }
  } else if (m.type === "save-failed") {
    // The packs of the ask saved before the failure are saved for the whole phone.
    const kept = Array.isArray(m.saved) ? m.saved : [];
    if (kept.length) {
      state.saved = [...new Set([...state.saved, ...kept])];
      forget(kept);
    }
    if (!mine) { if (kept.length) changed(m.type); return; }
    state.saving = drop(state.saving);
    state.progress = null;
  } else if (m.type === "removed") {
    state.saved = drop(state.saved);
    forget(named);
  } else if (m.type === "verified") {
    if (!mine) return;
    if (m.version === build?.version) {
      const kept = state.verified?.version === m.version ? state.verified.packs : {};
      state.verified = { version: m.version, at: m.at, packs: { ...kept, ...m.packs } };
    }
  } else if (m.type === "status") {
    if (m.req === null && Array.isArray(m.saved)) {
      // Not an answer to this page: the worker changed the saved set itself (activation dropped packs).
      forget(state.saved.filter((id) => !m.saved.includes(id)));
      state.saved = m.saved;
    } else if (!mine) return;
  } else return;
  if (mine && m.type !== "progress") mine.reply(m);
  changed(m.type);
}

// A pack saved or removed is no longer what the last check read: read it again.
function forget(ids) {
  gen++;
  for (const id of ids) {
    asked.delete(id);
    if (state.verified) delete state.verified.packs[id];
  }
}

// The worker that answers: the page's controller, or before the page is controlled, the active
// one, once it is ready (which a page with no worker never sees, so that wait is bounded too).
async function worker(wait) {
  const sw = sws();
  if (!sw) return null;
  if (sw.controller) return sw.controller;
  let timer = 0;
  const timeout = new Promise((r) => { timer = setTimeout(() => r(null), wait); });
  // An install the signal cut off starts over; with no signal at all the answer is no, at once.
  const again = !reg?.active && !reg?.installing && register().then((ok) => (ok ? sw.ready : null));
  const ready = await Promise.race([again || sw.ready, timeout]);
  clearTimeout(timer);
  return ready?.active ?? null;
}

// Sends one ask and resolves with the reply that ends it, or null: no worker, no reply in time.
async function ask(msg, wait = WAIT_MS) {
  if (!state.canStore) return null;
  const w = await worker(wait).catch(() => null);
  if (!w) return null;
  const req = nextReq();
  return new Promise((resolve) => {
    expect(req, resolve, wait);
    try { w.postMessage({ ...msg, req }); } catch { pending.get(req)?.reply(null); }
  });
}

const askStatus = (reply) => {
  if (reply?.type === "status") { state.saved = reply.saved ?? []; state.saving = reply.saving ?? []; changed("status"); }
  return reply;
};

// What this phone remembers about inviting, under the edition's prefix; storage may be blocked.
const read = (name) => { try { return localStorage.getItem(`${config?.storagePrefix ?? ""}${name}`); } catch { return null; } };
const write = (name, value) => {
  try {
    const key = `${config?.storagePrefix ?? ""}${name}`;
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { /* blocked: the invite may repeat */ }
};
function readStore() {
  try { return ui.nextInviteStore(JSON.parse(read("install") ?? "null"), null, 0); } catch { return ui.nextInviteStore(null, null, 0); }
}
const writeStore = (store) => write("install", JSON.stringify(store));

// The old first-paint hint's mark counts as one showing of the invite, then goes.
function migrateHint() {
  if (read("hint-seen") === null) return;
  writeStore(ui.nextInviteStore(readStore(), "shown", Date.now()));
  write("hint-seen", null);
}

// Asks the browser to keep this site's storage, once per phone from a tab and at every launch from
// the home screen, then reads what it answered.
async function keepStorage() {
  const s = navigator.storage;
  persistAsked = true;
  write("persist", "1");
  try {
    const got = await s?.persist?.();
    state.persisted = (await s?.persisted?.()) ?? got ?? state.persisted;
  } catch { /* the browser refused to say: the strip keeps what it knew */ }
  changed("storage");
}

// What a page that just saved something shows, as { detail, line }: the invite kind for the strip's
// detail, and the kind for the line under the strip (right after a save, for this screen only).
export function invitation() {
  if (!ui) return { detail: null, line: null };
  const now = {
    platform: state.platform, saveCount: state.saved.filter((id) => id !== "admin" && !id.startsWith("feature:")).length, saving: state.saving.length > 0,
    now: Date.now(), hasPrompt: Boolean(state.installEvent),
  };
  return { detail: ui.inviteFor({ ...now, store: readStore() }), line: state.inviteLine ? ui.inviteFor({ ...now, store: {} }) : null };
}

// After a save the person asked for finishes: the first one asks for storage, and an invite shows
// once as a line, counted as a showing.
function afterSave() {
  if (!ui) return;
  if (ui.persistMoment({ explicitSave: true, standalone: state.standalone, asked: persistAsked || state.persisted === true })) keepStorage();
  if (!invitation().detail) return;
  state.inviteLine = true;
  writeStore(ui.nextInviteStore(readStore(), "shown", Date.now()));
  changed("invite");
}

export function dismissInvite() {
  state.inviteLine = false;
  writeStore(ui.nextInviteStore(readStore(), "dismissed", Date.now()));
  changed("invite");
}

// The line is for one visit of a screen: leaving it ends the line; the detail keeps the invite.
export function quietInvite() { state.inviteLine = false; }

// Uses the held install event once; the answer is kept: accepted is done for good, a no is quiet
// for two weeks. Null when there is no event, or the browser would not show it.
export async function installApp() {
  const event = state.installEvent;
  if (!event?.prompt) return null;
  state.installEvent = null;
  state.inviteLine = false;
  let outcome = null;
  try {
    await event.prompt();
    outcome = (await event.userChoice)?.outcome ?? null;
  } catch { /* the browser would not show it */ }
  if (outcome) writeStore(ui.nextInviteStore(readStore(), outcome === "accepted" ? "installed" : "dismissed", Date.now()));
  changed("invite");
  return outcome;
}

// `explicit` is false for a save the page makes by itself (the admin code): it is not the person's
// first save.
export function savePacks(ids, { explicit = true, reason } = {}) {
  if (ids.length === 0) return Promise.resolve(null);
  state.saving = [...new Set([...state.saving, ...ids])];
  changed("saving");
  return ask({ type: "save-pack", packs: ids, reason }, SAVE_WAIT_MS).then((reply) => {
    // A failed pack names only itself: the rest of this ask is no longer being saved either.
    state.saving = state.saving.filter((id) => !ids.includes(id));
    if (state.progress && ids.includes(state.progress.pack)) state.progress = null;
    changed("saving");
    if (explicit && (reply?.type === "saved" || reply?.saved?.length)) afterSave();
    return reply;
  });
}

export const removePacks = (ids) => ask({ type: "remove-pack", packs: ids });
export const verifyPacks = (ids, wait = WAIT_MS) => ask({ type: "verify", packs: ids }, wait);
export const packStatus = () => ask({ type: "pack-status" }).then(askStatus);

// The browser's storage figure, for the Saved on this phone screen.
export function refreshEstimate() {
  return Promise.resolve(navigator.storage?.estimate?.()).then((e) => { state.estimate = e ?? null; changed("estimate"); }, () => {});
}

// What the ready check reads: the state above, as the ready check wants it.
function inputs() {
  return {
    packs: build.packs, saved: state.saved, saving: state.saving, progress: state.progress,
    verified: state.verified?.version === build.version ? state.verified : null,
    controlled: state.controlled, canStore: state.canStore, inApp: state.inApp, platform: state.platform,
    standalone: state.standalone, persisted: state.persisted, newer: state.newer, waiting: state.waiting,
    built: build.built, timeZone: config?.timeZone,
  };
}

// Reading and hashing the files takes longer for more bytes: the wait grows with them, to a limit.
function verifyWait(ids) {
  const bytes = ids.reduce((n, id) => n + (build?.packs?.[id]?.files ?? []).reduce((m, f) => m + f[2], 0), 0);
  return Math.min(WAIT_MS + Math.ceil(bytes / 100), VERIFY_MAX_MS);
}

// Reads the cache (through the worker, with hashes) for these packs, once for each version, saved
// set and look of the page; the answer is kept and arrives as a "verified" change. A check that
// gets no reply is asked once more in the same look (the next draw does it), then left until the
// look changes, so a worker that does not answer is not asked for ever.
const retried = new Map(); // pack id -> the generation it was asked a second time in
function check(ids) {
  const todo = ids.filter((id) => asked.get(id) !== gen);
  if (todo.length === 0 || !state.canStore) return;
  const at = gen;
  for (const id of todo) asked.set(id, at);
  verifyPacks(todo, verifyWait(todo)).then((reply) => {
    if (reply) return;
    const again = todo.filter((id) => asked.get(id) === at && retried.get(id) !== at);
    if (again.length === 0) return;
    for (const id of again) { asked.delete(id); retried.set(id, at); }
    changed("verified");
  });
}

// The saved screen's check: core and every pack this phone holds.
export function checkSaved() {
  if (!build?.packs) return;
  check(["core", ...state.saved]);
}

// The ready check for a page that needs these packs (seriesNeeds, without core).
// Null when the build has no packs: there is nothing to check against.
export function readyFor(need, extra = {}) {
  if (!build?.packs) return null;
  check([...new Set(["core", ...need])]);
  return ui.readiness({ ...inputs(), need, ...extra });
}

// The same for a day's parades together.
// `needs` is each series' packs by series id (seriesNeeds).
export function readyForDay(rows, needs, extra = {}) {
  if (!build?.packs) return null;
  check([...new Set(["core", ...rows.flatMap((r) => needs?.[r.id] ?? [])])]);
  return ui.dayReadiness(rows, { ...inputs(), needs: needs ?? {}, ...extra });
}

// Asked on resume, every 15 minutes and at midnight. A newer build.json starts the browser's own
// update, which installs the new copy beside this one; the bar comes only once it is complete.
export async function checkForUpdate() {
  try {
    const res = await fetch("build.json", { cache: "no-store" });
    if (!res.ok) return;
    fetchedVersion = (await res.json())?.version ?? null;
    if (!needsReload({ currentVersion: build?.version, fetchedVersion })) return;
    state.newer = state.waiting?.version !== fetchedVersion;
    changed("newer");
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
