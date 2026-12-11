import { test } from "node:test";
import assert from "node:assert/strict";
import { agree, agreeReport, strengthOf } from "../lib/agree.mjs";
import { slotDate, writtenRuns } from "../lib/occurrences.mjs";
import { model, region, run as builtRun, series, source } from "./fixtures/build.mjs";

const SLOT = { type: "offset", days: -3 };
const DAY = slotDate({ slot: SLOT, calendar: "carnival" }, "2027"); // the Saturday before Fat Tuesday 2027
const OFF = slotDate({ slot: { type: "offset", days: -10 }, calendar: "carnival" }, "2027");
const READ = "2026-12-20";
const CTX = { at: "2026-12-20T12:00:00Z", by: "agree-test" };

const URL = {
  news: "https://news.example/list",
  news2: "https://other-news.example/list",
  city: "https://city.example/parades",
  tour: "https://tour.example/parades",
  proj: "https://projected.example/parades",
};

const PUBLISHERS = {
  news: { name: "News Co", url: "https://news.example" },
  other: { name: "Other News", url: "https://other-news.example" },
  city: { name: "City of Biloxi", url: "https://city.example" },
  tour: { name: "Tourism Board", url: "https://tour.example" },
  proj: { name: "Projected Lists", url: "https://projected.example" },
};

// A run as the data holds it, with no note or slot exception unless given.
const run = (over = {}) => builtRun({ date: DAY, time: null, evidence: "reported", sources: ["news-2027"], checked: "2026-12-01", ...over });

function fixture(seasons = {}) {
  return model({
    regions: [region({ id: "ms-coast", slug: "coast" }), region({ id: "al-mobile", slug: "mobile" })],
    publishers: PUBLISHERS,
    sources: {
      "news-2027": source({ name: "A news list", kind: "news", url: URL.news, publisher: "news" }),
      "city-2027": source({ name: "City page", kind: "city", url: URL.city, publisher: "city" }),
    },
    events: [
      series({ id: "neptune", name: "Krewe of Neptune", region: "ms-coast", place: "Biloxi", slot: SLOT, usualTime: "18:00", seasons }),
      series({ id: "gemini", name: "Krewe of Gemini", region: "ms-coast", place: "Gulfport", slot: SLOT, usualTime: "13:00", seasons: {} }),
    ],
  });
}

const SRC = {
  news: { id: "news", name: "News list", kind: "news", url: URL.news, publisher: "news" },
  news2: { id: "news2", name: "Other news list", kind: "news", url: URL.news2, publisher: "other" },
  city: { id: "city", name: "City page", kind: "city", url: URL.city, publisher: "city" },
  tour: { id: "tour", name: "Tourism list", kind: "tourism", url: URL.tour, publisher: "tour" },
  proj: { id: "proj", name: "Projected list", kind: "tourism", url: URL.proj, publisher: "proj", projected: true },
};

const cand = (fields) => ({ name: "Krewe of Neptune", region: "ms-coast", date: DAY, time: null, place: null, note: null, match: { id: "neptune", how: "name" }, ...fields });
const result = (src, ...candidates) => ({ ...SRC[src], region: "ms-coast", state: "read", candidates });
const agreeOn = (m, ...results) => agree({ model: m, results, read: READ, ...CTX });

const eventsOf = (m) => Object.values(m.regions).flatMap((r) => r.events);
const seriesOf = (m, id) => eventsOf(m).find((s) => s.id === id);
const runsOf = (out, id = "neptune") => writtenRuns(seriesOf(out.model, id), "2027");
const only = (out, id) => {
  const list = runsOf(out, id);
  assert.ok(list.length <= 1, "one run at most");
  return list[0];
};
const sourcesOf = (m) => Object.assign({}, ...Object.values(m.regions).map((r) => r.sources));

test("strength: organiser, city, transit over tourism and news; projected lists are weakest", () => {
  assert.equal(strengthOf({ kind: "city" }), 3);
  assert.equal(strengthOf({ kind: "news" }), 2);
  assert.equal(strengthOf({ kind: "tourism", projected: true }), 1);
});

test("a news list adds a Reported run, citing the existing source with that address", () => {
  const out = agreeOn(fixture(), result("news", cand({ time: "18:30" })));
  assert.deepEqual(only(out), { date: DAY, time: "18:30", evidence: "reported", sources: ["news-2027"], checked: READ });
  assert.deepEqual(out.addedSources, []);
  assert.equal(out.changes[0].what, "add");
  assert.equal(out.changes[0].season, "2027");
});

