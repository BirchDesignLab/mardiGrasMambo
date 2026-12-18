import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readModel, flat } from "../lib/data-files.mjs";
import {
  normaliseText,
  extractFacts,
  paradeKeys,
  compareParade,
  buildRun,
  reportMarkdown,
  readSnapshot,
  changeComment,
  sourceParades,
  sourceSeason,
  formatTime,
  watchNotes,
  watchBody,
  baseNotes,
  watchAction,
  watchMode,
  writeReading,
  readReading,
} from "../lib/source-watch.mjs";

const realData = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const EM_DASH = String.fromCharCode(0x2014);

test("normaliseText keeps visible text only", () => {
  const html = `<html><head><title>x</title><style>.a{}</style></head><body><script>var d="Feb 1";</script>
    <!-- Feb 2 --><p>Parade&nbsp;rolls <b>Saturday,</b> Feb.&#160;6 &amp; ends ${EM_DASH} late</p><noscript>no</noscript></body></html>`;
  assert.equal(normaliseText(html), "Parade rolls Saturday, Feb. 6 & ends - late");
});

test("extractFacts reads the usual date forms", () => {
  const f = extractFacts("Saturday, February 6, 2027 then Feb. 13 and 2/20/27 or 02/21/2027, also 2027-02-09; March 3rd");
  const d = f.dates.map((x) => [x.year, x.month, x.day, x.weekday]);
  assert.deepEqual(d, [
    [2027, 2, 6, "sat"],
    [null, 2, 13, null],
    [2027, 2, 20, null],
    [2027, 2, 21, null],
    [2027, 2, 9, null],
    [null, 3, 3, null],
  ]);
});

test("extractFacts skips impossible dates and lower-case 'may' and 'mar'", () => {
  const f = extractFacts("Feb 30, 2027. Rain may 5 times mar 2 things. May 5.");
  assert.deepEqual(f.dates.map((x) => [x.month, x.day]), [[5, 5]]);
});

test("extractFacts reads the usual time forms", () => {
  const f = extractFacts("Starts 1 p.m., then 1:00 PM, 6:30pm, at noon, 10 a.m. and 12 am. Not 13 pm.");
  assert.deepEqual(f.times.map((t) => t.time), ["13:00", "13:00", "18:30", "12:00", "10:00", "00:00"]);
});

test("formatTime", () => {
  assert.equal(formatTime("13:00"), "1:00 pm");
  assert.equal(formatTime("12:00"), "noon");
  assert.equal(formatTime("09:30"), "9:30 am");
  assert.equal(formatTime(null), "no time");
});

test("paradeKeys drops the filler words", () => {
  assert.deepEqual(paradeKeys({ name: "Krewe of Neptune", organiser: null }), ["neptune"]);
  assert.deepEqual(paradeKeys({ name: "The King's Parade", organiser: null }), ["king"]);
});

test("sourceSeason", () => {
  assert.equal(sourceSeason("biloxi-2026"), 2026);
  assert.equal(sourceSeason("msgcca"), null);
});

const parade = { id: "neptune", name: "Krewe of Neptune", organiser: null };
const row = { date: "2027-02-06", time: "18:00" };
const cmp = (text, shared = false) => compareParade({ text, facts: extractFacts(text), parade, row, year: 2027, shared });

test("compareParade: a different date and time on the parade's own page", () => {
  const r = cmp("Neptune rolls Saturday, February 13, 2027 at 1 p.m.");
  assert.deepEqual(r, { found: true, dateMatch: false, dates: ["Sat Feb 13 2027"], times: ["1:00 pm"] });
});

test("compareParade: the data's date and time are not flagged", () => {
  const r = cmp("Neptune rolls Sat., Feb. 6 at 6 p.m.");
  assert.deepEqual(r, { found: true, dateMatch: true, dates: [], times: [] });
});

test("compareParade: other seasons' dates and off-season dates are left out", () => {
  const r = cmp("Last year: February 14, 2026. Ball on October 3. Next: Feb 6, 2027.");
  assert.deepEqual(r.dates, []);
  assert.equal(r.dateMatch, true);
});

test("compareParade: a yearless date whose weekday fits last season says so", () => {
  // Saturday, February 14 is 2026; in 2027 Feb 14 is a Sunday.
  const r = cmp("Saturday, February 14");
  assert.deepEqual(r.dates, ["Sat Feb 14 (weekday fits 2026)"]);
});

