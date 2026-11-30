import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normaliseText,
  extractFacts,
  paradeKeys,
  compareParade,
  buildRun,
  reportMarkdown,
  readSnapshot,
  changeComment,
  upcomingSeason,
  sourceSeason,
  formatTime,
} from "../lib/source-watch.mjs";

const realData = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));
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

test("upcomingSeason and sourceSeason", () => {
  assert.equal(upcomingSeason("2026-11-30"), 2027);
  assert.equal(upcomingSeason("2027-02-09"), 2027);
  assert.equal(upcomingSeason("2027-02-10"), 2028);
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

const data = {
  sources: {
    "nep-site": { name: "Neptune page", kind: "organiser", url: "https://example.org/neptune" },
    "list-2027": { name: "Schedule list", kind: "news", url: "https://example.org/list" },
    "old-2026": { name: "Old list", kind: "news", url: "https://example.org/old" },
    "maps-pdf": { name: "Maps", kind: "city", url: "https://example.org/maps.pdf" },
    "down": { name: "Down page", kind: "city", url: "https://example.org/down" },
  },
  parades: [
    { id: "neptune", name: "Krewe of Neptune", organiser: null, city: "Biloxi", slot: { type: "offset", days: -3 }, usualTime: "18:00",
      years: { "2027": { date: "2027-02-06", time: "18:00", status: "confirmed", sources: ["nep-site", "list-2027"], checked: "2026-11-01" }, "2026": { date: "2026-02-14", time: "18:00", status: "confirmed", sources: ["old-2026", "maps-pdf"], checked: "2026-02-01" } } },
    { id: "gemini", name: "Krewe of Gemini", organiser: null, city: "Gulfport", slot: { type: "offset", days: -3 }, usualTime: "13:00",
      years: { "2026": { date: "2026-02-14", time: "13:00", status: "reported", sources: ["list-2027", "old-2026", "down"], checked: "2026-02-01" } } },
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
  const run = buildRun(data, 2027, pages("Neptune: Feb 13, 2027 at 6 pm"), null);
  assert.equal(run.firstRun, true);
  assert.deepEqual(run.sources.map((s) => [s.id, s.state]), [["nep-site", "new"], ["list-2027", "new"], ["old-2026", "new"], ["maps-pdf", "new"], ["down", "failed"]]);
  const nep = run.parades.find((p) => p.parade.id === "neptune");
  assert.deepEqual(nep.findings.map((f) => [f.source.id, f.dates]), [["nep-site", ["Feb 13 2027"]]]);
  const gem = run.parades.find((p) => p.parade.id === "gemini");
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
  const first = buildRun(data, 2027, pages("Neptune: Feb 6, 2027"), null);
  const p2 = pages("Neptune: Feb 6, 2027. Throws announced.");
  p2["maps-pdf"] = { ok: true, kind: "binary", hash: "def" };
  p2["list-2027"] = { ok: false, error: "timed out" };
  const second = buildRun(data, 2027, p2, first.snapshot);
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
  const third = buildRun(data, 2027, pages("Neptune: Feb 13, 2027"), second.snapshot);
  assert.equal(third.sources.find((s) => s.id === "nep-site").datesChanged, true);
  assert.match(changeComment(third, "2026-12-14"), /the dates on the page changed/);
  assert.equal(changeComment(first, "2026-11-30"), null);
});

test("the snapshot survives a round trip through the issue body", () => {
  const run = buildRun(data, 2027, pages("Neptune: Feb 6, 2027"), null);
  const body = reportMarkdown(run, { today: "2026-11-30", withSnapshot: true });
  assert.deepEqual(readSnapshot(body), run.snapshot);
  assert.equal(readSnapshot("no snapshot here"), null);
  assert.equal(readSnapshot("<!-- source-watch-snapshot {broken -->"), null);
});

test("buildRun works over the real data with every page failing", () => {
  const run = buildRun(realData, 2027, {}, null);
  assert.equal(run.sources.length, Object.keys(realData.sources).length);
  assert.ok(run.sources.every((s) => s.state === "failed"));
  assert.equal(run.parades.length, realData.parades.length);
  const md = reportMarkdown(run, { today: "2026-11-30", withSnapshot: true });
  assert.ok(!md.includes(EM_DASH));
});
