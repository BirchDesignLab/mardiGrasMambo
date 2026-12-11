import { test } from "node:test";
import assert from "node:assert/strict";
import {
  seasonOf, today, msUntilNextDay, slotDate, keyOf, runs, occurrencesOn, nextRun, routeFor, followsFor,
  seasonsOf, writtenRuns, allWrittenRuns, withRuns, routeGroups, newestSeason, currentSeason, upcomingSeason, acceptsOn, isRolling,
} from "../lib/occurrences.mjs";
import { addDays } from "../lib/calendars/dates.mjs";
import { currentSeasonYear } from "../lib/view-model.mjs";

const HOUR = 3600000;
const CHICAGO = "America/Chicago";

// A series as an events.json file holds it. Its slot, the first Saturday in January, falls on 2026-01-03, 2027-01-02
// and 2028-01-01.
const series = (over = {}) => ({
  id: "kings", was: [], kind: "parade", shape: "route", calendar: "carnival", name: "The King's Parade",
  region: "ms-coast", place: "Moss Point", counties: ["Jackson"], organiser: null, tags: ["day"],
  slot: { type: "nth-weekday", month: 1, n: 1, weekday: "sat" }, usualTime: "14:00",
  route: { status: "text", group: "moss-point-main", note: "" }, follows: null, retired: null, seasons: {},
  ...over,
});
const withSeason = (season, runList, over = {}) => series({ ...over, seasons: { [season]: { runs: runList } } });
const run = (over = {}) => ({ date: "2027-01-02", time: "14:00", evidence: "confirmed", sources: ["city"], checked: "2026-12-09", ...over });

const FIELDS = ["key", "seriesId", "season", "index", "date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note", "slotException", "computed"];

test("seasonOf: carnival by default, civil on request", () => {
  assert.equal(seasonOf("2026-12-01"), "2027");
  assert.equal(seasonOf("2026-12-01", "carnival"), "2027");
  assert.equal(seasonOf("2026-12-01", "civil"), "2026");
  assert.equal(seasonOf("2027-02-10"), "2027");
});

test("keyOf, slotDate and upcomingSeason", () => {
  assert.equal(keyOf("kings", "2027-01-02"), "kings@2027-01-02");
  assert.equal(slotDate(series(), "2027"), "2027-01-02");
  assert.equal(slotDate(series({ calendar: "civil", slot: { type: "date", month: 12, day: 31 } }), "2027"), "2027-12-31");
  assert.equal(slotDate(series({ slot: { type: "date", month: 12, day: 31 } }), "2027"), "2026-12-31");
  assert.equal(upcomingSeason("2027-02-10", "carnival"), "2028");
  assert.equal(upcomingSeason("2027-02-10", "civil"), "2027");
});

test("no written run gives one computed occurrence", () => {
  const got = runs(series(), "2027");
  assert.deepEqual(got, [{
    key: "kings@2027-01-02", seriesId: "kings", season: "2027", index: 0, date: "2027-01-02", time: "14:00",
    evidence: "expected", state: "scheduled", movedFrom: null, sources: [], checked: null, note: null,
    slotException: null, computed: true,
  }]);
  assert.deepEqual(Object.keys(got[0]), FIELDS);
  assert.equal(runs(series({ usualTime: null }), "2027")[0].time, null);
});

test("confirmed with a time", () => {
  const [o] = runs(withSeason("2027", [run({ time: "13:00", note: "Starts at the church." })]), "2027");
  assert.deepEqual(o, {
    key: "kings@2027-01-02", seriesId: "kings", season: "2027", index: 0, date: "2027-01-02", time: "13:00",
    evidence: "confirmed", state: "scheduled", movedFrom: null, sources: ["city"], checked: "2026-12-09",
    note: "Starts at the church.", slotException: null, computed: false,
  });
  assert.deepEqual(Object.keys(o), FIELDS);
});

test("confirmed with no time keeps time null, not the usual time", () => {
  const [o] = runs(withSeason("2027", [run({ time: null })]), "2027");
  assert.equal(o.time, null);
  assert.equal(o.evidence, "confirmed");
});

test("reported", () => {
  const [o] = runs(withSeason("2027", [run({ evidence: "reported", sources: ["wlox-2027"] })]), "2027");
  assert.equal(o.evidence, "reported");
  assert.deepEqual(o.sources, ["wlox-2027"]);
  assert.equal(o.computed, false);
});

