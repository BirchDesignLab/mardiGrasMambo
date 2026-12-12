import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  bearer, can, holdsNow, keyHash, newId, newKey, validateNewKey, validName, validCapabilities, validScope, validExpires,
  CAPABILITIES, KEY_PATTERN, LABELS, PRESETS,
} from "../lib/admin.mjs";
import { KINDS, validateNote, noteSummary, photoOk, PHOTO_EDGE, PHOTO_MAX_BYTES } from "../lib/admin-notes.mjs";
import worker from "../worker/src/index.mjs";
import { adminView, noteFormHtml, notesListHtml, outboxHtml, keysHtml, paradeOptions, liveHtml, reportsHtml, countsHtml, deviceHtml, scopeWords } from "../lib/admin-views.mjs";
import { buildReport } from "../lib/admin-report.mjs";
import { ADMIN_LIBS, BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { parseHash } from "../lib/links.mjs";
import { qrSvg } from "../lib/qr.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { insideAny, planKey } from "../scripts/admin/new-key.mjs";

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
  assert.deepEqual(LABELS, { organiser: "From the parade's organizers", city: "From a city source", volunteer: "From a volunteer on the route" });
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

test("a maker with no scope property is refused, not read as unscoped", () => {
  const bare = { capabilities: ["keys:manage", "live:post"], expires: NOW + 30 * DAY_MS };
  const input = { name: "spare", label: "volunteer", capabilities: ["live:post"], scope: null, expires: null };
  assert.ok(validateNewKey(input, bare, NOW).errors.scope);
  assert.equal(validateNewKey(input, { ...bare, scope: {} }, NOW).ok, true);
});

test("the new key's pieces stand alone for the workflow's script, with no maker", () => {
  assert.equal(validName(" phone 2 "), "phone 2");
  assert.equal(validName("a".repeat(41)), null);
  assert.deepEqual(validCapabilities(["keys:manage", "live:post"]), ["live:post", "keys:manage"]);
  assert.equal(validCapabilities(["live:post"], ["notes:write"]), null);
  assert.deepEqual(validScope({ events: ["night-krewe"] }, {}), { events: ["night-krewe"] });
  assert.deepEqual(validScope({}, {}), {});
  assert.equal(validScope({ events: ["night-krewe"] }), null, "no maker scope given is refused, not read as unscoped");
  assert.equal(validScope(null), null);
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


const ROWS = [
  { id: "later", name: "Later Parade", city: "Biloxi", date: "2027-02-01", region: "ms-coast", key: "later@2027-02-01" },
  { id: "os-night", name: "Night <Parade>", city: "Ocean Springs", date: "2027-01-02", region: "ms-coast", key: "os-night@2027-01-02" },
  { id: "moved-one", name: "Moved One", city: "Mobile", date: "2027-01-02", region: "al-mobile", key: "moved-one@2027-01-02" },
  { id: "plain", name: "Plain Parade", city: "Gulfport", date: "2027-01-02", region: "ms-coast" },
];
const COAST = { id: "ms-coast", name: "Coast" };
const ME = (over = {}) => ({ id: "a".repeat(32), name: "phone", label: "volunteer", capabilities: [...ALL], scope: {}, expires: NOW + 100 * DAY_MS, ...over });
const headings = (html) => [...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]);
const screen = (me) => adminView({ hasKey: true, me, live: true, region: COAST, now: NOW });

test("admin screen: key form first", () => {
  assert.equal(parseHash("#/admin").view, "admin");
  const none = adminView({ hasKey: false, me: null, live: null, region: null });
  assert.match(none, /data-adm-form="key"/);
  assert.match(none, /no address yet/);
  assert.deepEqual(headings(none), []);
});

test("admin screen: sections appear only for a key that can use them", () => {
  const TALLY = "Today's counts";
  assert.deepEqual(headings(screen(ME())), ["New note", "Waiting to send", "Notes", "Live", "Reports", "Device keys", "This device", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: PRESETS.qa }))), ["New note", "Waiting to send", "Sent from this key", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: PRESETS.status }))), ["Live", "Reports", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: ["notes:read"] }))), ["Notes", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: ["notes:read", "notes:write"] }))), ["New note", "Waiting to send", "Notes", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: ["live:hide"] }))), ["Live", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: ["live:post"] }))), [TALLY], "a trusted sighting has no section here");
  assert.deepEqual(headings(screen(ME({ capabilities: ["keys:manage"] }))), ["Device keys", TALLY]);
  const scoped = screen(ME({ scope: { regions: ["ms-coast"] } }));
  assert.deepEqual(headings(scoped), ["New note", "Waiting to send", "Notes", "Live", "This device", TALLY], "a scoped key never opens reports or keys");
  assert.deepEqual(headings(screen(ME({ expires: NOW }))), [TALLY], "an expired key opens no capability section");
  assert.deepEqual(headings(screen(null)), ["New note", "Waiting to send", "Sent from this key", TALLY], "before the backend has said");
  assert.deepEqual(headings(screen(ME({ capabilities: ["flags:device"] }))), ["This device", TALLY]);
  assert.deepEqual(headings(screen(ME({ capabilities: ["flags:device"], scope: { regions: ["ms-coast"] } }))), ["This device", TALLY], "flags change this phone only, so scope does not matter");
  assert.doesNotMatch(screen(ME({ capabilities: PRESETS.qa })), /This device|adm-device/);
  assert.match(screen(ME()), /id="adm-keys"/);
  assert.doesNotMatch(screen(ME({ capabilities: PRESETS.qa })), /adm-keys|adm-live|adm-reports/);
});

