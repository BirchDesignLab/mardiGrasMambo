import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { handleAdmin } from "../worker/src/v1/admin.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
import { liveCacheKey, ttlCache } from "../worker/src/v1/cache.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";
import { CAPABILITIES, KEY_PATTERN, PRESETS, keyHash, newId, newKey } from "../lib/admin.mjs";
import { PHOTO_MAX_BYTES } from "../lib/admin-notes.mjs";

const ORIGIN = "https://parade.example.test";
const HOST = "https://worker.example.test";
const ZONE = "America/Chicago";
const MIN = 60_000;
const DAY_MS = 86_400_000;
const NOW = Date.UTC(2027, 1, 7, 1, 0); // 7 pm on Sat 2027-02-06 in Chicago
const DAY = "2027-02-06";
const O = `night-krewe@${DAY}`;
const CX = `cx@${DAY}`;
const NOLA = `nola-krewe@${DAY}`;

const run = (date, extra = {}) => ({ date, time: "18:30", evidence: "confirmed", sources: ["src"], checked: "2026-12-01", ...extra });
const series = (id, runs, extra = {}) => ({
  id, was: [], kind: "parade", calendar: "carnival", name: id, region: "ms-coast", organiser: null, slot: { type: "offset", days: -3 },
  usualTime: "14:00", route: { group: "g" }, retired: null, seasons: { 2027: { runs } }, ...extra,
});
const ROUTES = { g: { properties: { lengthMiles: 2.31 }, geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } } };
const RULES = buildWorkerRules({
  edition: { timeZone: ZONE },
  events: [
    series("night-krewe", [run(DAY)], { was: ["old-night"], organiser: "krewe-of-night" }),
    series("cx", [run(DAY, { state: "cancelled" })], { organiser: "city-of-biloxi" }),
    series("nola-krewe", [run(DAY)], { region: "la-nola" }),
  ],
}, ROUTES);

const ALL = Object.keys(CAPABILITIES);
const LIMITER = { limit: async () => ({ success: true }) };

async function rig({ env = {} } = {}) {
  const store = memoryStore();
  const clock = { now: NOW };
  const cache = ttlCache(() => clock.now);
  const accepted = [];
  let acceptReading; // undefined: the real one
  const fullEnv = { ALLOWED_ORIGIN: ORIGIN, ADMIN_LIMIT: LIMITER, SIGHTING_LIMIT: LIMITER, PARKING_LIMIT: LIMITER, ...env };
  const handler = makeHandler({
    storeFor: () => store, cache, rules: RULES, now: () => clock.now, log: () => {},
    slots: { admin: (request, e, deps) => handleAdmin(request, e, acceptReading ? { ...deps, acceptReading } : deps) },
  });
  const r = {
    store, clock, cache, accepted, env: fullEnv,
    spy(answer = { ok: true, o: O, at: NOW }) {
      acceptReading = async (deps, body, options) => (accepted.push({ deps, body, options }), answer);
    },
    async addKey(over = {}) {
      const key = newKey();
      const id = newId();
      await store.addKey({ id, hash: await keyHash(key), name: "phone", label: "volunteer", capabilities: ALL, scope: {}, expires: NOW + 30 * DAY_MS, made: NOW - DAY_MS, madeBy: null, ...over });
      return { key, id };
    },
    send: (request, e = fullEnv) => handler(request, e, { waitUntil() {} }),
    call(method, path, { key, body, origin = ORIGIN, raw, type, env: e } = {}) {
      const headers = {};
      if (origin) headers.origin = origin;
      if (key) headers.authorization = `Bearer ${key}`;
      if (body !== undefined) headers["content-type"] = "application/json";
      if (raw !== undefined) headers["content-type"] = type;
      const init = { method, headers, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) };
      return r.send(new Request(`${HOST}${path}`, init), e);
    },
  };
  r.owner = await r.addKey({ name: "owner phone" });
  r.qa = await r.addKey({ name: "helper", capabilities: PRESETS.qa });
  r.status = await r.addKey({ name: "desk", capabilities: PRESETS.status, label: "organiser" });
  return r;
}

const answer = async (res) => ({ status: res.status, ...(await res.json()) });
const errorOf = async (res) => [res.status, (await res.json()).error];
const note = (extra = {}) => ({ id: newId(), kind: "route-ok", parade: "night-krewe", region: "ms-coast", at: NOW - MIN, lat: 30.4, lon: -88.8, acc: 12, text: "", fields: {}, ...extra });
const statusBody = (extra = {}) => ({ o: O, state: "delayed", note: "Floats are late.", source: { name: "Krewe page", url: "https://krewe.example.test/" }, ...extra });
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

