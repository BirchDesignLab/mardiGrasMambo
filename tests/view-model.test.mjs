import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  formatDate, formatTime, STATUS, shownStatus, paradeRows, filterRows,
  cityList, tagList, TAG_LABELS, routeInfo, tracedFrom, notRolling,
} from "../lib/view-model.mjs";
import { currentSeason } from "../lib/occurrences.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { frozenModel } from "./fixtures/model.mjs";
import { run, series } from "./fixtures/build.mjs";

const real = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const EM = String.fromCharCode(0x2014);

function parade(id, over = {}) {
  return series({
    id, name: `P ${id}`, region: "r", place: "Biloxi", counties: ["Harrison"], organiser: "krewe-x",
    tags: ["day"], slot: { type: "offset", days: -10 }, usualTime: "13:00", follows: null,
    route: { status: "text", group: "g1", note: "A note." }, seasons: {}, ...over,
  });
}
const synth = {
  sources: { s1: { name: "Source One", url: "https://example.org/1" }, s2: { name: "Source Two", url: "https://example.org/2" } },
  organisers: { "krewe-x": { name: "Krewe X" } },
  events: [
    parade("a", {
      seasons: {
        "2026": { runs: [run({ date: "2026-01-31", time: "12:00", evidence: "confirmed", sources: ["s2", "s1"], checked: "2026-11-01" })] },
        "2027": { runs: [run({ date: "2027-01-30", time: null, evidence: "reported", sources: ["s1"], checked: "2026-11-02" })] },
      },
    }),
    parade("b", { follows: "a", place: "Gulfport", tags: ["night", "kids"], usualTime: null }),
    parade("c", { place: "Ocean Springs", tags: ["day", "pets"], seasons: { "2024": { runs: [run({ date: "2024-02-03", time: "00:15", evidence: "confirmed", sources: ["s1"], checked: "2024-01-01" })] } } }),
  ],
};

test("currentSeason on the frozen data", () => {
  const frozen = frozenModel();
  assert.equal(currentSeason(frozen.events, "2026-11-23"), "2027");
  assert.equal(currentSeason(frozen.events, "2027-02-14"), "2027");
  assert.equal(currentSeason(frozen.events, "2027-02-15"), "2028");
});

test("formatDate and formatTime", () => {
  assert.equal(formatDate("2027-02-06"), "Sat, Feb 6, 2027");
  assert.equal(formatTime("17:30"), "5:30 pm");
  assert.equal(formatTime("12:00"), "12:00 pm");
  assert.equal(formatTime("00:15"), "12:15 am");
  assert.equal(formatTime(null), "Time not published");
});

test("STATUS labels and meanings", () => {
  assert.deepEqual(STATUS.confirmed, { label: "Confirmed", meaning: "Read on the organizer's or the city's page." });
  assert.deepEqual(STATUS.expected, { label: "Expected", meaning: "Not yet confirmed on the organizer's or the city's page. Either another source gives the date, or it is worked out from the parade's usual slot." });
  assert.deepEqual(Object.keys(STATUS), ["confirmed", "expected"]);
  assert.equal(shownStatus("reported"), "expected");
  assert.equal(shownStatus("confirmed"), "confirmed");
});

test("TAG_LABELS", () => {
  assert.deepEqual(TAG_LABELS, { day: "Day", night: "Night", kids: "Kids", pets: "Pets", walking: "Walking", "golf-carts": "Golf carts", jeeps: "Jeeps" });
});

test("real rows: confirmed, reported, expected", () => {
  const rows = paradeRows(frozenModel(), "2027", "2026-11-23");
  const by = (s) => rows.find((r) => r.status === s);
  // A confirmed date with a published time: one confirmed with no time shows the usual time instead.
  const c = rows.find((x) => x.id === "os-night"), r = rows.find((x) => x.reported), e = rows.find((x) => x.status === "expected" && !x.reported);
  assert.equal(c.status, "confirmed");
  assert.ok(c && r && e);
  assert.equal(c.statusLabel, "Confirmed");
  assert.equal(c.timeIsUsual, false);
  assert.ok(c.sourceLinks.length > 0 && c.sourceLinks.every((l) => l.name && l.url));
  assert.equal(c.checkedText, formatDate(c.checked));
  assert.equal(r.status, "expected");
  assert.equal(r.statusLabel, "Expected");
  assert.equal(r.statusMeaning, "A news or tourism source gives this date. Not yet confirmed on the organizer's or the city's page.");
  assert.ok(r.sourceLinks.length > 0);
  assert.equal(r.lastSeason, null);
  assert.equal(e.statusMeaning, "Worked out from this parade's usual slot. Not yet published.");
  assert.equal(c.reported, false);
  assert.ok(!rows.some((x) => x.status === "reported"));
  assert.equal(r.timeIsUsual, false);
  assert.equal(e.statusLabel, "Expected");
  assert.equal(e.timeIsUsual, true);
  assert.deepEqual(e.sourceLinks, []);
  assert.equal(e.checkedText, null);
  assert.equal(e.statusLabel, STATUS.expected.label);
});