test("admin screen: who is signed in, the label, the last day, and a line within 14 days", () => {
  const far = screen(ME({ expires: endOf("2027-06-30") }));
  assert.match(far, /Signed in on this device as phone \(From a volunteer on the route\)\. This key works through 2027-06-30\./);
  assert.doesNotMatch(far, /expires in/);
  const near = screen(ME({ expires: NOW + 5 * DAY_MS }));
  assert.match(near, /<p class="warn">This key expires in 5 days\./);
  assert.match(screen(ME({ expires: NOW + 14 * DAY_MS })), /expires in 14 days/);
  assert.doesNotMatch(screen(ME({ expires: NOW + 14 * DAY_MS + 1 })), /expires in/);
  assert.match(screen(ME({ expires: NOW + 3_600_000 })), /expires in 1 day\./);
  assert.match(screen(ME({ name: "a<b" })), /as a&lt;b /);
  assert.match(screen(null), /a key not checked yet/);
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
  const sent = { id: "a".repeat(32), kind: "lot", fields: { state: "full" }, text: "", parade: "os-night", at: NOW, lat: 30.4, lon: -88.8, photo: true, status: "open", by: "helper" };
  const list = notesListHtml([sent], { me: ME(), now: NOW, timeZone: "America/Chicago", names: { "os-night": "Night" } });
  assert.match(list, /openstreetmap\.org/);
  assert.match(list, /data-status="used"/);
  assert.doesNotMatch(notesListHtml([sent], { me: ME({ capabilities: ["notes:read"] }), now: NOW, timeZone: "America/Chicago" }), /data-status=/, "reading alone cannot mark a note");
});

test("live section: today's parades in the region, then the status, hold and clear controls", () => {
  const html = liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, now: NOW, me: ME() });
  assert.match(html, /<option value="os-night@2027-01-02">Night &lt;Parade&gt;, Ocean Springs<\/option>/);
  assert.match(html, /<option value="plain@2027-01-02">Plain Parade, Gulfport<\/option>/, "no recorded key: the series id and date");
  assert.doesNotMatch(html, /later@|moved-one@/, "not today, or not this region");
  assert.match(html, /<select id="adm-lo" name="o"/);
  for (const s of ["rolled", "delayed", "cancelled", "moved", "postponed", "ended"]) assert.match(html, new RegExp(`<option value="${s}"`), s);
  assert.match(html, /name="note"/);
  assert.match(html, /<div id="adm-lnew" hidden>[^]*name="newDate"[^]*<\/div>/, "the new date waits behind moved");
  assert.match(liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, now: NOW, me: ME(), state: "moved" }), /<div id="adm-lnew">/);
  assert.match(html, /name="sourceName"[^>]*required/);
  assert.match(html, /name="sourceUrl"/);
  for (const words of ["Post status", "Clear status", "Pause live reports", "Resume", "Clear this parade's readings"]) assert.match(html, new RegExp(words), words);
  assert.match(html, /name="hours"/);
  for (const k of ["sighting", "parking", "all"]) assert.match(html, new RegExp(`<option value="${k}"`), k);
  assert.match(html, /name="everything"/, "an unscoped key may pause every parade");
  assert.doesNotMatch(liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, now: NOW, me: ME({ scope: { regions: ["ms-coast"] } }) }), /name="everything"/);
  const statusOnly = liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, now: NOW, me: ME({ capabilities: ["live:status"] }) });
  assert.match(statusOnly, /Post status/);
  assert.doesNotMatch(statusOnly, /Pause live reports|Clear this parade/);
  const hideOnly = liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, now: NOW, me: ME({ capabilities: ["live:hide"] }) });
  assert.match(hideOnly, /Pause live reports/);
  assert.doesNotMatch(hideOnly, /Post status|Clear status/);
  assert.match(liveHtml({ rows: [], today: "2027-01-02", region: COAST, now: NOW, me: ME() }), /No parades today in Coast/);
});

test("holdsNow: the expiry and capability rule alone, scope aside", () => {
  assert.equal(holdsNow(ME(), "live:status", NOW), true);
  assert.equal(holdsNow(ME({ scope: { regions: ["ms-coast"] } }), "live:status", NOW), true, "scope is the backend's to judge");
  assert.equal(holdsNow(ME({ expires: NOW }), "live:status", NOW), false, "expired at the instant");
  assert.equal(holdsNow(ME({ expires: null }), "live:status", NOW), false);
  assert.equal(holdsNow(ME({ revoked: NOW - 1 }), "live:status", NOW), false);
  assert.equal(holdsNow(ME({ capabilities: ["notes:read"] }), "live:status", NOW), false);
  assert.equal(holdsNow(ME(), "not:a-capability", NOW), false);
  assert.equal(holdsNow(null, "live:status", NOW), false);
  assert.equal(holdsNow([], "live:status", NOW), false);
});

