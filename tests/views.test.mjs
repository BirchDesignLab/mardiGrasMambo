import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { screenFor } from "../lib/regions.mjs";
import { paradeRows, cityList, tagList, routeInfo, dayInfo } from "../lib/view-model.mjs";
import {
  esc, listView, paradeView, dayView, todayView, aboutView, notFoundView, pageTitle, installHintView, updateBarView, linkRegionLine, saveLine, regionFailedView, previewNote, previewNoteSafe, regionsView, townExamples,
} from "../lib/views.mjs";
import { readyStripView, savedView } from "../lib/ready-views.mjs";
import { fixView, unsentBarView } from "../lib/report-form.mjs";
import { CALLS, privacyLine } from "../lib/wire.mjs";
import { makeOn, readFlagList, resolveFlags } from "../lib/flags.mjs";
import { run, series } from "./fixtures/build.mjs";

const EM = String.fromCharCode(0x2014);

test("the source keeps its checked date and adds the age only after a week on the live page", () => {
  function page(today, plain = false) {
    const [row] = paradeRows(data, 2027, today).filter((r) => r.id === "a");
    if (plain) row.whenText = "";
    return paradeView({ row, routeInfo: routeInfo(row, null, 2027), config });
  }
  assert.doesNotMatch(page("2026-11-09"), /Checked 7 days ago/);
  assert.match(page("2026-11-10"), /example.org\/1[^]*Checked 8 days ago \(Mon, Nov 2, 2026\)/);
  assert.doesNotMatch(page("2026-11-10", true), /Checked 8 days ago/);
});
const config = JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8"));
const flagNames = readFlagList(JSON.parse(readFileSync(new URL("../data/flags.json", import.meta.url), "utf8")));

// One written run per season.
const written = (seasons) => Object.fromEntries(Object.entries(seasons).map(([s, r]) => [s, { runs: [run(r)] }]));
function parade(id, over = {}) {
  return series({
    id, name: `P ${id}`, region: "r", place: "Biloxi", counties: ["Harrison"], organiser: "krewe-x",
    tags: ["day"], slot: { type: "offset", days: -10 }, usualTime: "13:00", follows: null,
    route: { status: "text", group: "g1", note: "A note." }, seasons: {}, ...over,
  });
}
const data = {
  organisers: { "krewe-x": { name: "Krewe X" } },
  sources: {
    s1: { name: 'Src <b>"One"</b>', url: "https://example.org/1" },
    s2: { name: "Source Two", url: "https://example.org/2" },
  },
  events: [
    parade("a", {
      name: 'Bad <i>"name"</i>',
      seasons: written({
        "2026": { date: "2026-01-31", time: "12:00", evidence: "confirmed", sources: ["s2", "s1"], checked: "2026-11-01" },
        "2027": { date: "2027-01-30", time: "12:00", evidence: "confirmed", sources: ["s1", "s2"], checked: "2026-11-02", note: "Rain date applies." },
      }),
    }),
    parade("b", {
      follows: "a", place: "Gulfport", tags: ["night", "kids"],
      seasons: written({
        "2026": { date: "2026-02-01", time: "18:00", evidence: "confirmed", sources: ["s2"], checked: "2026-11-01" },
        "2027": { date: "2027-01-31", time: null, evidence: "reported", sources: ["s2"], checked: "2026-11-03" },
      }),
    }),
    parade("c", {
      place: "Ocean Springs", tags: ["day", "pets"],
      seasons: written({ "2026": { date: "2026-02-07", time: "11:00", evidence: "confirmed", sources: ["s2"], checked: "2026-11-01" } }),
    }),
  ],
};
const rows = paradeRows(data, "2027", "2026-11-23");
const byId = (id) => rows.find((r) => r.id === id);
const filters = { city: null, tags: [], showPast: false };
const list = (over = {}) => listView({ rows, cities: cityList(rows), tags: tagList(rows), filters, year: 2027, config, ...over });

const feature = {
  properties: {
    year: 2027, review: "unreviewed", directionKnown: true, lengthMiles: 1.234,
    legs: [{ along: "Main St", to: "Oak St", lengthMiles: 0.5 }, { along: "Oak St", to: "End <x>", lengthMiles: 0.7 }],
  },
};

