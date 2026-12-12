import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bearer, can, keyHash, newId, newKey, validateNewKey, validName, validCapabilities, validScope, validExpires,
  CAPABILITIES, KEY_PATTERN, LABELS, PRESETS,
} from "../lib/admin.mjs";
import { KINDS, validateNote, noteSummary, photoOk, PHOTO_EDGE, PHOTO_MAX_BYTES } from "../lib/admin-notes.mjs";
import worker from "../worker/src/index.mjs";

const ORIGIN = "https://parade.example.test";
const NOW = Date.UTC(2027, 0, 2, 20, 0, 0);
const DAY_MS = 86_400_000;
const okLimiter = { limit: async () => ({ success: true }) };
const env = (extra = {}) => ({ ALLOWED_ORIGIN: ORIGIN, ADMIN_LIMIT: okLimiter, ...extra });
// The UTC date n days from NOW, and the first instant after it.
const dayAfter = (n) => new Date(NOW + n * DAY_MS).toISOString().slice(0, 10);
const endOf = (date) => Date.parse(`${date}T00:00:00Z`) + DAY_MS;

const note = (extra = {}) => ({ id: newId(), kind: "route-ok", parade: "os-night", region: "ms-coast", at: NOW - 60_000, lat: 30.4, lon: -88.8, acc: 12, text: "", fields: {}, ...extra });
const ALL = Object.keys(CAPABILITIES);
const key = (over = {}) => ({
  id: "a".repeat(32), hash: "b".repeat(64), name: "phone", label: "volunteer", capabilities: [...ALL], scope: {},
  expires: NOW + 30 * DAY_MS, made: NOW - DAY_MS, madeBy: null, revoked: null, ...over,
});
const TARGET = { region: "ms-coast", event: "night-krewe", organiser: "krewe-of-night" };

test("keys: format, hash, bearer header", async () => {
  const k = newKey();
  assert.match(k, KEY_PATTERN);
  assert.notEqual(newKey(), k);
  assert.equal((await keyHash(k)).length, 64);
  assert.equal(await keyHash(k), await keyHash(k));
  assert.equal(bearer(`Bearer ${k}`), k);
  for (const bad of [null, "", k, `Basic ${k}`, "Bearer mk_short"]) assert.equal(bearer(bad), null);
});

test("capabilities: contract 8's list in plain words, flags:device kept, no flags:set", () => {
  assert.deepEqual(ALL, ["live:post", "live:status", "live:hide", "reports:read", "notes:read", "notes:write", "flags:device", "keys:manage"]);
  assert.equal(CAPABILITIES["flags:device"], "Turn unfinished features on for this device");
  assert.equal(Object.hasOwn(CAPABILITIES, "flags:set"), false);
  for (const words of Object.values(CAPABILITIES)) assert.match(words, /^[A-Z][^.]+$/);
});

test("presets: owner, status and qa; no float preset", () => {
  assert.deepEqual(Object.keys(PRESETS), ["owner", "status", "qa"]);
  assert.deepEqual(PRESETS.owner, ALL);
  assert.deepEqual(PRESETS.status, ["live:status", "live:hide", "reports:read"]);
  assert.deepEqual(PRESETS.qa, ["notes:write"]);
  assert.equal(Object.hasOwn(PRESETS, "float"), false);
  assert.deepEqual(LABELS, { organiser: "From the parade's organisers", city: "From a city source", volunteer: "From a volunteer on the route" });
});

test("can: a missing, revoked or expired key, or a capability not held, is refused", () => {
  assert.equal(can(key(), "live:status", null, NOW), true);
  for (const missing of [null, undefined, "owner", []]) assert.equal(can(missing, "live:status", null, NOW), false, String(missing));
  assert.equal(can(key({ revoked: NOW - 1 }), "live:status", null, NOW), false, "revoked");
  assert.equal(can(key({ expires: NOW }), "live:status", null, NOW), false, "expired at its expiry");
  assert.equal(can(key({ expires: NOW - 1 }), "live:status", null, NOW), false, "expired");
  assert.equal(can(key({ expires: null }), "live:status", null, NOW), false, "no expiry fails closed");
  assert.equal(can(key({ capabilities: ["notes:write"] }), "live:status", null, NOW), false, "not held");
  assert.equal(can(key({ capabilities: ["flags:set"] }), "flags:set", null, NOW), false, "not a capability");
  assert.equal(can(key({ capabilities: "live:status" }), "live:status", null, NOW), false);
});

