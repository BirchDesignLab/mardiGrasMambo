import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { refreshFacts, keepSeasonsFrom, dataChanges, checkedOnly, confirmedCount, newParadeCandidates, prBody, stateWords, shouldOpen, SCHEDULE_WEEKDAYS, SEASON_REFRESH, MARKER } from "../lib/season-pr.mjs";
import { agree } from "../lib/agree.mjs";
import { flat } from "../lib/data-files.mjs";
import { slotDate, withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { buildIndex } from "../lib/parsers/match.mjs";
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

test("confirmedCount counts rolling runs only: cancelled, postponed and not-held runs are not parades this season", () => {
  const m = fixture();
  setRuns(m, 0, [run({ evidence: "confirmed", state: "cancelled" })]);
  setRuns(m, 1, [run({ date: null, evidence: "confirmed", state: "not-held" })]);
  const c = confirmedCount(m, "2027");
  assert.deepEqual([c.total, c.confirmed, c.open.length], [0, 0, 0]);
  setRuns(m, 1, [run({ evidence: "confirmed" })]);
  assert.deepEqual([confirmedCount(m, "2027").total, confirmedCount(m, "2027").confirmed], [1, 1]);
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
  assert.equal(stateWords(run({ state: "cancelled" }), "2027"), "Canceled.");
  assert.equal(stateWords(run({ date: "2027-02-07", state: "moved", movedFrom: "2027-02-05" }), "2027"), "Moved from Fri, Feb 5, 2027.");
  assert.equal(stateWords(run({ date: null, state: "postponed", movedFrom: "2027-02-05" }), "2027"), "Postponed from Fri, Feb 5, 2027. No new date published yet.");
  assert.equal(stateWords(run({ date: null, state: "not-held" }), "2027"), "Not rolling in 2027.");
  assert.equal(stateWords(run(), "2027"), null);
});

test("prBody says each changed run's state in plain words", () => {
  const before = fixture();
  for (const [state, extra, words] of [
    ["cancelled", {}, /\n {2}- Canceled\.\n/],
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

test("newParadeCandidates: an unmatched name a small slip from a parade is held with the match named", () => {
  const data = flat(model({ regions: [region({ id: "la-nola" })], events: [series({ id: "bogue", name: "Krewe of Bogue Falaya parade", region: "la-nola", place: "Covington" })] }));
  const out = newParadeCandidates({
    unmatched: [{ name: "Krewe of Bogue Fayala", source: "list" }, { name: "Krewe of Other Place", source: "list" }],
    index: buildIndex(data, {}),
    regionOf: { list: "la-nola" },
  });
  assert.equal(out[0].why, 'close to bogue ("Krewe of Bogue Falaya parade"): add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not. If it is a real, separate parade, put its normalized name in distinct in data/seed.json.');
  assert.equal(out[0].seedable, false);
  assert.equal(out[1].why, "its list is not one that seeds parades");
});

test("newParadeCandidates skips the near-name hold for a distinct parade", () => {
  const index = buildIndex({ events: [series({ id: "orpheus", name: "Krewe of Orpheus parade", region: "la-nola" })] });
  const options = {
    unmatched: [{ name: "Krewe of Morpheus", source: "list" }],
    index,
    regionOf: { list: "la-nola" },
  };

  const [held] = newParadeCandidates(options);
  assert.match(held.why, /^close to orpheus /);

  const [distinct] = newParadeCandidates({ ...options, distinct: ["morpheus"] });
  assert.equal(distinct.why, "its list is not one that seeds parades");
  assert.equal(distinct.seedable, false);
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

test("prBody puts the health section after the season section; none given prints none", () => {
  const confirmed = { total: 1, confirmed: 1, open: [] };
  const health = "## Source health\n\n| Source | State | Read | Newest season | Last run | Flags |\n";
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, health });
  assert.ok(body.indexOf("## Season 2027") < body.indexOf("## Source health"));
  assert.ok(body.indexOf("## Source health") < body.indexOf("## Changes"));
  for (const h of [undefined, ""]) assert.ok(!prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, health: h }).includes("Source health"));
});

test("prBody lists the times an echo gives, with the usual time; nothing when empty", () => {
  const confirmed = { total: 1, confirmed: 1, open: [] };
  const echoTimes = [
    { source: "tourism-list", id: "neptune", name: "Krewe of Neptune parade", date: "2027-02-06", time: "19:30", usual: "18:00" },
    { source: "tourism-list", id: "gemini", name: "Krewe of Gemini parade", date: "2027-02-05", time: "11:00", usual: null },
  ];
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, echoTimes });
  assert.ok(body.includes("## Times from a list that repeats computed dates"));
  assert.ok(body.includes("- **Krewe of Neptune parade** (`neptune`), Sat, Feb 6, 2027: 7:30 pm from `tourism-list`, usual 6:00 pm"));
  assert.ok(body.includes("- **Krewe of Gemini parade** (`gemini`), Fri, Feb 5, 2027: 11:00 am from `tourism-list`, no usual time"));
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
  for (const t of [undefined, []]) assert.ok(!prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, echoTimes: t }).includes("repeats computed dates"));
});

