import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readStatusReply, statusLine, statusParts, withStatus, planStatusPoll, statusWanted, statusSig, shouldRedrawStatus, hidesSightings, STATUS_INTERVAL_MS } from "../lib/status.mjs";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { stripCommentLines } from "../lib/strip-comments.mjs";
import { paradeRows } from "../lib/view-model.mjs";
import { flat } from "../lib/data-files.mjs";
import { edition, model as buildModel, region, run, series, source } from "./fixtures/build.mjs";

// site/status.mjs imports "./lib/...", the layout of dist/, so it is run from a copy laid out that way.
const dist = mkdtempSync(join(tmpdir(), "status-"));
cpSync(new URL("../lib", import.meta.url), join(dist, "lib"), { recursive: true });
writeFileSync(join(dist, "status.mjs"), readFileSync(new URL("../site/status.mjs", import.meta.url)));
const { fetchStatuses } = await import(pathToFileURL(join(dist, "status.mjs")).href);
after(() => rmSync(dist, { recursive: true, force: true }));

const REGION = "r";
const DATE = "2027-01-30";
const KEY = `a@${DATE}`;
const NOW = Date.parse("2027-01-30T19:30:00Z");
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const entry = (over = {}) => ({ state: "delayed", note: "Floats are late.", source: "City of Biloxi", at: ago(12), ...over });
const reply = (statuses, over = {}) => ({ ok: true, v: 1, region: REGION, date: DATE, statuses, at: ago(0), ...over });
const read = (json) => readStatusReply(json, { region: REGION, date: DATE });
const EM = String.fromCharCode(0x2014);

test("readStatusReply keeps a well-formed entry, with or without an ok key", () => {
  const got = read(reply({ [KEY]: entry() }));
  assert.deepEqual(got, { [KEY]: { state: "delayed", note: "Floats are late.", source: "City of Biloxi", at: ago(12) } });
  const { ok, ...noOk } = reply({ [KEY]: entry() });
  assert.deepEqual(read(noOk), got);
});

test("readStatusReply keeps a valid newDate and a null note", () => {
  const got = read(reply({ [KEY]: entry({ state: "moved", note: null, newDate: "2027-02-07" }) }));
  assert.deepEqual(got[KEY], { state: "moved", note: null, newDate: "2027-02-07", source: "City of Biloxi", at: ago(12) });
  assert.equal("newDate" in read(reply({ [KEY]: entry({ state: "moved", newDate: "soon" }) }))[KEY], false);
});

test("readStatusReply drops entries with an unknown state, no source or no at", () => {
  const got = read(reply({
    [KEY]: entry({ state: "exploded" }),
    [`b@${DATE}`]: entry({ source: "" }),
    [`c@${DATE}`]: entry({ source: undefined }),
    [`d@${DATE}`]: entry({ at: undefined }),
    [`e@${DATE}`]: entry({ at: "yesterday" }),
    [`f@${DATE}`]: entry({ source: 7 }),
    [`g@${DATE}`]: null,
    [`h@${DATE}`]: entry(),
  }));
  assert.deepEqual(Object.keys(got), [`h@${DATE}`]);
});

test("readStatusReply drops another region, another date and keys for another date", () => {
  assert.deepEqual(read(reply({ [KEY]: entry() }, { region: "other" })), {});
  assert.deepEqual(read(reply({ [KEY]: entry() }, { date: "2027-01-31" })), {});
  assert.deepEqual(read(reply({ [KEY]: entry() }, { ok: false })), {});
  assert.deepEqual(Object.keys(read(reply({ [KEY]: entry(), "a@2027-01-31": entry(), "not a key": entry(), "__proto__": entry() }))), [KEY]);
});

test("readStatusReply gives nothing for input that is not an object", () => {
  for (const bad of [null, undefined, "x", 5, true, [], { statuses: null }, { region: REGION, date: DATE, statuses: [] }, { region: REGION, date: DATE, statuses: "x" }]) assert.deepEqual(read(bad), {});
});

test("statusLine words each state as the Live plan has them", () => {
  const line = (over) => statusLine(entry(over), NOW);
  assert.deepEqual(line({ state: "delayed" }), { state: "delayed", text: 'Delayed. "Floats are late." From City of Biloxi, 12 minutes ago.' });
  assert.equal(line({ state: "rolled", note: null }).text, "Rolled. From City of Biloxi, 12 minutes ago.");
  assert.equal(line({ state: "cancelled", note: null }).text, "Canceled. From City of Biloxi, 12 minutes ago.");
  assert.equal(line({ state: "moved", newDate: "2027-02-07" }).text, "Moved to Sun, Feb 7. From City of Biloxi, 12 minutes ago.");
  assert.equal(line({ state: "moved" }).text, "Moved. From City of Biloxi, 12 minutes ago.");
  assert.equal(line({ state: "postponed" }).text, "Postponed. From City of Biloxi, 12 minutes ago.");
  assert.equal(line({ state: "ended" }).text, "Ended. From City of Biloxi, 12 minutes ago.");
});