test("synthetic rows: fields, sources order, follows, lastSeason", () => {
  const rows = paradeRows(synth, "2027", "2027-01-20");
  const a = rows.find((r) => r.id === "a");
  const b = rows.find((r) => r.id === "b");
  const c = rows.find((r) => r.id === "c");
  assert.equal(a.dateText, "Sat, Jan 30, 2027");
  assert.equal(a.daysAway, 10);
  assert.equal(a.whenText, "In 10 days");
  assert.equal(a.timeText, "Time not published (historically 1:00 pm)");
  assert.equal(a.historicTimeText, "1:00 pm");
  assert.equal(b.historicTimeText, null);
  assert.equal(a.timeIsUsual, false);
  assert.deepEqual(a.sourceLinks, [{ name: "Source One", url: "https://example.org/1" }]);
  assert.equal(a.lastSeason, null);
  assert.deepEqual(a.followedBy, [{ id: "b", name: "P b" }]);
  assert.equal(a.rollsBehind, null);
  assert.deepEqual(b.rollsBehind, { id: "a", name: "P a" });
  assert.deepEqual(b.followedBy, []);
  assert.deepEqual(b.tags, ["night", "kids"]);
  assert.deepEqual(b.counties, ["Harrison"]);
  assert.equal(b.organiser, "Krewe X");
  assert.equal(b.region, "r");
  assert.equal(b.routeGroup, "g1");
  assert.equal(b.routeStatus, "text");
  assert.equal(b.routeNote, "A note.");
  assert.equal(b.timeText, "Time not published");
  assert.deepEqual(c.lastSeason, {
    year: 2024, dateText: "Sat, Feb 3, 2024", timeText: "12:15 am", statusLabel: "Confirmed",
    sourceLinks: [{ name: "Source One", url: "https://example.org/1" }], checkedText: "Mon, Jan 1, 2024",
  });
  assert.equal(b.lastSeason, null);
});

test("sourceLinks keep the entry's order", () => {
  const rows = paradeRows(synth, "2026", "2026-01-01");
  const a = rows.find((r) => r.id === "a");
  assert.deepEqual(a.sourceLinks.map((l) => l.name), ["Source Two", "Source One"]);
});

test("organiser: the name from the organisers list; none or unknown is null", () => {
  const rows = paradeRows({ ...synth, events: [parade("x"), parade("y", { organiser: null }), parade("z", { organiser: "nobody" })] }, "2027", "2027-01-01");
  assert.deepEqual(rows.map((r) => r.organiser), ["Krewe X", null, null]);
});

test("a season's own route and follows win over the series'", () => {
  const own = parade("d", { seasons: { "2027": { runs: [run({ date: "2027-01-30" })], route: { status: "map-seen", group: "g2", note: "" }, follows: "a" } } });
  const rows = paradeRows({ ...synth, events: [...synth.events, own] }, "2027", "2027-01-01");
  const d = rows.find((r) => r.id === "d");
  assert.deepEqual([d.routeGroup, d.routeStatus, d.routeNote], ["g2", "map-seen", ""]);
  assert.deepEqual(d.rollsBehind, { id: "a", name: "P a" });
  assert.deepEqual(rows.find((r) => r.id === "a").followedBy.map((x) => x.id), ["b", "d"]);
});

test("lastSeason picks the most recent earlier year", () => {
  const rows = paradeRows(synth, "2028", "2027-06-01");
  const a = rows.find((r) => r.id === "a");
  assert.equal(a.status, "expected");
  assert.equal(a.lastSeason.year, 2027);
  assert.equal(a.lastSeason.statusLabel, "Expected");
  assert.equal(a.lastSeason.timeText, "Time not published");
});

test("whenText: Today, Tomorrow, Past", () => {
  const w = (today) => paradeRows(synth, "2027", today).find((r) => r.id === "a");
  assert.equal(w("2027-01-30").whenText, "Today");
  assert.equal(w("2027-01-29").whenText, "Tomorrow");
  assert.equal(w("2027-01-31").whenText, "Past");
  assert.equal(w("2027-01-31").daysAway, -1);
});

