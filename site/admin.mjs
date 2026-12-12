// The admin screen, #/admin. Loaded only when that address is opened (app.mjs imports it), and
// kept on the phone with the extras, so it works with no signal. Never linked from the public page.
// Its code is public; only a device key opens it (lib/admin.mjs).
//
// Notes wait on the phone (IndexedDB) and are sent when there is signal. The position is read only
// when a note is saved with "Save where I am" ticked. A photo is redrawn on the phone before it is
// kept, so nothing inside the file says where or with what phone it was taken.
import { KEY_PATTERN, PRESETS, newId } from "./lib/admin.mjs";
import { BATCH_MAX, PHOTO_MAX_BYTES, kindOf, validateNote } from "./lib/admin-notes.mjs";
import { adminView, countsHtml, deviceHtml, keysHtml, liveHtml, noteFormHtml, notesListHtml, outboxHtml, reportsHtml, scopeWords } from "./lib/admin-views.mjs";
import { deviceKey, readDeviceFlags } from "../lib/flags.mjs";
import { kindLabel } from "../lib/report.mjs";

// Where this device keeps its key and what the backend last said about it, under the edition's prefix.
export const storageKeys = (prefix) => ({ key: `${prefix}admin-key`, me: `${prefix}admin-me` });

// Longest side in pixels and JPEG quality, tried in turn until the photo fits PHOTO_MAX_BYTES.
export const PHOTO_LADDER = [[1200, 0.75], [1200, 0.6], [1000, 0.55], [800, 0.5]];

// `#/admin/key/<key>` puts a key on this device from a scanned code. The key is saved and the address
// replaced at once, so the key does not stay in the address bar or the history. Anything after the
// key is ignored; an address that is not a key link is left alone. A link holding a different key than
// the one already saved (`saved`) is a swap: anyone can hand over a link, so the saved key stays unless
// `ask(key)` says yes, and the address is cleaned before the question.
export function takeKeyFromLink(location, history, save, { saved = null, ask = null } = {}) {
  const link = /^#\/admin\/key\/([^/?&#]*)/.exec(location.hash ?? "");
  if (!link) return false;
  const key = link[1];
  if (!KEY_PATTERN.test(key)) {
    history.replaceState(null, "", "#/admin");
    return false;
  }
  if (saved && saved !== key) {
    history.replaceState(null, "", "#/admin");
    if (!ask?.(key)) return false;
    save(key);
    return true;
  }
  save(key);
  history.replaceState(null, "", "#/admin");
  return true;
}

// This phone's copy of the flags it turned on: only ticked names the build knows, none ticked leaves no copy.
export function saveDeviceFlags(storage, prefix, ticked, known) {
  const on = Object.fromEntries(ticked.filter((n) => Object.hasOwn(known, n)).map((n) => [n, true]));
  if (Object.keys(on).length === 0) storage.removeItem(deviceKey(prefix));
  else storage.setItem(deviceKey(prefix), JSON.stringify(on));
}
export const clearDeviceFlags = (storage, prefix) => storage.removeItem(deviceKey(prefix));

let K = null; // storageKeys(prefix), set on mount
let ctx = null; // { root, config, rows, region, today, build }
let mounted = 0;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode: kept for this visit only */ } };
const deviceFlags = () => { try { return readDeviceFlags(localStorage, ctx.config.storagePrefix); } catch { return {}; } };
const live = () => (typeof ctx.config.live === "string" && ctx.config.live ? ctx.config.live.replace(/\/+$/, "") : null);
const $ = (sel) => ctx.root.querySelector(sel);
const status = (text) => { const el = $("#adm-status"); if (el) el.textContent = text; };

// ---- the outbox: notes waiting on this phone ------------------------------------------------
const DB_NAME = "mambo-admin";
let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("outbox", { keyPath: "note.id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function box(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("outbox", mode);
    const out = fn(tx.objectStore("outbox"));
    tx.oncomplete = () => resolve(out?.result ?? out);
    tx.onerror = () => reject(tx.error);
  });
}
const outboxAll = () => box("readonly", (s) => s.getAll()).then((r) => (r ?? []).sort((a, b) => a.note.at - b.note.at));
const outboxPut = (item) => box("readwrite", (s) => { s.put(item); });
const outboxDrop = (id) => box("readwrite", (s) => { s.delete(id); });

