import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSeasonsFrom, dataChanges, checkedOnly, confirmedCount, newParadeCandidates, prBody, stateWords, MARKER } from "../lib/season-pr.mjs";
import { slotDate, withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { model, region, run as builtRun, series, source } from "./fixtures/build.mjs";

const SLOT = { type: "offset", days: -3 };
const DAY = slotDate({ slot: SLOT, calendar: "carnival" }, "2027");
const run = (over = {}) => builtRun({ date: DAY, time: null, evidence: "reported", sources: ["news-2027"], checked: "2026-12-01", ...over });

function fixture() {
  return model({
    regions: [region({ id: "ms-coast", slug: "coast" })],
    sources: { "news-2027": source({ name: "A news list", kind: "news", url: "https://news.example/list" }) },
    events: [
      series({ id: "neptune", name: "Krewe of Neptune parade", region: "ms-coast", place: "Biloxi", slot: SLOT, usualTime: "18:00", seasons: { 2027: { runs: [run()] } } }),
      series({ id: "gemini", name: "Krewe of Gemini parade", region: "ms-coast", place: "Gulfport", slot: SLOT, usualTime: "13:00", seasons: {} }),
    ],
  });
}
const events = (m) => m.regions["ms-coast"].events;
// Sets fields on the first 2027 run of a series, or replaces that season's runs.
const patch = (m, index, fields) => {
  const runs = writtenRuns(events(m)[index], "2027");
  Object.assign(runs[0], fields);
  events(m)[index] = withRuns(events(m)[index], "2027", runs);
};
const setRuns = (m, index, runList) => { events(m)[index] = withRuns(events(m)[index], "2027", runList); };
const NO_CHANGES = { entries: [], newParades: [], newSources: [] };

test("keepSeasonsFrom drops readings for seasons already over, keeps failed sources as they are", () => {
  const results = [
    { id: "a", state: "read", candidates: [{ name: "x", date: "2026-02-14" }, { name: "y", date: "2026-12-30" }, { name: "z", date: null }] },
    { id: "b", state: "failed", why: "timed out" },
  ];
  const kept = keepSeasonsFrom(results, "2027");
  assert.deepEqual(kept[0].candidates.map((c) => c.name), ["y", "z"]);
  assert.equal(kept[1].state, "failed");
  assert.equal(results[0].candidates.length, 3, "input untouched");
});

test("dataChanges lists each changed run field with the sources the run now cites", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.regions["ms-coast"].sources["city-2027"] = source({ name: "City page", kind: "city", url: "https://city.example/parades" });
  patch(after, 0, { time: "18:30", evidence: "confirmed", sources: ["city-2027", "news-2027"], checked: "2026-12-10" });
  setRuns(after, 1, [run({ evidence: "confirmed", sources: ["city-2027"], checked: "2026-12-10" })]);
  const c = dataChanges(before, after);
  assert.equal(c.entries.length, 2);
  const nep = c.entries.find((e) => e.id === "neptune");
  assert.equal(nep.season, "2027");
  assert.deepEqual(nep.fields.map((f) => f.field), ["time", "evidence", "sources", "checked"]);
  assert.deepEqual(nep.fields[0], { field: "time", old: "none", new: "18:30", from: null, to: "18:30" });
  assert.equal(nep.sources[0].url, "https://city.example/parades");
  assert.equal(c.entries.find((e) => e.id === "gemini").added, true);
  assert.deepEqual(c.newSources.map((s) => s.id), ["city-2027"]);
  assert.deepEqual(c.newParades, []);
});

test("dataChanges compares every run field, a state included, and lists new series", () => {
  const before = fixture();
  const after = structuredClone(before);
  patch(after, 0, { state: "cancelled", note: "Called off." });
  events(after).push(series({ id: "luna", name: "Luna parade", region: "ms-coast", place: "Biloxi", seasons: {} }));
  const c = dataChanges(before, after);
  assert.deepEqual(c.entries[0].fields.map((f) => [f.field, f.old, f.new]), [["state", "none", "cancelled"], ["note", "none", "Called off."]]);
  assert.deepEqual(c.newParades, [{ id: "luna", name: "Luna parade" }]);
});

test("checkedOnly picks entries where only the checked day moved", () => {
  const before = fixture();
  const after = structuredClone(before);
  patch(after, 0, { checked: "2026-12-10" });
  const [e] = dataChanges(before, after).entries;
  assert.equal(checkedOnly(e), true);
});