// ---- every request ----
test("every request: a key is needed; a wrong, revoked or expired key is refused, each by its code", async () => {
  const r = await rig();
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/me")), [401, "key"]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/me", { key: newKey() })), [401, "key"]);
  await r.store.revokeKey(r.qa.id, NOW - 1);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/me", { key: r.qa.key })), [401, "key"]);
  const old = await r.addKey({ expires: NOW });
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/me", { key: old.key })), [401, "key-expired"]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/counts", { key: old.key })), [401, "key-expired"]);
});

test("every request: the page's origin or none (a script), and fail closed without store or limiter", async () => {
  const r = await rig();
  const me = (opts) => r.call("GET", "/v1/admin/me", { key: r.owner.key, ...opts });
  assert.deepEqual(await errorOf(await me({ origin: "https://elsewhere.test" })), [403, "origin"]);
  assert.equal((await me({ origin: null })).status, 200, "scripts send no origin");
  assert.deepEqual(await errorOf(await me({ env: { ALLOWED_ORIGIN: ORIGIN } })), [503, "resting"], "no limiter binding");
  assert.deepEqual(await errorOf(await me({ env: { ...r.env, ADMIN_LIMIT: { limit: async () => ({ success: false }) } } })), [429, "busy"]);
  const res = await handleAdmin(new Request(`${HOST}/v1/admin/me`, { headers: { authorization: `Bearer ${r.owner.key}` } }), r.env, { store: null, rules: RULES, now: () => NOW });
  assert.deepEqual(await errorOf(res), [503, "resting"]);
});

test("me: who the key is, what it may do, its reach and its expiry", async () => {
  const r = await rig();
  const scoped = await r.addKey({ name: "float desk", label: "city", capabilities: ["live:post"], scope: { events: ["night-krewe"] } });
  assert.deepEqual(await answer(await r.call("GET", "/v1/admin/me", { key: scoped.key })), {
    status: 200, ok: true, id: scoped.id, name: "float desk", label: "city", capabilities: ["live:post"], scope: { events: ["night-krewe"] }, expires: NOW + 30 * DAY_MS,
  });
});

test("no flags route: device flags never reach the backend", async () => {
  const r = await rig();
  for (const method of ["GET", "POST"]) assert.deepEqual(await errorOf(await r.call(method, "/v1/admin/flags", { key: r.owner.key })), [404, "route"]);
});

// ---- notes and photos ----
test("notes: sent twice, kept once; bad ones named; a qa key sees only its own", async () => {
  const r = await rig();
  const a = note();
  const b = note({ kind: "sign", parade: null, fields: { says: "Tow away zone 4 pm to midnight" } });
  const bad = note({ kind: "nope" });
  let out = await answer(await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes: [a, b, bad] } }));
  assert.deepEqual([out.status, out.kept, out.saved], [200, [a.id, b.id], [a.id, b.id]]);
  assert.ok(out.errors[bad.id].kind);
  out = await answer(await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes: [a] } }));
  assert.deepEqual([out.kept, out.saved], [[a.id], []]);
  await r.call("POST", "/v1/admin/notes", { key: r.owner.key, body: { notes: [note()] } });
  assert.equal((await answer(await r.call("GET", "/v1/admin/notes", { key: r.qa.key }))).notes.length, 2, "its own only");
  const all = await answer(await r.call("GET", "/v1/admin/notes?status=open", { key: r.owner.key }));
  assert.equal(all.notes.length, 3);
  assert.equal(all.notes.find((n) => n.id === a.id).by, "helper");
  for (const notes of [[], Array.from({ length: 21 }, () => note())]) {
    assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes } })), [400, "invalid"]);
  }
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes: [a], extra: 1 } })), [400, "unknown-field"]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/notes?status=gone", { key: r.owner.key })), [400, "invalid"]);
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/notes", { key: r.status.key, body: { notes: [a] } })), [403, "not-allowed"]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/notes", { key: r.status.key })), [403, "not-allowed"]);
});

