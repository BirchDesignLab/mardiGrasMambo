import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { appendIds, modelFiles, readModel, writeModel } from "../lib/data-files.mjs";
import { checkData, NOTICE_KINDS } from "../lib/check-data.mjs";
import { writtenRuns } from "../lib/occurrences.mjs";
import { addNotice, addRun, addSource, newProblems, parseSourceSpec, todo, todoLine } from "../lib/data-entry.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const base = join(tmpdir(), `mambo-data-entry-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const fresh = () => {
  const dir = join(base, `t${++n}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
};

const EM_DASH = String.fromCharCode(0x2014);
const AT = "2026-12-11T15:00:00Z";
const run = (over = {}) => ({ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["made-up-org"], checked: "2026-11-23", ...over });
// Fat Tuesday falls on 2026-02-17 and 2027-02-09; each slot counts back from it.
const series = (id, days, seasons = {}, over = {}) => ({
  id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: `Krewe ${id}`,
  region: "nowhere", place: "Nowhere Town", counties: ["Nowhere"], organiser: null, tags: ["day"],
  slot: { type: "offset", days }, usualTime: "12:00", route: { status: "none", group: null, note: "" },
  follows: null, retired: null, seasons, ...over,
});
const SOURCES = {
  "made-up-org": { name: "Made Up krewe page", kind: "organiser", url: "https://made-up.example/krewe", publisher: "made-up-press" },
  "made-up-city": { name: "Made Up city page", kind: "city", url: "https://city.example/parades", publisher: "made-up-press" },
  "made-up-news": { name: "Made Up news list", kind: "news", url: "https://news.example/list", publisher: "made-up-press" },
  "made-up-tourism": { name: "Made Up tourism list", kind: "tourism", url: "https://tourism.example/list", publisher: "made-up-press" },
  "made-up-krewe": { name: "Made Up krewe card", kind: "krewe", url: "https://made-up.example/card", publisher: "made-up-press" },
};
const EVENTS = () => [
  series("krewe-of-made-up", -3, { "2026": { runs: [run({ date: "2026-02-14", sources: ["made-up-org", "made-up-news"] })] } }),
  series("krewe-of-pretend", -10, {
    "2026": { runs: [run({ date: "2026-02-07", sources: ["made-up-city"] })] },
    "2027": { runs: [run({ date: "2027-01-30", evidence: "reported", sources: ["made-up-news"] })] },
  }),
  series("krewe-of-done", -1, { "2027": { runs: [run({ date: "2027-02-08" })] } }),
  series("krewe-of-new", -5),
  series("krewe-of-gone", -2, {}, { retired: { since: "2027", note: "No longer rolls.", sources: ["made-up-news"], checked: "2026-11-23" } }),
];

function model() {
  const m = {
    edition: {
      name: "Made Up", shortName: "Made Up", tagline: "Made up parades.", origin: "https://made-up.example", live: "https://api.made-up.example",
      corrections: null, turnstileSiteKey: null, timeZone: "America/Chicago", storagePrefix: "made-up-",
      calendars: ["carnival", "civil"], kinds: ["parade"], states: [{ id: "ms", slug: "mississippi", name: "Mississippi", regions: ["nowhere"] }],
    },
    regions: {
      nowhere: {
        region: { id: "nowhere", state: "MS", name: "Nowhere", counties: ["Nowhere"], places: ["Elsewhere", "Nowhere Town"], steward: null },
        events: EVENTS(),
        notices: [],
        sources: structuredClone(SOURCES),
        submitted: null,
      },
    },
    publishers: { "made-up-press": { name: "Made Up Press", url: "https://made-up.example" } },
    organisers: {},
    ids: null,
    texts: {},
  };
  appendIds(m, [
    { kind: "region", id: "nowhere" }, { kind: "publisher", id: "made-up-press" },
    ...m.regions.nowhere.events.map((s) => ({ kind: "series", id: s.id })),
    ...Object.keys(SOURCES).map((id) => ({ kind: "source", id })),
  ], "2026-11-23");
  return m;
}

const pick = (events, id) => events.find((s) => s.id === id);

test("the made-up model passes the checker", () => {
  assert.deepEqual(checkData(model()), []);
});

test("todo lists each open series in the region by its date, with the organiser or city pages its last season cited", () => {
  const events = [...EVENTS(), series("krewe-elsewhere", -4, {}, { region: "elsewhere" })];
  const items = todo(events, { region: "nowhere", season: "2027", today: "2026-12-11", sources: SOURCES });
  assert.deepEqual(items.map((i) => [i.id, i.date, i.evidence, i.pages]), [
    ["krewe-of-pretend", "2027-01-30", "reported", ["https://city.example/parades"]],
    ["krewe-of-new", "2027-02-04", "expected", []],
    ["krewe-of-made-up", "2027-02-06", "expected", ["https://made-up.example/krewe"]],
  ]);
  assert.deepEqual(todo(events, { region: "nowhere", today: "2026-12-11", sources: SOURCES }), items, "the season defaults to the one coming");
  assert.match(todoLine(items[1]), /^2027-02-04 krewe-of-new .*no organizer page on file$/);
  assert.match(todoLine(items[0]), /https:\/\/city\.example\/parades/);
});

test("addRun adds a confirmed run from an organiser source to the date's season, without touching its input", () => {
  const events = EVENTS();
  const before = structuredClone(events);
  const out = addRun(events, SOURCES, { series: "krewe-of-made-up", date: "2027-02-06", time: "18:30", source: "made-up-org", checked: "2026-12-11", at: AT });
  assert.deepEqual(events, before);
  assert.equal(out.season, "2027");
  assert.deepEqual(writtenRuns(pick(out.events, "krewe-of-made-up"), "2027"), [
    { date: "2027-02-06", time: "18:30", evidence: "confirmed", sources: ["made-up-org"], checked: "2026-12-11" },
  ]);
  assert.equal(out.lines.length, 1);
  assert.equal(out.lines[0].by, "add-run");
  assert.equal(out.events.length, events.length);
  assert.match(out.change, /krewe-of-made-up 2027: added 2027-02-06 18:30, confirmed, made-up-org/);
});

test("addRun takes the evidence from the source's kind and refuses a kind that gives none", () => {
  const out = addRun(EVENTS(), SOURCES, { series: "krewe-of-new", date: "2027-02-04", source: "made-up-tourism", checked: "2026-12-11", at: AT });
  assert.deepEqual(writtenRuns(pick(out.events, "krewe-of-new"), "2027"), [
    { date: "2027-02-04", time: null, evidence: "reported", sources: ["made-up-tourism"], checked: "2026-12-11" },
  ]);
  assert.throws(() => addRun(EVENTS(), SOURCES, { series: "krewe-of-new", date: "2027-02-04", source: "made-up-krewe", checked: "2026-12-11", at: AT }), /krewe source gives no date evidence/);
});

test("addRun refuses an unknown series or source", () => {
  assert.throws(() => addRun(EVENTS(), SOURCES, { series: "krewe-of-nobody", date: "2027-02-04", source: "made-up-org", checked: "2026-12-11", at: AT }), /unknown series krewe-of-nobody/);
  assert.throws(() => addRun(EVENTS(), SOURCES, { series: "krewe-of-new", date: "2027-02-04", source: "made-up-nothing", checked: "2026-12-11", at: AT }), /unknown source made-up-nothing/);
});

test("addRun on a date already there adds the source and raises the evidence only for an organiser, city or transit source", () => {
  const city = addRun(EVENTS(), SOURCES, { series: "krewe-of-pretend", date: "2027-01-30", source: "made-up-city", checked: "2026-12-11", at: AT });
  assert.deepEqual(writtenRuns(pick(city.events, "krewe-of-pretend"), "2027"), [
    { date: "2027-01-30", time: "12:00", evidence: "confirmed", sources: ["made-up-news", "made-up-city"], checked: "2026-12-11" },
  ]);
  const tourism = addRun(EVENTS(), SOURCES, { series: "krewe-of-pretend", date: "2027-01-30", source: "made-up-tourism", checked: "2026-12-11", at: AT });
  assert.deepEqual(writtenRuns(pick(tourism.events, "krewe-of-pretend"), "2027")[0].sources, ["made-up-news", "made-up-tourism"]);
  assert.equal(writtenRuns(pick(tourism.events, "krewe-of-pretend"), "2027")[0].evidence, "reported");
  const done = addRun(EVENTS(), SOURCES, { series: "krewe-of-done", date: "2027-02-08", source: "made-up-news", checked: "2026-12-11", at: AT });
  assert.equal(writtenRuns(pick(done.events, "krewe-of-done"), "2027")[0].evidence, "confirmed", "evidence is never lowered");
});

test("addRun on another date replaces a reported run and keeps none of its sources", () => {
  const out = addRun(EVENTS(), SOURCES, { series: "krewe-of-pretend", date: "2027-01-23", source: "made-up-city", checked: "2026-12-11", slotException: "The city moved it a week early.", at: AT });
  assert.deepEqual(writtenRuns(pick(out.events, "krewe-of-pretend"), "2027"), [
    { date: "2027-01-23", time: null, evidence: "confirmed", sources: ["made-up-city"], checked: "2026-12-11", slotException: "The city moved it a week early." },
  ]);
  assert.match(out.change, /replaced 2027-01-30/);
});

test("addRun on another date where a confirmed run exists is refused unless the run is moved from that date", () => {
  const ask = { series: "krewe-of-done", date: "2027-02-13", source: "made-up-org", checked: "2026-12-11", at: AT };
  assert.throws(() => addRun(EVENTS(), SOURCES, ask), /confirmed run on 2027-02-08.*--state moved --moved-from 2027-02-08/);
  assert.throws(() => addRun(EVENTS(), SOURCES, { ...ask, state: "moved", movedFrom: "2027-02-01" }), /confirmed run on 2027-02-08/);
  const out = addRun(EVENTS(), SOURCES, { ...ask, state: "moved", movedFrom: "2027-02-08" });
  assert.deepEqual(writtenRuns(pick(out.events, "krewe-of-done"), "2027"), [
    { date: "2027-02-13", time: null, evidence: "confirmed", state: "moved", movedFrom: "2027-02-08", sources: ["made-up-org"], checked: "2026-12-11" },
  ]);
});

test("addRun moves a confirmed postponed run to its new date", () => {
  const postponed = run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-08", checked: "2026-12-01" });
  const events = EVENTS().map((s) => (s.id === "krewe-of-done" ? series("krewe-of-done", -1, { "2027": { runs: [postponed] } }) : s));
  const ask = { series: "krewe-of-done", date: "2027-02-20", source: "made-up-org", checked: "2026-12-11", at: AT };
  assert.throws(() => addRun(events, SOURCES, ask), /confirmed run on 2027-02-08.*--state moved --moved-from 2027-02-08/);
  const out = addRun(events, SOURCES, { ...ask, state: "moved", movedFrom: "2027-02-08" });
  assert.deepEqual(writtenRuns(pick(out.events, "krewe-of-done"), "2027"), [
    { date: "2027-02-20", time: null, evidence: "confirmed", state: "moved", movedFrom: "2027-02-08", sources: ["made-up-org"], checked: "2026-12-11" },
  ]);
});

test("addRun refuses a state other than scheduled with no checked date", () => {
  assert.throws(() => addRun(EVENTS(), SOURCES, { series: "krewe-of-done", date: "2027-02-08", state: "cancelled", source: "made-up-org", at: AT }), /cancelled run needs a checked date/);
});

test("addSource adds a source, refuses a taken id and returns the id of a source with the same address", () => {
  const sources = structuredClone(SOURCES);
  const spec = { id: "made-up-org-2027", name: "Made Up krewe 2027", kind: "organiser", publisher: "made-up-press", url: "https://made-up.example/2027" };
  const out = addSource(sources, spec);
  assert.deepEqual(sources, SOURCES);
  assert.equal(out.added, true);
  assert.equal(out.id, "made-up-org-2027");
  assert.deepEqual(out.sources["made-up-org-2027"], { name: "Made Up krewe 2027", kind: "organiser", url: "https://made-up.example/2027", publisher: "made-up-press" });
  assert.throws(() => addSource(sources, { ...spec, id: "made-up-org" }), /source made-up-org already exists/);
  const same = addSource(sources, { ...spec, url: "https://made-up.example/krewe/" });
  assert.equal(same.added, false);
  assert.equal(same.id, "made-up-org");
  assert.equal(addSource(sources, { ...spec, url: "HTTPS://Made-Up.Example/krewe" }).id, "made-up-org");
  assert.equal(addSource(sources, { ...spec, url: "https://made-up.example/Krewe" }).added, true);
  assert.throws(() => addSource(sources, { ...spec, url: "https://made-up.example/krewe", kind: "news" }), /already source made-up-org, kind organiser, not news/);
  assert.throws(() => addSource(sources, { ...spec, url: "https://made-up.example/krewe", publisher: "other-press" }), /already source made-up-org, publisher made-up-press, not other-press/);
  assert.throws(() => addSource(sources, { ...spec, kind: "blog" }), /kind blog/);
  assert.throws(() => addSource(sources, { ...spec, url: "http://made-up.example/2027" }), /https/);
});

test("parseSourceSpec reads id|name|kind|publisher|url", () => {
  assert.deepEqual(parseSourceSpec("a-b|A B page|city|made-up-press|https://a.example/b"),
    { id: "a-b", name: "A B page", kind: "city", publisher: "made-up-press", url: "https://a.example/b" });
  assert.throws(() => parseSourceSpec("a-b|A B page|city"), /id\|name\|kind\|publisher\|url/);
});

test("the notice kinds are the checker's own", () => {
  assert.deepEqual(NOTICE_KINDS, ["closure", "bus", "tow", "rule", "help"]);
});

test("addNotice writes the notice in key order with a fresh id, without touching its input", () => {
  const notices = [];
  const ids = [{ kind: "notice", id: "nowhere-closure-2027-1", appeared: "2026-01-01", gone: "2026-02-01" }];
  const out = addNotice(notices, SOURCES, {
    kind: "closure", region: "nowhere", season: "2027", events: ["krewe-of-done"], time: "10:00",
    text: "Main St closes at 10:00 am.", sources: ["made-up-city"], checked: "2026-12-11",
  }, { ids });
  assert.deepEqual(notices, []);
  assert.deepEqual(out.notice, {
    id: "nowhere-closure-2027-2", kind: "closure", region: "nowhere", season: "2027", events: ["krewe-of-done"], time: "10:00",
    text: "Main St closes at 10:00 am.", sources: ["made-up-city"], checked: "2026-12-11",
  });
  assert.deepEqual(Object.keys(out.notice), ["id", "kind", "region", "season", "events", "time", "text", "sources", "checked"]);
  assert.deepEqual(out.notices, [out.notice]);
  assert.match(out.change, /nowhere-closure-2027-2/);
  const places = addNotice(out.notices, SOURCES, { id: "nowhere-bus-made-up", kind: "bus", region: "nowhere", season: "2027", places: ["Nowhere Town"], text: "Buses detour.", sources: ["made-up-city"], checked: "2026-12-11" });
  assert.deepEqual(Object.keys(places.notice), ["id", "kind", "region", "season", "places", "text", "sources", "checked"]);
  assert.throws(() => addNotice(places.notices, SOURCES, { id: "nowhere-bus-made-up", kind: "bus", region: "nowhere", season: "2027", places: ["Nowhere Town"], text: "Again.", sources: ["made-up-city"], checked: "2026-12-11" }), /notice nowhere-bus-made-up already exists/);
});

test("addNotice refuses long text, an em dash, an @ sign, an unknown kind and an unknown source", () => {
  const ok = { kind: "tow", region: "nowhere", season: "2027", places: ["Nowhere Town"], text: "Cars on the route are towed.", sources: ["made-up-city"], checked: "2026-12-11" };
  addNotice([], SOURCES, ok);
  addNotice([], SOURCES, { ...ok, text: "x".repeat(240) });
  assert.throws(() => addNotice([], SOURCES, { ...ok, text: "x".repeat(241) }), /241 characters; at most 240/);
  assert.throws(() => addNotice([], SOURCES, { ...ok, text: `Towed ${EM_DASH} all day.` }), /em dash/);
  assert.throws(() => addNotice([], SOURCES, { ...ok, text: "Meet @ the corner." }), /@/);
  assert.throws(() => addNotice([], SOURCES, { ...ok, kind: "parking" }), /kind parking is not one of closure, bus, tow, rule, help/);
  assert.throws(() => addNotice([], SOURCES, { ...ok, sources: ["made-up-nothing"] }), /unknown source made-up-nothing/);
});

test("newProblems reports only what the change adds", () => {
  const before = model();
  const off = structuredClone(before);
  off.regions.nowhere.events = addRun(off.regions.nowhere.events, SOURCES, { series: "krewe-of-new", date: "2027-02-03", source: "made-up-org", checked: "2026-12-11", at: AT }).events;
  assert.deepEqual(newProblems(before, off).map((p) => p.problem), ["date 2027-02-03 does not match slot (2027-02-04)"]);
  assert.deepEqual(newProblems(off, off), []);
});

test("newProblems judges the season ledger with the change's lines", () => {
  const before = model();
  const out = addRun(before.regions.nowhere.events, SOURCES, { series: "krewe-of-new", date: "2027-02-04", source: "made-up-org", checked: "2026-12-11", at: AT });
  const changed = structuredClone(before);
  changed.regions.nowhere.events = out.events;
  assert.deepEqual(newProblems(before, changed, { seasonLedgers: {}, lines: { 2027: out.lines } }), []);
  changed.ids = changed.ids.filter((e) => e.id !== "krewe-of-new");
  assert.ok(newProblems(before, changed, { lines: { 2027: out.lines } }).some((p) => /series krewe-of-new has no entry in data\/ids.json/.test(p.problem)));
});

// ---- the scripts, on a made-up root in the temp folder ----

const cli = (script, root, args) => spawnSync(process.execPath, [join(repo, "scripts", script), "--root", root, ...args], { encoding: "utf8" });
function madeUpRoot() {
  const root = fresh();
  writeModel(root, model());
  return root;
}
const snapshot = (root) => Object.fromEntries(modelFiles(root).map((p) => [p, readFileSync(join(root, p), "utf8")]));

test("add-run --todo lists the region's open series", () => {
  const root = madeUpRoot();
  const r = cli("add-run.mjs", root, ["--todo", "nowhere", "--season", "2027"]);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.match(lines[0], /^2027-01-30 krewe-of-pretend/);
  assert.match(lines[1], /^2027-02-04 krewe-of-new .*no organizer page on file$/);
  assert.match(lines.at(-1), /3 open in nowhere, season 2027/);
});

test("add-run --dry-run prints the change and writes nothing", () => {
  const root = madeUpRoot();
  const had = snapshot(root);
  const r = cli("add-run.mjs", root, ["--series", "krewe-of-new", "--date", "2027-02-04", "--time", "19:00", "--source", "made-up-org", "--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /krewe-of-new 2027: added 2027-02-04 19:00, confirmed, made-up-org/);
  assert.match(r.stdout, /dry run/);
  assert.deepEqual(snapshot(root), had);
  assert.equal(existsSync(join(root, "data", "ledger")), false);
  assert.equal(existsSync(join(root, "worker")), false);
});

test("add-run writes the run, a new source with its id entry, and the ledger line", () => {
  const root = madeUpRoot();
  const r = cli("add-run.mjs", root, ["--series", "krewe-of-new", "--date", "2027-02-04",
    "--new-source", "made-up-org-2027|Made Up krewe 2027|organiser|made-up-press|https://made-up.example/2027", "--checked", "2026-12-10"]);
  assert.equal(r.status, 0, r.stderr);
  const m = readModel(root);
  assert.deepEqual(writtenRuns(pick(m.regions.nowhere.events, "krewe-of-new"), "2027"), [
    { date: "2027-02-04", time: null, evidence: "confirmed", sources: ["made-up-org-2027"], checked: "2026-12-10" },
  ]);
  assert.deepEqual(m.ids.find((e) => e.id === "made-up-org-2027"), { kind: "source", id: "made-up-org-2027", appeared: "2026-12-10" });
  const ledger = readFileSync(join(root, "data", "ledger", "2027.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].id, "krewe-of-new");
  assert.deepEqual(checkData(m, { seasonLedgers: { 2027: readFileSync(join(root, "data", "ledger", "2027.jsonl"), "utf8") } }), []);
  assert.match(readFileSync(join(root, "worker", "src", "rules.json"), "utf8"), /2027-02-04/);
  assert.match(r.stdout, /worker\/src\/rules\.json/);
});

test("add-run refuses a date off the slot with no --slot-exception and writes nothing", () => {
  const root = madeUpRoot();
  const had = snapshot(root);
  const r = cli("add-run.mjs", root, ["--series", "krewe-of-new", "--date", "2027-02-03", "--source", "made-up-org"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /does not match slot/);
  assert.match(r.stderr, /--slot-exception/);
  assert.deepEqual(snapshot(root), had);
  const ok = cli("add-run.mjs", root, ["--series", "krewe-of-new", "--date", "2027-02-03", "--source", "made-up-org", "--slot-exception", "The krewe rolls a day early."]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(writtenRuns(pick(readModel(root).regions.nowhere.events, "krewe-of-new"), "2027")[0].slotException, "The krewe rolls a day early.");
});

test("add-notice writes the notice and its id entry; --dry-run writes nothing", () => {
  const root = madeUpRoot();
  const had = snapshot(root);
  const args = ["--region", "nowhere", "--kind", "closure", "--text", "Main St closes at 10:00 am.", "--season", "2027", "--source", "made-up-city",
    "--events", "krewe-of-done", "--time", "10:00", "--checked", "2026-12-10"];
  const dry = cli("add-notice.mjs", root, [...args, "--dry-run"]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /nowhere-closure-2027-1/);
  assert.deepEqual(snapshot(root), had);
  const r = cli("add-notice.mjs", root, args);
  assert.equal(r.status, 0, r.stderr);
  const m = readModel(root);
  assert.deepEqual(m.regions.nowhere.notices, [{
    id: "nowhere-closure-2027-1", kind: "closure", region: "nowhere", season: "2027", events: ["krewe-of-done"], time: "10:00",
    text: "Main St closes at 10:00 am.", sources: ["made-up-city"], checked: "2026-12-10",
  }]);
  assert.deepEqual(m.ids.find((e) => e.id === "nowhere-closure-2027-1"), { kind: "notice", id: "nowhere-closure-2027-1", appeared: "2026-12-10" });
  assert.deepEqual(checkData(m), []);
});

test("add-notice takes places as a comma list and refuses a place the region lacks", () => {
  const root = madeUpRoot();
  const args = ["--region", "nowhere", "--kind", "tow", "--text", "Cars on the route are towed.", "--season", "2027", "--source", "made-up-city"];
  const r = cli("add-notice.mjs", root, [...args, "--places", "Elsewhere,Nowhere Town", "--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  const bad = cli("add-notice.mjs", root, [...args, "--places", "Atlantis"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /place is not in the region's places: Atlantis/);
});