// ---- talking to the backend -----------------------------------------------------------------
async function api(method, path, { json, bytes, type } = {}) {
  const headers = { authorization: `Bearer ${read(K.key)}` };
  let body;
  if (json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(json); }
  if (bytes !== undefined) { headers["content-type"] = type; body = bytes; }
  const res = await fetch(`${live()}/v1/admin/${path}`, { method, headers, body, cache: "no-store" });
  if (res.status === 401) {
    write(K.me, null);
    const said = await res.json().catch(() => ({}));
    throw Object.assign(new Error("key"), { code: said.error === "key-expired" ? "key-expired" : "key" });
  }
  return res;
}

const KEY_WORDS = {
  key: "The backend does not know this key, or it was revoked.",
  "key-expired": "This key has expired. Ask for a new one.",
};

// Why the backend said no, in words: its own code, or the fields it named.
const REFUSED = {
  scope: "This key does not reach that parade.",
  "not-allowed": "This key may not do that.",
  none: "The backend has no such parade, report or key.",
  busy: "The backend is busy. Try again in a minute.",
  resting: "The backend is resting. Try again later.",
  self: "A key cannot revoke itself.",
  origin: "The backend does not accept this page's address.",
};
async function refusal(res) {
  const said = await res.json().catch(() => ({}));
  const fields = Object.values(said.errors ?? {}).flatMap((v) => (typeof v === "string" ? [v] : Object.values(v ?? {}))).join(" ");
  return REFUSED[said.error] ?? (fields || `The backend said no (${res.status}).`);
}

// Runs a call and says in the status line what happened; `done` is the words for a success.
async function act(call, done, failed = "Could not do that. Check the signal.") {
  try {
    const res = await call();
    if (res.ok) { status(done); return res; }
    status(await refusal(res));
  } catch (e) {
    status(KEY_WORDS[e.code] ?? failed);
  }
  return null;
}

async function checkKey() {
  if (!live() || !read(K.key)) return;
  try {
    const res = await api("GET", "me");
    if (res.ok) { write(K.me, JSON.stringify(await res.json())); return true; }
  } catch (e) {
    if (KEY_WORDS[e.code]) { status(KEY_WORDS[e.code]); return false; }
  }
  return null; // no signal: keep what was known
}

let sending = false;
async function sendOutbox() {
  if (sending || !live() || !read(K.key)) return;
  sending = true;
  try {
    const items = await outboxAll();
    let sent = 0;
    for (let i = 0; i < items.length; i += BATCH_MAX) {
      const batch = items.slice(i, i + BATCH_MAX);
      const res = await api("POST", "notes", { json: { notes: batch.map((x) => x.note) } });
      if (!res.ok) { status(`The backend refused the notes (${res.status}). They stay on this phone.`); break; }
      const out = await res.json();
      for (const item of batch) {
        if (!out.kept.includes(item.note.id)) continue;
        if (item.photo) {
          const p = await api("PUT", `notes/${item.note.id}/photo`, { bytes: item.photo, type: item.photo.type });
          if (!p.ok) continue; // the note is kept there; the photo is tried again next time
        }
        await outboxDrop(item.note.id);
        sent++;
      }
      const bad = Object.keys(out.errors ?? {}).length;
      if (bad) status(`${bad} note(s) were refused as they are. They stay on this phone.`);
    }
    if (sent) status(`Sent ${sent} note(s).`);
  } catch (e) {
    status(KEY_WORDS[e.code] ?? "No signal. The notes stay on this phone and go when there is one.");
  } finally {
    sending = false;
    await showOutbox();
  }
}

// ---- photos and position --------------------------------------------------------------------
async function shrink(file) {
  const bitmap = "createImageBitmap" in window
    ? await createImageBitmap(file, { imageOrientation: "from-image" })
    : await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = URL.createObjectURL(file); });
  for (const [edge, quality] of PHOTO_LADDER) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
  }
  return null;
}

const position = () => new Promise((resolve) => {
  if (!navigator.geolocation) { resolve(null); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
    () => resolve(null),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
  );
});