test("confirmedCount counts the season through its occurrences, slot-only series as not confirmed", () => {
  const m = fixture();
  assert.deepEqual(confirmedCount(m, "2027").confirmed, 0);
  assert.equal(confirmedCount(m, "2027").total, 2);
  patch(m, 0, { evidence: "confirmed" });
  setRuns(m, 1, [run({ evidence: "confirmed", checked: "2026-12-10" })]);
  const c = confirmedCount(m, "2027");
  assert.equal(c.confirmed, 2);
  assert.match(prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed: c }), /Every parade this season is confirmed\./);
});

test("newParadeCandidates lists each name once and leaves out a projected list's dates", () => {
  const seededData = model({ regions: [region({ id: "la-nola" })], events: [series({ id: "krewe-x", region: "la-nola", place: "Slidell" })] });
  const out = newParadeCandidates({
    seeded: { added: [{ id: "krewe-x", name: "Krewe X", source: "s1" }], held: [{ name: "Krewe Y", source: "s1", why: "the place is not in data/seed.json" }] },
    seededData,
    unmatched: [{ name: "Krewe X", source: "s2" }, { name: "Krewe Z", source: "proj", date: "2027-02-01" }],
    projected: ["proj"],
  });
  assert.deepEqual(out.map((c) => c.name), ["Krewe X", "Krewe Y", "Krewe Z"]);
  assert.equal(out[0].city, "Slidell");
  assert.equal(out[2].date, null);
});

test("stateWords: each written state in plain words; a scheduled run has none", () => {
  assert.equal(stateWords(run({ state: "cancelled" }), "2027"), "Cancelled.");
  assert.equal(stateWords(run({ date: "2027-02-07", state: "moved", movedFrom: "2027-02-05" }), "2027"), "Moved from Fri, Feb 5, 2027.");
  assert.equal(stateWords(run({ date: null, state: "postponed", movedFrom: "2027-02-05" }), "2027"), "Postponed from Fri, Feb 5, 2027. No new date published yet.");
  assert.equal(stateWords(run({ date: null, state: "not-held" }), "2027"), "Not rolling in 2027.");
  assert.equal(stateWords(run(), "2027"), null);
});

test("prBody says each changed run's state in plain words", () => {
  const before = fixture();
  for (const [state, extra, words] of [
    ["cancelled", {}, /\n {2}- Cancelled\.\n/],
    ["moved", { date: "2027-02-07", movedFrom: DAY }, /\n {2}- Moved from Sat, Feb 6, 2027\.\n/],
    ["postponed", { date: null, movedFrom: DAY }, /\n {2}- Postponed from Sat, Feb 6, 2027\. No new date published yet\.\n/],
    ["not-held", { date: null }, /\n {2}- Not rolling in 2027\.\n/],
  ]) {
    const after = structuredClone(before);
    patch(after, 0, { state, ...extra });
    const body = prBody({ read: "2026-12-10", year: "2027", changes: dataChanges(before, after), confirmed: confirmedCount(after, "2027") });
    assert.match(body, words, state);
  }
});

test("prBody: marker, changes with sources, held, candidates, unread, the CI note; no em dash", () => {
  const before = fixture();
  const after = structuredClone(before);
  patch(after, 0, { time: "18:30" });
  const body = prBody({
    read: "2026-12-10",
    year: "2027",
    changes: dataChanges(before, after),
    confirmed: confirmedCount(after, "2027"),
    held: [{ id: "gemini", season: "2027", why: "sources of the same weight disagree" }],
    candidates: [{ name: "Krewe X", source: "s1", seedable: true, id: "krewe-x", city: "Slidell" }],
    unread: [{ id: "jp", state: "failed", why: "timed out" }],
  });
  assert.ok(body.startsWith(MARKER));
  assert.match(body, /0 of 2 parades confirmed/);
  assert.match(body, /\*\*Krewe of Neptune parade\*\* \(`neptune`\) 2027/);
  assert.match(body, /time: none → 18:30/);
  assert.match(body, /\[A news list\]\(https:\/\/news\.example\/list\)/);
  assert.match(body, /`gemini` 2027: sources of the same weight disagree/);
  assert.match(body, /- \[ \] Krewe X \(s1\): addable as `krewe-x` in Slidell/);
  assert.match(body, /jp: failed: timed out/);
  assert.match(body, /CI does not start on it by itself/);
  assert.match(body, /Allow GitHub Actions to create and approve pull requests/);
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
});

test("prBody cuts long lists", () => {
  const held = Array.from({ length: 400 }, (_, i) => ({ id: `p${i}`, season: "2027", why: "x" }));
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed: { total: 1, confirmed: 0, open: [{}] }, held });
  assert.match(body, /and 250 more held/);
  assert.ok(body.length < 65536);
});
