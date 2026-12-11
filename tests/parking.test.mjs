import { test } from "node:test";
import assert from "node:assert/strict";
import { series } from "./fixtures/build.mjs";
import { paradeRows, parkingInfo } from "../lib/view-model.mjs";

const EM = String.fromCharCode(0x2014);

const data = {
  sources: {
    city: { name: "City page", kind: "city", url: "https://example.org/city" },
    bus: { name: "Transit", kind: "transit", url: "https://example.org/bus" },
    org: { name: "Krewe site", kind: "organiser", url: "https://example.org/org" },
    news: { name: 'News <b>"x"</b>', kind: "news", url: "https://example.org/news" },
    tour: { name: "Tourism", kind: "tourism", url: "https://example.org/tour" },
  },
  organisers: {},
  events: [
    series({ id: "a", name: "A", region: "r", place: "Biloxi", slot: { type: "offset", days: -10 }, usualTime: "13:00", tags: ["day"], seasons: {} }),
    series({ id: "b", name: "B", region: "r", place: "Biloxi", slot: { type: "offset", days: -9 }, usualTime: "13:00", tags: ["day"], seasons: {} }),
  ],
  notices: [],
};
const notice = (id, over) => ({
  id, kind: "closure", region: "r", season: "2027", events: ["a"], time: null, text: `Text ${id}.`, sources: ["city"], checked: "2026-11-23", ...over,
});
const rowA = () => paradeRows(data, "2027", "2026-11-23").find((r) => r.id === "a");
const info = (notices, season = "2027") => parkingInfo({ ...data, notices }, rowA(), season);

test("no notices at all: empty, no groups", () => {
  assert.deepEqual(parkingInfo({ ...data, notices: undefined }, rowA(), "2027"), { groups: [], empty: true, year: 2027 });
  assert.deepEqual(info([]), { groups: [], empty: true, year: 2027 });
});

test("a notice for another parade does not count", () => {
  assert.equal(info([notice("x", { events: ["b"] })]).empty, true);
});

test("groups come in the order closure, bus, tow, each with its heading", () => {
  const r = info([notice("t", { kind: "tow" }), notice("b", { kind: "bus" }), notice("c", { kind: "closure" })]);
  assert.equal(r.empty, false);
  assert.deepEqual(r.groups.map((g) => [g.kind, g.heading]), [
    ["closure", "Street closures"], ["bus", "Bus"], ["tow", "No parking and towing"],
  ]);
});

test("an item: text, time, no last season, primary source", () => {
  const r = info([notice("c", { time: "15:00", text: "Closes." })]);
  const [item] = r.groups[0].items;
  assert.equal(item.text, "Closes.");
  assert.equal(item.timeText, "3:00 pm");
  assert.equal(item.lastSeasonYear, null);
  assert.equal(item.reported, false);
  assert.deepEqual(item.sourceLinks, [{ name: "City page", url: "https://example.org/city" }]);
  assert.equal(item.checkedText, "Mon, Nov 23, 2026");
});

test("a closure with no time has timeText null", () => {
  assert.equal(info([notice("c", { time: null })]).groups[0].items[0].timeText, null);
  assert.equal(info([notice("c", { time: undefined })]).groups[0].items[0].timeText, null);
});

test("reported is true only when no source is a city, transit or organiser page", () => {
  const rep = (sources) => info([notice("c", { sources })]).groups[0].items[0].reported;
  assert.equal(rep(["news"]), true);
  assert.equal(rep(["news", "tour"]), true);
  assert.equal(rep(["news", "org"]), false);
  assert.equal(rep(["bus"]), false);
});

test("with none for this year, the most recent earlier year is used and marked", () => {
  const r = info([
    notice("old", { season: "2025" }), notice("recent", { season: "2026" }), notice("recent2", { season: "2026", kind: "bus" }),
    notice("later", { season: "2028" }),
  ]);
  const closure = r.groups.find((g) => g.kind === "closure");
  assert.deepEqual(closure.items.map((i) => i.text), ["Text recent."]);
  assert.equal(closure.items[0].lastSeasonYear, 2026);
  assert.equal(r.groups.find((g) => g.kind === "bus").items[0].lastSeasonYear, 2026);
});

test("this year's notices replace last season's, never both; per kind", () => {
  const r = info([
    notice("now", { season: "2027" }), notice("then", { season: "2026" }),
    notice("busthen", { season: "2026", kind: "bus" }),
  ]);
  const closure = r.groups.find((g) => g.kind === "closure");
  assert.deepEqual(closure.items.map((i) => [i.text, i.lastSeasonYear]), [["Text now.", null]]);
  // the bus kind has nothing in 2027, so it falls back on its own
  assert.equal(r.groups.find((g) => g.kind === "bus").items[0].lastSeasonYear, 2026);
});

test("a future-only notice is not shown", () => {
  assert.equal(info([notice("later", { season: "2028" })]).empty, true);
});

test("several notices of one kind keep their order", () => {
  const r = info([notice("one"), notice("two")]);
  assert.deepEqual(r.groups[0].items.map((i) => i.text), ["Text one.", "Text two."]);
});

test("a source id the data does not hold is left out of the links", () => {
  const [item] = info([notice("c", { sources: ["city", "ghost"] })]).groups[0].items;
  assert.equal(item.sourceLinks.length, 1);
});

test("no em dash in any text it makes", () => {
  const r = info([notice("c", { time: "15:00" }), notice("t", { kind: "tow" })]);
  assert.ok(!JSON.stringify(r).includes(EM));
});

test("a news-only newest season also shows the newest older city, transit or organiser notice", () => {
  const r = info([
    notice("n26", { season: "2026", sources: ["news"] }),
    notice("c24", { season: "2024", sources: ["city"] }),
    notice("c23", { season: "2023", sources: ["city"] }),
    notice("n25", { season: "2025", sources: ["news"] }),
  ]);
  const items = r.groups.find((g) => g.kind === "closure").items;
  assert.deepEqual(items.map((i) => [i.text, i.lastSeasonYear, i.reported]), [["Text n26.", 2026, true], ["Text c24.", 2024, false]]);
});

test("a newest season with a city notice shows nothing older", () => {
  const r = info([notice("c26", { season: "2026" }), notice("n26", { season: "2026", sources: ["news"] }), notice("c24", { season: "2024" })]);
  assert.deepEqual(r.groups[0].items.map((i) => i.text), ["Text c26.", "Text n26."]);
});

test("a notice for a later season than the one asked for is not shown", () => {
  assert.equal(info([notice("later", { season: "2028" })]).empty, true);
});

test("the result carries the season year asked for", () => {
  assert.equal(info([], "2026").year, 2026);
});