// ---- the screen -----------------------------------------------------------------------------
const me = () => { try { return JSON.parse(read(K.me)); } catch { return null; } };

async function showOutbox() {
  const el = $("#adm-out");
  if (!el) return;
  el.innerHTML = outboxHtml(await outboxAll().catch(() => []), { live: Boolean(live()), timeZone: ctx.config.timeZone });
}

function showLive() {
  const el = $("#adm-live");
  if (el) el.innerHTML = liveHtml({ rows: ctx.rows, today: ctx.today, region: ctx.region, me: me(), now: Date.now() });
}

function showDevice() {
  const el = $("#adm-device");
  if (el) el.innerHTML = deviceHtml({ flags: ctx.build?.flags ?? {}, words: ctx.build?.flagWords ?? {}, device: deviceFlags() });
}

function paint() {
  ctx.root.innerHTML = adminView({ hasKey: Boolean(read(K.key)), me: me(), live: Boolean(live()), region: ctx.region, now: Date.now() });
  const form = $("#adm-form");
  if (form) form.innerHTML = noteFormHtml({ rows: ctx.rows, today: ctx.today });
  showLive();
  showDevice();
  showOutbox();
}

async function saveNote(form) {
  const data = new FormData(form);
  const kind = kindOf(data.get("kind"));
  const fields = {};
  for (const f of kind.fields) fields[f.id] = String(data.get(`f.${f.id}`) ?? "");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  status(data.get("spot") ? "Reading your position..." : "Saving...");
  try {
    const spot = kind.spot && data.get("spot") ? await position() : null;
    const note = { id: newId(), kind: kind.id, parade: String(data.get("parade") ?? "") || null, region: ctx.region?.id ?? null, at: Date.now(), lat: spot?.lat ?? null, lon: spot?.lon ?? null, acc: spot?.acc ?? null, text: String(data.get("text") ?? ""), fields };
    const v = validateNote(note, { now: Date.now() });
    if (!v.ok) { status(Object.values(v.errors).join(" ")); return; }
    const file = data.get("photo");
    const photo = file && file.size ? await shrink(file).catch(() => null) : null;
    if (file && file.size && !photo) { status("Could not shrink that photo enough. The note was not saved."); return; }
    await outboxPut({ note: v.note, photo });
    form.reset();
    form.querySelector("#adm-kind").value = kind.id;
    status(`Saved${spot ? "" : kind.spot && data.get("spot") ? " without a position (the phone gave none)" : ""}.`);
    await showOutbox();
    sendOutbox();
  } finally {
    button.disabled = false;
  }
}

let names = {};
async function loadNotes() {
  const el = $("#adm-notes");
  try {
    const res = await api("GET", `notes?since=${Date.now() - 30 * 86_400_000}`);
    const out = await res.json();
    el.innerHTML = notesListHtml(out.notes ?? [], { me: me(), timeZone: ctx.config.timeZone, names, now: Date.now() });
  } catch {
    status("Could not load the notes. Check the signal.");
  }
}

let made = null;
async function loadKeys() {
  const el = $("#adm-keys");
  try {
    const out = await (await api("GET", "keys")).json();
    el.innerHTML = keysHtml(out.keys ?? [], { self: out.self, made, timeZone: ctx.config.timeZone, me: me(), rows: ctx.rows, now: Date.now() });
    made = null;
  } catch {
    status("Could not load the keys. Check the signal.");
  }
}

// The backend answers its newest reports first and in pages of this many; the screen shows the first page.
const REPORTS_PAGE = 200;

// What the Reports panel shows for the backend's reply: { html } for a list, { words } for a refusal.
// A refusal is never drawn as an empty list.
export async function reportsPanel(res, { timeZone, names }) {
  if (!res.ok) return { words: await refusal(res) };
  const reports = (await res.json()).reports ?? [];
  const kinds = Object.fromEntries(reports.map((r) => [r.kind, kindLabel(r.kind)]).filter(([, label]) => label));
  return { html: reportsHtml(reports, { timeZone, names, kinds, capped: reports.length >= REPORTS_PAGE }) };
}