test("notes: a scoped key reads only notes in its scope and writes only there", async () => {
  const r = await rig();
  const coast = note();
  const nola = note({ parade: "nola-krewe", region: "la-nola" });
  const loose = note({ kind: "general", parade: null, region: "la-nola", text: "Water at the corner" });
  await r.call("POST", "/v1/admin/notes", { key: r.owner.key, body: { notes: [coast, nola, loose] } });
  const reader = await r.addKey({ capabilities: ["notes:read"], scope: { regions: ["ms-coast"] } });
  const seen = await answer(await r.call("GET", "/v1/admin/notes", { key: reader.key }));
  assert.deepEqual(seen.notes.map((n) => n.id), [coast.id]);
  for (const n of [coast, nola]) await r.store.putPhoto(n.id, "image/jpeg", JPEG);
  assert.equal((await r.call("GET", `/v1/admin/notes/${coast.id}/photo`, { key: reader.key })).status, 200, "in reach");
  assert.deepEqual(await errorOf(await r.call("GET", `/v1/admin/notes/${nola.id}/photo`, { key: reader.key })), [404, "none"], "a photo out of reach");

  const writer = await r.addKey({ capabilities: ["notes:write"], scope: { events: ["night-krewe"] } });
  const mine = note();
  const away = note({ parade: "nola-krewe", region: "la-nola" });
  const out = await answer(await r.call("POST", "/v1/admin/notes", { key: writer.key, body: { notes: [mine, away] } }));
  assert.deepEqual(out.saved, [mine.id]);
  assert.ok(out.errors[away.id].scope);
});

test("notes: a scoped reader reaches its notes behind more than a store page of others", async () => {
  const r = await rig();
  const away = () => note({ parade: "nola-krewe", region: "la-nola" });
  await r.store.addNotes(Array.from({ length: 499 }, away), r.owner.id, NOW - 3 * MIN);
  // Two notes received together where a store page ends: the first is read on both sides of it.
  const first = note({ id: "0".repeat(32) });
  await r.store.addNotes([first, away(), { ...away(), id: "f".repeat(32) }], r.owner.id, NOW - 2 * MIN);
  await r.store.addNotes(Array.from({ length: 400 }, away), r.owner.id, NOW - 2 * MIN + 1);
  const later = note();
  await r.store.addNotes([later], r.owner.id, NOW - MIN);
  const reader = await r.addKey({ capabilities: ["notes:read"], scope: { regions: ["ms-coast"] } });
  const list = async (q = "") => (await answer(await r.call("GET", `/v1/admin/notes${q}`, { key: reader.key }))).notes.map((n) => n.id);
  assert.deepEqual(await list(), [first.id, later.id]);
  assert.deepEqual(await list("?limit=1"), [first.id]);
  assert.deepEqual(await list(`?since=${NOW - 2 * MIN + 1}`), [later.id]);
});

test("notes: more than a store page received at one time does not stop a scoped reader", async () => {
  const r = await rig();
  await r.store.addNotes(Array.from({ length: 501 }, () => note({ parade: "nola-krewe", region: "la-nola" })), r.owner.id, NOW - 2 * MIN);
  const later = note();
  await r.store.addNotes([later], r.owner.id, NOW - MIN);
  const reader = await r.addKey({ capabilities: ["notes:read"], scope: { regions: ["ms-coast"] } });
  assert.deepEqual((await answer(await r.call("GET", "/v1/admin/notes", { key: reader.key }))).notes.map((n) => n.id), [later.id]);
});

test("notes: marking needs notes:write and the note in reach", async () => {
  const r = await rig();
  const a = note();
  const others = note();
  await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes: [a] } });
  await r.call("POST", "/v1/admin/notes", { key: r.owner.key, body: { notes: [others] } });
  assert.equal((await r.call("PATCH", `/v1/admin/notes/${a.id}`, { key: r.qa.key, body: { status: "used" } })).status, 200, "its own");
  assert.deepEqual(await errorOf(await r.call("PATCH", `/v1/admin/notes/${others.id}`, { key: r.qa.key, body: { status: "used" } })), [404, "none"], "a qa key cannot touch others' notes");
  assert.deepEqual(await errorOf(await r.call("PATCH", `/v1/admin/notes/${a.id}`, { key: r.owner.key, body: { status: "gone" } })), [400, "invalid"]);
  assert.deepEqual(await errorOf(await r.call("PATCH", `/v1/admin/notes/${newId()}`, { key: r.owner.key, body: { status: "used" } })), [404, "none"]);
  assert.deepEqual(await errorOf(await r.call("PATCH", `/v1/admin/notes/${a.id}`, { key: r.status.key, body: { status: "used" } })), [403, "not-allowed"]);
  assert.equal((await r.call("PATCH", `/v1/admin/notes/${others.id}`, { key: r.owner.key, body: { status: "set-aside" } })).status, 200);
  const list = await answer(await r.call("GET", "/v1/admin/notes", { key: r.owner.key }));
  assert.deepEqual(Object.fromEntries(list.notes.map((n) => [n.id, n.status])), { [a.id]: "used", [others.id]: "set-aside" });
});