test("moved is keyed on the new date", () => {
  const [o] = runs(withSeason("2027", [run({ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02", slotException: null })]), "2027");
  assert.equal(o.key, "kings@2027-01-09");
  assert.equal(o.state, "moved");
  assert.equal(o.date, "2027-01-09");
  assert.equal(o.movedFrom, "2027-01-02");
});

test("postponed is keyed on movedFrom", () => {
  const [o] = runs(withSeason("2027", [run({ date: null, time: null, state: "postponed", movedFrom: "2027-01-02" })]), "2027");
  assert.equal(o.key, "kings@2027-01-02");
  assert.equal(o.state, "postponed");
  assert.equal(o.date, null);
  assert.equal(o.movedFrom, "2027-01-02");
});

test("cancelled is keyed on its date", () => {
  const [o] = runs(withSeason("2027", [run({ state: "cancelled" })]), "2027");
  assert.equal(o.key, "kings@2027-01-02");
  assert.equal(o.state, "cancelled");
  assert.equal(o.date, "2027-01-02");
});

test("not-held has no key and no computed occurrence beside it", () => {
  const got = runs(withSeason("2027", [run({ date: null, time: null, state: "not-held" })]), "2027");
  assert.equal(got.length, 1);
  assert.equal(got[0].key, null);
  assert.equal(got[0].state, "not-held");
  assert.equal(got[0].date, null);
});

test("a retired series: no computed occurrence from since on, written runs before still returned", () => {
  const retired = { since: "2027", note: "The krewe disbanded.", sources: ["city"], checked: "2026-12-09" };
  const s = withSeason("2025", [run({ date: "2025-01-04" })], { retired });
  assert.deepEqual(runs(s, "2027"), []);
  assert.deepEqual(runs(s, "2028"), []);
  const [o2026] = runs(s, "2026");
  assert.equal(o2026.computed, true);
  assert.equal(o2026.date, "2026-01-03");
  const [o2025] = runs(s, "2025");
  assert.equal(o2025.computed, false);
  assert.equal(o2025.date, "2025-01-04");
});

test("two runs sorted by date, a postponed one by movedFrom; index is the written position", () => {
  const s = withSeason("2027", [
    run({ date: "2027-01-16", slotException: "A second run, after the postponement." }),
    run({ date: null, time: null, state: "postponed", movedFrom: "2027-01-02" }),
  ]);
  const got = runs(s, "2027");
  assert.deepEqual(got.map((o) => [o.key, o.index, o.state]), [
    ["kings@2027-01-02", 1, "postponed"],
    ["kings@2027-01-16", 0, "scheduled"],
  ]);
  assert.equal(got[1].slotException, "A second run, after the postponement.");
});

test("isRolling: scheduled and moved only", () => {
  const states = ["scheduled", "moved", "cancelled", "postponed", "not-held"];
  assert.deepEqual(states.map((state) => isRolling({ state })), [true, true, false, false, false]);
});

test("writtenRuns returns copies", () => {
  const s = withSeason("2027", [run()]);
  const before = structuredClone(s);
  const got = writtenRuns(s, "2027");
  assert.deepEqual(got, [run()]);
  got[0].date = "2027-03-01";
  got[0].sources.push("extra");
  got.push(run());
  assert.deepEqual(s, before);
  assert.deepEqual(writtenRuns(s, "2026"), []);
  assert.deepEqual(writtenRuns(series({ seasons: undefined }), "2026"), []);
});

test("seasonsOf and allWrittenRuns list written seasons, sorted", () => {
  const s = series({ seasons: {
    2027: { runs: [run()] },
    2025: { runs: [run({ date: "2025-01-04" })] },
    2026: { runs: [], route: { status: "text", group: "moss-point-2026", note: "" } },
  } });
  assert.deepEqual(seasonsOf(s), ["2025", "2027"]);
  assert.deepEqual(allWrittenRuns(s), [{ season: "2025", run: run({ date: "2025-01-04" }) }, { season: "2027", run: run() }]);
  const copy = allWrittenRuns(s);
  copy[0].run.sources.push("extra");
  assert.deepEqual(s.seasons[2025].runs[0].sources, ["city"]);
  assert.deepEqual(seasonsOf(series()), []);
});

test("withRuns leaves its input untouched and removes a season on []", () => {
  const route = { status: "text", group: "moss-point-2027", note: "" };
  const s = series({ seasons: { 2026: { runs: [run({ date: "2026-01-03" })] }, 2027: { runs: [run()], route } } });
  const before = structuredClone(s);

  const added = withRuns(s, "2028", [run({ date: "2028-01-01" })]);
  assert.deepEqual(s, before);
  assert.deepEqual(Object.keys(added.seasons), ["2026", "2027", "2028"]);
  assert.deepEqual(added.seasons[2028], { runs: [run({ date: "2028-01-01" })] });
  assert.deepEqual(Object.keys(added), Object.keys(s));

  const removed = withRuns(s, "2026", []);
  assert.deepEqual(Object.keys(removed.seasons), ["2027"]);
  assert.deepEqual(s, before);

  // The season's own route is not lost with its runs.
  const cleared = withRuns(s, "2027", []);
  assert.deepEqual(cleared.seasons[2027], { runs: [], route });
  assert.deepEqual(seasonsOf(cleared), ["2026"]);

  const given = [run({ time: "15:00" })];
  const replaced = withRuns(s, "2027", given);
  given[0].time = "16:00";
  assert.deepEqual(replaced.seasons[2027], { runs: [run({ time: "15:00" })], route });
  assert.deepEqual(s, before);
});

test("withRuns keeps the seasons sorted by id, whatever the id", () => {
  const s = series({ seasons: { b: { runs: [run()] } } });
  assert.deepEqual(Object.keys(withRuns(s, "a", [run()]).seasons), ["a", "b"]);
  assert.deepEqual(Object.keys(withRuns(series({ seasons: { 2028: { runs: [run()] } } }), "2026", [run()]).seasons), ["2026", "2028"]);
});

test("routeGroups: the series' own group and every season's, a season with no runs included", () => {
  const own = { status: "text", group: "g1", note: "" };
  const seasonRoute = (group) => ({ status: "text", group, note: "" });
  const s = series({ route: own, seasons: {
    2026: { runs: [run({ date: "2026-01-03" })], route: seasonRoute("g-old") },
    2027: { runs: [run()] },
    2028: { runs: [], route: seasonRoute("g-next") },
    2029: { runs: [run({ date: "2029-01-03" })], route: seasonRoute(null) },
  } });
  assert.deepEqual(routeGroups(s), ["g1", "g-old", "g-next"]);
  assert.deepEqual(routeGroups(series({ route: { status: "none", group: null, note: "" }, seasons: undefined })), []);
});

test("routeFor and followsFor, with and without a season override", () => {
  const seasonRoute = { status: "traced", group: "moss-point-2027", note: "" };
  const s = series({ follows: "elks", seasons: { 2027: { runs: [run()], route: seasonRoute, follows: "kids" }, 2026: { runs: [run({ date: "2026-01-03" })] } } });
  assert.deepEqual(routeFor(s, "2027"), seasonRoute);
  assert.equal(followsFor(s, "2027"), "kids");
  assert.deepEqual(routeFor(s, "2026"), s.route);
  assert.equal(followsFor(s, "2026"), "elks");
  assert.deepEqual(routeFor(s, "2030"), s.route);
  assert.equal(followsFor(series(), "2027"), null);
});

test("newestSeason", () => {
  const a = series({ id: "a", seasons: { 2026: { runs: [run({ date: "2026-01-03" })] } } });
  const b = series({ id: "b", seasons: { 2025: { runs: [run({ date: "2025-01-04" })] }, 2027: { runs: [run()] } } });
  assert.equal(newestSeason([a, b]), "2027");
  assert.equal(newestSeason([a]), "2026");
  assert.equal(newestSeason([series()]), null);
  assert.equal(newestSeason([]), null);
});

// A legacy dataset (`years`) and its twin with `seasons`. Last dates: 2026-02-22 (the
// Sunday after Fat Tuesday), then 2027-02-20 (a written run after Fat Tuesday).
const LEGACY = [
  { id: "before-fat", slot: { type: "offset", days: -10 }, usualTime: "18:30",
    years: { 2026: { date: "2026-02-07", time: "18:30", status: "confirmed", sources: ["city"], checked: "2026-01-10" },
      2027: { date: "2027-02-20", time: "13:00", status: "reported", sources: ["tv"], checked: "2026-12-09", note: "Moved past Fat Tuesday." } } },
  { id: "after-fat", slot: { type: "offset", days: 5 }, usualTime: null, years: {} },
  { id: "twelfth-night", slot: { type: "date", month: 1, day: 6 }, usualTime: "19:00", years: {} },
  { id: "first-sat", slot: { type: "nth-weekday", month: 1, n: 1, weekday: "sat" }, usualTime: "14:00",
    years: { 2027: { date: "2027-01-02", time: null, status: "confirmed", sources: ["city"], checked: "2026-12-09" } } },
  { id: "new-years-eve", slot: { type: "date", month: 12, day: 31 }, usualTime: "20:00", years: {} },
];
const legacyData = { parades: LEGACY.map((p) => ({ ...p, name: p.id, city: "Biloxi" })) };
const twin = LEGACY.map((p) => series({
  id: p.id, slot: p.slot, usualTime: p.usualTime,
  seasons: Object.fromEntries(Object.entries(p.years).map(([season, e]) => [season, { runs: [{
    date: e.date, time: e.time, evidence: e.status, sources: e.sources, checked: e.checked, ...(e.note ? { note: e.note } : {}),
  }] }])),
}));

test("currentSeason equals currentSeasonYear for every day of 2026 and 2027", () => {
  let days = 0;
  const differ = [];
  for (let d = "2026-01-01"; d <= "2027-12-31"; d = addDays(d, 1)) {
    days++;
    const want = String(currentSeasonYear(legacyData, d));
    const got = currentSeason(twin, d);
    if (got !== want) differ.push({ d, got, want });
  }
  assert.equal(days, 730);
  assert.deepEqual(differ.slice(0, 5), []);
  assert.equal(currentSeason(twin, "2026-02-22"), "2026");
  assert.equal(currentSeason(twin, "2026-02-23"), "2027");
  assert.equal(currentSeason(twin, "2027-02-20"), "2027");
  assert.equal(currentSeason(twin, "2027-02-21"), "2028");
  assert.equal(currentSeason([], "2027-05-01"), "2027");
});

test("currentSeason counts a postponed run on its old date", () => {
  const s = withSeason("2027", [run({ date: null, time: null, state: "postponed", movedFrom: "2027-03-01" })], { slot: { type: "offset", days: -3 } });
  assert.equal(currentSeason([s], "2027-02-20"), "2027");
  assert.equal(currentSeason([s], "2027-03-02"), "2028");
});

test("acceptsOn for each state", () => {
  const on = (runList, date) => acceptsOn(withSeason("2027", runList), date);
  assert.equal(on([run()], "2027-01-02"), "kings@2027-01-02");
  assert.equal(on([run()], "2027-01-03"), null);
  const moved = [run({ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02" })];
  assert.equal(on(moved, "2027-01-09"), "kings@2027-01-09");
  assert.equal(on(moved, "2027-01-02"), null);
  assert.equal(on([run({ date: null, time: null, state: "postponed", movedFrom: "2027-01-02" })], "2027-01-02"), null);
  assert.equal(on([run({ state: "cancelled" })], "2027-01-02"), null);
  assert.equal(on([run({ date: null, time: null, state: "not-held" })], "2027-01-02"), null);
});

test("acceptsOn a computed date, a retired season and a December date", () => {
  assert.equal(acceptsOn(series(), "2027-01-02"), "kings@2027-01-02");
  assert.equal(acceptsOn(series(), "2027-01-09"), null);
  const retired = { since: "2027", note: "Gone.", sources: ["city"], checked: "2026-12-09" };
  assert.equal(acceptsOn(series({ retired }), "2027-01-02"), null);
  assert.equal(acceptsOn(series({ retired }), "2026-01-03"), "kings@2026-01-03");
  // A December date belongs to the next carnival season, and to its own year on civil.
  const dec = series({ slot: { type: "date", month: 12, day: 31 } });
  assert.equal(acceptsOn(dec, "2026-12-31"), "kings@2026-12-31");
  assert.equal(acceptsOn(withSeason("2027", [run({ date: "2026-12-19", slotException: "Held early." })]), "2026-12-19"), "kings@2026-12-19");
  assert.equal(acceptsOn(series({ calendar: "civil", slot: { type: "date", month: 12, day: 31 } }), "2026-12-31"), "kings@2026-12-31");
});

test("acceptsOn reads the slim rules the backend bundles", () => {
  const full = withSeason("2027", [run({ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02" })]);
  const slim = { id: "kings", calendar: "carnival", slot: full.slot, route: { group: "moss-point-main" }, retired: null,
    seasons: { 2027: { runs: [{ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02" }] } } };
  for (let d = "2026-12-01"; d <= "2027-03-15"; d = addDays(d, 1)) assert.equal(acceptsOn(slim, d), acceptsOn(full, d), d);
  assert.equal(acceptsOn(slim, "2027-01-09"), "kings@2027-01-09");
});

test("occurrencesOn: every occurrence on that date, any state", () => {
  const events = [
    series({ id: "computed" }),
    withSeason("2027", [run({ state: "cancelled" })], { id: "cancelled" }),
    withSeason("2027", [run({ date: null, time: null, state: "postponed", movedFrom: "2027-01-02" })], { id: "postponed" }),
    withSeason("2027", [run({ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02" })], { id: "moved" }),
    withSeason("2027", [run({ date: null, time: null, state: "not-held" })], { id: "not-held" }),
    series({ id: "other-day", slot: { type: "date", month: 1, day: 6 } }),
  ];
  assert.deepEqual(occurrencesOn("2027-01-02", events).map((o) => [o.key, o.state]), [
    ["computed@2027-01-02", "scheduled"],
    ["cancelled@2027-01-02", "cancelled"],
    ["postponed@2027-01-02", "postponed"],
  ]);
  assert.deepEqual(occurrencesOn("2027-01-09", events).map((o) => o.key), ["moved@2027-01-09"]);
  assert.deepEqual(occurrencesOn("2026-12-31", [series({ id: "nye", slot: { type: "date", month: 12, day: 31 } })]).map((o) => [o.key, o.season]), [["nye@2026-12-31", "2027"]]);
});

test("nextRun: the first rolling occurrence on or after today, this season or next", () => {
  const at = (iso) => Date.parse(iso);
  const s = withSeason("2027", [run()]);
  assert.equal(nextRun(s, at("2026-12-10T18:00:00Z"), CHICAGO).key, "kings@2027-01-02");
  // 23:30 on Jan 2 in Chicago is already Jan 3 in UTC.
  assert.equal(nextRun(s, at("2027-01-03T05:30:00Z"), CHICAGO).key, "kings@2027-01-02");
  const next = nextRun(s, at("2027-01-03T06:30:00Z"), CHICAGO);
  assert.equal(next.key, "kings@2028-01-01");
  assert.equal(next.computed, true);
  const cancelled = withSeason("2027", [run({ state: "cancelled" })]);
  assert.equal(nextRun(cancelled, at("2027-01-01T18:00:00Z"), CHICAGO).key, "kings@2028-01-01");
  const moved = withSeason("2027", [run({ date: "2027-01-09", state: "moved", movedFrom: "2027-01-02" })]);
  assert.equal(nextRun(moved, at("2027-01-05T18:00:00Z"), CHICAGO).key, "kings@2027-01-09");
  const retired = { since: "2028", note: "Gone.", sources: ["city"], checked: "2027-06-01" };
  assert.equal(nextRun(series({ retired }), at("2027-01-05T18:00:00Z"), CHICAGO), null);
});

test("a slot that resolves outside its own season is still found by date", () => {
  const at = (iso) => Date.parse(iso);
  const both = (s, date) => [acceptsOn(s, date), occurrencesOn(date, [s]).map((o) => [o.key, o.season])];
  // Civil, nearest Wednesday to New Year's Day: season 2027 falls on 2026-12-30, in civil season 2026.
  const nyd = series({ id: "nyd", calendar: "civil", slot: { type: "nearest-weekday", month: 1, day: 1, weekday: "wed" } });
  assert.equal(slotDate(nyd, "2027"), "2026-12-30");
  assert.deepEqual(both(nyd, "2026-12-30"), ["nyd@2026-12-30", [["nyd@2026-12-30", "2027"]]]);
  assert.deepEqual(both(nyd, "2025-12-31"), ["nyd@2025-12-31", [["nyd@2025-12-31", "2026"]]]);
  assert.deepEqual(both(nyd, "2027-01-01"), [null, []]);
  assert.equal(nextRun(nyd, at("2026-12-29T18:00:00Z"), CHICAGO).key, "nyd@2026-12-30");
  // Carnival, nearest Saturday to Dec 1: season 2027 falls on 2026-11-28, in carnival season 2026.
  const dec1 = series({ id: "dec1", slot: { type: "nearest-weekday", month: 12, day: 1, weekday: "sat" } });
  assert.equal(slotDate(dec1, "2027"), "2026-11-28");
  assert.deepEqual(both(dec1, "2026-11-28"), ["dec1@2026-11-28", [["dec1@2026-11-28", "2027"]]]);
  assert.equal(nextRun(dec1, at("2026-11-27T18:00:00Z"), CHICAGO).key, "dec1@2026-11-28");
  // Carnival, first Wednesday on or after Nov 28: season 2026 falls on 2026-12-02, in carnival season 2027.
  const nov28 = series({ id: "nov28", slot: { type: "weekday-on-or-after", month: 11, day: 28, weekday: "wed" } });
  assert.equal(slotDate(nov28, "2026"), "2026-12-02");
  assert.equal(slotDate(nov28, "2027"), "2027-12-01");
  assert.deepEqual(both(nov28, "2026-12-02"), ["nov28@2026-12-02", [["nov28@2026-12-02", "2026"]]]);
  const next = nextRun(nov28, at("2026-12-01T18:00:00Z"), CHICAGO);
  assert.deepEqual([next.key, next.season], ["nov28@2026-12-02", "2026"]);
  assert.equal(nextRun(nov28, at("2026-12-03T18:00:00Z"), CHICAGO).key, "nov28@2027-12-01");
});

test("today in America/Chicago around midnight UTC", () => {
  assert.equal(today(CHICAGO, Date.parse("2027-01-15T00:30:00Z")), "2027-01-14");
  assert.equal(today(CHICAGO, Date.parse("2027-01-15T05:59:59.999Z")), "2027-01-14");
  assert.equal(today(CHICAGO, Date.parse("2027-01-15T06:00:00Z")), "2027-01-15");
  assert.equal(today("UTC", Date.parse("2027-01-15T00:30:00Z")), "2027-01-15");
  assert.match(today(CHICAGO), /^\d{4}-\d{2}-\d{2}$/);
});

test("msUntilNextDay in America/Chicago around midnight UTC", () => {
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2027-01-15T00:30:00Z")), 5.5 * HOUR);
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2027-01-15T05:59:59.999Z")), 1);
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2027-01-15T06:00:00Z")), 24 * HOUR);
});

test("today and msUntilNextDay across the end of daylight saving, 2026-11-01", () => {
  // Midnight starting Nov 1 is 05:00 UTC (CDT); the next is 06:00 UTC (CST): a 25-hour day.
  assert.equal(today(CHICAGO, Date.parse("2026-11-01T04:59:59Z")), "2026-10-31");
  assert.equal(today(CHICAGO, Date.parse("2026-11-01T05:00:00Z")), "2026-11-01");
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2026-11-01T05:00:00Z")), 25 * HOUR);
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2026-10-31T17:00:00Z")), 12 * HOUR);
  // 01:30 comes twice; both times the next midnight is 06:00 UTC.
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2026-11-01T06:30:00Z")), 23.5 * HOUR);
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2026-11-01T07:30:00Z")), 22.5 * HOUR);
  assert.equal(today(CHICAGO, Date.parse("2026-11-02T05:59:00Z")), "2026-11-01");
  assert.equal(today(CHICAGO, Date.parse("2026-11-02T06:00:00Z")), "2026-11-02");
});

test("today and msUntilNextDay across the start of daylight saving, 2027-03-14", () => {
  // Midnight starting Mar 14 is 06:00 UTC (CST); the next is 05:00 UTC (CDT): a 23-hour day.
  assert.equal(today(CHICAGO, Date.parse("2027-03-14T05:59:59Z")), "2027-03-13");
  assert.equal(today(CHICAGO, Date.parse("2027-03-14T06:00:00Z")), "2027-03-14");
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2027-03-14T06:00:00Z")), 23 * HOUR);
  assert.equal(msUntilNextDay(CHICAGO, Date.parse("2027-03-14T09:00:00Z")), 20 * HOUR);
  assert.equal(today(CHICAGO, Date.parse("2027-03-15T04:59:59Z")), "2027-03-14");
  assert.equal(today(CHICAGO, Date.parse("2027-03-15T05:00:00Z")), "2027-03-15");
});