// The same for today's counts.
export async function countsPanel(res, { names }) {
  if (!res.ok) return { words: await refusal(res) };
  return { html: countsHtml(await res.json(), { names }) };
}

// Draws a panel's answer, or says what went wrong where the list would be.
function show(el, panel) {
  if (panel.html !== undefined) { el.innerHTML = panel.html; return; }
  el.textContent = panel.words;
  status(panel.words);
}

async function loadReports() {
  try {
    show($("#adm-reports"), await reportsPanel(await api("GET", "reports"), { timeZone: ctx.config.timeZone, names }));
  } catch (e) {
    status(KEY_WORDS[e.code] ?? "Could not load the reports. Check the signal.");
  }
}

async function loadCounts() {
  try {
    show($("#adm-counts"), await countsPanel(await api("GET", "counts"), { names }));
  } catch (e) {
    status(KEY_WORDS[e.code] ?? "Could not load the counts. Check the signal.");
  }
}

// The parade picked in the Live section: its occurrence key and the words for it.
const picked = () => { const s = $("#adm-lo"); return s ? { o: s.value, name: s.selectedOptions[0]?.textContent ?? s.value } : null; };
const chosen = (form, field) => [...(form.elements[field]?.selectedOptions ?? [])].map((o) => o.value);

async function onClick(e) {
  const b = e.target.closest?.("[data-adm]");
  if (!b || !ctx.root.contains(b) || b.tagName === "SELECT") return;
  const action = b.dataset.adm;
  if (action === "forget") {
    if (!confirm("Forget this device's key? Notes still waiting stay on the phone.")) return;
    write(K.key, null); write(K.me, null); paint();
  } else if (action === "send") sendOutbox();
  else if (action === "load-notes") loadNotes();
  else if (action === "load-keys") loadKeys();
  else if (action === "load-reports") loadReports();
  else if (action === "load-counts") loadCounts();
  else if (action === "status") {
    const res = await api("PATCH", `notes/${b.dataset.id}`, { json: { status: b.dataset.status } }).catch(() => null);
    if (res?.ok) loadNotes(); else status("Could not change it. Check the signal.");
  } else if (action === "revoke") {
    if (!confirm("Revoke this key? That device can no longer send or read.")) return;
    if (await act(() => api("POST", `keys/${b.dataset.id}/revoke`), "Revoked the key.", "Could not revoke it.")) loadKeys();
  } else if (action === "status-clear") {
    const p = picked();
    if (p) await act(() => api("DELETE", `status/${encodeURIComponent(p.o)}`), `Cleared the status for ${p.name}.`);
  } else if (action === "hold-clear") {
    const p = picked();
    const all = b.form?.elements.everything?.checked;
    if (p) await act(() => api("DELETE", `hold/${encodeURIComponent(all ? "*" : p.o)}`), all ? "Live reports resumed for every parade." : `Live reports resumed for ${p.name}.`);
  } else if (action === "live-wipe") {
    const p = picked();
    if (!p || !confirm(`Clear every reading for ${p.name}? That cannot be undone.`)) return;
    await act(() => api("POST", "clear", { json: { o: p.o } }), `Cleared the readings for ${p.name}.`);
  } else if (action === "report-done") {
    if (!confirm("Delete this report? It cannot be undone.")) return;
    if (await act(() => api("DELETE", `reports/${b.dataset.id}`), "Deleted the report.")) loadReports();
  } else if (action === "device-save") {
    const ticked = [...ctx.root.querySelectorAll("#adm-device input[name=flag]:checked")].map((i) => i.value);
    try { saveDeviceFlags(localStorage, ctx.config.storagePrefix, ticked, ctx.build?.flags ?? {}); location.reload(); } catch { status("This phone would not keep it."); }
  } else if (action === "device-off") {
    try { clearDeviceFlags(localStorage, ctx.config.storagePrefix); location.reload(); } catch { status("This phone would not keep it."); }
  } else if (action === "photo") {
    const res = await api("GET", `notes/${b.dataset.id}/photo`).catch(() => null);
    if (!res?.ok) { status("Could not load the photo."); return; }
    const img = document.createElement("img");
    img.alt = "The note's photo";
    img.className = "adm-photo";
    img.src = URL.createObjectURL(await res.blob());
    b.replaceWith(img);
  }
}