test("esc escapes the five characters", () => {
  assert.equal(esc(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
});

test("a collapsed filter keeps search feedback and recovery outside the disclosure", () => {
  const html = list({ region: { id: "r", name: "Coast", state: "MS" } });
  const filter = html.match(/<details class="filter-box">[\s\S]*?<\/details>/)[0];
  assert.match(filter, /data-find/);
  assert.doesNotMatch(filter, /class="matching"|clear-name/);
  assert.match(html, /class="matching" role="status"><\/p><button data-action="clear-name" hidden/);
});

test("ticket actions name the parade and retain the route year", () => {
  const h = list({ routes: { g1: { properties: { year: 2026 } } } });
  assert.match(h, /aria-label="2026 route for Bad &lt;i&gt;&quot;name&quot;&lt;\/i&gt;">2026 route<\/a>/);
  assert.match(h, /aria-label="Parking for P b">Parking<\/a>/);
  assert.match(list({ routes: {} }), /aria-label="Schedule only for P c"/);
});

test("listView: filter form, rows, statuses", () => {
  const h = list();
  assert.match(h, /<select name="city">\s*<option value="">All cities<\/option>/);
  assert.match(h, /<input type="checkbox" name="tag" value="night"[^>]*> Night/);
  assert.match(h, /name="past"[^>]*> Show past parades/);
  // the labels' meaning moved to the About page (developer, 11-29-26); the list links to it
  assert.match(h, /<a href="#\/about">About, and what Confirmed and Expected mean<\/a>/);
  assert.match(h, /<details class="filter-box">\s*<summary>Filter<\/summary>/);
  assert.match(h, /<ol class="parades">/);
  assert.equal((h.match(/<li/g) ?? []).length, rows.length);
  assert.match(h, /href="#\/p\/b"/);
  assert.match(h, /Rolls behind Bad &lt;i&gt;&quot;name&quot;&lt;\/i&gt;/);
  assert.match(h, /status status-confirmed/);
  assert.doesNotMatch(h, /status-reported|Reported/);
  assert.match(h, /status status-expected/);
  // only a published time is set in the heavy type; a usual time is plain, with its words
  assert.match(h, /<span class="t-plain">[^<]+<\/span> <small>usual time<\/small>/);
  assert.match(h, /<small>Time not published<\/small><span class="t-plain">historically 1:00 pm<\/span>/);
  assert.match(h, /Gulfport/);
});

test("listView: the next parade, counted down beside its date and label, and the season at a glance", () => {
  const h = list();
  assert.match(h, /<h1>Every parade, 2027<\/h1>/);
  assert.match(h, /3 parades in 3 towns, Sat, Jan 30 to Sun, Jan 31\./);
  const next = h.match(/<a class="next"[\s\S]*?<\/a>/)[0];
  assert.match(next, /href="#\/p\/a"/);
  assert.match(h, /<p class="count" aria-hidden="true"><strong>68<\/strong><span>days to the next parade<\/span><\/p>/);
  assert.match(next, /<span class="sr">Next parade, In 68 days: <\/span><b>Sat, Jan 30<\/b>/);
  assert.match(next, /<strong>12:00 pm<\/strong>/);
  assert.match(next, /status status-confirmed">Confirmed</);
  // the season as a calendar: a day with parades links to its day page, or to its one parade
  assert.match(h, /<section class="season-cal" aria-labelledby="season-h">/);
  assert.match(h, /<div class="time-key" role="note">/);
});

test("listView: filters on are counted, and the panel stays open while choosing", () => {
  const h = list({ filters: { city: "Gulfport", tags: ["night"], showPast: true }, filtersOpen: true });
  assert.match(h, /<details class="filter-box" open>\s*<summary>Filter <span class="on">3 on<\/span><\/summary>/);
  assert.match(list({ rows: [] }), /data-action="clear-filters"/);
});

test("listView: filters reflected, empty state", () => {
  const h = list({ filters: { city: "Gulfport", tags: ["night"], showPast: true } });
  assert.match(h, /<option value="Gulfport" selected>/);
  assert.match(h, /value="night" checked/);
  assert.match(h, /name="past"[^>]*checked/);
  const none = list({ rows: [] });
  assert.match(none, /No parades match these filters\./);
  assert.doesNotMatch(none, /<li/);
});

test("paradeView: confirmed row", () => {
  const row = byId("a");
  const h = paradeView({ row, routeInfo: routeInfo(row, feature, 2027), config, spot: null });
  assert.match(h, /Krewe X/);
  assert.match(h, /Biloxi/);
  assert.match(h, /Day/);
  assert.match(h, /Sat, Jan 30, 2027/);
  assert.match(h, /12:00 pm/);
  assert.doesNotMatch(h, /usual time/);
  assert.match(h, /Confirmed/);
  assert.match(h, /Read on the organizer&#39;s or the city&#39;s page\./);
  assert.match(h, /Rain date applies\./);
  assert.match(h, /Sources:/);
  assert.match(h, /<a href="https:\/\/example\.org\/1" rel="noopener">/);
  assert.match(h, /Checked 21 days ago \(Mon, Nov 2, 2026\)\./);
  assert.match(h, /Parades get moved and rained out\. Check the source on the day\./);
  assert.match(h, /Followed by <a href="#\/p\/b">/);
  assert.match(h, /<h2>Route<\/h2>/);
  // this fixture's route.status is "text": the page must not claim a published map
  assert.match(h, /<p>Traced from the route as written in 2027, not from a published map\.<\/p>/);
  assert.doesNotMatch(h, /Traced from the 2027 published map/);
  const mapped = paradeView({ row: { ...row, routeStatus: "map-seen" }, routeInfo: routeInfo({ ...row, routeStatus: "map-seen" }, feature, 2027), config, spot: null });
  assert.match(mapped, /<p>Traced from the 2027 published map\.<\/p>/);
  assert.match(h, /<ol class="legs">\s*<li>Along Main St to Oak St <span class="leg-span">\(from the start to [\d.]+ miles\)<\/span><\/li>/);
  assert.match(h, /data-action="how-far"/);
  assert.match(h, /data-along-note role="status"/);
  assert.match(h, /End &lt;x&gt;/);
  assert.match(h, /1\.23 miles/);
  assert.match(h, /Map data: &copy; <a href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>OpenStreetMap<\/a> contributors/);
  assert.match(h, /data-action="calendar"/);
  assert.match(h, /<button[^>]*data-action="share"[^>]*>Share this parade<\/button>/);
  assert.match(h, /<button[^>]*data-action="share-spot"[^>]*>Share my spot<small>/);
  assert.match(h, /<a class="back-link" data-action="back" href="#\/">← Back to all parades<\/a>/);
  assert.doesNotMatch(h, /Someone shared a spot/);
  // A shared spot on a mapped route takes the shortcut's place: the star first, the person's own tools further down.
  assert.match(h, /data-action="jump" data-to="spot">Your spot</);
  const starred = paradeView({ row, routeInfo: routeInfo(row, feature, 2027, { hasMap: true }), mapLegend: true, config, spot: { lat: 30.4, lon: -88.8 } });
  assert.match(starred, /<button data-action="show-spot">Shared spot<\/button>/);
  assert.doesNotMatch(starred, /data-to="spot"/);
  assert.match(starred, /data-action="share-spot"/);
});

test("share my spot explains link access even when the ticket has no map", () => {
  const row = byId("a");
  for (const event of [false, true]) {
    for (const line of [null, feature]) {
      const ticket = { ...row, event };
      const h = paradeView({ row: ticket, routeInfo: routeInfo(ticket, line, 2027, { hasMap: !!line }), mapLegend: !!line, config, spot: null });
      assert.match(h, /Share my spot<small>Anyone with the link can see this spot\.<\/small>/);
      assert.doesNotMatch(h, /at your point on the route/);
    }
  }
});

test("paradeView: escaping of names and source names", () => {
  const row = byId("a");
  const h = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null });
  assert.match(h, /Bad &lt;i&gt;&quot;name&quot;&lt;\/i&gt;/);
  assert.match(h, /Src &lt;b&gt;&quot;One&quot;&lt;\/b&gt;/);
  assert.doesNotMatch(h, /<b>/);
  assert.doesNotMatch(h, /<i>/);
  assert.doesNotMatch(h, /Map data/);
});

test("paradeView: a reported date shows as Expected, its source named, and rolls behind", () => {
  const row = byId("b");
  const h = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null });
  assert.match(h, /status status-expected">Expected</);
  assert.match(h, /A news or tourism source gives this date\. Not yet confirmed/);
  assert.doesNotMatch(h, /Reported|No source has published/);
  assert.match(h, /Time not published/);
  assert.match(h, /Rolls behind <a href="#\/p\/a">/);
  assert.doesNotMatch(h, /Followed by/);
});

test("paradeView: expected row shows last season", () => {
  const row = byId("c");
  assert.equal(row.status, "expected");
  const h = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null });
  // a usual time is not published: plain type, never the large published style
  assert.match(h, /<span class="t-plain">[^<]+<\/span><span class="usual">usual time<\/span>/);
  assert.doesNotMatch(h, /<strong class="time">/);
  assert.match(h, /No source has published this date yet\./);
  assert.match(h, /Last season \(2026\): Sat, Feb 7, 2026, 11:00 am, Confirmed\./);
  assert.match(h, /href="https:\/\/example\.org\/2"/);
  assert.match(h, /Checked Sun, Nov 1, 2026/);
  assert.match(h, /Expected/);
});

test("paradeView: spot, and the corrections link only when a backend is set and the reports flag is on", () => {
  const row = byId("a");
  const ri = routeInfo(row, null, 2027);
  const h = paradeView({ row, routeInfo: ri, config: { ...config, live: null }, spot: { lat: 30.41123, lon: -88.82789 } });
  assert.match(h, /Someone shared a spot with you: 30\.4112, -88\.8279\./);
  assert.doesNotMatch(h, /Something wrong\?/);
  const h2 = paradeView({ row, routeInfo: ri, config, spot: null, reports: true });
  assert.match(h2, /<a href="#\/p\/a\/fix"[^>]*>Something wrong\?<\/a>/);
  const off = paradeView({ row, routeInfo: ri, config, spot: null });
  assert.doesNotMatch(off, /Something wrong\?|krewe-card|add-place/, "the form waits behind its flag");
});

test("aboutView and notFoundView", () => {
  const privacy = privacyLine();
  const h = aboutView({ config, build: { built: "2026-11-23" }, counts: { total: 26, confirmed: 7, expected: 19 }, year: 2027, privacy });
  assert.match(h, /Mardi Gras Mambo/);
  // moved here from the list (developer, 11-29-26)
  assert.match(h, /2027 season\. Dates marked Expected are not yet confirmed on the organizer&#39;s or the city&#39;s page\./);
  assert.match(h, /status status-confirmed">Confirmed<\/span> <span>Read on the organizer/);
  assert.match(h, /This page is not run by any krewe, city or carnival association\./);
  assert.match(h, /Type: <a href="https:\/\/fonts\.google\.com\/specimen\/Hepta\+Slab"[^>]*>Hepta Slab<\/a> by the Hepta Slab Project Authors and <a [^>]*>Archivo<\/a> by the Archivo Project Authors, under the <a [^>]*>SIL Open Font License<\/a>/);
  assert.match(h, /Read on the organizer&#39;s or the city&#39;s page\./);
  assert.match(h, /Either another source gives the date, or it is worked out from the parade&#39;s usual slot\./);
  assert.doesNotMatch(h, /Reported/);
  assert.ok(h.includes(`<p>${esc(privacy)}</p>`), "the privacy line is the generated one, whole");
  assert.doesNotMatch(aboutView({ config, build: { built: "x" }, counts: { total: 1, confirmed: 1, expected: 0 } }), /Your position never leaves/, "no line of its own to fall back on");
  assert.match(h, /Data built Mon, Nov 23, 2026/);
  assert.match(h, /26 parades: 7 confirmed, 19 expected/);
  assert.match(h, /&copy; <a href="https:\/\/www\.openstreetmap\.org\/copyright"/);
  assert.match(h, /Works with no signal once it has loaded once\./);
  // a build stamp in UTC reads as the date where the parades are, not tomorrow
  const late = aboutView({ config, build: { built: "2026-11-30T02:00:00.000Z" }, counts: { total: 1, confirmed: 1, expected: 0 } });
  assert.match(late, /Data built Sun, Nov 29, 2026/);
  // the count names the picked region, and the page says which places it covers
  assert.doesNotMatch(h, /Places on this page/);
  const regions = [{ name: "Mississippi Gulf Coast" }, { name: "New Orleans area" }, { name: "Mobile and Baldwin County" }];
  const three = aboutView({ config, build: { built: "2026-11-23" }, counts: { total: 45, confirmed: 44, expected: 1 }, region: regions[2], regions });
  assert.match(three, /45 parades in Mobile and Baldwin County: 44 confirmed, 1 expected/);
  assert.match(three, /Places on this page:<\/p>\n<ul><li>Mississippi Gulf Coast<\/li><li>New Orleans area<\/li><li>Mobile and Baldwin County<\/li><\/ul>\n<p><a href="#\/regions">Switch place<\/a>/);
  const nf = notFoundView();
  assert.match(nf, /That parade is not on the list\./);
  assert.match(nf, /href="#\/"/);
});

test("pageTitle", () => {
  assert.equal(pageTitle({ view: "parade", id: "a" }, byId("a"), config), `${byId("a").name} | Mardi Gras Mambo`);
  assert.equal(pageTitle({ view: "list" }, null, config), "Mardi Gras Mambo");
  assert.equal(pageTitle({ view: "parade", id: "zz" }, null, config), "Mardi Gras Mambo");
});

// A claim that the page follows anyone live; "live" alone is allowed only in the privacy line's own "show live reports".
const LIVE_CLAIM = /\blive[ -]?(track|position|location|map)|\btrack\w*\b[^.]{0,30}\blive\b|\breal[ -]?time\b/i;
const withoutReadClause = (o) => o.replace(/\bshow live reports\b/gi, "");

test("the live-claim pattern catches claims of tracking", () => {
  for (const bad of ["Live tracking of every float", "The page tracks you live.", "your live position", "Floats tracked live", "real-time location"]) assert.match(bad, LIVE_CLAIM, bad);
  assert.doesNotMatch(privacyLine({ flags: resolveFlags(flagNames, "all"), botCheck: true }), LIVE_CLAIM);
});

test("no em dash and no claim of live tracking in any output", () => {
  const row = byId("c");
  const about = (mode) => aboutView({ config, build: { built: "x" }, counts: { total: 1, confirmed: 1, expected: 0 }, privacy: privacyLine({ flags: resolveFlags(flagNames, mode) }) });
  const outs = [
    list(), list({ rows: [] }),
    paradeView({ row, routeInfo: routeInfo(row, feature, 2027), config, spot: { lat: 1, lon: 2 } }),
    paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), null, 2027), config, spot: null }),
    about("all"), about("none"),
    notFoundView(),
  ];
  assert.match(about("all"), /Your position never leaves your phone/, "the About page carries the real line");
  for (const o of outs) {
    assert.ok(!o.includes(EM));
    assert.doesNotMatch(o, LIVE_CLAIM);
    assert.doesNotMatch(withoutReadClause(o), /\blive\b/i);
  }
});