test("a city page adds a Confirmed run and a new source when the address is new", () => {
  const m = fixture();
  for (const r of Object.values(m.regions)) delete r.sources["city-2027"];
  m.ids = m.ids.filter((e) => !(e.kind === "source" && e.id === "city-2027"));
  const out = agreeOn(m, result("city", cand({})));
  const r = only(out);
  assert.equal(r.evidence, "confirmed");
  assert.deepEqual(r.sources, ["city-2027"]);
  assert.deepEqual(out.addedSources, ["city-2027"]);
});

test("a new source gets the parser's publisher, lands in the parser's region and in the ids ledger", () => {
  const m = fixture();
  const out = agreeOn(m, result("news2", cand({})));
  assert.deepEqual(out.addedSources, ["news2-2027"]);
  assert.deepEqual(out.model.regions["ms-coast"].sources["news2-2027"], { name: "Other news list (2027)", kind: "news", url: URL.news2, publisher: "other" });
  assert.deepEqual(out.model.ids.find((e) => e.kind === "source" && e.id === "news2-2027"), { kind: "source", id: "news2-2027", appeared: READ });
  assert.equal(out.model.regions["al-mobile"].sources["news2-2027"], undefined);

  const mobile = agree({ model: m, read: READ, ...CTX, results: [{ ...SRC.tour, region: "al-mobile", state: "read", candidates: [cand({ region: "al-mobile" })] }] });
  assert.ok(mobile.model.regions["al-mobile"].sources["tour-2027"], "a source lands in its parser's region, not the series'");
  assert.equal(mobile.model.regions["al-mobile"].sources["tour-2027"].publisher, "tour");
});

test("a new source with no publisher is refused", () => {
  const { publisher, ...bare } = SRC.news2;
  assert.throws(() => agree({ model: fixture(), read: READ, ...CTX, results: [{ ...bare, region: "ms-coast", state: "read", candidates: [cand({})] }] }), /publisher/);
});

test("the model passed in is not changed", () => {
  const m = fixture();
  const before = JSON.stringify(m);
  agreeOn(m, result("city", cand({})));
  assert.equal(JSON.stringify(m), before);
});

test("writes go through lib/runs-edit.mjs: one ledger line per changed field, by the caller's name", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run()] } }), result("city", cand({})));
  assert.deepEqual(Object.keys(out.lines), ["2027"]);
  for (const l of out.lines["2027"]) {
    assert.equal(l.at, CTX.at);
    assert.equal(l.by, CTX.by);
    assert.equal(l.id, "neptune");
  }
  assert.ok(out.lines["2027"].some((l) => l.field === "evidence" && l.from === "reported" && l.to === "confirmed"));
  const added = agreeOn(fixture(), result("news", cand({})));
  assert.deepEqual(added.lines["2027"].map((l) => [l.field, l.from]), [["run", null]]);
});

test("Reported becomes Confirmed; the old time stays only in the note", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run({ time: "18:30" })] } }), result("city", cand({})));
  const r = only(out);
  assert.equal(r.evidence, "confirmed");
  assert.equal(r.time, null);
  assert.deepEqual(r.sources, ["city-2027", "news-2027"]);
  assert.match(r.note, /A news list gives 6:30 pm\./);
  assert.equal(out.changes[0].what, "upgrade");
});

test("Reported becomes Confirmed on another date; the old date goes in the note", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run({ date: OFF, slotException: "x" })] } }), result("city", cand({ time: "18:00" })));
  const r = only(out);
  assert.equal(r.date, DAY);
  assert.deepEqual(r.sources, ["city-2027"]);
  assert.equal(r.slotException, undefined);
  assert.match(r.note, /A news list gave/);
});

test("a weaker source never changes a Confirmed date; its date goes in the note", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run({ time: "18:00", evidence: "confirmed", sources: ["city-2027"] })] } }), result("news", cand({ date: OFF, time: "19:00" })));
  const r = only(out);
  assert.equal(r.date, DAY);
  assert.equal(r.evidence, "confirmed");
  assert.match(r.note, /^A news list gives .* at 7:00 pm\.$/);
  assert.equal(out.changes[0].what, "note");
});

test("two sources of the same weight that disagree are held; nothing is written", () => {
  const out = agreeOn(fixture(), result("news", cand({})), result("news2", cand({ date: OFF })));
  assert.equal(only(out), undefined);
  assert.equal(out.changes.length, 0);
  assert.match(out.held[0].why, /same weight disagree/);
});