test("an expired or revoked key sees no controls in the views", () => {
  const sent = { id: "a".repeat(32), kind: "lot", fields: { state: "full" }, text: "", parade: "os-night", at: NOW, lat: null, lon: null, photo: false, status: "open", by: "helper" };
  const late = { me: ME({ expires: NOW - 1 }), now: NOW, timeZone: "America/Chicago" };
  assert.doesNotMatch(notesListHtml([sent], late), /data-status=/, "expired: no update buttons");
  assert.doesNotMatch(notesListHtml([sent], { ...late, me: ME({ revoked: NOW - 1, expires: NOW + DAY_MS }) }), /data-status=/, "revoked");
  const live = liveHtml({ rows: ROWS, today: "2027-01-02", region: COAST, me: late.me, now: NOW });
  assert.doesNotMatch(live, /Post status|Pause live reports/);
  assert.deepEqual(headings(screen(ME({ revoked: NOW - 1, expires: NOW + DAY_MS }))), ["Today's counts"], "revoked: no sections");
});

test("reports section: newest first, each with parade, kind, words, link and time; deleted on Done", () => {
  const reports = [
    { id: "1".repeat(32), event: "os-night", kind: "route", text: "Turns <early>", source: "https://example.test/page", received: NOW - 3_600_000 },
    { id: "2".repeat(32), event: "gone-krewe", kind: "other", text: "Newer", source: "", received: NOW },
    { id: "3".repeat(32), event: "os-night", kind: "other", text: "Bad link", source: "javascript:alert(1)", received: NOW - 7_200_000 },
  ];
  const html = reportsHtml(reports, { timeZone: "America/Chicago", names: { "os-night": "Night" }, kinds: { route: "The route" } });
  assert.ok(html.indexOf("Newer") < html.indexOf("Turns"), "newest first");
  assert.match(html, /Night, The route[^]*Turns &lt;early&gt;[^]*<a href="https:\/\/example\.test\/page" rel="noopener noreferrer" target="_blank">link<\/a>[^]*Jan 2/);
  assert.match(html, /gone-krewe, other/, "an unknown parade and kind show as sent");
  assert.doesNotMatch(html, /javascript:/);
  assert.equal((html.match(/data-adm="report-done"/g) ?? []).length, 3);
  assert.match(html, /Reports are deleted when you press Done\./);
  assert.match(reportsHtml([], { timeZone: "America/Chicago" }), /No reports\./);
});

test("counts section: the whole day, then each parade", () => {
  const counts = [
    { scope: "", kind: "sighting", n: 12 }, { scope: "", kind: "parking", n: 3 }, { scope: "", kind: "report", n: 1 },
    { scope: "os-night@2027-01-02", kind: "sighting", n: 9 }, { scope: "later@2027-01-02", kind: "parking", n: 2 },
  ];
  const html = countsHtml({ day: "2027-01-02", counts }, { names: { "os-night": "Night <A>" } });
  assert.match(html, /2027-01-02[^]*12 sightings, 3 parking, 1 report accepted/);
  assert.match(html, /Night &lt;A&gt;[^]*9 sightings, 0 parking/);
  assert.match(html, /later[^]*0 sightings, 2 parking/);
  assert.match(countsHtml({ day: "2027-01-02", counts: [] }, {}), /0 sightings, 0 parking, 0 reports accepted/);
});

test("device keys: each key's capabilities, scope and expiry; a new key from a preset within the maker's reach", () => {
  assert.equal(scopeWords({}), "every parade");
  assert.equal(scopeWords({ regions: ["ms-coast"], events: ["a", "b"] }), "regions ms-coast; events a, b");
  const k = { id: "k1", name: "phone", label: "city", capabilities: ["live:status", "reports:read"], scope: { regions: ["ms-coast"] }, expires: endOf("2027-06-30"), made: NOW, madeBy: null, revoked: null };
  const gone = { ...k, id: "k2", name: "old", scope: {}, revoked: NOW };
  const html = keysHtml([k, gone], { self: "k1", made: { name: "spare", key: "mk_x" }, timeZone: "America/Chicago", me: ME({ expires: NOW + 500 * DAY_MS }), rows: ROWS, now: NOW });
  assert.match(html, /phone \(From a city source\)[^]*live:status, reports:read[^]*regions ms-coast[^]*through 2027-06-30[^]*this device/);
  assert.match(html, /old[^]*every parade[^]*revoked/);
  assert.match(html, /shown this once[^]*mk_x/);
  assert.doesNotMatch(html, /data-id="k1"/, "no revoking itself");
  for (const p of ["owner", "status", "qa"]) assert.match(html, new RegExp(`<option value="${p}"`), p);
  for (const l of Object.keys(LABELS)) assert.match(html, new RegExp(`<option value="${l}"`), l);
  assert.match(html, /name="regions"[^]*value="ms-coast"[^]*value="al-mobile"/, "an unscoped maker may pick any region");
  assert.match(html, /name="events"[^]*value="os-night"/);
  assert.match(html, /reaches every parade/, "no pick means every parade, said in words");
  assert.match(html, /name="expires" type="date" value="2027-05-02" min="2027-01-02" max="2028-02-06"/, "120 days by default, 400 at most");

  const narrow = keysHtml([], { self: "k1", timeZone: "America/Chicago", me: ME({ capabilities: ["keys:manage", "notes:write"], scope: { regions: ["ms-coast"] }, expires: endOf("2027-03-01") }), rows: ROWS, now: NOW });
  assert.deepEqual([...narrow.matchAll(/<option value="(owner|status|qa)"/g)].map((m) => m[1]), ["qa"], "only presets the maker holds in full");
  assert.match(narrow, /name="regions"[^]*value="ms-coast"/);
  assert.doesNotMatch(narrow, /value="al-mobile"|name="events"/, "only the maker's own lists");
  assert.doesNotMatch(narrow, /reaches every parade/, "a scoped maker cannot make an unscoped key");
  assert.match(narrow, /name="expires" type="date" value="2027-03-01" min="2027-01-02" max="2027-03-01"/, "never past the maker's last day");
});