test("notes: a scoped writer gets none for the status or photo of its own note once it lies outside its scope", async () => {
  const r = await rig();
  const writer = await r.addKey({ capabilities: ["notes:write"], scope: { regions: ["ms-coast"] } });
  const nola = note({ parade: "nola-krewe", region: "la-nola" });
  await r.store.addNotes([nola], writer.id, NOW);
  await r.store.putPhoto(nola.id, "image/jpeg", JPEG);
  assert.deepEqual(await errorOf(await r.call("PATCH", `/v1/admin/notes/${nola.id}`, { key: writer.key, body: { status: "used" } })), [404, "none"], "status");
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/notes/${nola.id}/photo`, { key: writer.key })), [404, "none"], "photo");
  assert.notEqual(await r.store.photo(nola.id), null, "the photo stays");
  const own = note({ parade: "os-night", region: "ms-coast" });
  await r.store.addNotes([own], writer.id, NOW);
  await r.store.putPhoto(own.id, "image/jpeg", JPEG);
  assert.equal((await r.call("PATCH", `/v1/admin/notes/${own.id}`, { key: writer.key, body: { status: "used" } })).status, 200, "inside the scope the same calls work");
  assert.equal((await r.call("DELETE", `/v1/admin/notes/${own.id}/photo`, { key: writer.key })).status, 200);
  assert.equal(await r.store.photo(own.id), null, "its photo is cleared");
  const mine = await answer(await r.call("GET", "/v1/admin/notes", { key: writer.key }));
  assert.equal(mine.notes.find((n) => n.id === own.id)?.status, "used", "its status changed");
});

test("photos: put, get and delete; the delete clears the note's photo", async () => {
  const r = await rig();
  const a = note();
  const others = note();
  await r.call("POST", "/v1/admin/notes", { key: r.qa.key, body: { notes: [a] } });
  await r.call("POST", "/v1/admin/notes", { key: r.owner.key, body: { notes: [others] } });
  const put = (id, raw, type = "image/jpeg", key = r.qa.key) => r.call("PUT", `/v1/admin/notes/${id}/photo`, { key, raw, type });
  assert.deepEqual(await errorOf(await put(a.id, JPEG, "image/png")), [415, "type"]);
  assert.deepEqual(await errorOf(await put(a.id, new Uint8Array(PHOTO_MAX_BYTES + 1))), [413, "size"]);
  assert.deepEqual(await errorOf(await put(others.id, JPEG)), [404, "none"], "a qa key cannot add to others' notes");
  assert.deepEqual(await errorOf(await put(a.id, JPEG, "image/jpeg", r.status.key)), [403, "not-allowed"]);
  assert.equal((await put(a.id, JPEG)).status, 200);
  const got = await r.call("GET", `/v1/admin/notes/${a.id}/photo`, { key: r.owner.key });
  assert.equal(got.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), JPEG);
  assert.equal((await r.call("GET", `/v1/admin/notes/${a.id}/photo`, { key: r.qa.key })).status, 200, "its own");
  assert.equal((await put(others.id, JPEG, "image/jpeg", r.owner.key)).status, 200);
  assert.deepEqual(await errorOf(await r.call("GET", `/v1/admin/notes/${others.id}/photo`, { key: r.qa.key })), [404, "none"], "a qa key cannot read others' photos");
  assert.equal((await answer(await r.call("GET", "/v1/admin/notes", { key: r.owner.key }))).notes.find((n) => n.id === a.id).photo, true);

  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/notes/${a.id}/photo`, { key: r.status.key })), [403, "not-allowed"]);
  const reader = await r.addKey({ capabilities: ["notes:read"] });
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/notes/${a.id}/photo`, { key: reader.key })), [403, "not-allowed"], "reading is not deleting");
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/notes/${others.id}/photo`, { key: r.qa.key })), [404, "none"]);
  assert.equal((await r.call("DELETE", `/v1/admin/notes/${a.id}/photo`, { key: r.owner.key })).status, 200);
  assert.equal((await answer(await r.call("GET", "/v1/admin/notes", { key: r.owner.key }))).notes.find((n) => n.id === a.id).photo, false);
  assert.equal(await r.store.photo(a.id), null);
  assert.deepEqual(await errorOf(await r.call("GET", `/v1/admin/notes/${a.id}/photo`, { key: r.owner.key })), [404, "none"]);
});