test("compareParade: on a shared page only the stretch near the name counts", () => {
  const filler = " x".repeat(400);
  const text = `Krewe of Gemini: Feb 20.${filler} Krewe of Neptune: Feb 13 at 6 pm.${filler} Other: Jan 9.`;
  assert.deepEqual(cmp(text, true).dates, ["Feb 13"]);
  assert.deepEqual(cmp("Only other krewes here: Feb 13.", true), { found: false, dateMatch: false, dates: [], times: [] });
});

const written = (date, time, sources, over = {}) => ({ date, time, evidence: "confirmed", sources, checked: "2026-11-01", ...over });
const series = (id, name, over = {}) => ({
  id, was: [], kind: "parade", shape: "route", calendar: "carnival", name, region: "ms-coast", place: "Biloxi", counties: [],
  organiser: null, tags: [], slot: { type: "offset", days: -3 }, usualTime: "18:00",
  route: { status: "none", group: null, note: "" }, follows: null, retired: null, seasons: {}, ...over,
});
const sources = {
  "nep-site": { name: "Neptune page", kind: "organiser", url: "https://example.org/neptune" },
  "list-2027": { name: "Schedule list", kind: "news", url: "https://example.org/list" },
  "old-2026": { name: "Old list", kind: "news", url: "https://example.org/old" },
  "maps-pdf": { name: "Maps", kind: "city", url: "https://example.org/maps.pdf" },
  "down": { name: "Down page", kind: "city", url: "https://example.org/down" },
};
const data = {
  sources,
  organisers: {},
  events: [
    series("neptune", "Krewe of Neptune", { seasons: {
      2027: { runs: [written("2027-02-06", "18:00", ["nep-site", "list-2027"])] },
      2026: { runs: [written("2026-02-14", "18:00", ["old-2026", "maps-pdf"], { checked: "2026-02-01" })] },
    } }),
    series("gemini", "Krewe of Gemini", { place: "Gulfport", usualTime: "13:00", seasons: {
      2026: { runs: [written("2026-02-14", "13:00", ["list-2027", "old-2026", "down"], { evidence: "reported", checked: "2026-02-01" })] },
    } }),
  ],
  notices: [],
};
const pages = (nepText) => ({
  "nep-site": { ok: true, kind: "text", text: nepText },
  "list-2027": { ok: true, kind: "text", text: "Krewe of Gemini, Saturday, February 6, 2027, 1 p.m." },
  "old-2026": { ok: true, kind: "text", text: "Krewe of Neptune Saturday, February 21, 2026" },
  "maps-pdf": { ok: true, kind: "binary", hash: "abc" },
  down: { ok: false, error: "HTTP 403" },
});

test("buildRun: first run, mismatches, failures, and the old season's page ignored", () => {
  const run = buildRun(data, "2027", pages("Neptune: Feb 13, 2027 at 6 pm"), null);
  assert.equal(run.firstRun, true);
  assert.deepEqual(run.sources.map((s) => [s.id, s.state]), [["nep-site", "new"], ["list-2027", "new"], ["old-2026", "new"], ["maps-pdf", "new"], ["down", "failed"]]);
  const nep = run.events.find((p) => p.event.id === "neptune");
  assert.deepEqual(nep.findings.map((f) => [f.source.id, f.dates]), [["nep-site", ["Feb 13 2027"]]]);
  const gem = run.events.find((p) => p.event.id === "gemini");
  assert.equal(gem.findings.length, 0); // Feb 6, 1 pm is Gemini's expected date and usual time
  assert.deepEqual(Object.keys(run.snapshot.sources), ["nep-site", "list-2027", "old-2026", "maps-pdf"]);
  const md = reportMarkdown(run, { today: "2026-11-30" });
  assert.match(md, /First run/);
  assert.match(md, /page mentions Feb 13 2027/);
  assert.match(md, /Data says Sat Feb 6 2027, 6:00 pm, confirmed/);
  assert.match(md, /\[Down page\]\(https:\/\/example\.org\/down\) \(`down`\): HTTP 403/);
  assert.ok(!md.includes(EM_DASH));
  assert.ok(!md.includes("Neptune: Feb 13")); // the page's own text is not copied
});