test("filterRows", () => {
  const rows = paradeRows(synth, "2027", "2027-01-20");
  const ids = (x) => x.map((r) => r.id);
  assert.equal(rows.length, 3);
  assert.deepEqual(ids(filterRows(rows, { city: null, tags: [], showPast: false })), ids(rows));
  assert.deepEqual(ids(filterRows(rows, { city: "Gulfport", tags: [], showPast: false })), ["b"]);
  assert.deepEqual(ids(filterRows(rows, { city: null, tags: ["night", "kids"], showPast: false })), ["b"]);
  assert.deepEqual(ids(filterRows(rows, { city: null, tags: ["night", "pets"], showPast: false })), []);
  const later = paradeRows(synth, "2027", "2027-01-31");
  assert.ok(!ids(filterRows(later, { city: null, tags: [], showPast: false })).includes("a"));
  assert.ok(ids(filterRows(later, { city: null, tags: [], showPast: true })).includes("a"));
});

test("cityList and tagList", () => {
  const rows = paradeRows(synth, "2027", "2027-01-20");
  assert.deepEqual(cityList(rows), ["Biloxi", "Gulfport", "Ocean Springs"]);
  assert.deepEqual(tagList(rows), ["day", "night", "kids", "pets"]);
});

const feature = (over = {}) => ({
  type: "Feature",
  properties: {
    group: "g1", year: 2026, review: "developer-reviewed", directionKnown: true, lengthMiles: 2.05,
    legs: [{ along: "Howard Avenue", to: "Lameuse Street", lengthMiles: 1 }, { along: "Lameuse Street", to: "Jackson Street", lengthMiles: 1.05 }],
    ...over,
  },
});

test("routeInfo: none", () => {
  const info = routeInfo({ routeNote: "A note." }, undefined, 2027);
  assert.equal(info.kind, "none");
  assert.deepEqual(info.lines, ["No route line yet. This parade shows as schedule only.", "A note."]);
  const noNote = routeInfo({ routeNote: "" }, undefined, 2027);
  assert.deepEqual(noNote.lines, ["No route line yet. This parade shows as schedule only."]);
});

test("routeInfo: line, reviewed, same year", () => {
  const info = routeInfo({ routeStatus: "map-seen" }, feature({ year: 2027 }), 2027);
  assert.equal(info.kind, "line");
  assert.deepEqual(info.legs, [
    { text: "Along Howard Avenue to Lameuse Street", span: "from the start to 1.0 miles" },
    { text: "Along Lameuse Street to Jackson Street", span: "1.0 to 2.0 miles from the start" },
  ]);
  assert.match(info.along.first, /^The front reaches each stretch in this order..*no times.$/);
  assert.equal(info.lengthText, "2.05 miles");
  assert.deepEqual(info.lines, ["Traced from the 2027 published map."]);
});

test("routeInfo: older year, unreviewed, unknown direction", () => {
  const info = routeInfo({ routeStatus: "map-seen" }, feature({ review: "unreviewed", directionKnown: false }), 2027);
  assert.deepEqual(info.lines, [
    "Traced from the 2026 published map.",
    "Not yet confirmed for 2027.",
    "Not yet checked by someone who knows the route.",
    "It runs as a loop, but which way round is not published.",
  ]);
});

test("routeInfo: a drawn line shows its placement note after the review warning", () => {
  const routeNote = "The line ends at the nearest cross street.";
  const info = routeInfo({ routeStatus: "text", routeNote }, feature({ year: 2027, review: "unreviewed" }), 2027);
  assert.deepEqual(info.lines.slice(1), ["Not yet checked by someone who knows the route.", routeNote]);
});

test("routeInfo: a route written in words says so, never a published map", () => {
  const info = routeInfo({ routeStatus: "text" }, feature({ directionKnown: false }), 2027);
  assert.equal(info.lines[0], "Traced from the route as written in 2026, not from a published map.");
  assert.doesNotMatch(JSON.stringify(info), /the published map|2026 published map/);
  assert.equal(tracedFrom("image-reported", 2025), "Traced from the route as described in 2025. The published map was not seen.");
  assert.equal(tracedFrom(undefined, 2025), "Traced from the route as written in 2025, not from a published map.");
});

test("routeInfo: every real parade's line matches its route status", () => {
  for (const r of paradeRows(real, "2027", "2026-11-23")) {
    const info = routeInfo(r, feature(), 2027);
    if (r.routeStatus === "map-seen") assert.match(info.lines[0], /^Traced from the 2026 published map\.$/, r.id);
    else assert.match(info.lines[0], /not from a published map/, r.id);
  }
});

test("no em dash in generated text", () => {
  const rows = paradeRows(real, "2027", "2026-11-23");
  const odd = feature({ review: "unreviewed", directionKnown: false });
  const text = JSON.stringify([rows, STATUS, TAG_LABELS, routeInfo(rows[0], undefined, 2027), routeInfo({}, odd, 2027)]);
  assert.ok(!text.includes(EM));
});