// ---- keys ----
test("keys: an owner lists, makes and revokes; the key shows once; no key revokes itself", async () => {
  const r = await rig();
  const body = { name: "spare", label: "city", capabilities: PRESETS.qa, scope: null, expires: null };
  const made = await answer(await r.call("POST", "/v1/admin/keys", { key: r.owner.key, body }));
  assert.equal(made.status, 201);
  assert.match(made.key, KEY_PATTERN);
  assert.deepEqual([made.name, made.label, made.capabilities, made.scope, made.expires], ["spare", "city", ["notes:write"], {}, NOW + 30 * DAY_MS]);
  const stored = await r.store.keyByHash(await keyHash(made.key));
  assert.deepEqual([stored.id, stored.madeBy, stored.made], [made.id, r.owner.id, NOW]);
  assert.equal((await r.call("GET", "/v1/admin/me", { key: made.key })).status, 200);

  const list = await answer(await r.call("GET", "/v1/admin/keys", { key: r.owner.key }));
  assert.equal(list.self, r.owner.id);
  assert.equal(list.keys.length, 4);
  assert.ok(list.keys.every((k) => !("hash" in k) && !("key" in k)));

  assert.deepEqual(await errorOf(await r.call("POST", `/v1/admin/keys/${r.owner.id}/revoke`, { key: r.owner.key })), [409, "self"]);
  assert.equal((await r.call("POST", `/v1/admin/keys/${made.id}/revoke`, { key: r.owner.key })).status, 200);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/me", { key: made.key })), [401, "key"]);
  assert.deepEqual(await errorOf(await r.call("POST", `/v1/admin/keys/${made.id}/revoke`, { key: r.owner.key })), [404, "none"]);
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/keys/nope/revoke", { key: r.owner.key })), [404, "none"]);
});

test("keys: a qa key cannot make keys; a maker cannot give more than it holds; a scoped key cannot manage keys", async () => {
  const r = await rig();
  const body = { name: "spare", label: "volunteer", capabilities: ["live:status"], scope: null, expires: null };
  for (const [method, path] of [["GET", "/v1/admin/keys"], ["POST", "/v1/admin/keys"], ["POST", `/v1/admin/keys/${r.status.id}/revoke`]]) {
    assert.deepEqual(await errorOf(await r.call(method, path, { key: r.qa.key, body: method === "POST" ? body : undefined })), [403, "not-allowed"], path);
  }
  const maker = await r.addKey({ capabilities: ["keys:manage", "notes:write"] });
  const refused = await answer(await r.call("POST", "/v1/admin/keys", { key: maker.key, body }));
  assert.deepEqual([refused.status, refused.error], [400, "invalid"]);
  assert.ok(refused.errors.capabilities);
  assert.ok((await answer(await r.call("POST", "/v1/admin/keys", { key: maker.key, body: { ...body, expires: "2028-12-31" } }))).errors.expires, "outlives its maker");
  const { scope: _scope, ...missing } = body;
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/keys", { key: r.owner.key, body: missing })), [400, "invalid"], "every field is sent, null for none");
  const scoped = await r.addKey({ capabilities: ["keys:manage"], scope: { regions: ["ms-coast"] } });
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/keys", { key: scoped.key })), [403, "scope"]);
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/keys", { key: scoped.key, body })), [403, "scope"]);
  assert.deepEqual(await errorOf(await r.call("POST", `/v1/admin/keys/${r.status.id}/revoke`, { key: scoped.key })), [403, "scope"], "a scoped key cannot revoke");
  assert.equal((await r.store.listKeys()).length, 5, "nothing made");
  assert.equal((await r.store.keyByHash(await keyHash(r.status.key))).revoked ?? null, null, "nothing revoked");
});

// ---- status ----
test("status set: written with its source, and the cached live read for the occurrence is cleared", async () => {
  const r = await rig();
  const read = () => new Request(`${HOST}/v1/live?o=${encodeURIComponent(O)}`);
  assert.equal((await r.send(read())).status, 200);
  assert.ok(await r.cache.match(liveCacheKey(read(), O)), "the read is cached");
  const res = await r.call("POST", "/v1/admin/status", { key: r.status.key, body: statusBody() });
  assert.deepEqual(await answer(res), { status: 200, ok: true, o: O });
  assert.deepEqual(await r.store.status(O), {
    o: O, series: "night-krewe", region: "ms-coast", date: DAY, newDate: null, state: "delayed", note: "Floats are late.",
    source: { name: "Krewe page", url: "https://krewe.example.test/" }, keyId: r.status.id, at: NOW,
  });
  assert.equal(await r.cache.match(liveCacheKey(read(), O)), undefined, "cleared");
  assert.equal((await (await r.send(read())).json()).status.state, "delayed");
});