test("can: with a target, any one listed scope dimension reaches it", () => {
  assert.equal(can(key(), "live:post", TARGET, NOW), true, "no scope reaches every target");
  for (const [scope, reaches] of [
    [{ regions: ["ms-coast"] }, true], [{ regions: ["la-nola"] }, false],
    [{ events: ["night-krewe"] }, true], [{ events: ["day-krewe"] }, false],
    [{ organisers: ["krewe-of-night"] }, true], [{ organisers: ["city-of-biloxi"] }, false],
    [{ regions: ["la-nola"], events: ["night-krewe"] }, true],
    [{ regions: [] }, false],
    [{ cities: ["biloxi"] }, false],
  ]) assert.equal(can(key({ scope }), "live:post", TARGET, NOW), reaches, JSON.stringify(scope));
  assert.equal(can(key({ scope: { events: ["night-krewe"] } }), "live:post", { region: "ms-coast" }, NOW), false, "a dimension the target lacks");
  assert.equal(can(key({ scope: { organisers: ["krewe-of-night"] } }), "live:post", { ...TARGET, organiser: null }, NOW), false);
  assert.equal(can(key({ scope: null }), "live:post", TARGET, NOW), false, "a broken scope fails closed");
  assert.equal(can(key({ scope: { regions: ["ms-coast"] }, capabilities: ["live:status"] }), "live:post", TARGET, NOW), false);
});

test("can: a scoped key never passes a capability asked with no target", () => {
  const scoped = key({ scope: { regions: ["ms-coast"] } });
  for (const c of ["keys:manage", "flags:device", "notes:read", "reports:read", "live:hide"]) {
    assert.equal(can(scoped, c, null, NOW), false, c);
    assert.equal(can(key(), c, null, NOW), true, c);
  }
});

const NEW = { name: "spare phone", label: "city", capabilities: ["notes:write"], scope: null, expires: null };

test("validateNewKey: the stored shape; no scope is {}, no expiry is 120 days capped at the maker's", () => {
  const long = key({ expires: NOW + 365 * DAY_MS });
  assert.deepEqual(validateNewKey(NEW, long, NOW), {
    ok: true, errors: {}, value: { name: "spare phone", label: "city", capabilities: ["notes:write"], scope: {}, expires: NOW + 120 * DAY_MS },
  });
  assert.equal(validateNewKey(NEW, key(), NOW).value.expires, NOW + 30 * DAY_MS, "never outlives its maker");
  assert.equal(validateNewKey({ ...NEW, expires: dayAfter(10) }, long, NOW).value.expires, endOf(dayAfter(10)), "a date runs to its end");
  assert.equal(validateNewKey({ ...NEW, expires: dayAfter(30) }, key(), NOW).value.expires, NOW + 30 * DAY_MS, "the maker's own last day, capped");
  const both = validateNewKey({ ...NEW, name: "  spare  ", capabilities: ["notes:write", "live:post", "notes:write"], scope: { regions: ["ms-coast"], events: [] } }, long, NOW);
  assert.deepEqual([both.value.name, both.value.capabilities, both.value.scope], ["spare", ["live:post", "notes:write"], { regions: ["ms-coast"] }]);
});

test("validateNewKey: name, label and capabilities each refused in their own words", () => {
  const errs = (over) => validateNewKey({ ...NEW, ...over }, key(), NOW).errors;
  assert.ok(errs({ name: "<b>" }).name);
  assert.ok(errs({ name: "" }).name);
  assert.ok(errs({ label: "boss" }).label);
  assert.ok(errs({ label: "__proto__" }).label);
  assert.ok(errs({ capabilities: [] }).capabilities, "at least one");
  assert.ok(errs({ capabilities: ["flags:set"] }).capabilities);
  assert.ok(errs({ capabilities: "notes:write" }).capabilities);
  assert.equal(validateNewKey(null, key(), NOW).ok, false);
});