test("buildRun: second run reports what changed, and whether the dates did", () => {
  const first = buildRun(data, "2027", pages("Neptune: Feb 6, 2027"), null);
  const p2 = pages("Neptune: Feb 6, 2027. Throws announced.");
  p2["maps-pdf"] = { ok: true, kind: "binary", hash: "def" };
  p2["list-2027"] = { ok: false, error: "timed out" };
  const second = buildRun(data, "2027", p2, first.snapshot);
  const st = Object.fromEntries(second.sources.map((s) => [s.id, s]));
  assert.equal(st["nep-site"].state, "changed");
  assert.equal(st["nep-site"].datesChanged, false);
  assert.equal(st["maps-pdf"].state, "changed");
  assert.equal(st["old-2026"].state, "same");
  assert.equal(st["list-2027"].state, "failed");
  assert.deepEqual(second.snapshot.sources["list-2027"], first.snapshot.sources["list-2027"]); // last good reading kept
  const md = reportMarkdown(second, { today: "2026-12-07" });
  assert.match(md, /text changed, same dates/);
  assert.doesNotMatch(md, /First run/);
  const third = buildRun(data, "2027", pages("Neptune: Feb 13, 2027"), second.snapshot);
  assert.equal(third.sources.find((s) => s.id === "nep-site").datesChanged, true);
  assert.match(changeComment(third, "2026-12-14"), /the dates on the page changed/);
  assert.equal(changeComment(first, "2026-11-30"), null);
});

test("the snapshot survives a round trip through the issue body", () => {
  const run = buildRun(data, "2027", pages("Neptune: Feb 6, 2027"), null);
  const body = reportMarkdown(run, { today: "2026-11-30", withSnapshot: true });
  assert.deepEqual(readSnapshot(body), run.snapshot);
  assert.equal(readSnapshot("no snapshot here"), null);
  assert.equal(readSnapshot("<!-- source-watch-snapshot {broken -->"), null);
});

test("buildRun works over the real data with every page failing", () => {
  const run = buildRun(realData, "2027", {}, null);
  assert.equal(run.sources.length, Object.keys(realData.sources).length);
  assert.ok(run.sources.every((s) => s.state === "failed"));
  assert.equal(run.events.length, realData.events.length);
  const md = reportMarkdown(run, { today: "2026-11-30", withSnapshot: true });
  assert.ok(!md.includes(EM_DASH));
});

// One series, one source, a page that names the series; the 2027 run is whatever the test writes.
const oneRun = (run, text, over = {}) => {
  const lone = { sources: { page: sources["nep-site"] }, organisers: {}, notices: [], events: [series("neptune", "Krewe of Neptune", { seasons: { 2027: { runs: [run] } }, ...over })] };
  const built = buildRun(lone, "2027", { page: { ok: true, kind: "text", text } }, null);
  return { entry: built.events[0], md: reportMarkdown(built, { today: "2026-12-11" }) };
};

test("a written run with no state is read as scheduled: its date and time are the ones compared", () => {
  const ok = oneRun(written("2027-02-06", "18:00", ["page"]), "Neptune rolls Feb 6, 2027 at 6 pm");
  assert.deepEqual(ok.entry.findings, []);
  const off = oneRun(written("2027-02-06", "18:00", ["page"]), "Neptune rolls Feb 13, 2027 at 1 pm");
  assert.deepEqual(off.entry.findings.map((f) => [f.dates, f.times]), [[["Feb 13 2027"], ["1:00 pm"]]]);
});

test("a cancelled run says so, and is compared by its date, not its time", () => {
  const run = written("2027-02-06", null, ["page"], { state: "cancelled" });
  const still = oneRun(run, "Neptune is cancelled. It was Feb 6, 2027 at 6 pm");
  assert.deepEqual(still.entry.findings, []);
  const other = oneRun(run, "Neptune rolls Feb 13, 2027 at 1 pm");
  assert.deepEqual(other.entry.findings.map((f) => [f.dates, f.times]), [[["Feb 13 2027"], []]]);
  assert.match(other.md, /Data says Sat Feb 6 2027: cancelled in the data\./);
});

test("a moved run is compared against its new date", () => {
  const run = written("2027-02-13", "18:00", ["page"], { state: "moved", movedFrom: "2027-02-06", slotException: "Rain date" });
  assert.deepEqual(oneRun(run, "Neptune rolls Feb 13, 2027 at 6 pm").entry.findings, []);
  const atOld = oneRun(run, "Neptune rolls Feb 6, 2027 at 6 pm");
  assert.deepEqual(atOld.entry.findings.map((f) => f.dates), [["Feb 6 2027"]]);
  assert.match(atOld.md, /Data says moved from Sat Feb 6 2027 to Sat Feb 13 2027, 6:00 pm, confirmed\./);
});