test("status set: a cancelled run takes one; an unknown run does not; moved needs a new date; an old id is answered under the new", async () => {
  const r = await rig();
  const set = (body, key = r.owner.key) => r.call("POST", "/v1/admin/status", { key, body: statusBody(body) });
  assert.equal((await set({ o: CX, state: "cancelled" })).status, 200, "a status for a cancelled occurrence");
  assert.equal((await r.store.status(CX)).state, "cancelled");
  assert.deepEqual(await errorOf(await set({ o: "night-krewe@2027-02-07" })), [404, "none"], "no run that day");
  assert.deepEqual(await errorOf(await set({ o: `nobody@${DAY}` })), [404, "none"]);
  const moved = await answer(await set({ state: "moved" }));
  assert.deepEqual([moved.status, moved.error], [400, "invalid"]);
  assert.ok(moved.errors.newDate);
  assert.equal((await set({ state: "moved", newDate: "2027-02-08" })).status, 200);
  assert.equal((await r.store.status(O)).newDate, "2027-02-08");
  assert.equal((await set({ state: "delayed", newDate: "2027-02-08" })).status, 200);
  assert.equal((await r.store.status(O)).newDate, null, "a new date belongs to a move only");
  assert.deepEqual(await answer(await set({ o: `old-night@${DAY}` })), { status: 200, ok: true, o: O });
  assert.deepEqual(await errorOf(await set({ state: "late" })), [400, "invalid"]);
});

test("status: a qa key cannot post one; a scoped key posts only for the series, region or organiser it holds", async () => {
  const r = await rig();
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/status", { key: r.qa.key, body: statusBody() })), [403, "not-allowed"]);
  for (const scope of [{ events: ["night-krewe"] }, { regions: ["ms-coast"] }, { organisers: ["krewe-of-night"] }]) {
    const k = await r.addKey({ capabilities: ["live:status"], scope });
    assert.equal((await r.call("POST", "/v1/admin/status", { key: k.key, body: statusBody() })).status, 200, JSON.stringify(scope));
    assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/status", { key: k.key, body: statusBody({ o: NOLA }) })), [403, "scope"], JSON.stringify(scope));
  }
  assert.equal(await r.store.status(NOLA), null);
});