test("an expected row with no usual time does not call the missing time usual", () => {
  const data = { sources: {}, organisers: {}, events: [series({ id: "a", name: "A", place: "C", counties: [], usualTime: null, seasons: {} })] };
  const [row] = paradeRows(data, "2027", "2027-01-01");
  assert.equal(row.status, "expected");
  assert.equal(row.timeText, "Time not published");
  assert.equal(row.timeIsUsual, false);
});

// Lots near the route (task 4).
const lotFeature = (list, review = "unreviewed") => ({
  type: "Feature", geometry: { type: "LineString", coordinates: [[-88.9, 30.4], [-88.89, 30.4]] },
  properties: { year: 2026, review: "developer-reviewed", legs: [{ along: "A St", to: "B St", lengthMiles: 1 }], lengthMiles: 1, lots: { list, review } },
});
const lotRow = { id: "x", routeStatus: "text" };

test("routeInfo lots: rows with name, distance, fee and boxed-in, and the note", () => {
  const f = lotFeature([
    { id: 1, at: [-88.9, 30.4], name: "Harbor Lot", fee: "yes", metres: 310, boxedIn: true },
    { id: 2, at: [-88.9, 30.4], name: "", fee: "no", metres: 30 },
    { id: 3, at: [-88.9, 30.4], name: "Far Lot", fee: "", metres: 1700 },
  ]);
  const { lots } = routeInfo(lotRow, f, 2026);
  assert.equal(lots.rows[0].name, "Harbor Lot");
  assert.equal(lots.rows[0].distanceText, "about 0.2 miles from the route");
  assert.equal(lots.rows[0].feeText, "Marked as charging a fee");
  assert.equal(lots.rows[0].boxedText, "Boxed in while it runs");
  assert.equal(lots.rows[1].name, "Parking lot");
  assert.equal(lots.rows[1].distanceText, "about 100 feet from the route");
  assert.equal(lots.rows[1].feeText, "Marked as free");
  assert.equal(lots.rows[1].boxedText, null);
  assert.equal(lots.rows[2].distanceText, "about 1.1 miles from the route");
  assert.equal(lots.rows[2].feeText, null);
  assert.equal(lots.note, "From open map data, not checked. A lot may be private, full, or closed for the parade. Distances are in a straight line. Not yet checked by someone who knows the area.");
});

test("routeInfo lots: with a map, unnamed lots are counted and left to the P marks", () => {
  const f = lotFeature([
    { id: 1, at: [-88.9, 30.4], name: "Harbor Lot", fee: "", metres: 310 },
    { id: 2, at: [-88.9, 30.4], name: "", fee: "", metres: 200 },
    { id: 3, at: [-88.9, 30.4], name: "", fee: "", metres: 400 },
  ]);
  const { lots } = routeInfo(lotRow, f, 2026, { hasMap: true });
  assert.deepEqual(lots.rows.map((r) => r.name), ["Harbor Lot"]);
  assert.equal(lots.moreText, "2 more lots with no name are marked P on the route map, under Parking.");
  const none = routeInfo(lotRow, lotFeature([{ id: 2, at: [0, 0], name: "", fee: "", metres: 200 }]), 2026, { hasMap: true }).lots;
  assert.deepEqual(none.rows, []);
  assert.equal(none.moreText, "1 lot near the route is marked P on the route map, under Parking.");
  assert.equal(routeInfo(lotRow, f, 2026).lots.moreText, null);
});

test("routeInfo lots: reviewed drops the last sentence; none gives null", () => {
  const one = [{ id: 1, at: [0, 0], name: "L", fee: "", metres: 100 }];
  assert.ok(!routeInfo(lotRow, lotFeature(one, "developer-reviewed"), 2026).lots.note.includes("Not yet checked by someone"));
  assert.equal(routeInfo(lotRow, lotFeature([]), 2026).lots, null);
  assert.equal(routeInfo(lotRow, null, 2026).lots, null);
});

test("today's real data: every row rolls, none carries state words, no series is off", () => {
  const all = frozenModel();
  const real = paradeRows(all, "2027", "2026-12-10");
  assert.ok(real.length > 0);
  assert.ok(real.every((r) => r.rolling === true && r.stateWord === null && r.stateLine === null && r.stateText === null));
  assert.deepEqual(notRolling(all, "2027"), []);
});

test("notRolling: a retired series with no rolled season says only that it no longer rolls", () => {
  const d = { sources: {}, organisers: {}, events: [series({ seasons: {}, retired: { since: "2027", note: "Gone.", sources: [], checked: "2026-11-01" } })] };
  assert.deepEqual(notRolling(d, "2027").map((r) => [r.stateText, r.note, r.checkedText]), [["No longer rolls.", "Gone.", "Sun, Nov 1, 2026"]]);
  assert.deepEqual(notRolling(d, "2026"), []);
});