test("a postponed run has no date in the data, so a date on a page is something to read", () => {
  const run = written(null, null, ["page"], { state: "postponed", movedFrom: "2027-02-06", slotException: "Rain date" });
  const found = oneRun(run, "Neptune is postponed to Feb 20, 2027 at 6 pm");
  assert.deepEqual(found.entry.findings.map((f) => [f.dates, f.times]), [[["Feb 20 2027"], []]]);
  assert.match(found.md, /Data says postponed from Sat Feb 6 2027: no date in the data\./);
  assert.deepEqual(oneRun(run, "Neptune is postponed, no new date yet").entry.findings, []);
});

test("a series not held this season has no date in the data either", () => {
  const run = written(null, null, ["page"], { state: "not-held" });
  const found = oneRun(run, "Neptune: Feb 6, 2027");
  assert.deepEqual(found.entry.findings.map((f) => f.dates), [["Feb 6 2027"]]);
  assert.match(found.md, /Data says not held this season: no date in the data\./);
});

test("a retired series is left out of the dates to read", () => {
  const retired = { since: "2027", note: "Stopped.", sources: ["page"], checked: "2026-12-01" };
  const built = oneRun(written("2026-02-14", "18:00", ["page"]), "Neptune: Feb 13, 2027", { seasons: {}, retired });
  assert.equal(built.entry, undefined);
  assert.match(built.md, /0 of 0 parades/);
});

test("a series with two runs in the season is flagged only for a date that is none of them", () => {
  const two = { runs: [written("2027-02-06", "18:00", ["page"]), written("2027-02-07", "13:00", ["page"], { slotException: "Added day" })] };
  const lone = { sources: { page: sources["nep-site"] }, organisers: {}, notices: [], events: [series("neptune", "Krewe of Neptune", { seasons: { 2027: two } })] };
  const built = buildRun(lone, "2027", { page: { ok: true, kind: "text", text: "Neptune: Feb 6, 2027 at 6 pm, Feb 7, 2027 at 1 pm, Feb 13, 2027" } }, null);
  assert.deepEqual(built.events[0].findings.map((f) => [f.dates, f.times]), [[["Feb 13 2027"], []]]);
  assert.equal(built.events[0].rows.length, 2);
});

test("a series is found on a shared page by its organiser's name, read from organisers", () => {
  const filler = " x".repeat(400);
  const lone = {
    sources: { page: sources["list-2027"] },
    organisers: { "beta-society": { name: "Beta Society" } },
    notices: [],
    events: [
      series("alpha", "Alpha Parade", { organiser: "beta-society", seasons: { 2027: { runs: [written("2027-02-06", "18:00", ["page"])] } } }),
      series("other", "Other Parade", { seasons: { 2027: { runs: [written("2027-02-06", "18:00", ["page"])] } } }),
    ],
  };
  const text = `Beta Society: Feb 13 at 6 pm.${filler} Somewhere else: Jan 9.`;
  const built = buildRun(lone, "2027", { page: { ok: true, kind: "text", text } }, null);
  assert.deepEqual(built.events.map((e) => [e.event.id, e.findings.length]), [["alpha", 1], ["other", 0]]);
});

test("sourceParades: sources of every written run, a retirement and the notices that name the series", () => {
  const model = {
    organisers: {},
    events: [
      series("a", "A", { seasons: { 2026: { runs: [written("2026-02-14", null, ["s1"])] }, 2027: { runs: [written("2027-02-06", null, ["s2"])] } } }),
      series("b", "B", { place: "Gulfport", retired: { since: "2027", note: "x", sources: ["s3"], checked: "2026-12-01" } }),
    ],
    notices: [{ id: "n", kind: "closure", region: "ms-coast", season: "2027", places: ["Gulfport"], text: "t", sources: ["s4"], checked: "2026-12-01" }],
  };
  const cites = sourceParades(model);
  assert.deepEqual(Object.fromEntries([...cites].map(([k, v]) => [k, [...v]])), { s1: ["a"], s2: ["a"], s3: ["b"], s4: ["b"] });
});