test("installHintView and updateBarView", () => {
  const h = installHintView("ios");
  assert.match(h, /On an iPhone, add this page to your Home Screen \(Share, then Add to Home Screen\)\. Otherwise the phone may clear the saved copy after a week without use\./);
  assert.match(h, /<button[^>]*data-action="dismiss-hint"[^>]*>Dismiss<\/button>/);
  assert.equal(installHintView(null), "");
  assert.equal(installHintView("other"), "");
  const u = updateBarView({ built: "2026-01-30T15:00:00.000Z" });
  assert.match(u, /A newer parade list \(from Fri, Jan 30\) is ready\./);
  assert.match(u, /<button[^>]*data-action="reload"[^>]*>Switch now<\/button>/);
  assert.match(updateBarView({ built: "2026-01-31T03:00:00.000Z", timeZone: "America/Chicago" }), /\(from Fri, Jan 30\)/);
  assert.match(updateBarView({}), /A newer parade list is ready\./, "the date is left out when the waiting copy has not said it");
  for (const o of [h, u]) {
    assert.ok(!o.includes(EM));
    assert.doesNotMatch(o, /\blive\b/i);
  }
});

const COAST = { id: "ms-coast", slug: "coast", name: "Mississippi Gulf Coast", shortName: "the Coast" };
const NOLA = { id: "la-nola", slug: "nola", name: "New Orleans area", shortName: "New Orleans" };

const SAVE = saveLine({ state: "offer", place: "New Orleans", size: "25 KB" });

test("saveLine: one button to save or try again, none while it runs or once saved, and no early claim", () => {
  const line = (state, more = {}) => saveLine({ state, place: "the Coast", size: "1 MB", map: true, ...more });
  const words = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.match(words(line("offer")), /^Save for no signal About 1 MB Coast guide and this parade.+s street map\.$/);
  assert.equal(words(line("offer", { map: false })), "Save for no signal About 1 MB Coast times and routes.");
  for (const state of ["offer", "guide-saved", "guide-only", "failed", "full", "unknown"]) assert.equal(line(state).split('<button type="button" data-action="save-link">').length, 2, state);
  for (const state of ["guide", "streets", "saved", "cannot"]) assert.doesNotMatch(line(state), /<button/, state);
  for (const state of ["guide-only", "failed", "full", "unknown"]) assert.match(line(state), /<b>Try again<\/b>/, state);
  for (const state of ["offer", "guide", "failed", "full", "unknown", "cannot"]) assert.doesNotMatch(line(state), /guide saved|map saved/, state);
  for (const state of ["streets", "guide-saved", "guide-only"]) { assert.match(line(state), /Coast guide saved/, state); assert.doesNotMatch(line(state), /map saved/, state); }
  assert.match(line("saved"), /Guide and street map saved/);
  assert.match(line("saved", { map: false }), /Coast guide saved/);
  assert.match(line("guide-only", { full: true }), /No room/);
  assert.match(line("guide-saved"), /<b>Save map<\/b>/, "nothing was tried, so nothing says try again");
  assert.match(line("offer"), /role="status"/);
});

test("linkRegionLine: a place reached by a link, with the save and a way home", () => {
  const h = linkRegionLine({ save: SAVE, region: NOLA, home: COAST });
  assert.ok(h.startsWith(SAVE));
  assert.match(h, /<a href="#\/r\/coast">Back to the Coast<\/a>/);
  const none = linkRegionLine({ save: SAVE, region: NOLA, home: null });
  assert.doesNotMatch(none, /Back to/, "no home to go back to");
  assert.doesNotMatch(linkRegionLine({ region: NOLA, home: NOLA }), /Back to/);
  assert.ok(!h.includes(EM));
});

test("listView: the stale line is one note above the rows, and absent without it", () => {
  const line = "Dates in this region were last checked Nov 23, 19 days ago. Check the source on the day.";
  const l = list({ stale: line });
  assert.equal(l.split(line).length - 1, 1);
  assert.ok(l.includes(`<p class="note">${line}</p>`));
  assert.ok(l.indexOf(line) < l.indexOf("day-group"));
  assert.doesNotMatch(list(), /last checked/);
  assert.doesNotMatch(list({ stale: null }), /last checked/);
});

test("listView: the link-reached line sits under the band", () => {
  const line = linkRegionLine({ save: SAVE, region: NOLA, home: COAST });
  const l = listView({ rows: [], cities: [], tags: [], filters: { city: null, tags: [], showPast: false }, year: 2027, config: {}, regionLine: line });
  assert.ok(l.indexOf("Save for no signal") > l.indexOf("</h1>"));
  assert.ok(l.indexOf("Save for no signal") < l.indexOf("list-tools"));
  assert.doesNotMatch(listView({ rows: [], cities: [], tags: [], filters: { city: null, tags: [], showPast: false }, year: 2027, config: {} }), /Save for no signal/);
});

test("regionFailedView: a place this phone has not saved, with no signal", () => {
  const html = regionFailedView();
  assert.match(html, /This place is not saved on this phone\. Check your connection\./);
  assert.match(html, /<button [^>]*data-action="retry">Try again<\/button>/);
});

test("paradeView: an expected row's note is not shown beside the same meaning; last season's sources are named so", () => {
  const row = {
    id: "a", name: "A", city: "C", organiser: null, tags: [], status: "expected", statusLabel: "Expected",
    statusMeaning: "Worked out.", dateText: "Sat, Jan 2, 2027", timeText: "2:00 pm", timeIsUsual: true,
    note: "NOTE-TEXT", sourceLinks: [], checkedText: null, rollsBehind: null, followedBy: [],
    lastSeason: { year: 2026, dateText: "Sat, Jan 3, 2026", timeText: "2:00 pm", statusLabel: "Reported",
      sourceLinks: [{ name: "List", url: "https://example.test/list" }], checkedText: "Mon, Nov 23, 2026" },
  };
  const h = paradeView({ row, routeInfo: { kind: "none", heading: "Route", lines: [], legs: [], lengthText: null }, config: { name: "N", corrections: null }, spot: null });
  assert.ok(!h.includes("NOTE-TEXT"));
  assert.match(h, /Last season&#39;s sources: |Last season's sources: /);
});

// Parking and getting there.
const ONLY_PUBLISHED = "Only what a city, the transit authority or an organizer has published. This page does not know where there are free spaces.";
const RINGS_LINE = "Choose Walking on the map to see about 5, 10 and 15 minutes on foot from the route, in a straight line. An estimate.";
const item = (over = {}) => ({
  text: "The route closes.", timeText: null, lastSeasonYear: null, reported: false,
  sourceLinks: [{ name: "City page", url: "https://example.org/c" }], checkedText: "Mon, Nov 23, 2026", ...over,
});
const parkingView = (parking, hasRings = false) =>
  paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), null, 2027), config: { name: "N", corrections: null }, spot: null, parking, hasRings });
