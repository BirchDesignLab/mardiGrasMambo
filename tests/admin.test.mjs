import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bearer, can, keyHash, newId, newKey, validateNewKey, ROLES, CAPABILITIES, KEY_PATTERN } from "../lib/admin.mjs";
import { KINDS, validateNote, noteSummary, photoOk, PHOTO_MAX_BYTES } from "../lib/admin-notes.mjs";
import { handleAdmin } from "../worker/src/admin.mjs";
import worker from "../worker/src/index.mjs";
import { memoryStore } from "../worker/src/store.mjs";

const ORIGIN = "https://parade.example.test";
const NOW = Date.UTC(2027, 0, 2, 20, 0, 0);
const RULES = { timeZone: "America/Chicago", box: null, groups: {}, was: {}, events: { "os-night": { id: "os-night", calendar: "carnival", slot: { type: "date", month: 1, day: 2 }, route: { group: null }, retired: null, seasons: {} } } };
const okLimiter = { limit: async () => ({ success: true }) };
const env = (extra = {}) => ({ ALLOWED_ORIGIN: ORIGIN, ADMIN_LIMIT: okLimiter, ...extra });

async function setup() {
  const store = memoryStore();
  const keys = {};
  for (const [name, role] of [["owner phone", "owner"], ["helper", "qa"]]) {
    const key = newKey();
    const id = newId();
    await store.addKey({ id, hash: await keyHash(key), name, role, made: NOW });
    keys[role] = { key, id };
  }
  const call = (method, path, { key, body, origin = ORIGIN, type, raw, env: e } = {}) => {
    const headers = {};
    if (origin) headers.origin = origin;
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (raw !== undefined) headers["content-type"] = type;
    const req = new Request(`https://api.example.test${path}`, { method, headers, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    return handleAdmin(req, e ?? env(), { store, rules: RULES, now: () => NOW });
  };
  return { store, keys, call };
}

const note = (extra = {}) => ({ id: newId(), kind: "route-ok", parade: "os-night", region: "ms-coast", at: NOW - 60_000, lat: 30.4, lon: -88.8, acc: 12, text: "", fields: {}, ...extra });

test("keys: format, hash, bearer header", async () => {
  const k = newKey();
  assert.match(k, KEY_PATTERN);
  assert.notEqual(newKey(), k);
  assert.equal((await keyHash(k)).length, 64);
  assert.equal(await keyHash(k), await keyHash(k));
  assert.equal(bearer(`Bearer ${k}`), k);
  for (const bad of [null, "", k, `Basic ${k}`, "Bearer mk_short"]) assert.equal(bearer(bad), null);
});

test("roles: owner can do everything, qa only adds and reads its own notes", () => {
  for (const c of Object.keys(CAPABILITIES)) assert.ok(can("owner", c));
  assert.deepEqual(ROLES.qa, ["notes:add", "notes:read"]);
  assert.equal(can("qa", "keys:manage"), false);
  assert.equal(CAPABILITIES["flags:device"], "Turn unfinished features on for this device");
  assert.equal(can("owner", "flags:device"), true);
  assert.equal(can("qa", "flags:device"), false);
  assert.equal(can("nobody", "notes:add"), false);
  assert.equal(can("__proto__", "notes:add"), false);
  assert.equal(validateNewKey({ name: "spare phone", role: "qa" }).ok, true);
  assert.equal(validateNewKey({ name: "<b>", role: "qa" }).ok, false);
  assert.equal(validateNewKey({ name: "x", role: "boss" }).ok, false);
});

test("validateNote: kinds, parade, time, spot, fields", () => {
  const good = validateNote(note({ kind: "lot", parade: null, fields: { state: "full", price: " $20 " } }), { parades: new Set(["os-night"]), now: NOW });
  assert.equal(good.ok, true);
  assert.deepEqual(good.note.fields, { state: "full", price: "$20" });
  const P = { parades: new Set(["os-night"]), now: NOW };
  assert.equal(validateNote(note({ kind: "nope" }), P).ok, false);
  assert.ok(validateNote(note({ parade: null }), P).errors.parade, "route notes need a parade");
  assert.ok(validateNote(note({ parade: "elsewhere" }), P).errors.parade);
  assert.ok(validateNote(note({ at: NOW + 3_600_000 }), P).errors.at, "not from the future");
  assert.ok(validateNote(note({ lat: 95 }), P).errors.spot);
  assert.equal(validateNote(note({ lat: null, lon: null }), P).ok, true, "the spot is optional");
  assert.ok(validateNote(note({ kind: "lot", parade: null, fields: { state: "packed" } }), P).errors["fields.state"]);
  assert.ok(validateNote(note({ kind: "sign", parade: null, fields: {} }), P).errors["fields.says"]);
  assert.ok(validateNote(note({ kind: "general", parade: null, text: "" }), P).errors.text, "a kind with no fields needs words");
  assert.ok(validateNote(note({ text: "a\u0007b" }), P).errors.text);
  assert.ok(validateNote(note({ id: "x" }), P).errors.id);
  for (const k of KINDS) for (const f of k.fields) assert.ok(["choice", "text"].includes(f.type), `${k.id}.${f.id}`);
  assert.equal(new Set(KINDS.map((k) => k.id)).size, KINDS.length);
  assert.match(noteSummary({ kind: "lot", fields: { state: "full" }, text: "cash only" }), /Parking lot.*The lot: full.*cash only/);
  assert.equal(photoOk("image/jpeg", 1000), true);
  assert.equal(photoOk("image/png", 1000), false);
  assert.equal(photoOk("image/jpeg", PHOTO_MAX_BYTES + 1), false);
});

test("admin routes: no key, a wrong key, a revoked key, the wrong origin", async () => {
  const { store, keys, call } = await setup();
  assert.equal((await call("GET", "/admin/me")).status, 401);
  assert.equal((await call("GET", "/admin/me", { key: newKey() })).status, 401);
  assert.equal((await call("GET", "/admin/me", { key: keys.owner.key, origin: "https://elsewhere.test" })).status, 403);
  const me = await (await call("GET", "/admin/me", { key: keys.qa.key })).json();
  assert.deepEqual([me.name, me.role, me.can], ["helper", "qa", ["notes:add", "notes:read"]]);
  assert.equal((await call("GET", "/admin/me", { key: keys.owner.key, origin: null })).status, 200, "scripts send no origin");
  await store.revokeKey(keys.qa.id, NOW);
  assert.equal((await call("GET", "/admin/me", { key: keys.qa.key })).status, 401);
  assert.equal((await call("OPTIONS", "/admin/me")).status, 204);
});

test("admin routes: fail closed without the store or the limiter, and when busy", async () => {
  const { keys, call } = await setup();
  assert.equal((await call("GET", "/admin/me", { key: keys.owner.key, env: { ALLOWED_ORIGIN: ORIGIN } })).status, 503);
  const busy = { limit: async () => ({ success: false }) };
  assert.equal((await call("GET", "/admin/me", { key: keys.owner.key, env: env({ ADMIN_LIMIT: busy }) })).status, 429);
  const req = new Request("https://api.example.test/admin/me", { headers: { authorization: `Bearer ${keys.owner.key}` } });
  assert.equal((await handleAdmin(req, env(), { store: null, rules: RULES })).status, 503);
});

test("notes: sent twice, kept once; bad ones named; qa sees only its own", async () => {
  const { keys, call } = await setup();
  const a = note();
  const b = note({ kind: "sign", parade: null, fields: { says: "Tow away zone 4 pm to midnight" } });
  const bad = note({ kind: "nope" });
  let out = await (await call("POST", "/admin/notes", { key: keys.qa.key, body: { notes: [a, b, bad] } })).json();
  assert.deepEqual(out.kept, [a.id, b.id]);
  assert.deepEqual(out.saved, [a.id, b.id]);
  assert.ok(out.errors[bad.id].kind);
  out = await (await call("POST", "/admin/notes", { key: keys.qa.key, body: { notes: [a] } })).json();
  assert.deepEqual([out.kept, out.saved], [[a.id], []]);
  await call("POST", "/admin/notes", { key: keys.owner.key, body: { notes: [note()] } });
  const qaList = await (await call("GET", "/admin/notes", { key: keys.qa.key })).json();
  assert.equal(qaList.notes.length, 2);
  const all = await (await call("GET", "/admin/notes?status=open", { key: keys.owner.key })).json();
  assert.equal(all.notes.length, 3);
  assert.equal(all.notes.find((n) => n.id === a.id).by, "helper");
  assert.deepEqual(all.notes.find((n) => n.id === b.id).fields, { says: "Tow away zone 4 pm to midnight" });
  assert.equal((await call("POST", "/admin/notes", { key: keys.qa.key, body: { notes: [] } })).status, 400);
  assert.equal((await call("POST", "/admin/notes", { key: keys.qa.key, body: { notes: Array.from({ length: 21 }, () => note()) } })).status, 400);
});

test("notes: status needs notes:update; photos need the note's own key or read-all", async () => {
  const { keys, call } = await setup();
  const a = note();
  await call("POST", "/admin/notes", { key: keys.qa.key, body: { notes: [a] } });
  assert.equal((await call("PATCH", `/admin/notes/${a.id}`, { key: keys.qa.key, body: { status: "used" } })).status, 403);
  assert.equal((await call("PATCH", `/admin/notes/${a.id}`, { key: keys.owner.key, body: { status: "gone" } })).status, 400);
  assert.equal((await call("PATCH", `/admin/notes/${a.id}`, { key: keys.owner.key, body: { status: "used" } })).status, 200);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  assert.equal((await call("PUT", `/admin/notes/${a.id}/photo`, { key: keys.qa.key, raw: jpeg, type: "image/png" })).status, 413);
  assert.equal((await call("PUT", `/admin/notes/${a.id}/photo`, { key: keys.qa.key, raw: jpeg, type: "image/jpeg" })).status, 200);
  assert.equal((await call("PUT", `/admin/notes/${newId()}/photo`, { key: keys.qa.key, raw: jpeg, type: "image/jpeg" })).status, 404);
  const got = await call("GET", `/admin/notes/${a.id}/photo`, { key: keys.owner.key });
  assert.equal(got.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), jpeg);
  const list = await (await call("GET", "/admin/notes", { key: keys.owner.key })).json();
  assert.equal(list.notes[0].photo, true);
  assert.equal(list.notes[0].status, "used");
});

test("keys: only an owner makes and revokes; the key shows once; no key revokes itself", async () => {
  const { keys, call } = await setup();
  assert.equal((await call("GET", "/admin/keys", { key: keys.qa.key })).status, 403);
  const made = await (await call("POST", "/admin/keys", { key: keys.owner.key, body: { name: "spare", role: "qa" } })).json();
  assert.match(made.key, KEY_PATTERN);
  assert.equal((await call("GET", "/admin/me", { key: made.key })).status, 200);
  const list = await (await call("GET", "/admin/keys", { key: keys.owner.key })).json();
  assert.equal(list.keys.length, 3);
  assert.ok(list.keys.every((k) => !("hash" in k) && !("key" in k)));
  assert.equal((await call("POST", `/admin/keys/${keys.owner.id}/revoke`, { key: keys.owner.key })).status, 409);
  assert.equal((await call("POST", `/admin/keys/${made.id}/revoke`, { key: keys.owner.key })).status, 200);
  assert.equal((await call("GET", "/admin/me", { key: made.key })).status, 401);
  assert.equal((await call("POST", `/admin/keys/${made.id}/revoke`, { key: keys.owner.key })).status, 404);
});

test("the worker sends /admin to the admin routes and keeps notes through the hourly purge", async () => {
  const res = await worker.fetch(new Request("https://api.example.test/admin/me", { headers: { origin: ORIGIN } }), env());
  assert.equal(res.status, 503, "no database bound: the admin routes answer, not the report form");
  const wrangler = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");
  assert.match(wrangler, /"name": "ADMIN_LIMIT"/);
  const schema = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");
  for (const t of ["admin_keys", "notes", "note_photos"]) assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} `));
});

import { adminView, noteFormHtml, notesListHtml, outboxHtml, keysHtml, paradeOptions } from "../lib/admin-views.mjs";
import { buildReport } from "../lib/admin-report.mjs";
import { ADMIN_LIBS, BROWSER_LIBS, planBuild, isExtra } from "../lib/build-site.mjs";
import { parseHash } from "../lib/links.mjs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";

const ROWS = [
  { id: "later", name: "Later Parade", city: "Biloxi", date: "2027-02-01" },
  { id: "os-night", name: "Night <Parade>", city: "Ocean Springs", date: "2027-01-02" },
];

test("admin screen: key form first; sections follow the key's role", () => {
  assert.equal(parseHash("#/admin").view, "admin");
  const none = adminView({ hasKey: false, me: null, live: null, region: null });
  assert.match(none, /data-adm-form="key"/);
  assert.match(none, /no address yet/);
  const qa = adminView({ hasKey: true, me: { name: "helper", role: "qa" }, live: true, region: { name: "Coast" } });
  assert.match(qa, /id="adm-form"/);
  assert.match(qa, /Sent from this key/);
  assert.doesNotMatch(qa, /adm-keys/);
  const owner = adminView({ hasKey: true, me: { name: "phone", role: "owner" }, live: true, region: { name: "Coast" } });
  assert.match(owner, /adm-keys/);
  assert.match(owner, /<h2>Notes<\/h2>/);
});

test("admin screen: today's parades first, names escaped, fields from the kind", () => {
  const opts = paradeOptions(ROWS, "2027-01-02");
  assert.ok(opts.indexOf("os-night") < opts.indexOf("later"));
  assert.match(opts, /Today: Night &lt;Parade&gt;/);
  const sign = noteFormHtml({ kindId: "sign", rows: ROWS, today: "2027-01-02" });
  assert.match(sign, /name="f\.says"[^>]*required/);
  assert.match(sign, /<option value="">No parade<\/option>/, "a sign needs no parade");
  assert.match(sign, /Save where I am now/);
  const reviewed = noteFormHtml({ kindId: "route-reviewed", rows: ROWS, today: "2027-01-02" });
  assert.doesNotMatch(reviewed, /No parade|Save where I am/);
  assert.match(outboxHtml([], { live: true, timeZone: "America/Chicago" }), /Nothing waiting/);
  const waiting = outboxHtml([{ note: { kind: "general", text: "<b>hi</b>", at: NOW, lat: null, parade: null }, photo: {} }], { live: true, timeZone: "America/Chicago" });
  assert.match(waiting, /&lt;b&gt;hi.*with a photo.*no position/s);
  const list = notesListHtml([{ id: "a".repeat(32), kind: "lot", fields: { state: "full" }, text: "", parade: "os-night", at: NOW, lat: 30.4, lon: -88.8, photo: true, status: "open", by: "helper" }], { me: { role: "owner" }, timeZone: "America/Chicago", names: { "os-night": "Night" } });
  assert.match(list, /openstreetmap\.org/);
  assert.match(list, /data-status="used"/);
  assert.match(keysHtml([{ id: "k1", name: "phone", role: "owner", made: NOW, revoked: null }], { self: "k1", made: { name: "spare", key: "mk_x" }, timeZone: "America/Chicago" }), /this device.*shown this once/s);
});

test("pull report: grouped by parade, miles along the route, reviewed routes picked out", () => {
  const route = { type: "Feature", properties: { review: "unreviewed", legs: [{ along: "A Street", to: "B Street", lengthMiles: 0.6 }] }, geometry: { type: "LineString", coordinates: [[-88.9, 30.39], [-88.89, 30.39]] } };
  const notes = [
    { id: "1".repeat(32), kind: "route-wrong", parade: "os-night", at: NOW, lat: 30.39, lon: -88.895, acc: 8, text: "", fields: { really: "Turns on C Street" }, photo: true, by: "phone" },
    { id: "2".repeat(32), kind: "route-reviewed", parade: "os-night", at: NOW, lat: null, lon: null, text: "", fields: { verdict: "matches" }, photo: false },
    { id: "3".repeat(32), kind: "general", parade: null, at: NOW, lat: null, lon: null, text: "Lots of trash cans", fields: {}, photo: false },
  ];
  const r = buildReport(notes, { parades: [{ id: "os-night", name: "Night", city: "Ocean Springs", route: { group: "g1" } }], routes: { g1: route }, timeZone: "America/Chicago", today: "2027-01-03" });
  assert.deepEqual(r.reviewed, ["g1"]);
  assert.equal(r.used.length, 3);
  assert.match(r.markdown, /## Night, Ocean Springs[\s\S]*Turns on C Street[\s\S]*0\.30 of 0\.60 mi along[\s\S]*\[photo\]\(photos\/1{32}\.jpg\)/);
  assert.match(r.markdown, /## No parade[\s\S]*trash cans/);
});

test("build: the admin screen goes under admin/, saved with the extras, never in the core", () => {
  assert.ok(isExtra("admin/app.mjs"));
  const libFiles = Object.fromEntries([...BROWSER_LIBS, ...ADMIN_LIBS].map((n) => [n, readFileSync(new URL(`../lib/${n}`, import.meta.url), "utf8")]));
  const siteFiles = Object.fromEntries(["index.html", "app.css", "app.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg"].map((n) => [n, readFileSync(new URL(`../site/${n}`, import.meta.url), "utf8")]));
  const model = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
  const { files } = planBuild({ siteFiles, libFiles, model, routeFeatures: {}, edition: model.edition, builtIso: "2026-12-10T12:00:00.000Z" });
  for (const p of ["admin/app.mjs", ...ADMIN_LIBS.map((n) => `admin/lib/${n}`)]) assert.ok(files.has(p), p);
  const sw = files.get("sw.js");
  const precache = JSON.parse(/const PRECACHE = (.*);/.exec(sw)[1]);
  assert.ok(precache.every((p) => !p.startsWith("admin/")));
  assert.match(/const EXTRA = (.*);/.exec(sw)[1], /admin\/app\.mjs/);
  for (const name of ADMIN_LIBS) for (const m of libFiles[name].matchAll(/from\s*"([^"]+)"/g)) assert.ok(ADMIN_LIBS.includes(m[1].slice(2)), `${name} imports ${m[1]}`);
});