// The rain-out watch. Today is Sat, Jan 30, 2027; the window runs to Sat, Feb 13.
const W_TODAY = "2027-01-30";
const watchData = {
  sources: {
    near: { name: "Near page", kind: "organiser", url: "https://example.org/near" },
    far: { name: "Far page", kind: "organiser", url: "https://example.org/far" },
    gone: { name: "Gone page", kind: "organiser", url: "https://example.org/gone" },
    nobody: { name: "Nobody's page", kind: "news", url: "https://example.org/nobody" },
  },
  organisers: {},
  notices: [],
  events: [
    series("neptune", "Krewe of Neptune", { seasons: { 2027: { runs: [written("2027-02-06", "18:00", ["near"])] } } }),
    series("gemini", "Krewe of Gemini", { seasons: { 2027: { runs: [written("2027-02-20", "13:00", ["far"])] } } }),
    series("early", "Krewe of Early", { seasons: { 2027: { runs: [written("2027-01-23", "13:00", ["gone"])] } } }),
  ],
};
const watchPages = (nearText = "Krewe of Neptune rolls Feb 6.") => ({
  near: { ok: true, kind: "text", text: nearText },
  far: { ok: true, kind: "text", text: "Krewe of Gemini rolls Feb 20." },
  gone: { ok: true, kind: "text", text: "Krewe of Early rolled." },
  nobody: { ok: true, kind: "text", text: "Nothing here." },
});
// The snapshot a run is compared with: every page as it reads now, except the ones named, which read otherwise before.
const before = (pages, altered = []) => {
  const run = buildRun(watchData, "2027", pages, null);
  for (const id of altered) run.snapshot.sources[id] = { ...run.snapshot.sources[id], hash: "0000000000000000" };
  return run.snapshot;
};
const watch = ({ altered, nearText, notes, today = W_TODAY } = {}) => {
  const pages = watchPages(nearText);
  const snapshot = before(pages, altered);
  const run = buildRun(watchData, "2027", pages, snapshot);
  return watchNotes({ snapshot, run, events: watchData.events, today, pages, notes });
};

test("watchNotes: a note for a parade in the next 14 days whose source page changed", () => {
  assert.deepEqual(watch({ altered: ["near"] }), [
    { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: W_TODAY, words: "changed" },
  ]);
});

test("watchNotes: none for an unchanged page, a parade outside the 14 days, or a page no upcoming parade cites", () => {
  assert.deepEqual(watch(), []);
  assert.deepEqual(watch({ altered: ["far", "nobody", "gone"] }), []);
});

test("watchNotes: no note on the first reading, with nothing to compare", () => {
  const pages = watchPages();
  const run = buildRun(watchData, "2027", pages, null);
  assert.deepEqual(watchNotes({ snapshot: null, run, events: watchData.events, today: W_TODAY, pages }), []);
});

test("watchNotes: cancel only when the name and a cancel word sit within 300 characters", () => {
  const words = (nearText) => watch({ altered: ["near"], nearText })[0].words;
  assert.equal(words("Krewe of Neptune is cancelled this year."), "cancel");
  assert.equal(words("Neptune: postponed to a later date."), "cancel");
  assert.equal(words("Krewe of Neptune will be rescheduled."), "cancel");
  assert.equal(words(`Krewe of Neptune rolls Feb 6.${" x".repeat(200)} Another parade is cancelled.`), "changed");
  assert.equal(words("The Gemini parade is cancelled. Neptune rolls Feb 6."), "cancel", "a word close to the name counts, whatever it is about");
  assert.equal(words("Everything is cancelled."), "changed");
});

test("watchNotes: a kept note whose page has not changed again keeps its date; a new change moves it", () => {
  const old = { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: "2027-01-28", words: "cancel" };
  assert.deepEqual(watch({ notes: [old] }), [old]);
  assert.deepEqual(watch({ altered: ["near"], notes: [old] }), [{ ...old, changed: W_TODAY, words: "changed" }]);
});

test("baseNotes: the open pull request's notes win over main's; without one, main's", () => {
  const pending = { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: "2027-01-28", words: "changed" };
  const main = { version: 1, generated: null, notes: [] };
  assert.deepEqual(baseNotes(main, { version: 1, generated: "2027-01-28T13:20:00.000Z", notes: [pending] }), [pending]);
  assert.deepEqual(baseNotes(main, null), []);
  assert.deepEqual(baseNotes(main, { notes: "broken" }), []);
});