const group = (items, kind = "closure", heading = "Street closures") => ({ groups: [{ kind, heading, items }], empty: false });

test("parking section: heading, first and last lines, after the route block", () => {
  const h = parkingView(group([item()]));
  assert.ok(h.includes("<h2>Parking and getting there</h2>"));
  assert.ok(h.includes(ONLY_PUBLISHED));
  assert.ok(h.includes("Closures and rules change. Check the source on the day."));
  assert.ok(h.indexOf("Parking and getting there") > h.indexOf('<section class="route">'));
  assert.ok(h.indexOf("Closures and rules change.") > h.indexOf(ONLY_PUBLISHED));
  assert.ok(!/be parked by/i.test(h));
});

test("parking section: a closure with a time, and without", () => {
  const withTime = parkingView(group([item({ timeText: "3:00 pm" })]));
  assert.ok(withTime.includes("Streets close at 3:00 pm."));
  assert.ok(withTime.includes("The route closes."));
  assert.ok(withTime.includes("<h3>Street closures</h3>"));
  const without = parkingView(group([item()]));
  assert.ok(!without.includes("Streets close at"));
  assert.ok(without.includes("The route closes."));
});

test("parking section: a time is shown only for a closure", () => {
  const h = parkingView(group([item({ timeText: "3:00 pm" })], "bus", "Bus"));
  assert.ok(!h.includes("Streets close at"));
});

test("parking section: sources and checked date go through the same block", () => {
  const h = parkingView(group([item()]));
  assert.ok(h.includes('<p>Sources: <a href="https://example.org/c" rel="noopener">City page</a></p>'));
  assert.ok(h.includes("<p>Checked Mon, Nov 23, 2026.</p>"));
});

test("parking section: last season's item and a reported item", () => {
  const last = parkingView(group([item({ lastSeasonYear: 2026 })]));
  assert.ok(last.includes("From the 2026 season:"));
  assert.ok(last.includes("Not yet published for 2027."));
  const rep = parkingView(group([item({ reported: true })]));
  assert.ok(rep.includes("Reported:"));
  const plain = parkingView(group([item()]));
  assert.ok(!plain.includes("Reported:") && !plain.includes("From the "));
});

test("parking section: the empty case", () => {
  const h = parkingView({ groups: [], empty: true });
  assert.ok(h.includes("No city, transit or organizer page has published closure, bus or towing details for this parade yet."));
  assert.ok(h.includes(ONLY_PUBLISHED));
  assert.ok(!parkingView(group([item()])).includes("No city, transit or organizer page"));
});

test("parking section: the rings line only with hasRings", () => {
  assert.ok(parkingView(group([item()]), true).includes(RINGS_LINE));
  assert.ok(!parkingView(group([item()]), false).includes("estimate"));
});

test("parking section: nothing is shown when no parking info is given", () => {
  const h = paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), null, 2027), config: { name: "N", corrections: null }, spot: null });
  assert.ok(!h.includes("Parking and getting there"));
});

test("parking section: values are escaped, no em dash, no claim of live", () => {
  const bad = item({
    text: 'Bad <i>"text"</i>', timeText: '3 <b>"pm"</b>', checkedText: 'D <u>"x"</u>',
    sourceLinks: [{ name: 'S <b>"n"</b>', url: 'https://example.org/?a="b"&c=<d>' }],
  });
  const h = parkingView({ groups: [{ kind: "closure", heading: 'H <i>"x"</i>', items: [bad] }], empty: false }, true);
  for (const raw of ["<i>", "<b>", "<u>", '"text"', "<d>"]) {
    assert.ok(!h.includes(raw), `unescaped ${raw}`);
  }
  assert.ok(h.includes("Bad &lt;i&gt;&quot;text&quot;&lt;/i&gt;"));
  assert.ok(!h.includes(EM));
  assert.ok(!/\blive\b/i.test(h));
});

test("the parade links to map layers without claiming rings on the sightings map", () => {
  const feature = { type: "Feature", properties: { group: "g", year: 2026, review: "unreviewed", directionKnown: true, lengthMiles: 1, legs: [] }, geometry: { type: "LineString", coordinates: [[0, 0], [0, 1]] } };
  const html = paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), feature, 2027), config: { name: "N", corrections: null }, spot: null, mapLegend: "Legend." });
  assert.match(html, /href="#\/p\/a\/map">Map layers/);
  assert.doesNotMatch(html, /Dashed rings/);
});

// Something wrong?
const fixCfg = { ...config, turnstileSiteKey: null };
const fix = (over = {}) => fixView({ row: byId("a"), config: fixCfg, draft: {}, errors: {}, status: null, ...over });

test("fixView: words, fields and the trap", () => {
  const h = fix();
  assert.match(h, /<h1>Something wrong\?<\/h1>/);
  assert.match(h, /Bad &lt;i&gt;&quot;name&quot;&lt;\/i&gt;/);
  assert.match(h, /<a href="#\/p\/a">/);
  assert.match(h, /Tell us what is wrong with this parade&#39;s entry\. Someone reads every report before anything is changed\./);
  assert.match(h, /Do not put anyone's name, phone number or email here. We ask for no contact details, so we cannot reply\./);
  assert.match(h, /<form[^>]*data-form="fix"/);
  assert.match(h, /<select[^>]*name="kind"/);
  for (const k of ["The date or time", "The route", "Closures, bus or parking", "It is canceled or moved", "Something else"]) assert.ok(h.includes(k), k);
  assert.match(h, /<textarea[^>]*name="text"[^>]*maxlength="600"[^>]*required/);
  assert.match(h, /What is wrong\?/);
  assert.match(h, /<input[^>]*name="source"[^>]*type="url"[^>]*maxlength="300"/);
  assert.match(h, /A link that shows the right answer \(optional\)/);
  assert.match(h, /<div class="trap" aria-hidden="true">[\s\S]*<input[^>]*name="website"[^>]*tabindex="-1"[^>]*autocomplete="off"/);
  assert.doesNotMatch(h, /display:\s*none/);
  assert.match(h, />Send report<\/button>/);
  assert.match(h, /What is sent: the parade, the kind of mistake, your words and your link\. Nothing about you or your phone is added\. This page does not keep your network address\./);
});

test("fixView: the bot check slot only with a site key", () => {
  assert.doesNotMatch(fix(), /data-turnstile|needs a signal/);
  const h = fix({ config: { ...fixCfg, turnstileSiteKey: "k" } });
  assert.match(h, /<div data-turnstile><\/div>/);
  assert.match(h, /This check comes from Cloudflare and needs a signal\./);
  assert.match(h, /What is sent: the parade, the kind of mistake, your words, your link and a one-time token from the bot check\./);
});

const sentLine = (over) => /What is sent: ([^.]*)\./.exec(fix(over))[1];
const keyed = { config: { ...fixCfg, turnstileSiteKey: "k" } };

test("fixView: what is sent is the wire's own words for the correction call", () => {
  const words = Object.values(CALLS.report.body).filter((f) => f.words && !f.when).map((f) => f.words);
  for (const w of words) assert.ok(sentLine().includes(w), w);
});

test("fixView: the correction form's line is the privacy line's correction clause, with and without a bot check", () => {
  for (const botCheck of [false, true]) {
    const clause = /A correction sends ([^.]*)\./.exec(privacyLine({ botCheck }))[1];
    assert.equal(sentLine(botCheck ? keyed : {}), esc(clause), `bot check ${botCheck}`);
  }
});

test("fixView: a krewe card or a business says what its own body carries, not a kind of mistake", () => {
  assert.equal(sentLine({ form: "krewe-card" }), esc("the parade, that it is a krewe's card, your answers and your link"));
  assert.equal(sentLine({ form: "open-place" }), esc("the parade, that it is a business open on parade day, your answers and your link"));
  for (const form of ["krewe-card", "open-place"]) {
    assert.doesNotMatch(sentLine({ form }), /mistake|your words/, form);
    assert.match(sentLine({ form, ...keyed }), /, your link and a one-time token from the bot check$/, form);
  }
});

test("fixView: draft refills and is escaped; errors sit by their field", () => {
  const h = fix({ draft: { kind: "route", text: 'a < b "q"', source: 'https://x.test/?a=1&b="2' }, errors: { text: "Say what is wrong, in up to 600 characters." } });
  assert.match(h, /a &lt; b &quot;q&quot;/);
  assert.ok(!h.includes("a < b"));
  assert.match(h, /value="route" selected/);
  assert.match(h, /value="https:\/\/x\.test\/\?a=1&amp;b=&quot;2"/);
  assert.match(h, /role="alert"[^>]*>Say what is wrong, in up to 600 characters\./);
});

test("fixView: one status line", () => {
  assert.doesNotMatch(fix(), /role="status"/);
  const lines = {
    sent: "Thanks. Your report was sent.",
    saved: "No signal, or the report service is down. Your report is saved on this phone and will be offered again when you open this page.",
    busy: "Too many reports just now. Your report is saved on this phone. Try again in a few minutes.",
    refused: "The report could not be accepted. Check the fields and try again.",
    check: "The check could not be completed. Try again with a signal.",
    unsaved: "The report could not be saved on this phone.",
  };
  for (const [status, line] of Object.entries(lines)) {
    const h = fix({ status });
    assert.match(h, /<p role="status">/);
    assert.ok(h.includes(line), status);
  }
});

test("unsentBarView", () => {
  const one = unsentBarView(1);
  assert.match(one, /You have 1 unsent report saved on this phone\./);
  assert.match(unsentBarView(3), /You have 3 unsent reports saved on this phone\./);
  assert.match(one, /data-action="send-queued"[^>]*>Send now/);
  assert.match(one, /data-action="discard-queued"[^>]*>Discard/);
});

test("no link on the parade page when no backend is set", () => {
  const h = paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), null, 2027), config: { name: "N", corrections: null }, spot: null });
  assert.doesNotMatch(h, /Something wrong\?|\/fix/);
});