// site/admin.mjs imports its own copy of the admin modules by relative path, as the build lays them out.
async function loadScreen() {
  const dir = mkdtempSync(join(tmpdir(), "admin-screen-"));
  mkdirSync(join(dir, "admin", "lib"), { recursive: true });
  mkdirSync(join(dir, "lib"), { recursive: true });
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  writeFileSync(join(dir, "admin", "app.mjs"), read("../site/admin.mjs"));
  for (const n of ADMIN_LIBS) writeFileSync(join(dir, "admin", "lib", n), read(`../lib/${n}`));
  writeFileSync(join(dir, "lib", "report.mjs"), read("../lib/report.mjs"));
  writeFileSync(join(dir, "lib", "flags.mjs"), read("../lib/flags.mjs"));
  try {
    return await import(pathToFileURL(join(dir, "admin", "app.mjs")).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a key from a link is saved, then the address is replaced, before anything else runs", async () => {
  const { takeKeyFromLink } = await loadScreen();
  const k = newKey();
  const calls = [];
  const history = { replaceState: (...a) => calls.push(["replace", ...a]) };
  const save = (v) => calls.push(["save", v]);
  assert.equal(takeKeyFromLink({ hash: `#/admin/key/${k}` }, history, save), true);
  assert.deepEqual(calls, [["save", k], ["replace", null, "", "#/admin"]], "save first, then replace");

  for (const tail of ["/more", "?x=1", "&y", "#frag"]) {
    calls.length = 0;
    assert.equal(takeKeyFromLink({ hash: `#/admin/key/${k}${tail}` }, history, save), true, tail);
    assert.deepEqual(calls[0], ["save", k], `anything after the key is ignored: ${tail}`);
  }
  for (const bad of ["#/admin/key/mk_short", "#/admin/key/", "#/admin/key/<script>", `#/admin/key/${k}x`]) {
    calls.length = 0;
    assert.equal(takeKeyFromLink({ hash: bad }, history, save), false, bad);
    assert.deepEqual(calls, [["replace", null, "", "#/admin"]], `a bad key is never saved, and the address is cleaned: ${bad}`);
  }
  for (const other of ["#/admin", "#/admin/", "#/regions", "", `#/x/admin/key/${k}`]) {
    calls.length = 0;
    assert.equal(takeKeyFromLink({ hash: other }, history, save), false, other);
    assert.deepEqual(calls, [], `an address that is not a key link is left alone: ${other}`);
  }
});

test("a key link never replaces a different saved key until the person says yes; the address is cleaned at once", async () => {
  const { takeKeyFromLink } = await loadScreen();
  const mine = newKey();
  const theirs = newKey();
  const link = { hash: `#/admin/key/${theirs}` };
  const calls = [];
  const history = { replaceState: (...a) => calls.push(["replace", ...a]) };
  const storage = new Map([["admin-key", mine]]);
  const save = (v) => { calls.push(["save", v]); storage.set("admin-key", v); };

  const asked = [];
  const no = (k) => { asked.push(k); return false; };
  assert.equal(takeKeyFromLink(link, history, save, { saved: storage.get("admin-key"), ask: no }), false);
  assert.deepEqual(calls, [["replace", null, "", "#/admin"]], "the link is gone from the address, nothing saved");
  assert.deepEqual(asked, [theirs]);
  assert.equal(storage.get("admin-key"), mine, "the saved key stays");

  calls.length = 0;
  assert.equal(takeKeyFromLink(link, history, save, { saved: mine }), false, "no way to ask: the saved key stays");
  assert.deepEqual(calls, [["replace", null, "", "#/admin"]]);

  calls.length = 0;
  const order = [];
  const yes = () => { order.push(calls.map((c) => c[0]).join(",")); return true; };
  assert.equal(takeKeyFromLink(link, history, save, { saved: mine, ask: yes }), true);
  assert.deepEqual(order, ["replace"], "the address is cleaned before the question");
  assert.deepEqual(calls, [["replace", null, "", "#/admin"], ["save", theirs]]);
  assert.equal(storage.get("admin-key"), theirs);

  calls.length = 0;
  let questions = 0;
  const count = () => { questions++; return false; };
  assert.equal(takeKeyFromLink({ hash: `#/admin/key/${mine}` }, history, save, { saved: mine, ask: count }), true, "the same key saves as before");
  assert.equal(takeKeyFromLink(link, history, save, { saved: null, ask: count }), true, "no saved key saves as before");
  assert.equal(questions, 0);
  assert.equal(takeKeyFromLink({ hash: "#/admin/key/mk_short" }, history, save, { saved: mine, ask: count }), false);
  assert.equal(questions, 0, "a bad key is never asked about");
});

// A fetch reply as the panels read it.
const reply = (ok, body, status = ok ? 200 : 403) => ({ ok, status, json: async () => body });

test("reports panel: a refusal or a reply that is not a list says what failed, never 'No reports.'", async () => {
  const { reportsPanel } = await loadScreen();
  const opts = { timeZone: "America/Chicago", names: {} };
  const refused = await reportsPanel(reply(false, { ok: false, error: "not-allowed" }), opts);
  assert.equal(refused.html, undefined);
  assert.match(refused.words, /may not do that/);
  const odd = await reportsPanel(reply(false, "not json", 502), opts);
  assert.match(odd.words, /said no \(502\)/);
  assert.doesNotMatch(`${refused.words} ${odd.words}`, /No reports/);
  const empty = await reportsPanel(reply(true, { ok: true, reports: [] }), opts);
  assert.match(empty.html, /No reports\./, "a real empty list still says so");
});

test("reports panel: newest first, and a full page says the older ones wait behind the newest", async () => {
  const { reportsPanel } = await loadScreen();
  const opts = { timeZone: "America/Chicago", names: {} };
  const some = [
    { id: "1".repeat(32), event: "os-night", kind: "other", text: "Older one", source: "", received: NOW - 1000 },
    { id: "2".repeat(32), event: "os-night", kind: "other", text: "Newer one", source: "", received: NOW },
  ];
  const few = await reportsPanel(reply(true, { ok: true, reports: some }), opts);
  assert.ok(few.html.indexOf("Newer one") < few.html.indexOf("Older one"));
  assert.doesNotMatch(few.html, /newest 200/);
  const page = Array.from({ length: 200 }, (_, i) => ({ id: String(i).padStart(32, "0"), event: "os-night", kind: "other", text: `r${i}`, source: "", received: NOW - (200 - i) * 1000 }));
  const full = await reportsPanel(reply(true, { ok: true, reports: page }), opts);
  assert.match(full.html, /newest 200[^<]*Done[^<]*older/);
  assert.ok(full.html.indexOf("r199") < full.html.indexOf("r0<"), "newest of the page first");
});

test("counts panel: a refusal says what failed and never throws", async () => {
  const { countsPanel } = await loadScreen();
  const refused = await countsPanel(reply(false, { ok: false, error: "resting" }, 503), { names: {} });
  assert.equal(refused.html, undefined);
  assert.match(refused.words, /resting/);
  const ok = await countsPanel(reply(true, { ok: true, day: "2027-01-02", counts: [] }), { names: {} });
  assert.match(ok.html, /0 sightings, 0 parking/);
});

test("the admin storage keys come from the edition's prefix", async () => {
  const { storageKeys } = await loadScreen();
  assert.deepEqual(storageKeys("made-up-"), { key: "made-up-admin-key", me: "made-up-admin-me" });
});

test("photos shrink down a four-step ladder to fit the cap", async () => {
  const { PHOTO_LADDER } = await loadScreen();
  assert.deepEqual(PHOTO_LADDER, [[1200, 0.75], [1200, 0.6], [1000, 0.55], [800, 0.5]]);
});

test("new-key: the plan holds the three files, add-key.txt with the seven inputs and never the key", async () => {
  const random = (n) => new Uint8Array(n).fill(7);
  const ctx = { now: NOW, origin: "https://parade.example.test", random };
  const plan = await planKey({ name: "  Test device ", preset: "status", label: "city", expires: dayAfter(30) }, ctx);
  assert.equal(plan.ok, true, JSON.stringify(plan.errors));
  assert.deepEqual(Object.keys(plan.files), ["key.txt", "key-qr.svg", "add-key.txt"]);
  const k = plan.files["key.txt"].trim();
  assert.match(k, KEY_PATTERN);
  assert.equal(k, newKey(random));
  const lines = plan.files["add-key.txt"].trimEnd().split("\n");
  assert.deepEqual(lines.map((l) => l.split(": ")[0]), ["hash", "id", "name", "label", "capabilities", "scope", "expires"]);
  const input = Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(": ")), l.slice(l.indexOf(": ") + 2)]));
  assert.equal(input.hash, await keyHash(k));
  assert.match(input.id, /^[a-f0-9]{32}$/);
  assert.deepEqual([input.name, input.label, input.capabilities, input.scope, input.expires], ["Test device", "city", "live:status,live:hide,reports:read", "{}", dayAfter(30)]);
  assert.equal(plan.files["add-key.txt"].includes(k), false, "the key is never in the inputs");
  assert.equal(plan.shown.includes(k), false, "nor in what is printed");
  assert.equal(plan.files["key-qr.svg"].includes(k), false);
  assert.equal(plan.files["key-qr.svg"], qrSvg(`https://parade.example.test/#/admin/key/${k}`, { size: 320, label: "Scan to put this key on a device" }));
  assert.match(plan.shown, /Start Actions, Add admin key, Run workflow, and paste these\. They show in the public run log; the hash is safe to show\./);
  assert.match(plan.shown, /device name, never a person's/);
  assert.match(plan.shown, new RegExp(`id: ${input.id}`));
  assert.match(plan.shown, /key\.txt, key-qr\.svg, add-key\.txt/);
  const owner = await planKey({ name: "x", preset: "owner", label: "volunteer", expires: dayAfter(5) }, ctx);
  assert.equal(owner.files["add-key.txt"].match(/^capabilities: (.*)$/m)[1], PRESETS.owner.join(","));
});