test("watchAction: new notes open or update the pull request; notes back to main's close an open one", () => {
  const note = { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: "2027-01-28", words: "changed" };
  const main = { version: 1, generated: "2027-01-20T13:20:00.000Z", notes: [] };
  const open = { version: 1, generated: "2027-01-28T13:20:00.000Z", notes: [note] };
  assert.equal(watchAction({ notes: [note], main, pending: null }), "open-or-update");
  assert.equal(watchAction({ notes: [note], main, pending: open }), "none");
  assert.equal(watchAction({ notes: [{ ...note, words: "cancel" }], main, pending: open }), "open-or-update");
  assert.equal(watchAction({ notes: [], main, pending: open }), "close");
  assert.equal(watchAction({ notes: [], main, pending: null }), "none");
  assert.equal(watchAction({ notes: [], main, pending: { notes: "broken" } }), "none");
  assert.equal(watchAction({ notes: [], main: { ...main, generated: null }, pending: { ...open, notes: [] } }), "close", "generated is not compared");
});

test("watchMode: --keep-snapshot keeps the issue from a file; the daily run on GitHub names where its reading goes", () => {
  assert.deepEqual(watchMode([]), { mode: "local" });
  assert.deepEqual(watchMode(["--github"]), { mode: "github" });
  assert.deepEqual(watchMode(["--keep-snapshot", "r.json", "--github"]), { mode: "keep", file: "r.json" });
  assert.match(watchMode(["--keep-snapshot", "r.json"]).error, /needs --github/);
  assert.match(watchMode(["--keep-snapshot", "--github"]).error, /needs a file/);
  assert.match(watchMode(["--github", "--keep-snapshot"]).error, /needs a file/);
  assert.match(watchMode(["--daily", "--keep-snapshot", "r.json", "--github"]).error, /alone/);
  assert.deepEqual(watchMode(["--daily"]), { mode: "daily", snapshotOut: null });
  assert.deepEqual(watchMode(["--daily", "--github", "--snapshot-out", "r.json"]), { mode: "daily", snapshotOut: "r.json" });
  assert.match(watchMode(["--daily", "--github"]).error, /--snapshot-out/);
  assert.match(watchMode(["--daily", "--github", "--snapshot-out"]).error, /--snapshot-out/);
  assert.deepEqual(watchMode(["--daily", "--github", "--dry-run"]), { mode: "daily", snapshotOut: null });
  assert.match(watchMode(["--daily", "--snapshot-out", "r.json"]).error, /needs --github/);
});

test("writeReading and readReading: the kept issue body is the one the run would have written", () => {
  const data = { events: [], sources: { s: { name: "S", url: "https://example.org/s", kind: "page" } } };
  const first = buildRun(data, "2027", { s: { ok: true, kind: "text", text: "Feb 6, 2027" } }, null);
  const run = buildRun(data, "2027", { s: { ok: true, kind: "text", text: "Feb 13, 2027" } }, first.snapshot);
  const back = readReading(writeReading(run, W_TODAY));
  assert.equal(back.today, W_TODAY);
  assert.equal(reportMarkdown(back.run, { today: back.today, withSnapshot: true }), reportMarkdown(run, { today: W_TODAY, withSnapshot: true }));
  assert.equal(changeComment(back.run, back.today), changeComment(run, W_TODAY));
  assert.equal(readReading("not json"), null);
  assert.equal(readReading(JSON.stringify({ today: W_TODAY })), null);
});

test("watchNotes: a note waiting in the unmerged pull request survives a day its page did not change, when another page did", () => {
  const two = { ...watchData, events: [
    ...watchData.events,
    series("other", "Other Parade", { seasons: { 2027: { runs: [written("2027-02-03", "18:00", ["nobody"])] } } }),
  ] };
  const pending = { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: "2027-01-28", words: "changed" };
  const pages = watchPages();
  const snapshot = buildRun(two, "2027", pages, null).snapshot;
  snapshot.sources.nobody = { ...snapshot.sources.nobody, hash: "0" };
  const run = buildRun(two, "2027", pages, snapshot);
  const main = { version: 1, generated: null, notes: [] };
  const open = { version: 1, generated: "2027-01-28T13:20:00.000Z", notes: [pending] };
  const notes = watchNotes({ snapshot, run, events: two.events, today: W_TODAY, pages, notes: baseNotes(main, open) });
  assert.deepEqual(notes.map((n) => `${n.key} ${n.source} ${n.changed}`), [`neptune@2027-02-06 near 2027-01-28`, `other@2027-02-03 nobody ${W_TODAY}`]);
});

