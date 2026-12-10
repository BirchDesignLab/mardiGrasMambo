// The admin screen, #/admin. Loaded only when that address is opened (app.mjs imports it), and
// kept on the phone with the extras, so it works with no signal. Never linked from the public page.
// Its code is public; only a device key opens it (lib/admin.mjs).
//
// Notes wait on the phone (IndexedDB) and are sent when there is signal. The position is read only
// when a note is saved with "Save where I am" ticked. A photo is redrawn on the phone before it is
// kept, so nothing inside the file says where or with what phone it was taken.
import { KEY_PATTERN, newId } from "./lib/admin.mjs";
import { BATCH_MAX, PHOTO_EDGE, PHOTO_MAX_BYTES, kindOf, validateNote } from "./lib/admin-notes.mjs";
import { adminView, keysHtml, noteFormHtml, notesListHtml, outboxHtml } from "./lib/admin-views.mjs";

const KEY = "mambo-admin-key";
const ME = "mambo-admin-me";
let ctx = null; // { root, config, rows, region, today }
let mounted = 0;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode: kept for this visit only */ } };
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
  const headers = { authorization: `Bearer ${read(KEY)}` };
  let body;
  if (json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(json); }
  if (bytes !== undefined) { headers["content-type"] = type; body = bytes; }
  const res = await fetch(`${live()}/admin/${path}`, { method, headers, body, cache: "no-store" });
  if (res.status === 401) { write(ME, null); throw Object.assign(new Error("key"), { code: "key" }); }
  return res;
}

async function checkKey() {
  if (!live() || !read(KEY)) return;
  try {
    const res = await api("GET", "me");
    if (res.ok) { write(ME, JSON.stringify(await res.json())); return true; }
  } catch (e) {
    if (e.code === "key") { status("The backend does not know this key, or it was revoked."); return false; }
  }
  return null; // no signal: keep what was known
}

let sending = false;
async function sendOutbox() {
  if (sending || !live() || !read(KEY)) return;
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
    status(e.code === "key" ? "The backend does not know this key, or it was revoked." : "No signal. The notes stay on this phone and go when there is one.");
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
  for (const [edge, quality] of [[PHOTO_EDGE, 0.8], [PHOTO_EDGE, 0.6], [1200, 0.6], [900, 0.5]]) {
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
const me = () => { try { return JSON.parse(read(ME)); } catch { return null; } };

async function showOutbox() {
  const el = $("#adm-out");
  if (!el) return;
  el.innerHTML = outboxHtml(await outboxAll().catch(() => []), { live: Boolean(live()), timeZone: ctx.config.timeZone });
}

function paint() {
  ctx.root.innerHTML = adminView({ hasKey: Boolean(read(KEY)), me: me(), live: Boolean(live()), region: ctx.region });
  const form = $("#adm-form");
  if (form) form.innerHTML = noteFormHtml({ rows: ctx.rows, today: ctx.today });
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
    el.innerHTML = notesListHtml(out.notes ?? [], { me: me(), timeZone: ctx.config.timeZone, names });
  } catch {
    status("Could not load the notes. Check the signal.");
  }
}

let made = null;
async function loadKeys() {
  const el = $("#adm-keys");
  try {
    const out = await (await api("GET", "keys")).json();
    el.innerHTML = keysHtml(out.keys ?? [], { self: out.self, made, timeZone: ctx.config.timeZone });
    made = null;
  } catch {
    status("Could not load the keys. Check the signal.");
  }
}

async function onClick(e) {
  const b = e.target.closest?.("[data-adm]");
  if (!b || !ctx.root.contains(b) || b.tagName === "SELECT") return;
  const act = b.dataset.adm;
  if (act === "forget") {
    if (!confirm("Forget this device's key? Notes still waiting stay on the phone.")) return;
    write(KEY, null); write(ME, null); paint();
  } else if (act === "send") sendOutbox();
  else if (act === "load-notes") loadNotes();
  else if (act === "load-keys") loadKeys();
  else if (act === "status") {
    const res = await api("PATCH", `notes/${b.dataset.id}`, { json: { status: b.dataset.status } }).catch(() => null);
    if (res?.ok) loadNotes(); else status("Could not change it. Check the signal.");
  } else if (act === "revoke") {
    if (!confirm("Revoke this key? That device can no longer send or read.")) return;
    const res = await api("POST", `keys/${b.dataset.id}/revoke`).catch(() => null);
    if (res?.ok) loadKeys(); else status("Could not revoke it.");
  } else if (act === "photo") {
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
  if (which === "key") {
    const key = String(new FormData(form).get("key") ?? "").trim();
    if (!KEY_PATTERN.test(key)) { alert("That does not look like a device key. It starts with mk_."); return; }
    write(KEY, key);
    write(ME, null);
    paint();
    if ((await checkKey()) !== null) paint();
    sendOutbox();
  } else if (which === "note") {
    await saveNote(form);
  } else if (which === "new-key") {
    const data = new FormData(form);
    const res = await api("POST", "keys", { json: { name: String(data.get("name") ?? ""), role: String(data.get("role") ?? "") } }).catch(() => null);
    if (res?.status === 201) { made = await res.json(); loadKeys(); } else status("Could not make the key. Check the name.");
  }
}

function onChange(e) {
  if (e.target.id !== "adm-kind" || !ctx.root.contains(e.target)) return;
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
  if (read(KEY)) {
    const known = await checkKey();
    if (turn === mounted && known !== null && document.body.contains(ctx.root)) paint();
    sendOutbox();
  }
}