test("prBody says a source no longer repeats the computed dates, at the top of the health section", () => {
  const confirmed = { total: 1, confirmed: 1, open: [] };
  const health = "## Source health\n\n| Source | State | Read | Newest season | Last run | Flags |\n";
  const echoEnded = [{ id: "tourism-list", same: 40, rows: 46 }];
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, health, echoEnded });
  const line = "tourism-list no longer repeats the computed dates (40 of 46); its dates count again.";
  assert.ok(body.includes(line));
  assert.ok(body.indexOf("## Source health") < body.indexOf(line));
  assert.ok(body.indexOf(line) < body.indexOf("| Source |"));
  assert.ok(prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, echoEnded: [] }).indexOf("no longer repeats") < 0);
});

test("prBody cuts long lists", () => {
  const held = Array.from({ length: 400 }, (_, i) => ({ id: `p${i}`, season: "2027", why: "x" }));
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed: { total: 1, confirmed: 0, open: [{}] }, held });
  assert.match(body, /and 250 more held/);
  assert.ok(body.length < 65536);
});

const entry = (fields, extra = {}) => ({ id: "neptune", name: "Krewe of Neptune parade", season: "2027", index: 0, added: false, fields, sources: [{ id: "news-2027", name: "A news list", url: null }], ...extra });
const moved = entry([{ field: "checked", old: "2026-12-01", new: "2026-12-08", from: "2026-12-01", to: "2026-12-08" }]);
const none = { entries: [], newParades: [], newSources: [] };
const change = (field, from, to) => entry([{ field, old: String(from ?? "none"), new: String(to ?? "none"), from, to }]);

test("shouldOpen: a run where only checked moved opens nothing with the refresh off, or out of season", () => {
  assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today: "2026-12-15", refresh: false }), { open: false });
  assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today: "2027-03-01", refresh: true }), { open: false });
});

test("shouldOpen: a date, time, evidence, state, sources or note change opens", () => {
  for (const f of ["date", "time", "evidence", "state", "sources", "note"]) {
    const changes = { ...none, entries: [moved, change(f, null, "x")] };
    assert.deepEqual(shouldOpen({ changes, today: "2026-12-15", refresh: false }), { open: true, why: "changes" }, f);
  }
});

test("shouldOpen: a new source or a new series alone opens", () => {
  assert.deepEqual(shouldOpen({ changes: { ...none, newSources: [{ id: "s", name: "S", url: null }] }, today: "2026-12-15", refresh: false }), { open: true, why: "changes" });
  assert.deepEqual(shouldOpen({ changes: { ...none, newParades: [{ id: "p", name: "P" }] }, today: "2026-12-15", refresh: false }), { open: true, why: "changes" });
});

test("shouldOpen: with the refresh on, checked-only runs open on every scheduled run in season, December 1 to Fat Tuesday", () => {
  const changes = { ...none, entries: [moved] };
  // Monday, Wednesday and Friday runs through the season, first and later weeks alike.
  for (const today of ["2026-12-01", "2026-12-03", "2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18", "2026-12-28", "2027-01-01", "2027-01-04", "2027-01-15", "2027-01-29", "2027-02-03", "2027-02-05", "2027-02-08", "2027-02-09"]) {
    assert.deepEqual(shouldOpen({ changes, today, refresh: true }), { open: true, why: "refresh" }, today);
  }
});

test("shouldOpen: out of season, checked-only runs open nothing", () => {
  const changes = { ...none, entries: [moved] };
  for (const today of ["2027-02-10", "2027-02-12", "2027-03-01", "2027-03-05", "2027-05-03", "2026-11-03", "2026-11-30", "2026-06-02"]) {
    assert.deepEqual(shouldOpen({ changes, today, refresh: true }), { open: false }, today);
  }
});