test("watchNotes: a note for a date already past is dropped", () => {
  const old = { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: "2027-02-01", words: "changed" };
  assert.deepEqual(watch({ notes: [old], today: "2027-02-07" }), []);
  const past = { key: "early@2027-01-23", source: "gone", url: "https://example.org/gone", changed: "2027-01-20", words: "changed" };
  assert.deepEqual(watch({ notes: [past] }), []);
});

test("watchNotes: notes come sorted by key, then source", () => {
  const two = { ...watchData, events: [
    series("zeta", "Zeta Parade", { seasons: { 2027: { runs: [written("2027-02-01", "18:00", ["near", "far"])] } } }),
    series("alpha", "Alpha Parade", { seasons: { 2027: { runs: [written("2027-02-02", "18:00", ["near"])] } } }),
  ] };
  const pages = watchPages();
  const snapshot = buildRun(two, "2027", pages, null).snapshot;
  snapshot.sources.near = { ...snapshot.sources.near, hash: "0" };
  snapshot.sources.far = { ...snapshot.sources.far, hash: "0" };
  const notes = watchNotes({ snapshot, run: buildRun(two, "2027", pages, snapshot), events: two.events, today: W_TODAY, pages });
  assert.deepEqual(notes.map((n) => `${n.key} ${n.source}`), ["alpha@2027-02-02 near", "zeta@2027-02-01 far", "zeta@2027-02-01 near"]);
});

test("watchBody: each note with its parade, date and source link; never that a parade is cancelled", () => {
  const notes = [
    { key: "neptune@2027-02-06", source: "near", url: "https://example.org/near", changed: W_TODAY, words: "cancel" },
    { key: "gemini@2027-02-20", source: "far", url: "https://example.org/far", changed: "2027-01-29", words: "changed" },
  ];
  const body = watchBody(notes, { data: watchData, today: W_TODAY });
  assert.match(body, /^# Source watch notes, 2027-01-30$/m);
  assert.match(body, /^- Krewe of Neptune, Sat Feb 6 2027: \[Near page\]\(https:\/\/example\.org\/near\) changed on Sat Jan 30 2027 and now mentions a cancellation or a new date\.$/m);
  assert.match(body, /^- Krewe of Gemini, Sat Feb 20 2027: \[Far page\]\(https:\/\/example\.org\/far\) changed on Fri Jan 29 2027\.$/m);
  assert.match(body, /close and reopen/);
  assert.doesNotMatch(body.replace("never says a parade is cancelled", ""), /cancelled/);
  assert.ok(!body.includes(EM_DASH));
  assert.match(watchBody([], { data: watchData, today: W_TODAY }), /No parade in the next 14 days has a source page that changed/);
});

test("watchBody: brackets in an address do not break the link", () => {
  const notes = [{ key: "neptune@2027-02-06", source: "near", url: "https://example.org/a_(b)", changed: W_TODAY, words: "changed" }];
  assert.match(watchBody(notes, { data: watchData, today: W_TODAY }), /\]\(https:\/\/example\.org\/a_%28b%29\) changed/);
});

const sharedHit = (text, parade) => compareParade({ text, facts: extractFacts(text), parade, row: { date: "2027-02-09" }, year: 2027, shared: true });

test("a parade's name still matches with filler words between its key words on the page", () => {
  const r = sharedHit("Tee-Mamou - Iota Mardi Gras Festival, Mardi Gras Day (February 9, 2027)", { name: "Tee-Mamou Iota Mardi Gras festival", organiser: null });
  assert.deepEqual([r.found, r.dateMatch], [true, true]);
});

test("a name that starts with its town also matches the page's name without the town", () => {
  assert.ok(paradeKeys({ name: "Lake Charles Krewe of Barkus parade", organiser: null, place: "Lake Charles" }).includes("barkus"));
  const r = sharedHit("Krewe of Barkus Parade, Tuesday February 9, 2027. Other parades follow.", { name: "Lake Charles Krewe of Barkus parade", organiser: null, place: "Lake Charles" });
  assert.deepEqual([r.found, r.dateMatch], [true, true]);
});

test("a town-less key shorter than four letters is not used", () => {
  assert.deepEqual(paradeKeys({ name: "Iota Run", organiser: null, place: "Iota" }), ["iota run"]);
});