test("a source of the same weight, not cited, with another date: noted and held, date kept", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run()] } }), result("news2", cand({ date: OFF })));
  const r = only(out);
  assert.equal(r.date, DAY);
  assert.match(r.note, /A news list gives/);
  assert.equal(out.held.length, 1);
});

test("the cited source read again with a new date: the date is corrected, and no state is written", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run({ date: OFF, evidence: "confirmed", sources: ["city-2027"], slotException: "Moved." })] } }), result("city", cand({ time: "18:00" })));
  const r = only(out);
  assert.equal(r.date, DAY);
  assert.equal(r.time, "18:00");
  assert.equal(r.slotException, undefined);
  assert.equal(r.state, undefined);
  assert.equal(r.movedFrom, undefined);
  assert.equal(out.changes[0].what, "moved");
});

test("a projected list never writes a date", () => {
  const out = agreeOn(fixture(), result("proj", cand({ time: "18:00" })));
  assert.equal(only(out), undefined);
  assert.equal(out.changes.length, 0);
});

test("a time read with no am or pm is not taken", () => {
  const out = agreeOn(fixture(), result("news", cand({ time: "18:30", note: 'time written as "6:30" with no am or pm' })));
  assert.equal(only(out).time, null);
});

test("a time comes only from a source at the date's weight", () => {
  const out = agreeOn(fixture(), result("city", cand({})), result("news", cand({ time: "18:30" })));
  const r = only(out);
  assert.equal(r.evidence, "confirmed");
  assert.equal(r.time, null);
  assert.deepEqual(r.sources, ["city-2027"]);
});

test("sources of the same weight with different times: no time, and the note says so", () => {
  const out = agreeOn(fixture(), result("news", cand({ time: "18:00" })), result("news2", cand({ time: "18:30" })));
  const r = only(out);
  assert.equal(r.time, null);
  assert.equal(r.note, "Sources give 6:00 pm and 6:30 pm.");
  assert.equal(r.sources.length, 2);
});

test("a time added to a run with none; a different time from another source goes in the note", () => {
  let out = agreeOn(fixture({ 2027: { runs: [run()] } }), result("news2", cand({ time: "18:00" })));
  assert.equal(only(out).time, "18:00");
  out = agreeOn(out.model, result("tour", cand({ time: "19:00" })));
  const r = only(out);
  assert.equal(r.time, "18:00");
  assert.match(r.note, /A tourism list gives 7:00 pm\./);
});

test("the cited source with a new time changes the time", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run({ time: "18:00" })] } }), result("news", cand({ time: "18:30" })));
  assert.equal(only(out).time, "18:30");
  assert.equal(out.changes[0].what, "time");
});

test("off the slot: one news list is held, a city page writes it with a reason, two lists write it", () => {
  let out = agreeOn(fixture(), result("news", cand({ date: OFF })));
  assert.equal(only(out), undefined);
  assert.match(out.held[0].why, /off the usual slot/);

  out = agreeOn(fixture(), result("city", cand({ date: OFF })));
  assert.equal(only(out).slotException, "Off the usual day; the city's page gives this date.");

  out = agreeOn(fixture(), result("news", cand({ date: OFF })), result("tour", cand({ date: OFF })));
  assert.equal(only(out).slotException, "Off the usual day; a news list and a tourism list give this date.");
});

test("reading the cited source again moves checked, and writes no ledger line", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run()] } }), result("news", cand({})));
  assert.equal(only(out).checked, READ);
  assert.deepEqual(out.changes.map((c) => c.what), ["checked"]);
  assert.deepEqual(out.lines, {});
});

test("a candidate placed in another parade town is held as a probable mismatch", () => {
  const out = agreeOn(fixture(), result("news", cand({ place: "Gulfport" })));
  assert.equal(only(out), undefined);
  assert.match(out.held[0].why, /probably another parade/);
});

test("nothing is removed: a parade a list leaves out is reported; unknown names are reported", () => {
  const out = agreeOn(fixture({ 2027: { runs: [run()] } }), result("news2", cand({ name: "Krewe of Somewhere New", match: { id: null } })));
  assert.equal(out.model.regions["ms-coast"].events.length, 2);
  assert.ok(only(out));
  assert.deepEqual(out.missing.map((m) => m.id), ["neptune", "gemini"]);
  assert.equal(out.unmatched[0].name, "Krewe of Somewhere New");
  assert.match(agreeReport(out), /Possible new parades \(1\)/);
});

