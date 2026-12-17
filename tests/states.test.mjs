// The two facts a run can carry beyond its date: cancelled, moved, postponed, not held, and a
// retired series. Each reads in the published wording, in its place, and nowhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonRows } from "../lib/season.mjs";
import { paradeRows, notRolling, aboutCounts, seasonGlance, dayInfo, dayCounts, defaultPair, nextParade, othersOnDay, routeInfo, cityList, tagList, pageRow, signRow } from "../lib/view-model.mjs";
import { listView, dayView, todayView, paradeView } from "../lib/views.mjs";
import { paradeIcs, seasonIcs, canDownload } from "../lib/ics.mjs";
import { run, series } from "./fixtures/build.mjs";

const config = JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8"));
const TODAY = "2027-01-02";
const stamp = "2027-01-05T12:00:00Z";

// Fat Tuesday 2027 is Feb 9: offset -4 is Fri, Feb 5; -3 Sat, Feb 6; -8 Mon, Feb 1.
const s = (id, place, days, runs, over = {}) => series({
  id, name: `P ${id}`, place, slot: { type: "offset", days }, usualTime: "12:00", seasons: runs ? { 2027: { runs } } : {}, ...over,
});
const events = [
  s("sched", "Biloxi", -3, [run({ date: "2027-02-06", time: "12:00" })]),
  s("sched2", "Gulfport", -3, [run({ date: "2027-02-06", time: "15:00" })]),
  s("canc", "Biloxi", -8, [run({ date: "2027-02-01", time: "11:00", state: "cancelled" })]),
  s("canc6", "Pascagoula", -3, [run({ date: "2027-02-06", time: "10:00", state: "cancelled" })]),
  s("moved", "Gulfport", -4, [run({ date: "2027-02-07", time: "13:00", state: "moved", movedFrom: "2027-02-05" })]),
  s("post", "Ocean Springs", -4, [run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-05" })]),
  s("nh", "Biloxi", -3, [run({ date: null, time: null, state: "not-held" })]),
  s("ret", "Gautier", -3, null, {
    retired: { since: "2027", note: "The krewe stopped parading.", sources: ["news"], checked: "2026-11-20" },
    seasons: { 2026: { runs: [run({ date: "2026-02-14", time: "12:00" })] } },
  }),
  s("two", "Biloxi", -3, [run({ date: "2027-02-13", time: "12:00", slotException: "second run" }), run({ date: "2027-02-06", time: "18:00" })]),
];
const data = {
  events, notices: [], organisers: {},
  sources: { org: { name: "Org page", kind: "organiser", url: "https://example.org/" }, news: { name: "News page", kind: "news", url: "https://example.com/" } },
};
const rows = paradeRows(data, "2027", TODAY);
const row = (id) => rows.find((r) => r.id === id);
const off = notRolling(data, "2027");
const offRow = (id) => off.find((r) => r.id === id);

const S12 = {
  cancelled: "Canceled",
  postponed: "Postponed",
  movedLine: "Moved from Fri, Feb 5",
  postLine: "Was set for Fri, Feb 5",
  cancelledStatus: "Canceled.",
  movedStatus: "Moved from Fri, Feb 5, 2027.",
  postStatus: "Postponed from Fri, Feb 5, 2027. No new date published yet.",
  nhStatus: "Not rolling in 2027.",
  retStatus: "No longer rolls. Last rolled in 2026.",
  group: "Canceled or postponed",
  foot: "Not rolling in 2027",
};

const filters = { city: null, tags: [], showPast: false };
const list = () => listView({ rows, all: rows, cities: cityList(rows), tags: tagList(rows), filters, year: "2027", config, notRolling: off });
const page = (r) => paradeView({ row: r, routeInfo: routeInfo(r, null, "2027"), config, parking: null, rules: null, dayOthers: othersOnDay(rows, r) });
const itemOf = (html, id) => html.split("<li>").slice(1).find((li) => li.includes(`#/p/${id}"`)) ?? "";
const unfold = (t) => t.replace(/\r\n /g, "");
const events_ = (t) => unfold(t).split("BEGIN:VEVENT").slice(1);

test("seasonRows: a not-held occurrence gives no row; a postponed row sits at its old date", () => {
  const r = seasonRows(data, "2027");
  assert.equal(r.some((x) => x.id === "nh" || x.id === "ret"), false);
  const post = r.find((x) => x.id === "post");
  assert.equal(post.date, "2027-02-05");
  assert.equal(post.movedFrom, "2027-02-05");
  assert.equal(post.time, null);
  assert.equal(post.timeIsUsual, false);
  assert.deepEqual(r.map((x) => x.id), ["canc", "post", "canc6", "sched", "sched2", "two", "moved", "two"]);
});

test("paradeRows: rolling and the words for each state", () => {
  assert.equal(row("sched").rolling, true);
  assert.equal(row("moved").rolling, true);
  assert.equal(row("canc").rolling, false);
  assert.equal(row("post").rolling, false);
  assert.equal(row("sched").stateWord, null);
  assert.equal(row("canc").stateWord, S12.cancelled);
  assert.equal(row("post").stateWord, S12.postponed);
  assert.equal(row("moved").stateWord, null);
  assert.equal(row("moved").stateLine, S12.movedLine);
  assert.equal(row("post").stateLine, S12.postLine);
  assert.equal(row("canc").stateLine, null);
  assert.equal(row("sched").stateLine, null);
  assert.equal(row("sched").stateText, null);
  assert.equal(row("canc").stateText, S12.cancelledStatus);
  assert.equal(row("moved").stateText, S12.movedStatus);
  assert.equal(row("post").stateText, S12.postStatus);
});

test("notRolling: not-held and retired series, with sources and checked date, no date", () => {
  assert.deepEqual(off.map((r) => r.id), ["nh", "ret"]);
  const nh = offRow("nh");
  assert.equal(nh.date, null);
  assert.equal(nh.state, "not-held");
  assert.equal(nh.rolling, false);
  assert.equal(nh.stateText, S12.nhStatus);
  assert.deepEqual(nh.sourceLinks, [{ name: "Org page", url: "https://example.org/" }]);
  assert.equal(nh.checkedText, "Mon, Nov 23, 2026");
  const ret = offRow("ret");
  assert.equal(ret.state, "retired");
  assert.equal(ret.stateText, S12.retStatus);
  assert.equal(ret.note, "The krewe stopped parading.");
  assert.deepEqual(ret.sourceLinks, [{ name: "News page", url: "https://example.com/" }]);
  assert.equal(ret.checkedText, "Fri, Nov 20, 2026");
  assert.deepEqual(notRolling(data, "2026"), []);
});

test("the next parade, the day counts and the pair leave out cancelled and postponed rows", () => {
  assert.equal(nextParade(rows).id, "sched");
  assert.equal(nextParade(rows, 1).id, "sched");
  const counts = dayCounts(rows);
  assert.equal(counts["2027-02-01"], undefined);
  assert.equal(counts["2027-02-05"], undefined);
  assert.equal(counts["2027-02-06"], 3);
  const day = dayInfo(rows, "2027-02-06");
  assert.equal(day.count, 3);
  assert.deepEqual(day.timed.map((r) => r.id), ["sched", "sched2", "two"]);
  assert.deepEqual(day.off.map((r) => r.id), ["canc6"]);
  assert.deepEqual(defaultPair(day).map((r) => r.id), ["sched", "sched2"]);
  assert.equal(Object.hasOwn(dayInfo(rows, "2027-02-07"), "off"), false); // nothing off: the day reads as before
  assert.equal(othersOnDay(rows, row("sched")), 2);
  assert.equal(othersOnDay(rows, row("canc6")), 3);
  assert.equal(othersOnDay(rows, offRow("nh")), 0);
});

test("list: the time words, the line under the name, the foot list, and the calendar count", () => {
  const h = list();
  assert.match(itemOf(h, "canc"), /<span class="t-none">Canceled<\/span>/);
  assert.match(itemOf(h, "post"), /<span class="t-none">Postponed<\/span>/);
  assert.ok(itemOf(h, "moved").includes(S12.movedLine));
  assert.ok(itemOf(h, "post").includes(S12.postLine));
  assert.ok(!itemOf(h, "sched").includes("Moved"));
  // The next parade is the first rolling one, not the cancelled Feb 1.
  assert.match(h, /<a class="next" href="#\/p\/sched">/);
  // The season calendar counts rolling rows: Feb 1 and Feb 5 have none.
  assert.ok(!h.includes('aria-label="Mon, Feb 1'));
  assert.ok(!h.includes('aria-label="Fri, Feb 5'));
  assert.ok(h.includes('aria-label="Sat, Feb 6: 3 parades"'));
  assert.ok(h.includes(`<h2>${S12.foot}</h2>`));
  const foot = h.slice(h.indexOf(S12.foot));
  assert.ok(foot.includes('href="#/p/nh"'));
  assert.ok(foot.includes('href="#/p/ret"'));
  assert.ok(!h.includes(S12.group));
  // Without any, no foot list.
  assert.ok(!listView({ rows, all: rows, cities: [], tags: [], filters, year: "2027", config }).includes(S12.foot));
});

test("day and Today: cancelled and postponed in their own group", () => {
  const d = dayView({ day: dayInfo(rows, "2027-02-06"), config });
  assert.ok(d.includes(`<h2>${S12.group}</h2>`));
  const group = d.slice(d.indexOf(S12.group));
  assert.ok(group.includes('href="#/p/canc6"'));
  assert.ok(!group.includes('href="#/p/sched"'));
  assert.match(d, /<p class="sub day-summary">3 parades in 2 towns<\/p>/);
  const fri = dayView({ day: dayInfo(rows, "2027-02-05"), config });
  assert.ok(fri.includes("No parades on this day."));
  assert.ok(fri.includes(S12.group) && fri.includes('href="#/p/post"'));
  assert.ok(!dayView({ day: dayInfo(rows, "2027-02-07"), config }).includes(S12.group));
  const t = todayView({ day: dayInfo(rows, "2027-02-06"), nowMinutes: 600 });
  assert.ok(t.includes(`<h2>${S12.group}</h2>`));
  assert.ok(t.slice(t.indexOf(S12.group)).includes('href="#/p/canc6"'));
  const tf = todayView({ day: dayInfo(rows, "2027-02-05"), nowMinutes: 600 });
  assert.ok(tf.includes("No parades today.") && tf.includes(S12.group));
});

test("parade page: the Status row with sources and checked date under it", () => {
  const statusRow = (h) => h.match(/<div class="fact-row"><p class="fact-name">Status<\/p><p class="state-text">([^<]*)<\/p><\/div>/)?.[1];
  assert.equal(statusRow(page(row("sched"))), undefined);
  for (const [r, text] of [[row("canc"), S12.cancelledStatus], [row("moved"), S12.movedStatus], [row("post"), S12.postStatus], [offRow("nh"), S12.nhStatus], [offRow("ret"), S12.retStatus]]) {
    const h = page(r);
    assert.equal(statusRow(h), text, r.id);
    const after = h.slice(h.indexOf('<p class="fact-name">Status'));
    assert.match(after, /<div class="sources">\n<p>Sources: <a href="https:\/\/example\.(org|com)\/"/, r.id);
    if (r.date) assert.ok(after.includes("<p>Checked 40 days ago (Mon, Nov 23, 2026).</p>"), r.id);
    else assert.match(after, /<p>Checked (Mon, Nov 23|Fri, Nov 20), 2026\.<\/p>/, r.id);
  }
  assert.ok(page(offRow("ret")).includes("The krewe stopped parading."));
});

test("parade page: no calendar button for postponed, not held or retired; no big date or also-this-day without a date", () => {
  const button = 'data-action="calendar"';
  for (const id of ["sched", "canc", "moved"]) assert.ok(page(row(id)).includes(button), id);
  for (const r of [row("post"), offRow("nh"), offRow("ret")]) assert.ok(!page(r).includes(button), r.id);
  const nh = page(offRow("nh"));
  assert.ok(!nh.includes("big-date"));
  assert.ok(!nh.includes("also-day"));
  assert.ok(page(row("sched")).includes("also-day"));
});

test("calendar files: the single download refuses postponed and not-held runs", () => {
  assert.equal(canDownload(row("sched")), true);
  assert.equal(canDownload(row("canc")), true);
  assert.equal(canDownload(row("moved")), true);
  assert.equal(canDownload(row("post")), false);
  assert.equal(canDownload(offRow("nh")), false);
  assert.equal(canDownload(offRow("ret")), false);
  assert.throws(() => paradeIcs(row("post"), config, { stamp }), /postponed/);
  assert.throws(() => paradeIcs(offRow("nh"), config, { stamp }), /not-held/);
});

test("calendar files: cancelled and moved", () => {
  const c = unfold(paradeIcs(row("canc"), config, { stamp }));
  assert.ok(c.includes("\r\nSUMMARY:Canceled: P canc\r\n"));
  assert.ok(c.includes("\r\nSTATUS:CANCELLED\r\n"));
  assert.ok(c.includes("DESCRIPTION:Canceled.\\n"));
  const m = unfold(paradeIcs(row("moved"), config, { stamp }));
  assert.ok(m.includes("\r\nUID:moved-2027@mambo\r\n"));
  assert.ok(m.includes("DTSTART;TZID=America/Chicago:20270207T130000"));
  assert.ok(m.includes("Moved from Fri\\, Feb 5\\, 2027."));
  assert.ok(!m.includes("STATUS:"));
  assert.ok(!unfold(paradeIcs(row("sched"), config, { stamp })).includes("STATUS:"));
});

test("season calendar: a postponed run on its old date, cancelled, with its UID; no not-held event; a second run's UID", () => {
  const t = seasonIcs(rows, config, { stamp });
  const ev = events_(t);
  const post = ev.find((e) => e.includes("UID:post-2027@mambo"));
  assert.ok(post.includes("DTSTART;VALUE=DATE:20270205"));
  assert.ok(post.includes("STATUS:CANCELLED"));
  assert.ok(post.includes("SUMMARY:Postponed: P post"));
  assert.ok(post.includes("New date not published yet."));
  assert.equal(ev.some((e) => e.includes("UID:nh-")), false);
  assert.equal(ev.some((e) => e.includes("UID:ret-")), false);
  const uids = unfold(t).split("\r\n").filter((l) => l.startsWith("UID:two"));
  assert.deepEqual(uids, ["UID:two-2027@mambo", "UID:two-2027-2@mambo"]);
  const second = ev.find((e) => e.includes("UID:two-2027-2@mambo"));
  assert.ok(second.includes("20270213"));
});

test("no S12 text holds an em dash, a clock time or the word estimate", () => {
  const texts = [...rows, ...off].flatMap((r) => [r.stateWord, r.stateLine, r.stateText]).filter(Boolean);
  // The summaries and the first description line of the marked events.
  texts.push(...events_(seasonIcs(rows, config, { stamp })).flatMap((e) => e.split("\r\n"))
    .filter((l) => /^(SUMMARY|DESCRIPTION):(Canceled|Postponed|Moved|New date)/.test(l)).map((l) => l.split("\\n")[0]));
  assert.ok(texts.length >= 10);
  for (const t of [...texts, S12.group, S12.foot]) {
    assert.ok(!t.includes(String.fromCharCode(0x2014)), t);
    assert.doesNotMatch(t, /\b\d{1,2}:\d{2}\b|estimate/i, t);
  }
});

test("not-rolling parade page: no window sign or route card (their screens list rolling rows); the fix links stay", () => {
  const line = { kind: "line", heading: "Route", lines: [], legs: [], lengthText: null, boxedIn: null };
  const tools = (r) => paradeView({ row: r, routeInfo: line, config, parking: null, rules: null, reports: true });
  assert.ok(tools(row("sched")).includes('data-action="make-sign"'));
  for (const r of [offRow("nh"), offRow("ret")]) {
    const h = tools(r);
    assert.ok(!h.includes('data-action="make-sign"'), r.id);
    assert.ok(!h.includes("card-link"), r.id);
    assert.ok(h.includes(`#/fix/${r.id}`) || h.includes("Something wrong?"), r.id);
  }
});

test("postponed parade page: Postponed in the Time row and no countdown to a date it will not roll on", () => {
  const h = page(row("post"));
  const timeRow = h.split('<p class="fact-name">Time</p>')[1].split("</div>")[0];
  assert.ok(timeRow.includes(S12.postponed), timeRow);
  assert.ok(!timeRow.includes("Time not published"), timeRow);
  const rel = h.split('<p class="rel">')[1].split("</p>")[0];
  assert.ok(!rel.includes(row("post").whenText), rel);
  const c = page(row("canc")).split('<p class="fact-name">Time</p>')[1].split("</div>")[0];
  assert.ok(c.includes(S12.cancelled), c);
});

test("About counts the rolling runs only, the same ones the header's glance counts", () => {
  const c = aboutCounts(rows);
  const rolling = rows.filter((r) => r.rolling);
  assert.ok(rows.some((r) => r.state === "cancelled") && rows.some((r) => r.state === "postponed"));
  assert.equal(c.total, rolling.length);
  assert.equal(c.confirmed, rolling.filter((r) => r.status === "confirmed").length);
  assert.equal(c.expected, rolling.filter((r) => r.status === "expected").length);
  assert.ok(c.total < rows.length);
  assert.match(seasonGlance(rows, "2027").summaryText, new RegExp(`^${c.total} parades`));
});

// ---------------------------------------------------------------- the season before, the sign, two runs

test("last season: a not-held, postponed or cancelled season before is passed over for the newest one that rolled", () => {
  const rolled = run({ date: "2026-02-14", time: "12:00" });
  const prior = (id, runs2027, older = { 2026: { runs: [rolled] } }) => s(id, "Biloxi", -3, null, { seasons: { ...older, 2027: { runs: runs2027 } } });
  const ev = [
    prior("nh27", [run({ date: null, time: null, state: "not-held" })]),
    prior("post27", [run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-06" })]),
    prior("canc27", [run({ date: "2027-02-06", time: "11:00", state: "cancelled" })]),
    prior("mix27", [run({ date: "2027-02-01", time: "11:00", state: "cancelled" }), run({ date: "2027-02-13", time: "14:00", slotException: "again" })]),
    prior("only27", [run({ date: null, time: null, state: "not-held" })], {}),
  ];
  const d = { ...data, events: ev };
  const r28 = paradeRows(d, "2028", "2028-01-02");
  const ls = (id) => r28.find((r) => r.id === id).lastSeason;
  for (const id of ["nh27", "post27", "canc27"]) {
    assert.deepEqual([ls(id).year, ls(id).dateText, ls(id).timeText], [2026, "Sat, Feb 14, 2026", "12:00 pm"], id);
  }
  assert.deepEqual([ls("mix27").year, ls("mix27").dateText], [2027, "Sat, Feb 13, 2027"]);
  assert.equal(ls("only27"), null);
  for (const r of r28) {
    const h = paradeView({ row: r, routeInfo: routeInfo(r, null, "2028"), config, parking: null, rules: null });
    assert.doesNotMatch(h, /undefined|NaN/, r.id);
  }
});

test("window sign: offered only for a rolling run, never for a cancelled or postponed one", () => {
  const line = { kind: "line", heading: "Route", lines: [], legs: [], lengthText: null, boxedIn: null };
  const tools = (r) => paradeView({ row: r, routeInfo: line, config, parking: null, rules: null });
  assert.ok(tools(row("moved")).includes('data-action="make-sign"'));
  for (const id of ["canc", "post"]) assert.ok(!tools(row(id)).includes('data-action="make-sign"'), id);
  assert.equal(signRow(rows, "canc"), null);
  assert.equal(signRow(rows, "post"), null);
  assert.equal(signRow(rows, "sched").id, "sched");
});

test("two runs in a season: the parade page and the sign take the next rolling run", () => {
  assert.equal(pageRow(rows, "two").date, "2027-02-06");
  const later = paradeRows(data, "2027", "2027-02-10");
  assert.equal(pageRow(later, "two").date, "2027-02-13");
  assert.equal(signRow(later, "two").date, "2027-02-13");
  // All past: the latest run, the one that rolled most recently.
  const after = paradeRows(data, "2027", "2027-03-01");
  assert.equal(pageRow(after, "two").date, "2027-02-13");
  // Not rolling at all: its one row still opens the page.
  assert.equal(pageRow(rows, "canc").id, "canc");
  assert.equal(pageRow(rows, "nobody"), null);
});