test("status clear and list: in scope only", async () => {
  const r = await rig();
  await r.call("POST", "/v1/admin/status", { key: r.owner.key, body: statusBody() });
  await r.call("POST", "/v1/admin/status", { key: r.owner.key, body: statusBody({ o: NOLA }) });
  const coast = await r.addKey({ capabilities: ["live:status"], scope: { regions: ["ms-coast"] } });
  const listed = await answer(await r.call("GET", "/v1/admin/status", { key: coast.key }));
  assert.deepEqual(listed.statuses.map((s) => s.o), [O]);
  assert.equal(listed.statuses[0].source.name, "Krewe page");
  assert.equal((await answer(await r.call("GET", "/v1/admin/status", { key: r.owner.key }))).statuses.length, 2);
  assert.equal((await answer(await r.call("GET", `/v1/admin/status?since=${NOW + 1}`, { key: r.owner.key }))).statuses.length, 0);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/status", { key: r.qa.key })), [403, "not-allowed"]);

  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/status/${NOLA}`, { key: coast.key })), [403, "scope"]);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/status/${O}`, { key: r.qa.key })), [403, "not-allowed"]);
  assert.equal((await r.call("DELETE", `/v1/admin/status/${encodeURIComponent(O)}`, { key: coast.key })).status, 200);
  assert.equal(await r.store.status(O), null);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/status/${O}`, { key: coast.key })), [404, "none"]);
  assert.deepEqual(await errorOf(await r.call("DELETE", "/v1/admin/status/not-a-key", { key: r.owner.key })), [404, "none"]);
});

// ---- trusted sighting ----
test("trusted sighting: the injected acceptReading is called with trusted: true and the key's label", async () => {
  const r = await rig();
  r.spy();
  const res = await r.call("POST", "/v1/admin/sighting", { key: r.status.key, body: { o: O, what: "front", miles: 1.2 } });
  assert.deepEqual(await errorOf(res), [403, "not-allowed"], "the status preset holds no live:post");
  const poster = await r.addKey({ capabilities: ["live:post"], label: "organiser" });
  assert.deepEqual(await answer(await r.call("POST", "/v1/admin/sighting", { key: poster.key, body: { o: O, what: "front", miles: 1.2 } })), { status: 201, ok: true, o: O, at: NOW });
  assert.equal(r.accepted.length, 1);
  const [{ deps, body, options }] = r.accepted;
  assert.deepEqual(body, { o: O, what: "front", miles: 1.2 });
  assert.equal(options.trusted, true);
  assert.equal(options.kind, "sighting");
  assert.equal(options.label, "organiser");
  assert.equal(options.env, r.env);
  assert.equal(deps.key.id, poster.id);
  assert.equal(deps.store, r.store);
});

test("trusted sighting: a key scoped to one event posts for it and gets scope for another", async () => {
  const r = await rig();
  r.spy();
  const one = await r.addKey({ capabilities: ["live:post"], scope: { events: ["night-krewe"] } });
  assert.equal((await r.call("POST", "/v1/admin/sighting", { key: one.key, body: { o: O, what: "end", miles: 0.4 } })).status, 201);
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/sighting", { key: one.key, body: { o: NOLA, what: "end", miles: 0.4 } })), [403, "scope"]);
  assert.equal(r.accepted.length, 1, "refused before the intake");
  r.spy({ ok: false, error: "not-open" });
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/sighting", { key: one.key, body: { o: O, what: "end", miles: 0.4 } })), [409, "not-open"], "the intake's answer passes through");
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/sighting", { key: one.key, body: { o: O, what: "end", miles: 0.4, seenAgo: 5 } })), [400, "unknown-field"]);
});

test("trusted sighting: through the real intake it is stored trusted, with the key's label", async () => {
  const r = await rig();
  const poster = await r.addKey({ capabilities: ["live:post"], label: "city" });
  assert.equal((await r.call("POST", "/v1/admin/sighting", { key: poster.key, body: { o: O, what: "front", miles: 1.2 } })).status, 201);
  assert.deepEqual(await r.store.sightings(O, 0), [{ o: O, what: "front", miles: 1.2, at: NOW, trusted: true, label: "city" }]);
});

// ---- hold and clear ----
test("hold: set and clear with live:hide; every parade at once needs an unscoped key", async () => {
  const r = await rig();
  const hold = (key, target, extra = {}) => r.call("POST", "/v1/admin/hold", { key, body: { target, kinds: "sighting", hours: 2, ...extra } });
  assert.deepEqual(await errorOf(await hold(r.qa.key, O)), [403, "not-allowed"]);
  assert.equal((await hold(r.status.key, O, { note: "Weather" })).status, 200);
  assert.deepEqual(await r.store.holdsFor([O], NOW), [{ target: O, kinds: "sighting", until: NOW + 2 * 3_600_000, note: "Weather", keyId: r.status.id, at: NOW }]);
  const coast = await r.addKey({ capabilities: ["live:hide"], scope: { regions: ["ms-coast"] } });
  assert.deepEqual(await errorOf(await hold(coast.key, "*")), [403, "scope"]);
  assert.deepEqual(await errorOf(await hold(coast.key, NOLA)), [403, "scope"]);
  assert.equal((await hold(coast.key, CX)).status, 200);
  assert.equal((await hold(r.status.key, "*", { kinds: "all" })).status, 200);
  assert.deepEqual(await errorOf(await hold(r.owner.key, `nobody@${DAY}`)), [404, "none"]);

  assert.deepEqual(await errorOf(await r.call("DELETE", "/v1/admin/hold/*", { key: coast.key })), [403, "scope"]);
  assert.equal((await r.call("DELETE", "/v1/admin/hold/*", { key: r.status.key })).status, 200);
  assert.equal((await r.call("DELETE", `/v1/admin/hold/${encodeURIComponent(CX)}`, { key: coast.key })).status, 200);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/hold/${CX}`, { key: coast.key })), [404, "none"]);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/hold/${O}`, { key: r.qa.key })), [403, "not-allowed"]);
  assert.deepEqual((await r.store.holdsFor([O, CX, "*"], NOW)).map((h) => h.target), [O]);
});

test("clear: an occurrence's readings go, in scope only", async () => {
  const r = await rig();
  await r.store.addSighting({ o: O, what: "front", miles: 1, at: NOW - MIN });
  await r.store.addSighting({ o: NOLA, what: "front", miles: 1, at: NOW - MIN });
  const coast = await r.addKey({ capabilities: ["live:hide"], scope: { regions: ["ms-coast"] } });
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/clear", { key: coast.key, body: { o: NOLA } })), [403, "scope"]);
  assert.deepEqual(await errorOf(await r.call("POST", "/v1/admin/clear", { key: r.qa.key, body: { o: O } })), [403, "not-allowed"]);
  assert.equal((await r.call("POST", "/v1/admin/clear", { key: coast.key, body: { o: O } })).status, 200);
  assert.equal((await r.store.sightings(O, 0)).length, 0);
  assert.equal((await r.store.sightings(NOLA, 0)).length, 1);
});

// ---- reports ----
test("reports: listed and closed with reports:read, by an unscoped key only", async () => {
  const r = await rig();
  const id = newId();
  await r.store.addReport({ id, event: "night-krewe", kind: "time", text: "Starts at 6", source: "", received: NOW - MIN });
  const listed = await answer(await r.call("GET", "/v1/admin/reports", { key: r.status.key }));
  assert.deepEqual(listed.reports.map((x) => [x.id, x.text]), [[id, "Starts at 6"]]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/reports", { key: r.qa.key })), [403, "not-allowed"]);
  const scoped = await r.addKey({ capabilities: ["reports:read"], scope: { events: ["night-krewe"] } });
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/reports", { key: scoped.key })), [403, "scope"]);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/reports/${id}`, { key: scoped.key })), [403, "scope"]);
  assert.equal((await r.call("DELETE", `/v1/admin/reports/${id}`, { key: r.status.key })).status, 200);
  assert.deepEqual(await r.store.reports(), []);
  assert.deepEqual(await errorOf(await r.call("DELETE", `/v1/admin/reports/${id}`, { key: r.status.key })), [404, "none"]);
});

