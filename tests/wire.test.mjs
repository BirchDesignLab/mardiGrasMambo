import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CALLS, ERRORS, OUTSIDE, RETAIN_WORDS, cell, date, fail, https, id, int, num, occ, one, opt, outsideHosts, pack, privacyLine, str, validate,
} from "../lib/wire.mjs";
import { REPORT_KINDS, SUBMIT_KINDS } from "../lib/report.mjs";

const O = "night-krewe@2027-02-06";

// One good request per call: the query for a GET, the body otherwise.
const GOOD = {
  live: { query: { o: O } },
  status: { query: { region: "ms-coast", date: "2027-02-06" } },
  health: {},
  sighting: { body: { o: O, what: "front", miles: 1.234, seenAgo: 90 } },
  parking: { body: { o: O, cell: "30.396,-88.885", state: "full" } },
  report: { body: { event: "night-krewe", kind: "route", text: "  The route turned left.  ", source: "https://krewe.example.test/route" } },
  "admin.me": {},
  "admin.notes.add": { body: { notes: [{ id: "n1" }] } },
  "admin.notes.list": { query: { since: "0", status: "open", limit: "50" } },
  "admin.notes.status": { body: { status: "used" } },
  "admin.photo.put": {},
  "admin.photo.get": {},
  "admin.photo.delete": {},
  "admin.keys.list": {},
  "admin.keys.make": { body: { name: "Second phone", label: "organiser", capabilities: ["notes:write"], scope: {}, expires: "2027-06-30" } },
  "admin.keys.revoke": {},
  "admin.status.set": { body: { o: O, state: "delayed", note: "Floats are late.", source: { name: "Krewe page", url: "https://krewe.example.test/" } } },
  "admin.status.clear": {},
  "admin.status.list": { query: { since: "1800000000000" } },
  "admin.sighting": { body: { o: O, what: "end", miles: 2 } },
  "admin.hold.set": { body: { target: "*", kinds: "all", hours: 3 } },
  "admin.hold.clear": {},
  "admin.clear": { body: { o: O } },
  "admin.reports.list": { query: { page: "2" } },
  "admin.reports.done": {},
  "admin.counts": { query: { day: "2027-02-06" } },
};

test("CALLS: every call validates a good input, and GOOD covers every call", () => {
  assert.deepEqual(Object.keys(GOOD).sort(), Object.keys(CALLS).sort());
  for (const [name, input] of Object.entries(GOOD)) {
    const v = validate(name, input);
    assert.equal(v.ok, true, `${name}: ${JSON.stringify(v.errors)}`);
  }
});

test("CALLS: public calls under /v1 with no key; admin calls under /v1/admin with a key and capabilities", () => {
  for (const [name, call] of Object.entries(CALLS)) {
    assert.ok(["GET", "POST", "PUT", "PATCH", "DELETE"].includes(call.method), name);
    if (name.startsWith("admin.")) {
      assert.ok(call.path.startsWith("/v1/admin/"), name);
      assert.equal(call.auth, true, name);
      assert.ok(Array.isArray(call.capability), name);
      assert.equal(call.privacy, undefined, `${name} is not in the privacy line`);
    } else {
      assert.ok(call.path.startsWith("/v1/") && !call.path.startsWith("/v1/admin"), name);
      assert.equal(call.auth, false, name);
    }
  }
  assert.equal(CALLS.live.path, "/v1/live");
  assert.equal(CALLS.sighting.method, "POST");
  assert.equal(CALLS.report.flag, "reports");
  assert.deepEqual(CALLS["admin.status.set"].capability, ["live:status"]);
  assert.deepEqual(CALLS["admin.counts"].capability, [], "any valid key");
});

test("CALLS: no flags call; device flags never reach the backend", () => {
  for (const [name, call] of Object.entries(CALLS)) {
    assert.ok(!name.includes("flags"), name);
    assert.ok(!call.path.includes("flags"), call.path);
  }
});