async function onSubmit(e) {
  const form = e.target.closest?.("[data-adm-form]");
  if (!form || !ctx.root.contains(form)) return;
  e.preventDefault();
  const which = form.dataset.admForm;
  const data = new FormData(form);
  const text = (field) => String(data.get(field) ?? "").trim();
  if (which === "key") {
    const key = text("key");
    if (!KEY_PATTERN.test(key)) { alert("That does not look like a device key. It starts with mk_."); return; }
    write(K.key, key);
    write(K.me, null);
    paint();
    if ((await checkKey()) !== null) paint();
    sendOutbox();
  } else if (which === "note") {
    await saveNote(form);
  } else if (which === "live-status") {
    const p = picked();
    const state = text("state");
    if (state === "moved" && !text("newDate")) { status("A moved parade needs its new date."); return; }
    const body = { o: p.o, state, source: { name: text("sourceName") } };
    if (text("note")) body.note = text("note");
    if (state === "moved") body.newDate = text("newDate");
    if (text("sourceUrl")) body.source.url = text("sourceUrl");
    const done = await act(() => api("POST", "status", { json: body }), `Posted the status "${state}" for ${p.name}.`);
    if (done) { form.reset(); $("#adm-lnew").hidden = true; }
  } else if (which === "live-hold") {
    const p = picked();
    const all = Boolean(data.get("everything"));
    const body = { target: all ? "*" : p.o, kinds: text("kinds"), hours: Number(text("hours")) };
    await act(() => api("POST", "hold", { json: body }), `Paused ${text("kinds") === "all" ? "all live reports" : `${text("kinds")} reports`} for ${body.hours} hour(s) on ${all ? "every parade" : p.name}.`);
  } else if (which === "new-key") {
    const regions = chosen(form, "regions");
    const events = chosen(form, "events");
    const scope = regions.length || events.length ? { ...(regions.length ? { regions } : {}), ...(events.length ? { events } : {}) } : null;
    const body = { name: text("name"), label: text("label"), capabilities: PRESETS[text("preset")] ?? [], scope, expires: text("expires") || null };
    const res = await act(() => api("POST", "keys", { json: body }), "Made the key.", "Could not make the key. Check the signal.");
    if (res) {
      made = await res.json();
      status(`Made the key for ${made.name}. It reaches ${scopeWords(made.scope)}.`);
      loadKeys();
    }
  }
}

function onChange(e) {
  if (!ctx.root.contains(e.target)) return;
  if (e.target.dataset?.adm === "live-state") {
    const date = $("#adm-lnew");
    if (date) date.hidden = e.target.value !== "moved";
    return;
  }
  if (e.target.id !== "adm-kind") return;
  const form = e.target.form;
  const parade = form.querySelector("#adm-parade").value || null;
  $("#adm-form").innerHTML = noteFormHtml({ kindId: e.target.value, rows: ctx.rows, today: ctx.today, parade });
  $("#adm-kind").focus();
}

const onOnline = () => sendOutbox();
let listening = false;

// Called by app.mjs each time #/admin is shown. `root` is the element to draw in.
export async function mountAdmin(context) {
  ctx = context;
  K = storageKeys(ctx.config.storagePrefix);
  takeKeyFromLink(location, history, (key) => { write(K.key, key); write(K.me, null); }, {
    saved: read(K.key),
    ask: () => confirm("This link holds a different key. Use it on this device?"),
  });
  names = Object.fromEntries(ctx.rows.map((r) => [r.id, r.name]));
  const turn = ++mounted;
  if (!listening) {
    document.addEventListener("click", (e) => { if (ctx && document.body.contains(ctx.root)) onClick(e); });
    document.addEventListener("submit", (e) => { if (ctx && document.body.contains(ctx.root)) onSubmit(e); });
    document.addEventListener("change", (e) => { if (ctx && document.body.contains(ctx.root)) onChange(e); });
    window.addEventListener("online", onOnline);
    listening = true;
  }
  paint();
  if (read(K.key)) {
    const known = await checkKey();
    if (turn === mounted && known !== null && document.body.contains(ctx.root)) paint();
    sendOutbox();
  }
}