test("fixView and unsentBarView: no em dash, no claim of live tracking", () => {
  for (const o of [fix(), fix({ config: { ...fixCfg, turnstileSiteKey: "k" }, status: "busy" }), unsentBarView(2)]) {
    assert.ok(!o.includes(EM));
    assert.doesNotMatch(o, /\blive\b/i);
  }
});

const dayData = {
  sources: { s1: { name: "Src", url: "https://example.org/1" } },
  organisers: {},
  events: [
    parade("x1", { name: 'Evil <b>"x"</b>', place: 'Bay <i>"St"</i>', seasons: written({ "2027": { date: "2027-02-06", time: "11:00", evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" } }) }),
    parade("x2", { name: "Second", place: "Gulfport", seasons: written({ "2027": { date: "2027-02-06", time: "16:00", evidence: "reported", sources: ["s1"], checked: "2026-11-02" } }) }),
    parade("x3", { name: "Third", place: "Biloxi", usualTime: null, slot: { type: "date", month: 2, day: 6 } }),
    parade("x4", { name: "Lonely", place: "Biloxi", seasons: written({ "2027": { date: "2027-02-07", time: "10:00", evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" } }) }),
  ],
};
const dayRows = paradeRows(dayData, "2027", "2026-11-23");

test("dayView: heading, summary, strip as a list, untimed, closing lines", () => {
  const day = dayInfo(dayRows, "2027-02-06");
  const h = dayView({ day, config, pairBlock: "<p>PAIR</p>" });
  assert.match(h, /<h1><span class="sr">Sat, Feb 6, 2027<\/span><span class="big-date" aria-hidden="true"><span class="dow">Saturday<\/span><span class="md">Feb 6<\/span><\/span><\/h1>/);
  assert.match(h, /3 parades in 3 towns/);
  assert.match(h, /<ol class="day-strip">/);
  assert.equal((h.match(/<li/g) ?? []).length, 3); // two timed, one untimed
  assert.match(h, /11:00 am/);
  assert.match(h, /4:00 pm/);
  assert.match(h, /href="#\/p\/x1"/);
  assert.match(h, /Confirmed/);
  assert.match(h, /Expected/);
  // a timeline of points: 11 am first, 4 pm after a gap that grows with the time between (capped)
  assert.ok(h.indexOf("11:00 am") < h.indexOf("4:00 pm"));
  assert.match(h, /<li style="margin-top:64px">\s*<span class="roll"><strong>4:00 pm<\/strong>/);
  assert.match(h, /Time not published:/);
  assert.match(h, /href="#\/p\/x3"/);
  assert.ok(h.indexOf("Time not published:") < h.indexOf("PAIR"));
  assert.ok(h.indexOf("PAIR") < h.indexOf("Times are roll times, when the first float leaves. Parades get moved and rained out. Check each parade&#39;s source on the day."));
  assert.match(h, /<a href="#\/">Back to all parades<\/a>/);
});

test("dayView: no pair block by default, escaping, no em dash", () => {
  const day = dayInfo(dayRows, "2027-02-06");
  const h = dayView({ day, config });
  assert.doesNotMatch(h, /Two parades in one day/);
  assert.ok(!h.includes('<b>"x"</b>'));
  assert.match(h, /Evil &lt;b&gt;&quot;x&quot;&lt;\/b&gt;/);
  assert.match(h, /Bay &lt;i&gt;&quot;St&quot;&lt;\/i&gt;/);
  assert.ok(!h.includes(EM));
  assert.doesNotMatch(h, /undefined/);
});

test("dayView: parades at the same roll time sit together, with no gap and no bar", () => {
  const same = paradeRows({ ...dayData, events: [...dayData.events, parade("x5", { name: "Twin", place: "Gulfport", seasons: written({ "2027": { date: "2027-02-06", time: "11:00", evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" } }) })] }, "2027", "2026-11-23");
  const h = dayView({ day: dayInfo(same, "2027-02-06"), config });
  assert.equal((h.match(/margin-top:/g) ?? []).length, 1);
  assert.doesNotMatch(h, /width:|track/);
});

test("dayView: a day with no parades, a day with no times", () => {
  const none = dayView({ day: dayInfo(dayRows, "2027-03-03"), config });
  assert.match(none, /No parades on this day\./);
  assert.match(none, /Back to all parades/);
  const untimedOnly = dayView({ day: dayInfo(dayRows.filter((r) => r.id === "x3"), "2027-02-06"), config });
  assert.match(untimedOnly, /Time not published:/);
  assert.doesNotMatch(untimedOnly, /day-strip/);
});

test("dayView: a reported parade with no time says when it has rolled before", () => {
  const rows = paradeRows({ ...dayData, events: [parade("x6", { name: "Sixth", seasons: written({ "2027": { date: "2027-02-06", time: null, evidence: "reported", sources: ["s1"], checked: "2026-11-02" } }) })] }, "2027", "2026-11-23");
  const h = dayView({ day: dayInfo(rows, "2027-02-06"), config });
  assert.match(h, /Time not published:/);
  assert.match(h, /<small>Time not published<\/small><span class="t-plain">historically 1:00 pm<\/span>/);
  assert.doesNotMatch(h, /day-strip/);
});

test("listView: date headings and See the day links", () => {
  const h = listView({ rows: dayRows, cities: [], tags: [], filters, year: 2027, config });
  // the h1 carries the year, so day headings leave it off
  assert.match(h, /<h2>Sat, Feb 6<\/h2><span class="away">In 75 days<\/span>/);
  assert.match(h, /<h2>Sun, Feb 7<\/h2>/);
  assert.equal((h.match(/See the day/g) ?? []).length, 1);
  assert.match(h, /href="#\/day\/2027-02-06"/);
  assert.doesNotMatch(h, /href="#\/day\/2027-02-07"/);
  assert.equal((h.match(/<li/g) ?? []).length, 4);
  // filtered down to one parade that day: no link
  const one = listView({ rows: dayRows.filter((r) => r.id !== "x2" && r.id !== "x3"), cities: [], tags: [], filters, year: 2027, config });
  assert.doesNotMatch(one, /See the day/);
  assert.ok(!h.includes(EM));
});

test("paradeView: also this day", () => {
  const row = dayRows.find((r) => r.id === "x1");
  const info = routeInfo(row, null, 2027);
  const h = paradeView({ row, routeInfo: info, config, spot: null, dayOthers: 2 });
  assert.match(h, /Also this day: 2 other parades\. <a href="#\/day\/2027-02-06">See the day<\/a>\./);
  const one = paradeView({ row, routeInfo: info, config, spot: null, dayOthers: 1 });
  assert.match(one, /Also this day: 1 other parade\./);
  for (const n of [0, undefined]) {
    assert.doesNotMatch(paradeView({ row, routeInfo: info, config, spot: null, dayOthers: n }), /Also this day/);
  }
});

test("pageTitle: day view", () => {
  assert.equal(pageTitle({ view: "day", date: "2027-02-06" }, null, config), `Sat, Feb 6, 2027 | ${config.name}`);
});

test("parking section: lots come after the posted notices, with their note, with or without the map", () => {
  const lots = { rows: [{ name: "Harbor Lot", distanceText: "about 0.2 miles from the route", feeText: "Free", boxedText: "Boxed in while it runs" }, { name: "Parking lot", distanceText: "about 160 feet from the route", feeText: null, boxedText: null }], note: "NOTE TEXT." };
  for (const hasRings of [false, true]) {
    const h = paradeView({ row: byId("a"), routeInfo: { ...routeInfo(byId("a"), null, 2027), lots }, config: { name: "N", corrections: null }, spot: null, parking: group([item()]), hasRings });
    assert.ok(h.includes("<h3>Parking lots near the route</h3>"));
    assert.ok(h.includes("Harbor Lot, about 0.2 miles from the route. Free. Boxed in while it runs."));
    assert.ok(h.includes("NOTE TEXT."));
    assert.ok(h.indexOf("Parking lots near the route") > h.indexOf("The route closes."));
  }
  assert.ok(!parkingView(group([item()])).includes("Parking lots near the route"));
});

test("paradeView: the krewe's card and places open during the parade, each with source; the two forms in the foot", () => {
  const row = byId("a");
  const krewe = { lines: [["Theme", "Under <the> sea"], ["Floats", "24"]], lastSeasonYear: null, sourceLinks: [{ name: "Krewe page", url: "https://example.org/k" }], checkedText: "Tue, Dec 1, 2026" };
  const places = { year: 2027, items: [{ name: "Corner Cafe", where: "Howard Avenue at Lameuse Street", offers: "Open during the parade, Restroom for customers", hours: null, sourceLinks: [{ name: "Listing", url: "https://example.org/c" }], checkedText: "Tue, Dec 1, 2026" }] };
  const h = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null, krewe, places, reports: true });
  assert.match(h, /<h2>The krewe<\/h2>[\s\S]*From the krewe:[\s\S]*<dt>Theme<\/dt><dd>Under &lt;the&gt; sea<\/dd>/);
  assert.match(h, /<h2>Open during the parade<\/h2>[\s\S]*Each business sent this in for 2027\. Hours change on the day: check with them\./);
  assert.match(h, /<strong>Corner Cafe<\/strong> Howard Avenue at Lameuse Street\.<br>Open during the parade, Restroom for customers\./);
  assert.match(h, /Checked Tue, Dec 1, 2026\./);
  assert.match(h, /<a href="#\/p\/a\/krewe-card">Is this your krewe\? Send its card<\/a>/);
  assert.match(h, /<a href="#\/p\/a\/add-place">Open on the route\? Add your business<\/a>/);
  const plain = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config: { ...config, live: null }, spot: null });
  assert.doesNotMatch(plain, /The krewe<\/h2>|Open during the parade<\/h2>|krewe-card|add-place/, "nothing without data, no forms without a backend");
  const old = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null, krewe: { ...krewe, lastSeasonYear: 2026 } });
  assert.match(old, /From the krewe, for the 2026 season:/);
});

test("todayView: no parades today names the next one, with its day", () => {
  const next = dayRows.find((r) => r.date === "2027-02-06");
  const h = todayView({ day: dayInfo(dayRows, "2027-03-03"), nowMinutes: 600, next });
  assert.match(h, /<h1>Today<\/h1>/);
  assert.match(h, /No parades today\./);
  assert.match(h, /The next is Sat, Feb 6, in 75 days\./);
  assert.match(h, /href="#\/day\/2027-02-06"/);
  assert.match(todayView({ day: dayInfo(dayRows, "2027-03-03"), nowMinutes: 600 }), /No more parades this season\./);
  assert.match(h, /href="#\/bingo"/);
  assert.match(h, /href="#\/parked"/);
});

test("todayView: still to roll first, then no time, then earlier; never says rolling now", () => {
  const h = todayView({ day: dayInfo(dayRows, "2027-02-06"), nowMinutes: 13 * 60 });
  assert.match(h, /<span class="sr">Today, Sat, Feb 6, 2027<\/span>/);
  assert.match(h, /3 parades in 3 towns/);
  const later = h.indexOf("Still to roll today");
  const untimed = h.indexOf("<h2>Time not published</h2>");
  const earlier = h.indexOf("Set for earlier today");
  assert.ok(later > 0 && later < untimed && untimed < earlier);
  assert.ok(h.indexOf('href="#/p/x2"') < untimed); // 4:00 pm is still to come at 1:00 pm
  assert.ok(h.indexOf('href="#/p/x1"') > earlier); // 11:00 am was set for earlier
  assert.doesNotMatch(h, /rolling now|is rolling|live/i);
  assert.match(h, /Check each parade&#39;s source on the day\./);
  assert.ok(!h.includes(EM));
});

test("previewNote: only when preview-note is on; names the pull request when the build has one", () => {
  assert.equal(previewNote({ on: makeOn({ "preview-note": false }), build: { preview: { pr: 12 } } }), "");
  const plain = previewNote({ on: makeOn({ "preview-note": true }), build: {} });
  assert.match(plain, /class="notice"/);
  assert.match(plain, /<p>Preview of a proposed change, not the live page\.<\/p>/);
  assert.doesNotMatch(plain, /Pull request/);
  assert.match(previewNote({ on: makeOn({ "preview-note": true }), build: { preview: { pr: 12 } } }), /not the live page\. Pull request 12\.<\/p>/);
  assert.throws(() => previewNote({ on: makeOn({}), build: {} }), /preview-note/);
});

test("previewNoteSafe: a throwing flag lookup gives no bar and one warning", () => {
  const warned = [];
  const on = makeOn({});
  assert.equal(previewNoteSafe({ on, build: {}, warn: (m) => warned.push(m) }), "");
  assert.equal(warned.length, 1);
  assert.match(previewNoteSafe({ on: makeOn({ "preview-note": true }), build: {} }), /Preview of/);
});

test("states: a moved parade's line under its name on the day strip; the list's foot names who is not rolling", () => {
  const moved = { ...byId("a"), state: "moved", movedFrom: "2027-01-29", stateLine: "Moved from Fri, Jan 29" };
  const d = dayView({ day: dayInfo([moved], "2027-01-30"), config });
  assert.ok(d.includes(`<span class="sub state-line">Moved from Fri, Jan 29</span>`));
  assert.ok(!list().includes("Not rolling in"));
  const h = list({ notRolling: [{ id: "z", name: "P z", city: "Biloxi" }] });
  assert.ok(h.includes(`<div class="foot not-rolling">\n<h2>Not rolling in 2027</h2>\n<ul><li><a href="#/p/z">P z</a> <span class="city">Biloxi</span></li></ul>`));
});

// ---- the ready check and what is saved (behind offline-ui) ----

const STRIP = {
  state: "not-saved", line: "Not saved for no signal.",
  action: { kind: "save", label: "Save for no signal (1.3 MB)", packs: ["map:biloxi-main", "mapcode"] },
  parts: [{ label: "The page", ok: true }, { label: "Parades and notices", ok: true }, { label: "Route map", ok: false }, { label: "Map drawing code", ok: false }],
  notes: ["Checked on this phone at 5:42 pm.", "Kept: this phone will not clear it on its own.", "Parades get moved: check the source when you get a signal."],
};

test("readyStripView: the line, the action, a detail toggle and the parts", () => {
  const h = readyStripView(STRIP);
  assert.match(h, /<div class="notice ready-strip" data-ready data-state="not-saved">/);
  assert.match(h, /<p data-ready-line>Not saved for no signal\.<\/p>/);
  assert.match(h, /<button type="button" data-action="save-packs" data-packs="map:biloxi-main mapcode">Save for no signal \(1\.3 MB\)<\/button>/);
  assert.match(h, /<button type="button" data-action="toggle-ready" aria-expanded="false" aria-controls="ready-detail">Details<\/button>/);
  assert.match(h, /<ul id="ready-detail" hidden>/);
  assert.match(h, /The page<span class="sr">, saved<\/span>/);
  assert.match(h, /Route map<span class="sr">, not saved<\/span>/);
  assert.match(h, /Checked on this phone at 5:42 pm\./);
  assert.match(h, /Parades get moved: check the source when you get a signal\./);
  const open = readyStripView(STRIP, { open: true });
  assert.match(open, /aria-expanded="true"/);
  assert.doesNotMatch(open, /<ul id="ready-detail" hidden>/);
  assert.ok(h.indexOf('data-action="save-packs"') < h.indexOf("toggle-ready"));
});

test("readyStripView: no action means no button; the other actions", () => {
  const ready = readyStripView({ ...STRIP, state: "ready", line: "Ready for no signal. List from Fri, Jan 30.", action: null });
  assert.doesNotMatch(ready, /data-action="save-packs"/);
  assert.match(ready, /Ready for no signal\. List from Fri, Jan 30\./);
  const copy = readyStripView({ ...STRIP, state: "cannot-save", action: { kind: "copy-link", label: "Copy link" } });
  assert.match(copy, /<button type="button" data-action="copy-link">Copy link<\/button>/);
  assert.doesNotMatch(copy, /data-packs/);
  const steps = readyStripView({ ...STRIP, state: "at-risk", action: { kind: "steps", label: "Add to Home Screen", text: "Tap Share, then Add to Home Screen." } });
  assert.match(steps, /<p class="note" data-ready-steps>Tap Share, then Add to Home Screen\.<\/p>/);
});

test("readyStripView: the source of a parade is named in the parade-day reminder; every value is escaped; no em dash", () => {
  const h = readyStripView({ ...STRIP, line: "<b>x</b>" }, { sources: [{ name: 'Src <b>"One"</b>', url: "https://example.org/1" }] });
  assert.match(h, /Parades get moved: check the source when you get a signal\. <a href="https:\/\/example\.org\/1" rel="noopener">Src &lt;b&gt;&quot;One&quot;&lt;\/b&gt;<\/a>/);
  assert.doesNotMatch(h, /<b>x<\/b>/);
  assert.ok(!h.includes(EM));
});

const SAVED_LIST = [
  { kind: "region", id: "region:ms-coast", title: "Mississippi Gulf Coast", detail: "57 parades, 800 KB", bytes: 800000, packs: ["region:ms-coast"] },
  { kind: "map", id: "map:biloxi-main", title: "Route map: Parade a, Parade b", detail: "240 KB", bytes: 240000, packs: ["map:biloxi-main"] },
  { kind: "code", id: "mapcode", title: "Map drawing code", detail: "1.1 MB, needed by every saved map", bytes: 1109000, packs: [] },
];

test("savedView: each saved item with its size and Remove, the total, the storage line and the list date", () => {
  const h = savedView(SAVED_LIST, { persisted: true, estimate: { usage: 12345678, quota: 1e9 }, built: "2026-01-31T03:00:00.000Z", timeZone: "America/Chicago" });
  assert.match(h, /<h1>Saved on this phone<\/h1>/);
  assert.match(h, /<a href="#\/">Back to all parades<\/a>/);
  assert.match(h, /<ul class="rows">/);
  assert.match(h, /<button type="button" data-action="remove-packs" data-packs="region:ms-coast">Remove Mississippi Gulf Coast<small>57 parades, 800 KB<\/small><\/button>/);
  assert.match(h, /data-packs="map:biloxi-main">Remove Route map: Parade a, Parade b<small>240 KB<\/small>/);
  assert.equal((h.match(/data-action="remove-packs"/g) ?? []).length, 2, "the drawing code goes with the last map: no button of its own");
  assert.match(h, /Map drawing code: 1\.1 MB, needed by every saved map\./);
  assert.match(h, /About 12 MB in use on this phone/);
  assert.match(h, /Kept: this phone will not clear it on its own\./);
  assert.match(h, /List from Fri, Jan 30\./);
  assert.ok(!h.includes(EM));
});

test("savedView: an empty list, storage not kept, no estimate or date to give", () => {
  const h = savedView([], { persisted: false, estimate: null, built: undefined });
  assert.match(h, /Nothing is saved on this phone yet\./);
  assert.doesNotMatch(h, /<ul class="rows">/);
  assert.match(h, /Not kept: the phone may clear it if space runs low\./);
  assert.doesNotMatch(h, /in use on this phone|List from/);
  assert.doesNotMatch(savedView([], { persisted: null }), /Kept:|Not kept/);
  assert.match(savedView([SAVED_LIST[0]], { estimate: { usage: 0 } }), /About 0 KB in use/);
});

test("savedView: titles are escaped", () => {
  const h = savedView([{ ...SAVED_LIST[0], title: "<i>x</i>" }], {});
  assert.match(h, /Remove &lt;i&gt;x&lt;\/i&gt;/);
});

test("aboutView: the no-signal sentence names what is saved and links to it only with offline-ui on", () => {
  const args = { config, build: { built: "2026-11-23" }, counts: { total: 1, confirmed: 1, expected: 0 } };
  const on = aboutView({ ...args, offlineUi: true });
  assert.match(on, /Works with no signal for what this phone has saved\. <a href="#\/saved">See what is saved<\/a>/);
  assert.doesNotMatch(on, /once it has loaded once/);
  const off = aboutView(args);
  assert.match(off, /<p>Works with no signal once it has loaded once\.<\/p>/);
  assert.doesNotMatch(off, /#\/saved/);
  assert.ok(!on.includes(EM));
});

test("region search has the whole town list, separate from dates and save status", () => {
  const towns = "Gulfport|Long Beach|Ocean Springs|Biloxi|Bay St. Louis";
  const region = { id: "ms-coast", name: "Mississippi Gulf Coast", slug: "coast", count: 29, towns };
  const html = regionsView({ regions: [region], config, saved: ["region:ms-coast"] });
  assert.match(html, /Find a region or town/);
  assert.match(html, /class="division" data-match="Mississippi Gulf Coast"/);
  assert.ok(html.includes(`data-towns="${towns}">Gulfport, Long Beach, Ocean Springs + 2 more</small>`));
  assert.equal(townExamples(towns, name => name.startsWith("B")), "Biloxi, Bay St. Louis");
  assert.equal(townExamples(towns, name => name.includes("saved")), "");
});

test("regionsView: a place saved on this phone says so in its card", () => {
  const regions = [
    { id: "ms-coast", slug: "coast", name: "Mississippi Gulf Coast", count: 57, first: "2027-01-06", last: "2027-02-09" },
    { id: "la-nola", slug: "nola", name: "New Orleans area", count: 3, first: null, last: null },
  ];
  const h = regionsView({ regions, current: null, config, saved: ["region:ms-coast", "map:x"] });
  assert.match(h, /57 parades · Jan 6 to Feb 9, saved on this phone<\/small>/);
  assert.match(h, /3 parades<\/small>/);
  assert.equal((h.match(/, saved on this phone/g) ?? []).length, 1);
  assert.doesNotMatch(regionsView({ regions, current: null, config }), /, saved on this phone/);
  const bare = regionsView({ regions, current: null, config, saved: ["region:la-nola"] });
  assert.match(bare, /3 parades, saved on this phone<\/small>/);
});

test("the strip sits under the time and status on a parade, under the summary on a day and on Today; not on an empty day", () => {
  const strip = "<div data-strip-here></div>";
  const row = byId("a");
  const p = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null, ready: strip });
  assert.ok(p.indexOf(strip) > p.indexOf('class="fare"'));
  assert.ok(p.indexOf(strip) < p.indexOf("Parades get moved and rained out. Check the source on the day."));
  assert.ok(!paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null }).includes("strip-here"));
  const d = dayView({ day: dayInfo(dayRows, "2027-02-06"), config, ready: strip });
  assert.ok(d.indexOf(strip) > d.indexOf("3 parades in 3 towns"));
  assert.ok(d.indexOf(strip) < d.indexOf('<ol class="day-strip">'));
  const none = dayView({ day: dayInfo(dayRows, "2027-03-03"), config, ready: strip });
  assert.ok(!none.includes("strip-here"));
  const t = todayView({ day: dayInfo(dayRows, "2027-02-06"), nowMinutes: 13 * 60, ready: strip });
  assert.ok(t.indexOf(strip) > t.indexOf("3 parades in 3 towns"));
  assert.ok(t.indexOf(strip) < t.indexOf("Still to roll today"));
  assert.ok(!todayView({ day: dayInfo(dayRows, "2027-03-03"), nowMinutes: 600, ready: strip }).includes("strip-here"));
});

test("pageTitle: the saved screen", () => {
  assert.equal(pageTitle({ view: "saved" }, null, config), "Saved on this phone | Mardi Gras Mambo");
});

// ---- same-day statuses: the banner on the parade page, the chip on list and Today rows ----
import { withStatus } from "../lib/status.mjs";

const S_NOW = Date.parse("2027-01-30T19:30:00Z");
const sAgo = (m) => new Date(S_NOW - m * 60000).toISOString();
const sEntry = (over = {}) => ({ state: "delayed", note: "Floats are late.", source: "City of <Biloxi>", at: sAgo(12), ...over });
const sRows = (statuses) => withStatus(paradeRows(data, "2027", "2027-01-30"), statuses, S_NOW);
const sRow = (statuses, id = "a") => sRows(statuses).find((r) => r.id === id);
const sKey = (id = "a") => paradeRows(data, "2027", "2027-01-30").find((r) => r.id === id).key;
const sParade = (row) => paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null });
const BANNERS = /<p class="warn" data-status-banner>/g;

test("parade page: a status shows as one .warn banner beside the roll time, with the source's words and link", () => {
  const h = sParade(sRow({ [sKey()]: sEntry({ sourceUrl: "https://biloxi.example/news" }) }));
  assert.equal(h.match(BANNERS)?.length, 1);
  const banner = h.match(/<p class="warn" data-status-banner>[^]*?<\/p>/)[0];
  assert.equal(banner.replace(/<[^>]+>/g, ""), "Delayed. &quot;Floats are late.&quot; From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.match(banner, /<a href="https:\/\/biloxi\.example\/news" rel="noopener">City of &lt;Biloxi&gt;<\/a>/);
  // The banner follows the live read (site/live.mjs): the status list's in-place age write must not reach it.
  assert.ok(!banner.includes("data-status-age"), "no age the list's write can reach");
  const card = h.indexOf('class="ticket date"');
  const cardEnd = h.indexOf('<div class="sources">', card);
  assert.ok(h.indexOf("data-status-banner") > h.indexOf('class="fare"') && h.indexOf("data-status-banner") < card, "between the time and date card");
  assert.ok(h.indexOf("data-status-banner") < h.indexOf("Parades get moved and rained out"), "before the standing warning");
  assert.equal(h.slice(card, cardEnd).includes("Floats are late"), false, "the date card itself is unchanged");
});

test("parade page: each state's banner words, a link only when given, and no banner without a status", () => {
  const words = (over) => sParade(sRow({ [sKey()]: sEntry(over) })).match(/<p class="warn" data-status-banner>([^]*?)<\/p>/)[1].replace(/<[^>]+>/g, "");
  assert.equal(words({ state: "rolled" }), "Rolled. From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.equal(words({ state: "cancelled" }), "Canceled. From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.equal(words({ state: "moved", newDate: "2027-02-07" }), "Moved to Sun, Feb 7. From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.equal(words({ state: "postponed" }), "Postponed. From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.equal(words({ state: "ended" }), "Ended. From City of &lt;Biloxi&gt;, 12 minutes ago.");
  assert.ok(!sParade(sRow({ [sKey()]: sEntry() })).includes("<a href=\"https://biloxi"));
  assert.ok(!sParade(sRow({})).includes("data-status"));
  assert.ok(!sParade(sRow({ [sKey()]: sEntry({ at: sAgo(13 * 60) }) })).includes("data-status"), "too old to show is no status");
});

test("list and Today rows: the change replaces the time, source and age in the small text, said once", () => {
  const statusRows = sRows({ [sKey()]: sEntry() });
  const h = listView({ rows: statusRows, cities: [], tags: [], filters, year: 2027, config });
  const li = h.slice(h.lastIndexOf("<li>", h.indexOf("data-status-age")), h.indexOf("</li>", h.indexOf("data-status-age")));
  assert.match(li, /<span class="t-none">Delayed<\/span>[\s\S]*Bad &lt;i&gt;&quot;name&quot;&lt;\/i&gt;/);
  assert.doesNotMatch(li, /status-confirmed/);
  assert.match(li, /From City of &lt;Biloxi&gt;, <span data-status-age="[^"]+">12 minutes ago<\/span>\./);
  assert.equal(li.match(/Delayed/g).length, 1, "the state is said once");
  assert.equal(li.match(/City of/g).length, 1, "the source is said once");
  assert.ok(!li.includes("Floats are late"), "the note is the banner's, on the parade page");
  assert.ok(!h.includes("live-status\" data-live-status"), "no separate status line under the name");
  const t = todayView({ day: dayInfo(sRows({ [sKey()]: sEntry({ state: "cancelled" }) }), "2027-01-30"), nowMinutes: 600 });
  assert.match(t, /<span class="t-none">Canceled<\/span>/);
  assert.match(t, /From City of &lt;Biloxi&gt;, <span data-status-age="[^"]+">12 minutes ago<\/span>\./);
  const plain = listView({ rows: sRows({}), cities: [], tags: [], filters, year: 2027, config });
  assert.ok(!plain.includes("data-status-age") && !plain.includes('<span class="tag">'));
});

const watchNote = (over = {}) => ({ key: byId("a").key, source: "s1", url: "https://example.org/1?a=1&b=2", changed: "2027-01-25", words: "changed", ...over });
const textOf = (html) => html.replace(/<[^>]+>/g, "").replaceAll("&amp;", "&");
const CHANGED = "Its source page changed on Jan 25. Check it before you go.";
const CANCEL = "Its source page changed on Jan 25 and now mentions a cancellation or a new date. Check it before you go.";

test("watch line: the parade page says the source page changed, with its link", () => {
  const row = { ...byId("a"), watch: [watchNote()] };
  const h = paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null });
  assert.ok(textOf(h).includes(CHANGED));
  assert.ok(h.includes('href="https://example.org/1?a=1&amp;b=2"'));
  const c = paradeView({ row: { ...row, watch: [watchNote({ words: "cancel" })] }, routeInfo: routeInfo(row, null, 2027), config, spot: null });
  assert.ok(textOf(c).includes(CANCEL));
  for (const html of [h, c]) {
    assert.doesNotMatch(textOf(html), /cancelled|called off/i);
    assert.ok(!html.includes(EM));
  }
});

test("watch line: the row says it too, and nothing shows without a note", () => {
  const withNote = rows.map((r) => (r.id === "a" ? { ...r, watch: [watchNote({ words: "cancel" })] } : r));
  const l = list({ rows: withNote, all: withNote });
  assert.equal(textOf(l).split(CANCEL).length - 1, 1);
  assert.doesNotMatch(textOf(l), /cancelled/i);
  assert.ok(list({ rows: rows.map((r) => (r.id === "a" ? { ...r, watch: [watchNote()] } : r)) }).includes(CHANGED));
  assert.doesNotMatch(list(), /source page changed/);
  assert.doesNotMatch(paradeView({ row: byId("a"), routeInfo: routeInfo(byId("a"), null, 2027), config, spot: null }), /source page changed/);
});

test("watch line: a row with two notes shows the one that mentions a cancellation", () => {
  const row = { ...byId("a"), watch: [watchNote({ changed: "2027-01-27" }), watchNote({ source: "s2", url: "https://example.org/2", words: "cancel" })] };
  const l = textOf(list({ rows: [row], all: [row] }));
  assert.ok(l.includes(CANCEL));
  assert.ok(!l.includes("changed on Jan 27"));
  const h = textOf(paradeView({ row, routeInfo: routeInfo(row, null, 2027), config, spot: null }));
  assert.ok(h.includes(CANCEL) && h.includes("Its source page changed on Jan 27. Check it before you go."));
});

test("pageTitle: the list, About and the region picker each have their own title", () => {
  const region = { title: "Every parade on the Coast" };
  assert.equal(pageTitle({ view: "list" }, null, config, region), "Every parade on the Coast | Mardi Gras Mambo");
  assert.equal(pageTitle({ view: "list" }, null, config), "Mardi Gras Mambo");
  assert.equal(pageTitle({ view: "about" }, null, config), "About | Mardi Gras Mambo");
  assert.equal(pageTitle({ view: "regions" }, null, config), "Pick a place | Mardi Gras Mambo");
});

test("the region picker branch titles the tab 'Pick a place' whatever route led to it", () => {
  for (const view of ["list", "parade", "regions"]) {
    assert.equal(pageTitle(screenFor(view, null), null, config), "Pick a place | Mardi Gras Mambo");
  }
  assert.deepEqual(screenFor("list", "r"), { view: "list", region: "r" });
  for (const view of ["bingo", "parked", "saved"]) {
    assert.deepEqual(screenFor(view, null), { view, region: null });
    assert.deepEqual(screenFor(view, "r"), { view, region: null });
  }
});

test("a current change cannot offer the old calendar entry or window sign", () => {
  for (const state of ["delayed", "cancelled", "moved", "postponed", "ended"]) {
    const h = sParade(sRow({ [sKey()]: sEntry({ state }) }));
    assert.match(h, /data-status-banner/);
    assert.doesNotMatch(h, /data-action="(?:calendar|make-sign)"/);
  }
  assert.match(sParade(sRow({})), /data-action="calendar"/);
});