test("only a delayed status quotes its note, as given, and without one it reads plain", () => {
  assert.equal(statusLine(entry({ note: "  Back at 4  " }), NOW).text, 'Delayed. "Back at 4" From City of Biloxi, 12 minutes ago.');
  assert.equal(statusLine(entry({ note: null }), NOW).text, "Delayed. From City of Biloxi, 12 minutes ago.");
  assert.equal(statusLine(entry({ note: "   " }), NOW).text, "Delayed. From City of Biloxi, 12 minutes ago.");
  assert.equal(statusLine(entry({ state: "cancelled", note: "Rain" }), NOW).text, "Canceled. From City of Biloxi, 12 minutes ago.");
});

test("statusLine age bands", () => {
  const text = (minutes) => statusLine(entry({ note: null, at: ago(minutes) }), NOW)?.text ?? null;
  assert.equal(text(0), "Delayed. From City of Biloxi, just now.");
  assert.equal(text(1.9), "Delayed. From City of Biloxi, just now.");
  assert.equal(text(2), "Delayed. From City of Biloxi, 2 minutes ago.");
  assert.equal(text(59.9), "Delayed. From City of Biloxi, 59 minutes ago.");
  assert.equal(text(60), "Delayed. From City of Biloxi, about 1 hour ago.");
  assert.equal(text(150), "Delayed. From City of Biloxi, about 2 hours ago.");
  assert.equal(text(11 * 60 + 59), "Delayed. From City of Biloxi, about 11 hours ago.");
  assert.equal(text(12 * 60), null);
  assert.equal(text(30 * 60), null);
  assert.equal(text(-5), "Delayed. From City of Biloxi, just now.");
});

test("statusLine gives nothing for a bad status or a bad clock", () => {
  assert.equal(statusLine(null, NOW), null);
  assert.equal(statusLine(entry({ state: "?" }), NOW), null);
  assert.equal(statusLine(entry({ source: "" }), NOW), null);
  assert.equal(statusLine(entry({ at: "nope" }), NOW), null);
  assert.equal(statusLine(entry(), Number.NaN), null);
});