test("new-key: refuses the float preset, a bad name, label or date, and says why", async () => {
  const base = { name: "Test device", preset: "qa", label: "city", expires: dayAfter(30) };
  const ctx = { now: NOW, origin: "https://parade.example.test" };
  assert.equal((await planKey(base, ctx)).ok, true);
  for (const [over, field] of [[{ preset: "float" }, "preset"], [{ preset: "__proto__" }, "preset"], [{ preset: undefined }, "preset"], [{ name: "<b>" }, "name"], [{ label: "boss" }, "label"], [{ expires: dayAfter(401) }, "expires"], [{ expires: undefined }, "expires"], [{ expires: dayAfter(-1) }, "expires"]]) {
    const plan = await planKey({ ...base, ...over }, ctx);
    assert.equal(plan.ok, false, JSON.stringify(over));
    assert.ok(plan.errors[field], `${field}: ${JSON.stringify(over)}`);
    assert.equal(plan.files, undefined);
  }
  assert.match((await planKey({ ...base, preset: "float" }, ctx)).errors.preset, /owner, status, qa/);
});

test("new-key: a folder inside the repo, or any of its roots, is refused", () => {
  assert.equal(insideAny("/a/repo/out", ["/a/repo"]), true);
  assert.equal(insideAny("/a/repo", ["/a/repo"]), true);
  assert.equal(insideAny("/a/repo-other/out", ["/a/repo"]), false);
  assert.equal(insideAny("/a/out", ["/a/repo", "/b"]), false);
  assert.equal(insideAny("/a/repo/../repo/out", ["/a/repo"]), true, "dots resolve first");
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


// pull-notes against a stand-in backend: what it asked for, in order, and what was on disk when it did.
async function pullNotes(photoBytes, { deleteStatus = 200, ids = ["a".repeat(32)] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pull-notes-"));
  const log = [];
  const server = createServer((req, res) => {
    const [path] = req.url.split("?");
    log.push(`${req.method} ${path}${path === "/v1/admin/notes" ? `?${req.url.split("?")[1]}` : ""}`);
    if (req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401).end("{}"); return; }
    if (path === "/v1/admin/notes") {
      const notes = ids.map((id) => ({ id, kind: "general", parade: null, region: null, at: NOW, lat: null, lon: null, acc: null, text: "hello", fields: {}, status: "open", photo: true, by: "phone" }));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, notes }));
    } else if (req.method === "GET") {
      res.writeHead(200, { "content-type": "image/jpeg" }).end(photoBytes);
    } else {
      const id = path.split("/")[4];
      log.push(`on disk at delete: ${existsSync(join(dir, "photos", `${id}.jpg`)) ? readFileSync(join(dir, "photos", `${id}.jpg`)).length : "nothing"}`);
      res.writeHead(deleteStatus, { "content-type": "application/json" }).end(deleteStatus === 200 ? '{"ok":true}' : '{"ok":false,"error":"not-allowed"}');
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const script = fileURLToPath(new URL("../scripts/admin/pull-notes.mjs", import.meta.url));
  const child = spawn(process.execPath, [script, "--out", dir, "--api", `http://127.0.0.1:${server.address().port}`], { env: { ...process.env, MAMBO_ADMIN_KEY: KEY }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => { stdout += d; });
  child.stderr.on("data", (d) => { stderr += d; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  server.close();
  const first = join(dir, "photos", `${ids[0]}.jpg`);
  const saved = existsSync(first) ? readFileSync(first).length : null;
  const savedAll = ids.filter((id) => existsSync(join(dir, "photos", `${id}.jpg`))).length;
  const report = readdirSync(dir).filter((f) => /^notes-\d{4}-\d{2}-\d{2}\.md$/.test(f));
  rmSync(dir, { recursive: true, force: true });
  return { code, stdout, stderr, log, saved, savedAll, report };
}
const KEY = newKey();

test("pull-notes: v1 paths; a photo is deleted from the backend only after it is saved and read back", async () => {
  const r = await pullNotes(Buffer.alloc(2048, 1));
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(r.log, [
    "GET /v1/admin/notes?status=open&limit=500",
    `GET /v1/admin/notes/${"a".repeat(32)}/photo`,
    `DELETE /v1/admin/notes/${"a".repeat(32)}/photo`,
    "on disk at delete: 2048",
  ]);
  assert.equal(r.saved, 2048);
  assert.match(r.stdout, /1 photo\(s\) deleted from the database after saving\./);
});

test("pull-notes: a photo that came empty is never deleted from the backend", async () => {
  const r = await pullNotes(Buffer.alloc(0));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.log.some((l) => l.startsWith("DELETE")), false);
  assert.match(r.stderr, /did not save whole; it stays on the backend/);
  assert.match(r.stdout, /0 photo\(s\) deleted/);
});

test("pull-notes: a photo whose DELETE is refused is reported and counted, the rest go on, and the report is still written", async () => {
  const ids = ["a".repeat(32), "b".repeat(32)];
  const r = await pullNotes(Buffer.alloc(2048, 1), { deleteStatus: 403, ids });
  assert.equal(r.savedAll, 2, "both photos are saved");
  assert.equal(r.log.filter((l) => l.startsWith("DELETE")).length, 2, "the second photo is still tried");
  assert.deepEqual(r.report.length, 1, "notes-<day>.md is written");
  assert.match(r.stderr, new RegExp(`Photo ${ids[0]} could not be deleted from the backend and stays there`));
  assert.match(r.stdout, /0 photo\(s\) deleted from the database after saving\./);
  assert.match(r.stdout, /2 photo\(s\) could not be deleted and stay on the backend/);
  assert.equal(r.code, 0, r.stderr);
});

test("this device: one checkbox per built flag with its sentence, ticked from the device copy, unknown names never listed", () => {
  const html = deviceHtml({ flags: { "alpha-map": false, "beta-<x>": false }, words: { "alpha-map": "Shows the new map.", "beta-<x>": "Tries <b>this</b>." }, device: { "alpha-map": true, "gone-flag": true } });
  assert.match(html, /<input type="checkbox" name="flag" value="alpha-map" checked>/);
  assert.match(html, /<input type="checkbox" name="flag" value="beta-&lt;x&gt;">/);
  assert.match(html, /Shows the new map\./);
  assert.match(html, /Tries &lt;b&gt;this&lt;\/b&gt;\./);
  assert.doesNotMatch(html, /gone-flag/);
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2);
  assert.match(html, /These switches change this phone only\. They turn on features that are not finished\./);
  assert.match(html, /data-adm="device-save"/);
  assert.match(html, /data-adm="device-off"/);
  assert.doesNotMatch(deviceHtml({ flags: {}, words: {}, device: {} }), /type="checkbox"/, "no build, no flags listed");
  assert.match(deviceHtml({ flags: {}, words: {}, device: {} }), /No unfinished features in this build/);
});

test("this device: save writes only ticked, known names under the prefix key; turn all off removes it; nothing is sent", async () => {
  const { saveDeviceFlags, clearDeviceFlags, mountAdmin } = await loadScreen();
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const known = { "alpha-map": false, "beta-two": false };
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async () => { asked += 1; throw new Error("no request may leave"); };
  try {
    saveDeviceFlags(storage, "made-up-", ["alpha-map", "gone-flag"], known);
    assert.deepEqual([...store.keys()], ["made-up-flags"]);
    assert.deepEqual(JSON.parse(store.get("made-up-flags")), { "alpha-map": true });
    saveDeviceFlags(storage, "made-up-", [], known);
    assert.equal(store.has("made-up-flags"), false, "nothing ticked leaves no copy");
    saveDeviceFlags(storage, "made-up-", ["beta-two"], known);
    clearDeviceFlags(storage, "made-up-");
    assert.equal(store.has("made-up-flags"), false);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(asked, 0);
});

test("this device: the mounted screen fills the section from the build and saves the ticked boxes", async () => {
  const { mountAdmin, storageKeys } = await loadScreen();
  const store = new Map();
  const sections = {};
  let tickedNow = [];
  let onClick = null;
  const root = {
    set innerHTML(html) { this.html = html; this.has = (id) => html.includes(`id="${id}"`); },
    querySelector(sel) {
      const id = sel.slice(1);
      if (!this.has?.(id)) return null;
      return sections[id] ??= { set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; } };
    },
    querySelectorAll: () => tickedNow.map((value) => ({ value })),
    contains: () => true,
  };
  const prefix = "made-up-";
  const k = storageKeys(prefix);
  store.set(k.key, newKey());
  store.set(k.me, JSON.stringify({ name: "phone", label: "volunteer", capabilities: ["flags:device"], scope: {}, expires: Date.now() + 90 * DAY_MS }));
  store.set(`${prefix}flags`, JSON.stringify({ "alpha-map": true }));
  const saved = {};
  for (const [name, value] of Object.entries({
    localStorage: { getItem: (x) => store.get(x) ?? null, setItem: (x, v) => store.set(x, v), removeItem: (x) => store.delete(x) },
    location: { hash: "#/admin", reload: () => { saved.reloaded = true; } },
    history: { replaceState() {} },
    confirm: () => false,
    document: { body: { contains: () => true }, addEventListener: (t, f) => { if (t === "click") onClick = f; } },
    window: { addEventListener() {} },
  })) { saved[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); }
  try {
    await mountAdmin({
      root, config: { storagePrefix: prefix, timeZone: "America/Chicago" }, rows: [], region: { name: "Coast" }, today: "2027-01-02",
      build: { flags: { "alpha-map": false, "beta-two": false }, flagWords: { "alpha-map": "Shows the new map.", "beta-two": "Tries two." } },
    });
    const html = sections["adm-device"]?.innerHTML ?? "";
    assert.match(html, /value="alpha-map" checked/, "the section is filled, ticked from this phone's copy");
    assert.match(html, /value="beta-two">/);
    tickedNow = ["beta-two"];
    const button = { dataset: { adm: "device-save" }, tagName: "BUTTON" };
    await onClick({ target: { closest: () => button } });
    assert.deepEqual(JSON.parse(store.get(`${prefix}flags`)), { "beta-two": true }, "only the ticked names are kept");
    assert.equal(saved.reloaded, true);
  } finally {
    for (const name of ["localStorage", "location", "history", "confirm", "document", "window"]) {
      if (saved[name]) Object.defineProperty(globalThis, name, saved[name]); else delete globalThis[name];
    }
  }
});

test("this device: storage that throws on the mere access reads as no flags, and the screen still paints", async () => {
  const { mountAdmin, storageKeys } = await loadScreen();
  const store = new Map();
  const sections = {};
  const root = {
    set innerHTML(html) { this.html = html; this.has = (id) => html.includes(`id="${id}"`); },
    querySelector(sel) {
      const id = sel.slice(1);
      if (!this.has?.(id)) return null;
      return sections[id] ??= { set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; } };
    },
    contains: () => true,
  };
  const prefix = "made-up-";
  const k = storageKeys(prefix);
  store.set(k.key, newKey());
  store.set(k.me, JSON.stringify({ name: "phone", label: "volunteer", capabilities: ["flags:device"], scope: {}, expires: Date.now() + 90 * DAY_MS }));
  store.set(`${prefix}flags`, JSON.stringify({ "alpha-map": true }));
  const storage = { getItem: (x) => store.get(x) ?? null, setItem: (x, v) => store.set(x, v), removeItem: (x) => store.delete(x) };
  const saved = {};
  // Some private modes throw on reading `localStorage` itself; here only where the device section reads it.
  let refused = 0;
  const blocked = { get() { if (/showDevice/.test(new Error().stack)) { refused += 1; throw new Error("SecurityError"); } return storage; }, configurable: true };
  const fakes = {
    location: { hash: "#/admin", reload() {} },
    history: { replaceState() {} },
    confirm: () => false,
    document: { body: { contains: () => true }, addEventListener() {} },
    window: { addEventListener() {} },
  };
  saved.localStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", blocked);
  for (const [name, value] of Object.entries(fakes)) {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  try {
    await mountAdmin({
      root, config: { storagePrefix: prefix, timeZone: "America/Chicago" }, rows: [], region: { name: "Coast" }, today: "2027-01-02",
      build: { flags: { "alpha-map": false }, flagWords: { "alpha-map": "Shows the new map." } },
    });
    const html = sections["adm-device"]?.innerHTML ?? "";
    assert.match(html, /value="alpha-map">/, "listed, not ticked: the copy could not be read");
    assert.ok(refused >= 1, "the device section reached the blocked storage, so the guard was tested");
  } finally {
    for (const name of ["localStorage", ...Object.keys(fakes)]) {
      if (saved[name]) Object.defineProperty(globalThis, name, saved[name]); else delete globalThis[name];
    }
  }
});

test("pull report: accuracy and distance off the line are in feet, never metres (issue 251)", () => {
  const route = { type: "Feature", properties: { review: "unreviewed", legs: [{ along: "A Street", to: "B Street", lengthMiles: 0.6 }] }, geometry: { type: "LineString", coordinates: [[-88.9, 30.39], [-88.89, 30.39]] } };
  const near = { id: "4".repeat(32), kind: "route-wrong", parade: "os-night", at: NOW, lat: 30.39, lon: -88.895, acc: 8, text: "", fields: {}, photo: false };
  const far = { ...near, id: "5".repeat(32), lat: 30.4, acc: null };
  const r = buildReport([near, far], { parades: [{ id: "os-night", name: "Night", city: "Ocean Springs", route: { group: "g1" } }], routes: { g1: route }, timeZone: "America/Chicago", today: "2027-01-03" });
  assert.match(r.markdown, /\(within about 30 feet\)/);
  assert.match(r.markdown, /about 10 feet off the line/);
  assert.match(r.markdown, /about 0\.7 miles off the route/);
  assert.doesNotMatch(r.markdown, /metre|\d m\b|\bkm\b/);
});