test("the workflow runs Monday, Wednesday and Friday", () => {
  const yml = readFileSync(new URL("../.github/workflows/season-data.yml", import.meta.url), "utf8");
  assert.deepEqual([...yml.matchAll(/^\s*- cron: "([^"]+)"/gm)].map((m) => m[1]), ["41 13 * * 1,3,5"]);
  assert.deepEqual(SCHEDULE_WEEKDAYS, [1, 3, 5]);
  assert.equal(SEASON_REFRESH, true);
});

test("shouldOpen: with the refresh off, checked-only runs never open", () => {
  for (const today of ["2026-12-01", "2027-01-03", "2027-02-04"]) assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today, refresh: false }), { open: false }, today);
});

test("shouldOpen: no entries at all opens nothing, whatever the day", () => {
  for (const today of ["2026-12-01", "2027-01-03", "2027-03-01", "2027-07-20"]) assert.deepEqual(shouldOpen({ changes: none, today, refresh: true }), { open: false }, today);
});

test("shouldOpen: a real change wins over the refresh", () => {
  const changes = { ...none, entries: [moved, change("date", "2027-02-01", "2027-02-02")] };
  assert.deepEqual(shouldOpen({ changes, today: "2026-12-03", refresh: true }), { open: true, why: "changes" });
});