test("validateNewKey: no escalation past the maker's capabilities, scope or expiry", () => {
  const maker = key({ capabilities: ["keys:manage", "notes:write"] });
  assert.ok(validateNewKey({ ...NEW, capabilities: ["live:status"] }, maker, NOW).errors.capabilities, "a capability the maker lacks");
  assert.equal(validateNewKey(NEW, maker, NOW).ok, true);

  const scoped = key({ scope: { regions: ["ms-coast"], events: ["night-krewe"] } });
  const scopeOk = (scope) => validateNewKey({ ...NEW, scope }, scoped, NOW).ok;
  assert.equal(scopeOk({ regions: ["ms-coast"] }), true);
  assert.equal(scopeOk({ events: ["night-krewe"] }), true);
  assert.equal(scopeOk({ regions: ["la-nola"] }), false, "a wider region");
  assert.equal(scopeOk({ regions: ["ms-coast", "la-nola"] }), false);
  assert.equal(scopeOk({ organisers: ["krewe-of-night"] }), false, "a dimension the maker has no list for");
  assert.equal(scopeOk(null), false, "no scope is everything");
  assert.equal(scopeOk({}), false);
  assert.equal(scopeOk({ regions: [] }), false, "an empty list is no scope");
  assert.equal(validateNewKey({ ...NEW, scope: { regions: ["la-nola"] } }, key(), NOW).ok, true, "an unscoped maker sets any scope");
  for (const bad of [[], "ms-coast", { regions: "ms-coast" }, { regions: ["MS coast"] }, { cities: ["biloxi"] }]) {
    assert.ok(validateNewKey({ ...NEW, scope: bad }, key(), NOW).errors.scope, JSON.stringify(bad));
  }

  assert.ok(validateNewKey({ ...NEW, expires: dayAfter(31) }, key(), NOW).errors.expires, "past the maker's expiry");
  const long = key({ expires: NOW + 500 * DAY_MS });
  assert.equal(validateNewKey({ ...NEW, expires: dayAfter(400) }, long, NOW).ok, true);
  assert.ok(validateNewKey({ ...NEW, expires: dayAfter(401) }, long, NOW).errors.expires, "401 days");
  assert.ok(validateNewKey({ ...NEW, expires: dayAfter(-1) }, long, NOW).errors.expires, "in the past");
  for (const bad of ["2027-02-30", "06-30-2027", NOW + DAY_MS, ""]) assert.ok(validateNewKey({ ...NEW, expires: bad }, long, NOW).errors.expires, String(bad));
});

test("the new key's pieces stand alone for the workflow's script, with no maker", () => {
  assert.equal(validName(" phone 2 "), "phone 2");
  assert.equal(validName("a".repeat(41)), null);
  assert.deepEqual(validCapabilities(["keys:manage", "live:post"]), ["live:post", "keys:manage"]);
  assert.equal(validCapabilities(["live:post"], ["notes:write"]), null);
  assert.deepEqual(validScope({ events: ["night-krewe"] }), { events: ["night-krewe"] });
  assert.deepEqual(validScope({}), {});
  assert.equal(validScope({ regions: ["la-nola"] }, { regions: ["ms-coast"] }), null);
  assert.equal(validExpires("2027-06-30", NOW), endOf("2027-06-30"));
  assert.equal(validExpires(dayAfter(401), NOW), null);
  assert.equal(validExpires(dayAfter(10), NOW, NOW + DAY_MS), null, "past a given cap");
});

test("photos: capped near 300 KB and 1200 pixels on the long side", () => {
  assert.equal(PHOTO_MAX_BYTES, 300 * 1024);
  assert.equal(PHOTO_EDGE, 1200);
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

test("the worker no longer answers /admin, and the schema keeps notes", async () => {
  const res = await worker.fetch(new Request("https://api.example.test/admin/me", { headers: { origin: ORIGIN } }), env());
  assert.equal(res.status, 404, "the unversioned admin path is gone; the worker answers route");
  const wrangler = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");
  assert.match(wrangler, /"name": "ADMIN_LIMIT"/);
  const schema = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");
  for (const t of ["admin_keys", "notes", "note_photos"]) assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} `));
});

import { adminView, noteFormHtml, notesListHtml, outboxHtml, keysHtml, paradeOptions } from "../lib/admin-views.mjs";
import { buildReport } from "../lib/admin-report.mjs";
import { ADMIN_LIBS, BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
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

test("build: the admin screen goes under admin/, in the admin pack, never in the core", () => {
  const libFiles = Object.fromEntries([...BROWSER_LIBS, ...ADMIN_LIBS].map((n) => [n, readFileSync(new URL(`../lib/${n}`, import.meta.url), "utf8")]));
  const siteFiles = Object.fromEntries(["index.html", "app.css", "app.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg"].map((n) => [n, readFileSync(new URL(`../site/${n}`, import.meta.url), "utf8")]));
  const model = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
  const { files } = planBuild({ siteFiles, libFiles, model, routeFeatures: {}, edition: model.edition, builtIso: "2026-12-10T12:00:00.000Z" });
  for (const p of ["admin/app.mjs", ...ADMIN_LIBS.map((n) => `admin/lib/${n}`)]) assert.ok(files.has(p), p);
  const { packs } = JSON.parse(files.get("build.json"));
  assert.ok(packs.core.files.every(([p]) => !p.startsWith("admin/")));
  assert.deepEqual(packs.admin.files.map(([p]) => p), ["admin/app.mjs", ...ADMIN_LIBS.map((n) => `admin/lib/${n}`)].sort());
  for (const name of ADMIN_LIBS) for (const m of libFiles[name].matchAll(/from\s*"([^"]+)"/g)) assert.ok(ADMIN_LIBS.includes(m[1].slice(2)), `${name} imports ${m[1]}`);
});