test("no status line has an em dash or a clock time", () => {
  for (const state of ["rolled", "delayed", "cancelled", "moved", "postponed", "ended"]) {
    for (const minutes of [0, 5, 90, 400]) {
      const out = statusLine(entry({ state, newDate: "2027-02-07", at: ago(minutes) }), NOW).text;
      assert.ok(!out.includes(EM), out);
      assert.ok(!/\d{1,2}:\d{2}|\b[ap]m\b|estimate/i.test(out.replace(/"[^"]*"/, "")), out);
    }
  }
});

const mini = () => buildModel({
  regions: [region({ id: REGION, name: "R", slug: "r", counties: ["H"] })],
  sources: { s1: source({ name: "S", kind: "city", url: "https://example.org/s" }) },
  events: [
    series({ id: "a", name: "Alpha", region: REGION, place: "Biloxi", counties: ["H"], usualTime: "13:00", route: { status: "text", group: "g1", note: "" }, seasons: { 2027: { runs: [run({ date: DATE, time: "12:00", evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" })] } } }),
    series({ id: "b", name: "Bravo", region: REGION, place: "Gulfport", counties: ["H"], usualTime: "18:00", route: { status: "text", group: "g1", note: "" }, seasons: { 2027: { runs: [run({ date: DATE, time: "18:00", evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" })] } } }),
  ],
});
const data = () => {
  const m = flat(mini());
  return { organisers: m.organisers ?? {}, sources: m.sources, events: m.events, notices: m.notices ?? [] };
};
const rowsOf = () => paradeRows(data(), "2027", DATE);

test("withStatus adds now and the status to matching rows and changes nothing else", () => {
  const rows = rowsOf();
  const before = structuredClone(rows);
  const got = withStatus(rows, { [KEY]: entry() }, NOW);
  assert.deepEqual(rows, before);
  const a = got.find((r) => r.id === "a");
  const original = before.find((r) => r.id === "a");
  for (const [k, v] of Object.entries(original)) assert.deepEqual(a[k], v, k);
  assert.deepEqual(Object.keys(a).filter((k) => !(k in original)).sort(), ["liveStatus", "now"]);
  assert.equal(a.now, NOW);
  assert.deepEqual(a.liveStatus, entry());
  assert.equal(got.find((r) => r.id === "b"), rows.find((r) => r.id === "b"));
  assert.equal(got.length, rows.length);
});

test("withStatus with no statuses gives the same rows", () => {
  const rows = rowsOf();
  for (const none of [null, undefined, {}]) assert.deepEqual(withStatus(rows, none, NOW), rows);
});

test("planStatusPoll: asks on open and on resume, then every 600 seconds, and never while hidden", () => {
  assert.equal(STATUS_INTERVAL_MS, 600000);
  assert.deepEqual(planStatusPoll({ visible: true }), { fetchNow: true, intervalMs: 600000 });
  assert.deepEqual(planStatusPoll({ visible: false }), { fetchNow: false, intervalMs: null });
});

test("statusWanted needs a backend and a row today, and no flag", () => {
  const rows = rowsOf();
  const ok = { live: "https://x.example", rows, today: DATE };
  assert.equal(statusWanted(ok), true);
  assert.equal(statusWanted({ ...ok, live: null }), false);
  assert.equal(statusWanted({ ...ok, today: "2027-01-29" }), false);
  assert.equal(statusWanted({ ...ok, rows: [] }), false);
});

test("hidesSightings is true only for a shown cancelled or postponed status", () => {
  const row = (over) => ({ now: NOW, liveStatus: entry(over) });
  assert.equal(hidesSightings(row({ state: "cancelled" })), true);
  assert.equal(hidesSightings(row({ state: "postponed" })), true);
  assert.equal(hidesSightings(row({ state: "delayed" })), false);
  assert.equal(hidesSightings(row({ state: "cancelled", at: ago(13 * 60) })), false);
  assert.equal(hidesSightings({}), false);
});

test("statusSig changes with what a line says, not with its age", () => {
  const a = statusSig({ [KEY]: entry() }, NOW);
  assert.equal(a, statusSig({ [KEY]: entry() }, NOW + 20 * 60000));
  assert.notEqual(a, statusSig({ [KEY]: entry({ note: "Later." }) }, NOW));
  assert.notEqual(a, statusSig({}, NOW));
  assert.equal(statusSig({ [KEY]: entry({ at: ago(13 * 60) }) }, NOW), statusSig({}, NOW));
});

test("shouldRedrawStatus: only screens that show a status, only on a change, never over work in flight", () => {
  const go = (over) => shouldRedrawStatus({ before: "a", after: "b", view: "list", busy: false, ...over });
  assert.equal(go({}), true);
  assert.equal(go({ view: "today" }), true);
  assert.equal(go({ view: "parade" }), true);
  assert.equal(go({ view: "day" }), true);
  assert.equal(go({ after: "a" }), false);
  assert.equal(go({ busy: true }), false);
  for (const view of ["fix", "admin", "about", "bingo", "parked", "sign", "card", "regions"]) assert.equal(go({ view }), false, view);
});

test("weather passes beside statuses only for the date and region asked for", async () => {
  const weather = { source: "National Weather Service", at: { [KEY]: {
    fetchedAt: NOW, startTime: new Date(NOW).toISOString(), timeWord: "the published time", rainChance: 0,
  } } };
  const ask = region => fetchStatuses({ live: "https://api.example", region: REGION, date: DATE,
    fetchFn: async () => Response.json({ region, date: DATE, statuses: {}, weather }) });
  assert.deepEqual(await ask(REGION), { statuses: {}, note: "", weather });
  assert.equal((await ask("other")).weather, undefined);
});

test("fetchStatuses asks for the region and date only, and reads the reply", async () => {
  const seen = [];
  const fetchFn = async (url, init) => { seen.push([url, init]); return { ok: true, json: async () => reply({ [KEY]: entry() }) }; };
  const got = await fetchStatuses({ live: "https://api.example/", region: REGION, date: DATE, fetchFn });
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], `https://api.example/v1/status?region=${REGION}&date=${DATE}`);
  assert.equal(seen[0][1].cache, "no-store");
  assert.ok(!("body" in seen[0][1]) && !seen[0][1].headers && !seen[0][1].credentials);
  assert.deepEqual(got, { statuses: { [KEY]: entry() }, note: "" });
});

test("fetchStatuses never throws: a failure gives no statuses and a note", async () => {
  const bad = [
    async () => { throw new Error("offline"); },
    async () => ({ ok: false, status: 503, json: async () => ({}) }),
    async () => ({ ok: true, json: async () => { throw new Error("not json"); } }),
    async () => ({ ok: true, json: async () => "text" }),
  ];
  for (const fetchFn of bad) {
    const got = await fetchStatuses({ live: "https://api.example", region: REGION, date: DATE, fetchFn });
    assert.equal(got.statuses, null);
    assert.match(got.note, /\S/);
  }
  assert.deepEqual(await fetchStatuses({ live: null, region: REGION, date: DATE, fetchFn: async () => assert.fail("no ask") }), { statuses: null, note: "" });
});

test("fetchStatuses gives up after its limit", async () => {
  const fetchFn = (url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
  const got = await fetchStatuses({ live: "https://api.example", region: REGION, date: DATE, fetchFn, limitMs: 20 });
  assert.equal(got.statuses, null);
});

// ---- the build ----
test("status.mjs is a browser lib and site/status.mjs goes out with its comments stripped", () => {
  assert.ok(BROWSER_LIBS.includes("status.mjs"));
  const src = readFileSync(new URL("../site/status.mjs", import.meta.url), "utf8");
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, readFileSync(new URL(`../lib/${n}`, import.meta.url), "utf8")]));
  const m = flat(mini());
  const out = planBuild({
    siteFiles: {
      "index.html": "<!doctype html><title>{{name}}</title><p>{{tagline}}</p>", "app.css": "", "app.mjs": "export {};", "status.mjs": src, "sw.js": "const V = /*VERSION*/; const P = /*PREFIX*/;", "manifest.webmanifest": "{}", "icon.svg": "<svg/>",
    },
    libFiles, model: m, routeFeatures: {}, edition: edition({ name: "N", tagline: "T", origin: null }), builtIso: "2026-12-11T00:00:00.000Z",
  });
  assert.equal(out.files.get("status.mjs"), stripCommentLines(src));
  assert.ok(JSON.parse(out.files.get("build.json")).packs.core.files.some(([p]) => p === "status.mjs"));
  assert.ok(out.files.get("lib/status.mjs"));
});

test("the status line has shipped: no status flag", () => {
  const flags = JSON.parse(readFileSync(new URL("../data/flags.json", import.meta.url), "utf8")).flags;
  assert.ok(!("status" in flags));
});

// ---- version 1: the wire's types, and a run moved onto the asked date ----
test("readStatusReply refuses what the wire refuses", () => {
  assert.deepEqual(readStatusReply(reply({ [KEY]: entry() }, { region: "R!" }), { region: "R!", date: DATE }), {});
  assert.deepEqual(readStatusReply(reply({ [KEY]: entry() }, { date: "2027-02-30" }), { region: REGION, date: "2027-02-30" }), {});
  assert.equal("newDate" in read(reply({ [KEY]: entry({ state: "moved", newDate: "2027-02-30" }) }))[KEY], false);
  assert.deepEqual(Object.keys(read(reply({ [KEY]: entry({ source: "x".repeat(81) }), [`B@${DATE}`]: entry() }))), []);
  assert.equal(read(reply({ [KEY]: entry({ source: "x".repeat(80) }) }))[KEY].source, "x".repeat(80));
});

test("readStatusReply keeps a source link only when it is an https link", () => {
  assert.equal(read(reply({ [KEY]: entry({ sourceUrl: "https://biloxi.example/news" }) }))[KEY].sourceUrl, "https://biloxi.example/news");
  for (const bad of ["http://biloxi.example", "javascript:alert(1)", 5, ""]) assert.equal("sourceUrl" in read(reply({ [KEY]: entry({ sourceUrl: bad }) }))[KEY], false, String(bad));
});

test("a run moved onto the asked date: its status, listed under the old date, is kept and placed on the moved row", () => {
  const moved = entry({ state: "moved", note: null, newDate: DATE });
  const got = read(reply({ "a@2027-01-23": moved, "b@2027-01-23": entry({ state: "moved", newDate: "2027-02-06" }), "c@2027-01-23": entry() }));
  assert.deepEqual(Object.keys(got), ["a@2027-01-23"]);
  const rows = withStatus(rowsOf(), got, NOW);
  assert.deepEqual(rows.find((r) => r.id === "a").liveStatus, got["a@2027-01-23"]);
  assert.equal(rows.find((r) => r.id === "b").liveStatus, undefined);
  // A status under the row's own key wins over one moved onto it.
  const both = withStatus(rowsOf(), { ...got, [KEY]: entry() }, NOW);
  assert.equal(both.find((r) => r.id === "a").liveStatus.state, "delayed");
});

test("statusParts gives the line's pieces; statusLine is built from them", () => {
  const parts = statusParts(entry({ sourceUrl: "https://biloxi.example" }), NOW);
  assert.deepEqual(parts, { state: "delayed", word: "Delayed", note: "Floats are late.", source: "City of Biloxi", sourceUrl: "https://biloxi.example", age: "12 minutes ago" });
  assert.equal(statusParts(entry({ state: "rolled" }), NOW).note, null);
  assert.equal(statusParts(entry({ at: ago(13 * 60) }), NOW), null);
});