test("CALLS: the report kinds are the report and submit kind ids", () => {
  const kinds = [...REPORT_KINDS, ...SUBMIT_KINDS].map((k) => k.id);
  for (const kind of kinds) assert.equal(validate("report", { body: { ...GOOD.report.body, kind } }).ok, true, kind);
  assert.equal(validate("report", { body: { ...GOOD.report.body, kind: "rumour" } }).ok, false);
});

test("OUTSIDE: the bot check's host, listed only when a bot check site key is set", () => {
  assert.ok(OUTSIDE.length >= 1);
  for (const o of OUTSIDE) assert.ok(o.origin.startsWith("https://") && o.words, o.origin);
  assert.deepEqual(outsideHosts({ flags: { reports: true }, botCheck: false }), []);
  assert.deepEqual(outsideHosts({ flags: { reports: true }, botCheck: true }), ["https://challenges.cloudflare.com"]);
  assert.deepEqual(outsideHosts({ flags: {}, botCheck: true }), [], "no form, no check");
});

test("validate: values come back trimmed and rounded", () => {
  const s = validate("sighting", GOOD.sighting);
  assert.deepEqual(s.value.body, { o: O, what: "front", miles: 1.23, seenAgo: 90 });
  const r = validate("report", GOOD.report);
  assert.equal(r.value.body.text, "The route turned left.");
  assert.equal(validate("sighting", { body: { o: O, what: "front", miles: 0.005 } }).value.body.miles, 0.01);
  const l = validate("live", GOOD.live);
  assert.deepEqual(l.value.query, { o: O });
});

test("validate: numbers in a query arrive as text and come back as numbers", () => {
  const v = validate("admin.notes.list", GOOD["admin.notes.list"]);
  assert.deepEqual(v.value.query, { since: 0, status: "open", limit: 50 });
  assert.equal(validate("admin.notes.list", { query: { limit: "5x" } }).ok, false);
  assert.equal(validate("sighting", { body: { o: O, what: "front", miles: "1.2" } }).ok, false, "a body number is a number");
});

test("validate: an optional field may be absent or empty and is then left out", () => {
  const v = validate("sighting", { body: { o: O, what: "end", miles: 3 } });
  assert.deepEqual(v.value.body, { o: O, what: "end", miles: 3 });
  const r = validate("report", { body: { ...GOOD.report.body, source: "", trap: "" } });
  assert.equal(r.ok, true);
  assert.ok(!("source" in r.value.body) && !("trap" in r.value.body));
});