test("reports: newest first, 200 a page; ?page=2 is the next 200; a page that is not a whole number from 1 is invalid", async () => {
  const r = await rig();
  for (let i = 0; i < 201; i++) {
    await r.store.addReport({ id: String(i).padStart(32, "0"), event: "night-krewe", kind: "route", text: `report ${i}`, source: "", received: NOW - (201 - i) * MIN });
  }
  const first = await answer(await r.call("GET", "/v1/admin/reports", { key: r.status.key }));
  assert.equal(first.reports.length, 200);
  assert.equal(first.reports[0].text, "report 200", "newest first");
  assert.equal(first.reports.at(-1).text, "report 1");
  assert.deepEqual((await answer(await r.call("GET", "/v1/admin/reports?page=1", { key: r.status.key }))).reports, first.reports);
  const second = await answer(await r.call("GET", "/v1/admin/reports?page=2", { key: r.status.key }));
  assert.deepEqual(second.reports.map((x) => x.text), ["report 0"]);
  assert.deepEqual((await answer(await r.call("GET", "/v1/admin/reports?page=3", { key: r.status.key }))).reports, []);
  for (const bad of ["0", "-1", "1.5", "x"]) {
    assert.deepEqual(await errorOf(await r.call("GET", `/v1/admin/reports?page=${bad}`, { key: r.status.key })), [400, "invalid"], bad);
  }
});

// ---- counts ----
test("counts: today's for any valid key, or a given day's", async () => {
  const r = await rig();
  await r.store.bumpMany([{ day: DAY, scope: "", kind: "sighting" }, { day: DAY, scope: O, kind: "sighting" }]);
  await r.store.bump("2027-02-05", "", "parking");
  const scoped = await r.addKey({ capabilities: ["notes:write"], scope: { regions: ["la-nola"] } });
  for (const key of [r.qa.key, scoped.key]) {
    assert.deepEqual(await answer(await r.call("GET", "/v1/admin/counts", { key })), {
      status: 200, ok: true, day: DAY, counts: [{ scope: "", kind: "sighting", n: 1 }, { scope: O, kind: "sighting", n: 1 }],
    });
  }
  assert.deepEqual((await answer(await r.call("GET", "/v1/admin/counts?day=2027-02-05", { key: r.qa.key }))).counts, [{ scope: "", kind: "parking", n: 1 }]);
  assert.deepEqual(await errorOf(await r.call("GET", "/v1/admin/counts?day=tomorrow", { key: r.qa.key })), [400, "invalid"]);
});