test("prBody with why refresh opens with one line and lists the runs under Checked again", () => {
  const before = fixture();
  const after = structuredClone(before);
  patch(after, 0, { checked: "2026-12-08" });
  const body = prBody({ read: "2026-12-08", year: "2027", changes: dataChanges(before, after), confirmed: confirmedCount(after, "2027"), why: "refresh" });
  const lines = body.split("\n");
  assert.equal(lines[0], MARKER);
  assert.equal(lines[1], "No dates changed. This pull request moves the checked date on 1 runs whose sources were read again with the same date.");
  assert.match(body, /## Checked again \(1\)\n\n- \*\*Krewe of Neptune parade\*\* \(`neptune`\) 2027/);
  assert.ok(!body.includes("## Changes"));
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
});

test("prBody lists the runs a page still dates, and separately the runs not rechecked with their days", () => {
  const before = fixture();
  const after = structuredClone(before);
  patch(after, 0, { checked: "2026-12-17" });
  const notRechecked = [{ id: "gemini", name: "Krewe of Gemini parade", season: "2027", date: "2027-02-06", checked: "2026-12-14", days: 3, why: "gemini-site: page not read (HTTP 403)" }, { id: "x", name: "Krewe of X", season: "2027", date: "2027-02-05", checked: "2026-12-16", days: 1, why: "x-site: no date found for 2027-02-05" }];
  const body = prBody({ read: "2026-12-17", year: "2027", changes: dataChanges(before, after), confirmed: confirmedCount(after, "2027"), why: "refresh", viaPage: [{ id: "neptune", season: "2027", source: "news-2027" }], notRechecked });
  assert.match(body, /## Checked again \(1\)\n\n- \*\*Krewe of Neptune parade\*\* \(`neptune`\) 2027, the page `news-2027` still names the date/);
  assert.match(body, /## Not rechecked \(2\)/);
  assert.match(body, /- \*\*Krewe of Gemini parade\*\* \(`gemini`\) 2027, 2027-02-06: checked 2026-12-14, 3 days ago: gemini-site: page not read \(HTTP 403\)/);
  assert.match(body, /checked 2026-12-16, 1 day ago: x-site: no date found/);
  assert.ok(body.indexOf("## Checked again") < body.indexOf("## Not rechecked"));
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
  assert.match(prBody({ read: "2026-12-17", year: "2027", changes: NO_CHANGES, confirmed: confirmedCount(after, "2027"), notRechecked: [] }), /## Not rechecked \(0\)\n\nEvery run with a readable page was rechecked\./);
  assert.ok(!prBody({ read: "2026-12-17", year: "2027", changes: NO_CHANGES, confirmed: confirmedCount(after, "2027") }).includes("## Not rechecked"));
});

// The agreement rules write the season ledger (through lib/runs-edit.mjs); these tie that to the
// decision to open, as the weekly run does.
const reading = (source) => ({
  id: source, name: "A list", kind: source, url: `https://${source}.example/list`, publisher: source, region: "ms-coast", state: "read",
  candidates: [{ name: "Krewe of Neptune", region: "ms-coast", date: DAY, time: null, place: null, note: null, match: { id: "neptune", how: "name" } }],
});
function agreeFixture() {
  return model({
    regions: [region({ id: "ms-coast", slug: "coast" })],
    publishers: { news: { name: "News Co", url: "https://news.example" }, city: { name: "City of Biloxi", url: "https://city.example" } },
    sources: { "news-2027": source({ name: "A news list", kind: "news", url: "https://news.example/list", publisher: "news" }) },
    events: [series({ id: "neptune", name: "Krewe of Neptune parade", region: "ms-coast", place: "Biloxi", slot: SLOT, usualTime: "18:00", seasons: { 2027: { runs: [run()] } } })],
  });
}
const agreeOn = (m, source) => agree({ model: m, results: [reading(source)], read: "2026-12-15", at: "2026-12-15T12:00:00Z", by: "season-data-pr" });

test("the cited source read again: no ledger line, and the run opens in season only with the refresh on", () => {
  const before = agreeFixture();
  const out = agreeOn(before, "news");
  assert.deepEqual(out.lines, {});
  const changes = dataChanges(before, out.model);
  assert.equal(changes.entries.length, 1);
  assert.ok(changes.entries.every(checkedOnly));
  assert.deepEqual(shouldOpen({ changes, today: "2026-12-15", refresh: true }), { open: true, why: "refresh" });
  assert.deepEqual(shouldOpen({ changes, today: "2027-03-01", refresh: true }), { open: false });
  assert.deepEqual(shouldOpen({ changes, today: "2026-12-03", refresh: false }), { open: false });
  assert.deepEqual(shouldOpen({ changes, today: "2026-12-03", refresh: true }), { open: true, why: "refresh" });
});

test("a real change leaves season ledger lines in the S4 shape, and opens", () => {
  const before = agreeFixture();
  const out = agreeOn(before, "city");
  assert.deepEqual(Object.keys(out.lines), ["2027"]);
  const keys = ["at", "kind", "id", "field", "from", "to", "sources", "by"];
  for (const l of out.lines["2027"]) assert.deepEqual(Object.keys(l), keys);
  assert.ok(out.lines["2027"].some((l) => l.field === "evidence" && l.from === "reported" && l.to === "confirmed"));
  assert.deepEqual(shouldOpen({ changes: dataChanges(before, out.model), today: "2026-12-15", refresh: false }), { open: true, why: "changes" });
});

test("prBody lists each new page found with how to use it; nothing when there are none", () => {
  const confirmed = { total: 1, confirmed: 1, open: [] };
  const health = "## Source health\n\n| Source | State | Read | Newest season | Last run | Flags |\n";
  const proposals = [{ id: "news", url: "https://news.example/2027-parade/" }, { id: "council", url: "https://city.example/news/parade-order-2027/" }];
  const body = prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, health, proposals });
  assert.ok(body.includes("## New pages found"));
  assert.ok(body.includes("New page found for news: https://news.example/2027-parade/. To use it, set `url` for `news` in `lib/parsers/index.mjs`, in a pull request."));
  assert.ok(body.includes("New page found for council: https://city.example/news/parade-order-2027/. To use it, set `url` for `council` in `lib/parsers/index.mjs`, in a pull request."));
  assert.ok(body.indexOf("## Source health") < body.indexOf("## New pages found"));
  assert.ok(body.indexOf("## New pages found") < body.indexOf("## Changes"));
  for (const p of [undefined, []]) assert.ok(!prBody({ read: "2026-12-10", year: "2027", changes: NO_CHANGES, confirmed, proposals: p }).includes("New page"));
});

test("refreshFacts: with a data change it builds, then rewrites the README's spans; with none it runs nothing", async () => {
  const calls = [];
  const run = (...cmd) => { calls.push(cmd); return 0; };
  await refreshFacts({ changed: false, run });
  assert.deepEqual(calls, []);
  await refreshFacts({ changed: true, run });
  assert.deepEqual(calls, [["scripts/build-site.mjs"], ["scripts/facts.mjs", "--write"]]);
});

test("refreshFacts: a failed build keeps health before reporting failure and stops before writing spans", async () => {
  const calls = [];
  await assert.rejects(refreshFacts({
    changed: true, run: (script) => { calls.push(script); return 1; },
    keepHealth: async () => { calls.push("health"); },
  }), /scripts\/build-site\.mjs/);
  assert.deepEqual(calls, ["scripts/build-site.mjs", "health"]);
});