test("validate: a missing field, a wrong type or out of range is invalid, with words per field", () => {
  const missing = validate("sighting", { body: { o: O, what: "front" } });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "invalid");
  assert.equal(typeof missing.errors.miles, "string");
  const bad = (name, body) => validate(name, { body });
  for (const miles of [-0.1, 30.1, "2", null, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(bad("sighting", { o: O, what: "front", miles }).ok, false, String(miles));
  }
  assert.equal(bad("sighting", { o: O, what: "middle", miles: 1 }).ok, false);
  assert.equal(bad("sighting", { o: O, what: "front", miles: 1, seenAgo: 1201 }).ok, false);
  assert.equal(bad("sighting", { o: O, what: "front", miles: 1, seenAgo: 1.5 }).ok, false);
  assert.equal(bad("sighting", { o: O, what: "front", miles: 1, seenAgo: -1 }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, text: "   " }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, text: "x".repeat(601) }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, text: "bell\u0007" }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, text: "Theme: Rain\nFloats: 24" }).ok, true, "report text is composed one field per line");
  assert.equal(bad("report", { ...GOOD.report.body, text: "Theme: Rain\r\nFloats: 24" }).ok, false, "only a line feed, not a carriage return");
  assert.equal(bad("report", { ...GOOD.report.body, text: "Theme\tRain" }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, trap: "a\nb" }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, token: "a\nb" }).ok, false);
  const status = { o: O, state: "delayed", source: { name: "Krewe" } };
  assert.equal(bad("admin.status.set", { ...status, note: "Floats are late." }).ok, true);
  assert.equal(bad("admin.status.set", { ...status, note: "Floats\nare late." }).ok, false, "no line feed in a status note");
  assert.equal(bad("admin.status.set", { ...status, source: { name: "Krewe\npage" } }).ok, false, "no line feed in a source name");
  assert.equal(bad("admin.hold.set", { target: O, kinds: "all", hours: 1, note: "a\nb" }).ok, false);
  for (const c of ["\u0000", "\u0007", "\u001b", "\u007f", "\r", "\t"]) {
    assert.equal(bad("admin.status.set", { ...status, note: `a${c}b` }).ok, false, JSON.stringify(c));
  }
  assert.equal(bad("report", { ...GOOD.report.body, source: "http://krewe.example.test/" }).ok, false);
  assert.equal(bad("report", { ...GOOD.report.body, source: `https://krewe.example.test/${"x".repeat(300)}` }).ok, false);
  assert.equal(bad("admin.hold.set", { target: "*", kinds: "all", hours: 49 }).ok, false);
  assert.equal(bad("admin.hold.set", { target: O, kinds: "parking", hours: 1 }).ok, true);
  assert.equal(bad("admin.hold.set", { target: "all", kinds: "parking", hours: 1 }).ok, false);
  assert.equal(bad("admin.status.set", { o: O, state: "delayed", source: { name: "" } }).ok, false);
  assert.equal(bad("admin.status.set", { o: O, state: "delayed", source: { name: "Krewe", extra: 1 } }).ok, false);
});

test("validate: a field the call does not declare is unknown-field", () => {
  const v = validate("sighting", { body: { ...GOOD.sighting.body, lat: 30.1 } });
  assert.equal(v.ok, false);
  assert.equal(v.error, "unknown-field");
  assert.ok("lat" in v.errors);
  assert.equal(validate("live", { query: { o: O, name: "me" } }).error, "unknown-field");
  assert.equal(validate("health", { query: { x: "1" } }).error, "unknown-field");
  assert.equal(validate("sighting", { body: GOOD.sighting.body, query: { o: O } }).error, "unknown-field", "a POST takes no query");
  assert.equal(validate("live", { query: new URLSearchParams({ o: O }) }).ok, true, "a URLSearchParams works too");
});

test("validate: a body that is not an object is invalid; an unknown call throws", () => {
  for (const body of [null, [], "text", 3]) assert.equal(validate("sighting", { body }).error, "invalid", JSON.stringify(body));
  assert.throws(() => validate("admin.flags", {}), /admin\.flags/);
});

test("field types refuse their bad cases", () => {
  const check = (type, v) => type.check(v).ok;
  assert.equal(check(occ, O), true);
  for (const v of ["night-krewe-2027-02-06", "Night@2027-02-06", "night@27-02-06", `${"a".repeat(61)}@2027-02-06`, 7]) assert.equal(check(occ, v), false, String(v));
  assert.equal(check(id, "ms-coast"), true);
  for (const v of ["MS", "a_b", "", "a".repeat(61), null]) assert.equal(check(id, v), false, String(v));
  assert.equal(check(date, "2027-02-28"), true);
  for (const v of ["2027-02-30", "2027-2-3", "2027-13-01", "20270203", 20270203]) assert.equal(check(date, v), false, String(v));
  assert.equal(check(one(["a", "b"]), "b"), true);
  assert.equal(check(one(["a", "b"]), "c"), false);
  assert.equal(num(0, 30, 0.01).check(1.006).value, 1.01);
  assert.equal(check(num(0, 30, 0.01), 31), false);
  assert.equal(check(int(1, 48), 0), false);
  assert.equal(check(int(1, 48), 2.5), false);
  assert.equal(str(1, 5).check("  abc ").value, "abc");
  assert.equal(check(str(1, 5), "abcdef"), false);
  assert.equal(check(str(1, 9), "a\nb"), false, "a line feed is refused unless lines are allowed");
  assert.equal(check(str(1, 9, { lines: true }), "a\nb"), true);
  assert.equal(check(str(1, 9, { lines: true }), "a\rb"), false);
  assert.equal(check(str(1, 9, { lines: true }), "a\u0007b"), false);
  assert.equal(check(str(0, 5), 5), false);
  assert.equal(check(https(30), "https://a.example.test/"), true);
  assert.equal(check(https(30), "https://"), false);
  assert.equal(check(https(30), "ftp://a.example.test/"), false);
  assert.equal(check(cell, "30.396,-88.885"), true);
  assert.equal(check(cell, "-90.000,180.000"), true);
  for (const v of ["30.3961,-88.885", "30.39,-88.885", "30.396, -88.885", "91.000,0.000", "0.000,-181.000", "30.396", [30.396, -88.885]]) {
    assert.equal(check(cell, v), false, String(v));
  }
  assert.equal(opt(int(0, 5)).optional, true);
});