test("a name covering two parades writes both", () => {
  const out = agreeOn(fixture(), result("news", cand({ name: "Neptune & Gemini", match: { id: null, ids: ["neptune", "gemini"], how: "split" } })));
  assert.ok(only(out, "neptune"));
  assert.ok(only(out, "gemini"));
});

test("a failed source is skipped", () => {
  const out = agreeOn(fixture(), { ...SRC.news, region: "ms-coast", state: "failed", why: "HTTP 500" });
  assert.equal(out.changes.length, 0);
  assert.equal(agreeReport(out), "Nothing to change.");
});

// ---------------------------------------------------------------- written states

const MOVED_TO = slotDate({ slot: { type: "offset", days: -2 }, calendar: "carnival" }, "2027");

// Each case: the run as written, then a reading; the data must come back as it was, held for a person.
const STATE_CASES = [
  ["a moved run read again at its old date", run({ date: MOVED_TO, evidence: "confirmed", sources: ["city-2027"], state: "moved", movedFrom: DAY }), result("city", cand({})), /the data says moved from Sat, Feb 6, 2027/],
  ["a cancelled run whose source still lists the date", run({ evidence: "confirmed", sources: ["city-2027"], state: "cancelled" }), result("city", cand({})), /the data says cancelled/],
  ["a postponed run whose source still lists the old date", run({ date: null, evidence: "confirmed", sources: ["city-2027"], state: "postponed", movedFrom: DAY }), result("city", cand({})), /the data says postponed from Sat, Feb 6, 2027/],
  ["a not-held season a source lists", run({ date: null, evidence: "confirmed", sources: ["city-2027"], state: "not-held" }), result("news", cand({})), /the data says not held in 2027/],
];

for (const [name, written, reading, why] of STATE_CASES) {
  test(`${name} is held; the data is unchanged`, () => {
    const m = fixture({ 2027: { runs: [written] } });
    const out = agreeOn(m, reading);
    assert.deepEqual(out.model.regions, m.regions);
    assert.deepEqual(out.changes, []);
    assert.deepEqual(out.lines, {});
    assert.equal(out.held.length, 1);
    assert.match(out.held[0].why, why);
  });
}

test("a moved run read at its new date is read as usual; its state stays", () => {
  const m = fixture({ 2027: { runs: [run({ date: MOVED_TO, evidence: "confirmed", sources: ["city-2027"], state: "moved", movedFrom: DAY, slotException: "Moved for the weather." })] } });
  const out = agreeOn(m, result("city", cand({ date: MOVED_TO })));
  const r = only(out);
  assert.equal(r.state, "moved");
  assert.equal(r.movedFrom, DAY);
  assert.equal(r.checked, READ);
  assert.deepEqual(out.held, []);
});

test("a moved run with no slot exception, read again at its new date, gets none and no ledger line", () => {
  const m = fixture({ 2027: { runs: [run({ date: MOVED_TO, evidence: "confirmed", sources: ["city-2027"], state: "moved", movedFrom: DAY })] } });
  const out = agreeOn(m, result("city", cand({ date: MOVED_TO })));
  const r = only(out);
  assert.equal(r.state, "moved");
  assert.equal(r.slotException, undefined);
  assert.deepEqual(out.lines, {});
  assert.deepEqual(out.held, []);
});

test("a season with two runs is held for a person", () => {
  const second = run({ date: OFF, slotException: "A second run." });
  const m = fixture({ 2027: { runs: [run(), second] } });
  const out = agreeOn(m, result("news", cand({})));
  assert.deepEqual(out.model.regions, m.regions);
  assert.match(out.held[0].why, /2 runs/);
});

test("a series retired before the season is held, not given a run", () => {
  const m = fixture();
  m.regions["ms-coast"].events[0].retired = { since: "2027", note: "Disbanded.", sources: ["news-2027"], checked: "2026-12-01" };
  const out = agreeOn(m, result("city", cand({})));
  assert.deepEqual(out.model.regions, m.regions);
  assert.match(out.held[0].why, /retired/);
});

test("sources are looked up by address across every region", () => {
  const m = fixture();
  m.regions["al-mobile"].sources["other-news"] = source({ name: "Other", kind: "news", url: URL.news2, publisher: "other" });
  const out = agreeOn(m, result("news2", cand({})));
  assert.deepEqual(only(out).sources, ["other-news"]);
  assert.deepEqual(out.addedSources, []);
  assert.deepEqual(Object.keys(sourcesOf(out.model)).sort(), ["city-2027", "news-2027", "other-news"]);
});