test("cell: the value comes back in one canonical form, so one spot is never two cells", () => {
  assert.equal(cell.check("030.396,-088.885").value, "30.396,-88.885");
  assert.equal(cell.check("-0.000,-0.000").value, "0.000,0.000");
  assert.equal(cell.check("-0.000,10.500").value, "0.000,10.500");
  assert.equal(cell.check("30.396,-88.885").value, "30.396,-88.885");
  assert.equal(validate("parking", { body: { o: O, cell: "030.396,-088.885", state: "full" } }).value.body.cell, "30.396,-88.885");
});

test("pack: builds the query string or the body, and nothing else", () => {
  assert.equal(pack("live", { o: O }), `?o=${encodeURIComponent(O)}`);
  assert.equal(pack("status", { region: "ms-coast", date: "2027-02-06" }), "?region=ms-coast&date=2027-02-06");
  assert.equal(pack("health", {}), "");
  assert.deepEqual(JSON.parse(pack("sighting", { o: O, what: "front", miles: 1.2 })), { o: O, what: "front", miles: 1.2 });
  assert.throws(() => pack("sighting", { o: O, what: "front", miles: 1, lat: 30 }), /lat/);
  assert.throws(() => pack("live", { o: O, name: "me" }), /name/);
  assert.throws(() => pack("nope", {}), /nope/);
});

test("pack: drops optional fields that are undefined or empty", () => {
  const body = JSON.parse(pack("report", { event: "night-krewe", kind: "route", text: "Wrong turn.", source: "", trap: "", token: undefined }));
  assert.deepEqual(body, { event: "night-krewe", kind: "route", text: "Wrong turn." });
  assert.deepEqual(JSON.parse(pack("sighting", { o: O, what: "end", miles: 2, seenAgo: undefined })), { o: O, what: "end", miles: 2 });
  assert.deepEqual(JSON.parse(pack("sighting", { o: O, what: "end", miles: 2, seenAgo: 0 })), { o: O, what: "end", miles: 2, seenAgo: 0 });
});

test("ERRORS: every code has an HTTP status; fail builds the reply and its status", () => {
  const codes = ["method", "origin", "type", "size", "json", "invalid", "unknown-field", "route", "none", "not-open", "no-route", "beyond-route",
    "end-ahead", "too-old", "busy", "paused", "resting", "key", "key-expired", "not-allowed", "scope", "self", "check", "store"];
  assert.deepEqual(Object.keys(ERRORS).sort(), [...codes].sort());
  for (const [code, status] of Object.entries(ERRORS)) assert.ok(Number.isInteger(status) && status >= 400 && status < 600, code);
  assert.equal(ERRORS["not-open"], 409);
  assert.equal(ERRORS.paused, 423);
  assert.deepEqual(fail("busy"), { status: 429, body: { ok: false, error: "busy" } });
  assert.deepEqual(fail("invalid", { errors: { miles: "a number" } }), { status: 400, body: { ok: false, error: "invalid", errors: { miles: "a number" } } });
  assert.throws(() => fail("teapot"), /teapot/);
});

// Each field's words appear once for every public field whose words hold them.
function wordsCount(flags, botCheck) {
  const expected = new Map();
  const fields = [];
  for (const call of Object.values(CALLS)) {
    if (call.auth || !call.privacy || (call.flag && !flags[call.flag])) continue;
    for (const f of [...Object.values(call.query ?? {}), ...Object.values(call.body ?? {})]) {
      if (f.words && (f.when !== "botCheck" || botCheck)) fields.push(f.words);
    }
  }
  for (const w of new Set(fields)) expected.set(w, fields.filter((other) => other.includes(w)).length);
  return expected;
}
const countIn = (line, w) => line.split(w).length - 1;

test("privacyLine: every public field's words, once per field, with every flag on", () => {
  for (const botCheck of [false, true]) {
    const line = privacyLine({ flags: { reports: true }, botCheck });
    for (const [w, n] of wordsCount({ reports: true }, botCheck)) assert.equal(countIn(line, w), n, `${w} in: ${line}`);
  }
});

test("privacyLine: lists read a, b and c, with a comma after and when the last item has its own", () => {
  const line = privacyLine({ flags: { reports: true }, botCheck: false });
  assert.ok(line.includes("how far along the route you are and, if it waited for signal, how long ago you saw it;"), line);
  assert.ok(line.includes("a spot rounded to about 100 metres and full or spaces."), line);
  assert.ok(line.includes("Sightings and parking reports are deleted within about a day, corrections once they are read, or after 90 days."), line);
});

test("privacyLine: with the reports flag off, no correction clause", () => {
  const line = privacyLine({ flags: { reports: false }, botCheck: true });
  for (const [w, n] of wordsCount({}, false)) assert.equal(countIn(line, w), n, w);
  assert.ok(!/correction/i.test(line), line);
  assert.ok(!line.includes("your words") && !line.includes("the kind of mistake"), line);
  assert.ok(!line.includes(RETAIN_WORDS.reports), line);
  assert.ok(line.includes(RETAIN_WORDS.readings), line);
  assert.equal(privacyLine({ flags: {}, botCheck: false }), line, "botCheck changes nothing without the form");
});

test("privacyLine: the token and the bot check's host only with a bot check", () => {
  const without = privacyLine({ flags: { reports: true }, botCheck: false });
  const withCheck = privacyLine({ flags: { reports: true }, botCheck: true });
  const token = CALLS.report.body.token.words;
  assert.ok(!without.includes(token), without);
  assert.ok(withCheck.includes(token), withCheck);
  for (const o of OUTSIDE) {
    assert.ok(!without.includes(o.words), without);
    assert.ok(withCheck.includes(o.words), withCheck);
  }
});

test("privacyLine: the fixed parts, no em dash and no Not official", () => {
  for (const flags of [{ reports: true }, {}]) {
    for (const botCheck of [false, true]) {
      const line = privacyLine({ flags, botCheck });
      assert.ok(line.startsWith("Your position never leaves your phone unless you tap"), line);
      assert.ok(line.includes("None of these carries your name."), line);
      assert.ok(line.includes("the backend notes the error without your address or anything you sent"), line);
      assert.ok(!line.includes(String.fromCharCode(0x2014)) && !/not official/i.test(line), line);
      assert.ok(!line.includes("  ") && !/\s[.,;]/.test(line), line);
    }
  }
  assert.equal(RETAIN_WORDS.readings, "within about a day");
});

test("wire.mjs imports only report.mjs and uses no browser-only or Node-only API", () => {
  const text = readFileSync(new URL("../lib/wire.mjs", import.meta.url), "utf8");
  const imports = [...text.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map((m) => m[1]);
  assert.deepEqual(imports, ["./report.mjs"]);
  assert.ok(!/\b(window|document|localStorage|navigator|process|Buffer|require)\b/.test(text));
});
