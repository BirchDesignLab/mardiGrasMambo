import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkData } from "../lib/check-data.mjs";
import { readModel } from "../lib/data-files.mjs";
import { formatJson } from "../lib/format-data.mjs";
import { defHash } from "../lib/street-data.mjs";
import { SOURCES } from "../lib/parsers/index.mjs";
import { model, series, run, notice, source, region, addId } from "./fixtures/build.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// Two series in region r: p1 (Sat, Feb 6, 2027, confirmed) and p2 (Fat Tuesday, no written run).
function base(over = {}) {
  return model({
    events: [
      series(),
      series({ id: "p2", name: "Parade two", counties: ["B"], tags: ["night"], slot: { type: "offset", days: 0 }, usualTime: null, follows: "p1",
        route: { status: "text", group: "g", note: "" }, organiser: "krewe-one", seasons: {} }),
    ],
    ...over,
  });
}

const ev = (m, id = "p1") => Object.values(m.regions).flatMap((r) => r.events).find((e) => e.id === id);
const runOf = (m, id = "p1", season = "2027", i = 0) => ev(m, id).seasons[season].runs[i];

function problems(mutate, opts) {
  const m = base();
  if (mutate) mutate(m);
  return checkData(m, opts);
}

function assertProblem(mutate, where, expected, opts) {
  const found = problems(mutate, opts);
  assert.ok(
    found.some((p) => p.where.includes(where) && p.problem.includes(expected)),
    `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`,
  );
}

const assertClean = (mutate, opts) => assert.deepEqual(problems(mutate, opts), []);

test("stale parade checks fail in season past 7 days, through parade day and including day 21", () => {
  const check = (today, checked = "2027-01-01") => problems((m) => { runOf(m).checked = checked; }, { today });
  assert.deepEqual(check("2027-01-08"), []);
  assert.deepEqual(check("2027-01-16", "2027-01-09"), []);
  const [failure] = check("2027-01-16");
  assert.match(failure.problem, /Parade one.*2027-02-06.*2027-01-01.*org.*https:\/\/example.org/);
  assert.equal(check("2027-02-06").length, 1);
  assert.deepEqual(check("2027-02-07"), []);
  assertClean((m) => { ev(m).seasons[2027].runs = [run({ state: "cancelled" })]; }, { today: "2027-02-06" });
});

test("in season, 4 to 7 days old warns and 8 days old fails: warn 3, fail 7", () => {
  const warnings = [];
  const check = (checked) => problems((m) => { runOf(m).checked = checked; }, { today: "2027-01-16", warn: (message) => warnings.push(message) });
  assert.deepEqual(check("2027-01-13"), []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(check("2027-01-12"), []);
  assert.equal(warnings.length, 1);
  assert.deepEqual(check("2027-01-09"), []);
  assert.equal(warnings.length, 2);
  assert.equal(check("2027-01-08").length, 1);
  assert.equal(warnings.length, 2);
});

test("outside the season a nearby stale parade only warns", () => {
  const warnings = [];
  assertClean((m) => {
    Object.assign(runOf(m), { date: "2026-12-10", checked: "2026-11-01", slotException: "Early parade" });
  }, { today: "2026-11-30", warn: (message) => warnings.push(message) });
  assert.match(warnings.join(" "), /Parade one.*2026-12-10.*2026-11-01/);
});

test("the built model is clean", () => {
  assertClean();
});

test("the real model passes the checker", () => {
  assert.deepEqual(checkData(readModel(ROOT)), []);
});

test("never throws on junk", () => {
  for (const junk of [null, 5, "x", [], {}, { edition: [], regions: [], publishers: 3, organisers: null }, { regions: { r: null } }, { regions: { r: { events: {}, notices: 5, sources: [] } } }]) {
    assert.ok(checkData(junk).length > 0, JSON.stringify(junk));
  }
});

// ---- edition ---------------------------------------------------------------------------------
test("edition: S1 keys present", () => {
  assertProblem((m) => { delete m.edition.timeZone; }, "edition", "missing key timeZone");
  assertProblem((m) => { m.edition = []; }, "edition", "must be an object");
});

test("edition: states list each region folder once, in display order; regions is gone", () => {
  assertProblem((m) => { delete m.edition.states; }, "edition", "missing key states");
  assertProblem((m) => { m.edition.regions = ["r"]; }, "edition", "regions is replaced by states");
  assertProblem((m) => { m.edition.states = []; }, "edition", "states must be a non-empty list");
  assertProblem((m) => { m.edition.states[0].regions = []; }, "edition", "must be a non-empty list of region ids");
  assertProblem((m) => { m.edition.states[0].regions = ["r", "x"]; }, "edition", "lists x, which has no folder");
  assertProblem((m) => { m.edition.states[0].regions = ["r", "r"]; }, "edition", "region r must be in exactly one state (it is in 2)");
  assertProblem((m) => { m.edition.states.push({ id: "al", slug: "alabama", name: "Alabama", regions: ["r"] }); }, "edition", "region r must be in exactly one state");
  assertProblem((m) => { m.edition.states.push({ id: "ms", slug: "alabama", name: "Alabama", regions: [] }); }, "edition", "state id ms is used twice");
  assertProblem((m) => { m.edition.states[0].id = "MS"; }, "edition", "id must be two lowercase letters");
  assertProblem((m) => { m.edition.states[0].slug = "Mississippi"; }, "edition", "slug must be lowercase");
  assertProblem((m) => { m.edition.states[0].slug = "feed"; }, "edition", "slug feed is a path the site uses");
  assertProblem((m) => { m.edition.states[0].extra = 1; }, "edition", "unknown key extra");
  assertProblem((m) => { m.edition.oldPaths = { coast: "x" }; }, "edition", "oldPaths coast names x");
  assertProblem((m) => { m.edition.oldPaths = { mississippi: "r" }; }, "edition", "oldPaths mississippi is a state's address");
  assertClean((m) => { m.edition.oldPaths = { coast: "r" }; });
});

test("regions: state is the postal code of the state that lists it; slugs unique within a state and never reserved", () => {
  const two = () => model({ regions: [region({ id: "ms-a", slug: "a" }), region({ id: "ms-b", slug: "b" }), region({ id: "al-c", slug: "c" })], events: [series({ region: "ms-a" })] });
  const check = (mutate) => { const m = two(); mutate(m); return checkData(m); };
  const has = (found, where, text) => assert.ok(found.some((p) => p.where.includes(where) && p.problem.includes(text)), JSON.stringify(found));
  assert.deepEqual(check(() => {}).filter((p) => p.where.startsWith("regions") || p.where === "edition"), []);
  has(check((m) => { delete m.regions["ms-a"].region.state; }), "regions.ms-a", "needs a state");
  has(check((m) => { m.regions["ms-a"].region.state = "ms"; }), "regions.ms-a", "state must be two capital letters");
  has(check((m) => { m.regions["ms-a"].region.state = "AL"; }), "regions.ms-a", "does not match the id prefix");
  has(check((m) => { m.regions["ms-a"].region.state = "AL"; }), "regions.ms-a", "is not MS, the state that lists it");
  has(check((m) => { m.regions["ms-b"].region.slug = "a"; }), "regions", "slug a is used twice in Mississippi");
  assert.ok(!check((m) => { m.regions["al-c"].region.slug = "a"; }).some((p) => p.problem.includes("used twice")), "the same slug in two states is fine");
  has(check((m) => { m.regions["ms-a"].region.slug = "print"; }), "regions.ms-a", "slug print is a path the site uses");
  has(check((m) => { m.regions["ms-a"].region.slug = "alabama"; }), "regions", "state slug alabama is also a region slug");
});

test("edition: storagePrefix, calendars and kinds", () => {
  for (const bad of ["Mambo-", "mambo", "-x-", "", 5]) assertProblem((m) => { m.edition.storagePrefix = bad; }, "edition", "storagePrefix");
  assertProblem((m) => { m.edition.calendars = ["carnival", "lunar"]; }, "edition", "calendars");
  assertProblem((m) => { m.edition.calendars = "carnival"; }, "edition", "calendars");
  assertProblem((m) => { m.edition.kinds = []; }, "edition", "kinds must be a non-empty list");
});

// ---- regions ---------------------------------------------------------------------------------
test("regions: folder equals id, name and counties", () => {
  assertProblem((m) => { m.regions.r.region.id = "x"; }, "regions.r", "id must equal the folder");
  assertProblem((m) => { delete m.regions.r.region.name; }, "regions.r", "needs a name");
  assertProblem((m) => { m.regions.r.region.counties = []; }, "regions.r", "counties");
  assertProblem((m) => { m.regions.r.region.counties = ["A", 3]; }, "regions.r", "counties");
  assertProblem((m) => { m.regions.r.region = "x"; }, "regions.r", "not an object");
});

test("regions: places a sorted list of unique non-empty names; steward null or a string", () => {
  assertProblem((m) => { m.regions.r.region.places = ["Zed", "Town"]; }, "regions.r", "places must be sorted");
  assertProblem((m) => { m.regions.r.region.places = ["Town", "Town"]; }, "regions.r", "places must be unique");
  assertProblem((m) => { m.regions.r.region.places = ["", "Town"]; }, "regions.r", "places must be a list of names");
  assertProblem((m) => { m.regions.r.region.places = "Town"; }, "regions.r", "places must be a list of names");
  assertProblem((m) => { m.regions.r.region.steward = 5; }, "regions.r", "steward");
  assertClean((m) => { m.regions.r.region.steward = "City of Biloxi"; });
});

// ---- sources, publishers, organisers ---------------------------------------------------------
test("sources: name, kind, https url and a known publisher", () => {
  const src = (m) => m.regions.r.sources.org;
  assertProblem((m) => { delete src(m).name; }, "sources.org", "needs a name");
  assertProblem((m) => { src(m).kind = "blog"; }, "sources.org", "kind is not allowed");
  assertProblem((m) => { src(m).url = "http://example.org/"; }, "sources.org", "url must start with https://");
  assertProblem((m) => { src(m).publisher = "nobody"; }, "sources.org", "unknown publisher: nobody");
  assertProblem((m) => { src(m).publisher = "__proto__"; }, "sources.org", "unknown publisher");
});

test("sources: an id lives in one region only", () => {
  const two = model({ regions: [region(), region({ id: "s", slug: "s", places: [] })] });
  two.regions.s.sources.org = source();
  assert.ok(checkData(two).some((p) => p.where === "sources.org" && p.problem.includes("in two regions")));
});

test("publishers { name, url https }; organisers { name }", () => {
  assertProblem((m) => { delete m.publishers.example.name; }, "publishers.example", "needs a name");
  assertProblem((m) => { m.publishers.example.url = "http://example.org"; }, "publishers.example", "url must start with https://");
  assertProblem((m) => { m.publishers.example = "x"; }, "publishers.example", "not an object");
  assertProblem((m) => { m.organisers["krewe-one"].name = ""; }, "organisers.krewe-one", "needs a name");
  assertProblem((m) => { m.organisers = []; }, "organisers", "must be an object");
});

// ---- projected publishers ----------------------------------------------------------------------
// A publisher that lays dates out from usual days: its pages may be cited for route words only.
function projectedModel(over = {}) {
  const m = base();
  m.publishers.laid = { name: "Laid Out", url: "https://www.laid.example", projected: true };
  m.regions.r.sources.laid = source({ name: "Laid", kind: "tourism", url: "https://www.laid.example/parades/", publisher: "laid" });
  addId(m, { kind: "source", id: "laid", appeared: "2026-11-23" });
  addId(m, { kind: "publisher", id: "laid", appeared: "2026-11-23" });
  return Object.assign(m, over);
}
const projectedProblems = (mutate, opts) => {
  const m = projectedModel();
  if (mutate) mutate(m);
  return checkData(m, opts);
};

test("projected publisher: a clean model with one is clean", () => {
  assert.deepEqual(projectedProblems(), []);
});

test("projected publisher: a run citing it is a problem, confirmed or reported", () => {
  const found = projectedProblems((m) => { runOf(m).sources = ["org", "laid"]; });
  assert.ok(found.some((p) => p.where.includes("p1") && p.problem === "a run cites laid, whose publisher lays dates out from usual days; its dates are never evidence"), JSON.stringify(found));
  const reported = projectedProblems((m) => { Object.assign(runOf(m), { evidence: "reported", sources: ["laid"] }); });
  assert.ok(reported.some((p) => p.problem.includes("a run cites laid")), JSON.stringify(reported));
});

test("projected publisher: a route definition may read from it", () => {
  const f = routeFixture();
  f.m.publishers.laid = { name: "Laid Out", url: "https://www.laid.example", projected: true };
  f.m.regions.r.sources.laid = source({ name: "Laid", kind: "tourism", url: "https://www.laid.example/parades/", publisher: "laid" });
  addId(f.m, { kind: "source", id: "laid", appeared: "2026-11-23" });
  addId(f.m, { kind: "publisher", id: "laid", appeared: "2026-11-23" });
  f.routeDefs.routes.g["read from"] = ["org", "laid"];
  tracedNow(f);
  assert.deepEqual(checkData(f.m, { routeDefs: f.routeDefs, routeFiles: f.routeFiles }), []);
});

test("projected publisher: a notice citing it is a problem", () => {
  const found = projectedProblems((m) => {
    m.regions.r.notices.push(notice());
    m.regions.r.notices[0].sources = ["org", "laid"];
    addId(m, { kind: "notice", id: "n1", appeared: "2026-11-23" });
  });
  assert.ok(found.some((p) => p.where === "notices.n1" && p.problem === "a notice cites laid, whose publisher lays dates out from usual days; its dates are never evidence"), JSON.stringify(found));
});

test("projected publisher: a source on its site must name it", () => {
  const found = projectedProblems((m) => { m.regions.r.sources.org.url = "https://www.laid.example/news/"; });
  assert.ok(found.some((p) => p.where === "sources.org" && p.problem === "org is on laid.example and must name that publisher"), JSON.stringify(found));
  const apex = projectedProblems((m) => { m.regions.r.sources.org.url = "https://laid.example/news/"; });
  assert.ok(apex.some((p) => p.where === "sources.org" && p.problem === "org is on laid.example and must name that publisher"), JSON.stringify(apex));
  assert.deepEqual(projectedProblems((m) => { m.regions.r.sources.org.url = "https://other.example/"; }), []);
});

test("projected publisher: projected is true or absent", () => {
  assert.ok(projectedProblems((m) => { m.publishers.laid.projected = "yes"; }).some((p) => p.where === "publishers.laid" && p.problem === "projected must be true when given"));
});

test("projected publisher: every projected parser source has a projected publisher on its site", () => {
  const { publishers } = readModel(ROOT);
  for (const s of SOURCES.filter((x) => x.projected)) {
    const found = Object.values(publishers).some((p) => p.projected === true && new URL(p.url).origin === new URL(s.url).origin);
    assert.ok(found, `no projected publisher on ${new URL(s.url).origin} for parser source ${s.id}`);
  }
});

// ---- series ----------------------------------------------------------------------------------
test("series: id pattern, unique among series in all regions, region equals the folder", () => {
  assertProblem((m) => { ev(m, "p2").id = "p1"; ev(m, "p1").follows = null; }, "p1", "duplicate id");
  assertProblem((m) => { ev(m, "p2").id = "Bad_Id"; }, "Bad_Id", "id must be lowercase");
  const two = model({ regions: [region(), region({ id: "s", slug: "s" })], events: [series(), series({ region: "s" })] });
  assert.ok(checkData(two).some((p) => p.where === "p1" && p.problem === "duplicate id"));
  assertProblem((m) => { ev(m).region = "s"; }, "p1", "region must equal the folder: r");
});

test("series: was a list of ids, none present, none in two series", () => {
  assertClean((m) => { ev(m).was = ["old-p1"]; addId(m, { kind: "series", id: "old-p1", appeared: "2026-11-23" }); });
  assertProblem((m) => { ev(m).was = "old"; }, "p1", "was must be a list of ids");
  assertProblem((m) => { ev(m).was = ["Bad Id"]; }, "p1", "was must be a list of ids");
  assertProblem((m) => { ev(m).was = ["p2"]; }, "p1", "was names a present series: p2");
  assertProblem((m) => { ev(m).was = ["old"]; ev(m, "p2").was = ["old"]; }, "p2", "was old is also in another series");
});

test("series: kind in the edition's kinds; shape route; calendar in the edition's calendars", () => {
  assertProblem((m) => { ev(m).kind = "concert"; }, "p1", "kind concert is not in the edition's kinds");
  assertProblem((m) => { ev(m).shape = "area"; }, "p1", "shape area is not built yet");
  assertProblem((m) => { ev(m).shape = "venues"; }, "p1", "shape venues is not built yet");
  assertProblem((m) => { ev(m).shape = "blob"; }, "p1", "shape must be route");
  assertProblem((m) => { m.edition.calendars = ["civil"]; }, "p1", "calendar carnival is not in the edition's calendars");
  assertProblem((m) => { ev(m).calendar = "lunar"; }, "p1", "calendar lunar is not in the edition's calendars");
});

test("series: place in the region's places; organiser null or known", () => {
  assertProblem((m) => { ev(m).place = "Elsewhere"; }, "p1", "place is not in the region's places: Elsewhere");
  assertProblem((m) => { ev(m).organiser = "nobody"; }, "p1", "unknown organiser: nobody");
  assertProblem((m) => { ev(m).organiser = "Krewe One"; }, "p1", "unknown organiser");
});

test("series: keys in the S3 order, none unknown", () => {
  assertProblem((m) => { const e = ev(m); delete e.name; e.name = "Parade one"; }, "p1", "keys out of order");
  assertProblem((m) => { ev(m).city = "Town"; }, "p1", "unknown key city");
  assertProblem((m) => { delete ev(m).was; }, "p1", "missing key was");
});

test("series: counties and tags", () => {
  assertProblem((m) => { ev(m).counties = ["Z"]; }, "p1", "county not in region");
  assertProblem((m) => { ev(m).counties = []; }, "p1", "counties must be a non-empty list");
  assertProblem((m) => { ev(m).tags = ["day", "bogus"]; }, "p1", "unknown tag");
  assertProblem((m) => { ev(m).tags = ["day", "night"]; }, "p1", "exactly one of day or night");
  assertProblem((m) => { ev(m).tags = ["kids"]; }, "p1", "exactly one of day or night");
});

test("series: the slot resolves in every season from 1990 to 2100", () => {
  assertProblem((m) => { ev(m).slot = { type: "bogus" }; }, "p1", "slot does not resolve");
  assertProblem((m) => { ev(m).slot = { type: "nth-weekday", month: 1, n: 9, weekday: "sat" }; }, "p1", "slot does not resolve");
  // Feb 29 exists only in leap years; a fifth Saturday of February only some years.
  assertProblem((m) => { ev(m).slot = { type: "date", month: 2, day: 29 }; ev(m).seasons = {}; }, "p1", "slot does not resolve in 1990");
  assertProblem((m) => { ev(m).slot = { type: "nth-weekday", month: 2, n: 5, weekday: "sat" }; ev(m).seasons = {}; }, "p1", "slot does not resolve");
  assertClean((m) => { ev(m).slot = { type: "nth-weekday", month: 1, n: 4, weekday: "sat" }; ev(m).seasons = {}; });
});

test("series: usual time, follows and route", () => {
  assertProblem((m) => { ev(m).usualTime = "24:00"; }, "p1", "usualTime is not HH:MM");
  assertProblem((m) => { ev(m).usualTime = "9:00"; }, "p1", "usualTime is not HH:MM");
  assertProblem((m) => { ev(m, "p2").follows = "ghost"; }, "p2", "follows unknown series");
  assertProblem((m) => { ev(m, "p2").follows = "p2"; }, "p2", "follows itself");
  assertProblem((m) => { ev(m).route.status = "bogus"; }, "p1", "route.status is not allowed");
  assertProblem((m) => { ev(m).route.group = "g"; }, "p1", "route.group must be null");
  assertProblem((m) => { ev(m, "p2").route.group = null; }, "p2", "route.group must be null");
  assertProblem((m) => { ev(m).route = null; }, "p1", "route must be an object");
});

// ---- seasons and runs -------------------------------------------------------------------------
test("seasons: an object of four-digit seasons, each { runs, route?, follows? }", () => {
  assertProblem((m) => { ev(m).seasons = []; }, "p1", "seasons must be an object");
  assertProblem((m) => { ev(m).seasons.abc = ev(m).seasons["2027"]; delete ev(m).seasons["2027"]; }, "p1.seasons.abc", "season is not four digits");
  assertProblem((m) => { ev(m).seasons["2027"].extra = 1; }, "p1.seasons.2027", "unknown key extra");
  assertProblem((m) => { ev(m).seasons["2027"].runs = "x"; }, "p1.seasons.2027", "runs must be a list");
  assertProblem((m) => { ev(m).seasons["2027"] = 5; }, "p1.seasons.2027", "season is not an object");
});

test("seasons: runs [] only on a season with its own route or follows", () => {
  assertProblem((m) => { ev(m).seasons["2027"].runs = []; }, "p1.seasons.2027", "runs is empty");
  assertClean((m) => { ev(m).seasons["2027"] = { runs: [], follows: "p2" }; });
  assertClean((m) => { ev(m).seasons["2027"] = { runs: [], route: { status: "text", group: "g", note: "" } }; });
  assertProblem((m) => { ev(m).seasons["2027"] = { runs: [], follows: "ghost" }; }, "p1.seasons.2027", "follows unknown series");
  assertProblem((m) => { ev(m).seasons["2027"] = { runs: [], route: { status: "bogus", group: null } }; }, "p1.seasons.2027", "route.status is not allowed");
});

test("runs: keys in the S3 order, none unknown, the required ones present", () => {
  const w = "p1.seasons.2027.runs[0]";
  assertProblem((m) => { const r = runOf(m); delete r.date; r.date = "2027-02-06"; }, w, "keys out of order");
  assertProblem((m) => { runOf(m).status = "confirmed"; }, w, "unknown key status");
  assertProblem((m) => { delete runOf(m).time; }, w, "missing key time");
  assertProblem((m) => { ev(m).seasons["2027"].runs[0] = 5; }, w, "run is not an object");
});

test("runs: a scheduled run", () => {
  const w = "p1.seasons.2027.runs[0]";
  assertProblem((m) => { runOf(m).date = "2027-13-40"; }, w, "date is not a valid ISO date");
  assertProblem((m) => { runOf(m).date = null; }, w, "date is not a valid ISO date");
  assertProblem((m) => { runOf(m).time = "12:60"; }, w, "time is not HH:MM or null");
  assertProblem((m) => { runOf(m).evidence = "maybe"; }, w, "evidence is not confirmed or reported");
  assertProblem((m) => { runOf(m).sources = []; }, w, "needs at least one source");
  assertProblem((m) => { runOf(m).sources = ["ghost"]; }, w, "unknown source: ghost");
  assertProblem((m) => { runOf(m).sources = ["__proto__"]; }, w, "unknown source");
  assertProblem((m) => { runOf(m).checked = "yesterday"; }, w, "checked is not a valid ISO date");
  assertProblem((m) => { ev(m).seasons["2027"].runs[0] = run({ movedFrom: "2027-02-05" }); }, w, "movedFrom is allowed only on a moved or postponed run");
  assertClean((m) => { runOf(m).time = null; });
});

test("runs: confirmed needs an organiser, city or transit source", () => {
  assertProblem((m) => { runOf(m).sources = ["news"]; }, "p1", "confirmed needs");
  assertClean((m) => { runOf(m).sources = ["news"]; runOf(m).evidence = "reported"; });
});

test("runs: each state's rules", () => {
  const w = "p1.seasons.2027.runs[0]";
  const set = (over) => (m) => { ev(m).seasons["2027"].runs[0] = run(over); };
  assertProblem(set({ state: "rained-out" }), w, "state is not cancelled, moved, postponed or not-held");
  assertProblem(set({ state: "scheduled" }), w, "state is not cancelled, moved, postponed or not-held");
  // moved: a new date, and the old one that matches the slot
  assertClean(set({ date: "2027-02-07", state: "moved", movedFrom: "2027-02-06" }));
  assertProblem(set({ date: "2027-02-07", state: "moved" }), w, "movedFrom is not a valid ISO date");
  assertProblem(set({ date: "2027-02-06", state: "moved", movedFrom: "2027-02-06" }), w, "movedFrom must differ from date");
  assertProblem(set({ date: null, state: "moved", movedFrom: "2027-02-06" }), w, "date is not a valid ISO date");
  // postponed: no date, no time, the old date
  assertClean(set({ date: null, time: null, state: "postponed", movedFrom: "2027-02-06" }));
  assertProblem(set({ date: "2027-02-08", time: null, state: "postponed", movedFrom: "2027-02-06" }), w, "date must be null on a postponed run");
  assertProblem(set({ date: null, time: "12:00", state: "postponed", movedFrom: "2027-02-06" }), w, "time must be null on a postponed run");
  assertProblem(set({ date: null, time: null, state: "postponed" }), w, "movedFrom is not a valid ISO date");
  // cancelled: the cancelled date
  assertClean(set({ state: "cancelled" }));
  assertProblem(set({ state: "cancelled", movedFrom: "2027-02-05" }), w, "movedFrom is allowed only on a moved or postponed run");
  // not-held: no date, no time, the only run of its season
  assertClean(set({ date: null, time: null, state: "not-held" }));
  assertProblem(set({ time: null, state: "not-held" }), w, "date must be null on a not-held run");
  assertProblem(set({ date: null, state: "not-held" }), w, "time must be null on a not-held run");
  assertProblem((m) => {
    ev(m).seasons["2027"].runs = [run({ date: null, time: null, state: "not-held" }), run({ date: "2027-02-13", slotException: "a second day" })];
  }, "p1.seasons.2027", "a not-held run must be the only run of its season");
});

test("runs: the slot rule, the exception and the second-run rule", () => {
  const w = "p1.seasons.2027.runs[0]";
  assertProblem((m) => { runOf(m).date = "2027-02-07"; }, w, "date 2027-02-07 does not match slot (2027-02-06)");
  assertClean((m) => { runOf(m).date = "2027-02-07"; runOf(m).slotException = "moved for weather"; });
  assertProblem((m) => { ev(m).seasons["2027"].runs[0] = run({ state: "cancelled", date: "2027-02-07" }); }, w, "does not match slot");
  assertProblem((m) => { ev(m).seasons["2027"].runs[0] = run({ date: "2027-02-08", state: "moved", movedFrom: "2027-02-07" }); }, w, "movedFrom 2027-02-07 does not match slot");
  assertProblem((m) => { ev(m).seasons["2027"].runs[0] = run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-07" }); }, w, "does not match slot");
  for (const bad of ["", "   ", null, false, 0, true]) {
    assertProblem((m) => { runOf(m).date = "2027-02-07"; runOf(m).slotException = bad; }, w, "does not match slot");
    assertProblem((m) => { runOf(m).slotException = bad; }, w, "slotException must be a non-empty reason");
  }
  // a second run always carries a reason
  assertProblem((m) => { ev(m).seasons["2027"].runs.push(run({ date: "2027-02-13" })); }, "p1.seasons.2027.runs[1]", "a second run in a season needs a slotException");
  assertClean((m) => { ev(m).seasons["2027"].runs.push(run({ date: "2027-02-13", slotException: "a second day this year" })); });
});

test("retired: shape, and no written runs from its season on", () => {
  const retired = { since: "2028", note: "The krewe disbanded.", sources: ["org"], checked: "2026-11-23" };
  assertClean((m) => { ev(m).retired = retired; });
  assertProblem((m) => { ev(m).retired = { ...retired, since: "2027" }; }, "p1", "retired since 2027 but has runs written in 2027");
  assertProblem((m) => { ev(m).retired = { ...retired, since: "28" }; }, "p1", "retired.since is not four digits");
  assertProblem((m) => { ev(m).retired = { ...retired, note: "" }; }, "p1", "retired.note must be a non-empty string");
  assertProblem((m) => { ev(m).retired = { ...retired, sources: [] }; }, "p1", "retired needs at least one source");
  assertProblem((m) => { ev(m).retired = { ...retired, sources: ["ghost"] }; }, "p1", "unknown source: ghost");
  assertProblem((m) => { ev(m).retired = { ...retired, checked: "x" }; }, "p1", "retired.checked is not a valid ISO date");
  assertProblem((m) => { ev(m).retired = "yes"; }, "p1", "retired must be null or an object");
  assertProblem((m) => { ev(m).retired = { ...retired, extra: 1 }; }, "p1", "retired has an unknown key extra");
});

test("stray text is reported under the series id, or the item's own path", () => {
  assertProblem((m) => { ev(m).name = "Parade \u2014 one"; }, "p1", "em dash");
  assertProblem((m) => { ev(m).route.note = "word@word"; }, "p1", "@ sign");
  assertProblem((m) => { runOf(m).note = "call 12345678901"; }, "p1", "ten or more digits");
  assertProblem((m) => { m.regions.r.sources.org.name = "a \u2014 b"; }, "sources.org", "em dash");
  assertProblem((m) => { m.edition.tagline = "a@b"; }, "edition", "@ sign");
  assertClean((m) => { ev(m).route.note = "year 2027 and 123456789"; });
});

// ---- notices ---------------------------------------------------------------------------------
const withNotice = (over = {}, more = []) => base({ notices: [notice(over), ...more] });
const noticeProblems = (over, edit, opts) => {
  const m = withNotice(over);
  if (edit) edit(m);
  return checkData(m, opts);
};
const hasNotice = (found, expected) => found.some((p) => p.where.startsWith("notices") && p.problem.includes(expected));
const assertNotice = (over, expected, edit, opts) => {
  const found = noticeProblems(over, edit, opts);
  assert.ok(hasNotice(found, expected), `expected "${expected}", got ${JSON.stringify(found)}`);
};

test("notices: a good list is clean, and the list may be empty", () => {
  assert.deepEqual(checkData(withNotice()), []);
  assert.deepEqual(checkData(withNotice({ time: null })), []);
  assert.deepEqual(checkData(withNotice({ time: undefined }, [notice({ id: "n2", kind: "tow", season: "2026", events: ["p1", "p2"], time: undefined, sources: ["news"] })])), []);
});

test("notices: a list of objects with unique ids, in all regions", () => {
  assertNotice({}, "must be a list", (m) => { m.regions.r.notices = {}; });
  assertNotice({}, "not an object", (m) => { m.regions.r.notices = [5]; });
  assertNotice({ id: "Bad_Id" }, "id must be lowercase");
  assertNotice({}, "duplicate id", (m) => { m.regions.r.notices.push(structuredClone(m.regions.r.notices[0])); });
});

test("notices: S4 keys in order, none unknown", () => {
  assertNotice({}, "keys out of order", (m) => { const n = m.regions.r.notices[0]; delete n.kind; n.kind = "closure"; });
  assertNotice({ year: 2027 }, "unknown key year");
  assertNotice({ parades: ["p1"] }, "unknown key parades");
  assertNotice({}, "missing key season", (m) => { delete m.regions.r.notices[0].season; });
});

test("notices: kind, season, region and events", () => {
  assertNotice({ kind: "parking" }, "kind is not");
  for (const bad of ["27", 2027, "2027a"]) assertNotice({ season: bad }, "season must be four digits");
  assertNotice({}, "region must equal the folder: r", (m) => { m.regions.r.notices[0].region = "s"; });
  assertNotice({ events: [] }, "events must be a non-empty list");
  assertNotice({ events: ["nope"] }, "unknown event: nope");
  assertNotice({ events: ["p1", "p1"] }, "repeats event: p1");
  assertNotice({ events: ["__proto__"] }, "unknown event");
});

test("notices: places, in place of or beside events, each in the region's places", () => {
  assert.deepEqual(checkData(withNotice({ kind: "rule", events: undefined, time: undefined, places: ["Town"] })), []);
  assert.deepEqual(checkData(withNotice({ kind: "rule", time: undefined, places: ["Town"] })), []);
  assertNotice({ places: [] }, "places must be a non-empty list");
  const onlyTown = (m) => { m.regions.r.region.places = ["Town"]; };
  assertNotice({ places: ["Nowhere"] }, "place is not in the region's places: Nowhere", onlyTown);
  assertNotice({ places: ["Town", "Town"] }, "repeats place: Town");
  assertNotice({ places: ["Town"], events: [] }, "events must be a non-empty list when given");
});

test("notices: text, sources and checked", () => {
  assertNotice({ text: "" }, "text must be");
  assertNotice({ text: 5 }, "text must be");
  assertNotice({ text: "x".repeat(241) }, "text must be");
  assert.deepEqual(checkData(withNotice({ text: "x".repeat(240) })), []);
  assert.ok(checkData(withNotice({ text: `a ${String.fromCharCode(0x2014)} b` })).length > 0);
  assertNotice({ sources: [] }, "needs at least one source");
  assertNotice({ sources: ["nope"] }, "unknown source: nope");
  assertNotice({ checked: "2026-02-30" }, "checked is not a valid ISO date");
});

test("notices: time only on a closure, HH:MM or null, and not after the run's start", () => {
  assertNotice({ time: "25:00" }, "time is not HH:MM or null");
  assertNotice({ time: 900 }, "time is not HH:MM or null");
  assertNotice({ kind: "bus" }, "time is allowed only on a closure");
  // p1 starts at 12:00 in 2027
  assert.deepEqual(checkData(withNotice({ time: "12:00" })), []);
  assertNotice({ time: "12:01" }, "closure time 12:01 is later than the start 12:00 for p1");
  // p2 has no written run and no usual time: nothing to compare with
  assert.deepEqual(checkData(withNotice({ events: ["p2"], time: "23:00" })), []);
  // no written run: the usual time (p1 is 12:00)
  assertNotice({ season: "2030", time: "13:00" }, "later than the start");
  // a written run with no time: the usual time
  assertNotice({ time: "13:00" }, "later than the start", (m) => { runOf(m).time = null; });
  // a written time wins over the usual time
  assertNotice({ time: "11:30" }, "later than the start 11:00", (m) => { runOf(m).time = "11:00"; });
  // a season that does not run has no start to compare with
  assert.deepEqual(noticeProblems({ time: "13:00" }, (m) => {
    const r = runOf(m);
    ev(m).seasons["2027"].runs = [{ date: null, time: null, evidence: r.evidence, state: "not-held", sources: r.sources, checked: r.checked }];
  }), []);
  // a place reaches its series too
  assertNotice({ events: undefined, places: ["Town"], time: "12:30" }, "later than the start 12:00 for p1");
});

// ---- the ledger of ids -------------------------------------------------------------------------
test("ids: every id in the data has an entry of its kind", () => {
  for (const [kind, id] of [["series", "p1"], ["group", "g"], ["region", "r"], ["source", "org"], ["publisher", "example"], ["organiser", "krewe-one"]]) {
    assertProblem((m) => { m.ids = m.ids.filter((e) => !(e.kind === kind && e.id === id)); }, "ids", `${kind} ${id} has no entry`);
  }
  const m = withNotice();
  m.ids = m.ids.filter((e) => e.kind !== "notice");
  assert.ok(checkData(m).some((p) => p.problem.includes("notice n1 has no entry")));
  assertProblem((m) => { m.ids = null; }, "ids", "data/ids.json is missing");
});

test("ids: every entry resolves", () => {
  const add = addId;
  assertProblem((m) => add(m, { kind: "series", id: "ghost", appeared: "2026-11-23" }), "ids", "series ghost does not resolve");
  assertClean((m) => { ev(m).was = ["ghost"]; add(m, { kind: "series", id: "ghost", appeared: "2026-11-23" }); });
  assertClean((m) => add(m, { kind: "series", id: "ghost", appeared: "2026-11-23", resolves: "p1" }));
  assertProblem((m) => add(m, { kind: "series", id: "ghost", appeared: "2026-11-23", resolves: "nope" }), "ids", "series ghost does not resolve");
  assertClean((m) => add(m, { kind: "notice", id: "old", appeared: "2026-11-23", gone: "2026-12-01" }));
  assertClean((m) => add(m, { kind: "source", id: "old", appeared: "2026-11-23", gone: "2026-12-01" }));
});

test("ids: gone only for notice and source; entries well formed, sorted and unique", () => {
  assertProblem((m) => { m.ids.find((e) => e.kind === "series").gone = "2026-12-01"; }, "ids", "gone is allowed only for notice and source");
  assertProblem((m) => { m.ids.find((e) => e.kind === "source").gone = "soon"; }, "ids", "gone is not a valid ISO date");
  assertProblem((m) => { m.ids[0].appeared = "x"; }, "ids", "appeared is not a valid ISO date");
  assertProblem((m) => { m.ids[0].kind = "thing"; }, "ids", "kind is not");
  assertProblem((m) => { m.ids.reverse(); }, "ids", "not sorted by kind, then id");
  assertProblem((m) => { m.ids.push(structuredClone(m.ids.at(-1))); }, "ids", "listed twice");
  assertProblem((m) => { m.ids[0].extra = 1; }, "ids", "unknown key extra");
});

// ---- the season ledger ------------------------------------------------------------------------
const line = (over = {}) => ({ at: "2026-12-17T13:41:00Z", kind: "series", id: "p1", field: "evidence", from: "reported", to: "confirmed", sources: ["org"], by: "season-data-pr", ...over });
const jsonl = (...lines) => lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)) + "\n").join("");
const ledgerProblems = (text, name = "2027") => checkData(base(), { seasonLedgers: { [name]: text } }).filter((p) => p.where.startsWith("data/ledger/"));
const assertLedger = (text, where, expected, name) => {
  const found = ledgerProblems(text, name);
  assert.ok(found.some((p) => p.where === where && p.problem.includes(expected)), `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`);
};

test("season ledger: good lines pass, and no file is fine", () => {
  assert.deepEqual(ledgerProblems(jsonl(line(), line({ at: "2026-12-18T08:00:00-06:00", kind: "group", id: "g", field: "route", from: null, to: { status: "text" } }))), []);
  assert.deepEqual(ledgerProblems(""), []);
  assert.deepEqual(checkData(base(), { seasonLedgers: {} }), []);
});

test("season ledger: the file name is a four-digit season; the file ends with a newline", () => {
  assertLedger(jsonl(line()), "data/ledger/27.jsonl", "file name is not a four-digit season", "27");
  assertLedger(JSON.stringify(line()), "data/ledger/2027.jsonl", "does not end with a newline");
});

test("season ledger: each line is one JSON object with exactly the keys, in order", () => {
  const { by, ...noBy } = line();
  assertLedger(jsonl(noBy), "data/ledger/2027.jsonl:1", "keys must be exactly at, kind, id, field, from, to, sources, by");
  const { at, ...rest } = line();
  assertLedger(jsonl({ ...rest, at }), "data/ledger/2027.jsonl:1", "keys must be exactly");
  assertLedger(jsonl(line(), { ...line(), extra: 1 }), "data/ledger/2027.jsonl:2", "keys must be exactly");
  assertLedger(jsonl("{ not json"), "data/ledger/2027.jsonl:1", "not one JSON object");
  assertLedger(jsonl("[1]"), "data/ledger/2027.jsonl:1", "not one JSON object");
  assertLedger(jsonl(line(), ""), "data/ledger/2027.jsonl:2", "not one JSON object");
});

test("season ledger: at, kind, id, field, sources and by", () => {
  assertLedger(jsonl(line({ at: "2026-12-17" })), "data/ledger/2027.jsonl:1", "at is not an ISO time");
  assertLedger(jsonl(line(), line({ at: "2026-12-16T00:00:00Z" })), "data/ledger/2027.jsonl:2", "earlier than the line above");
  assertLedger(jsonl(line({ kind: "parade" })), "data/ledger/2027.jsonl:1", "kind is not series, group or notice");
  assertLedger(jsonl(line({ id: "ghost" })), "data/ledger/2027.jsonl:1", "series ghost has no entry in data/ids.json");
  assertLedger(jsonl(line({ kind: "group", id: "p1" })), "data/ledger/2027.jsonl:1", "group p1 has no entry");
  assertLedger(jsonl(line({ sources: ["ghost"] })), "data/ledger/2027.jsonl:1", "unknown source: ghost");
  assertLedger(jsonl(line({ sources: "org" })), "data/ledger/2027.jsonl:1", "sources must be a list");
  assertLedger(jsonl(line({ field: "" })), "data/ledger/2027.jsonl:1", "field must be a non-empty string");
  assertLedger(jsonl(line({ by: 5 })), "data/ledger/2027.jsonl:1", "by must be a non-empty string");
});

// ---- layout -----------------------------------------------------------------------------------
test("layout: each text equals formatJson of itself; CRLF line ends do not count", () => {
  const good = formatJson({ version: 1, list: [1, 2] });
  assert.deepEqual(checkData(base(), { texts: { "data/publishers.json": good } }), []);
  assert.deepEqual(checkData(base(), { texts: { "data/publishers.json": good.replaceAll("\n", "\r\n") } }), []);
  const found = checkData(base(), { texts: { "data/publishers.json": JSON.stringify({ version: 1 }) } });
  assert.deepEqual(found, [{ where: "data/publishers.json", problem: "not in the canonical layout; run node scripts/format-data.mjs" }]);
  assert.ok(checkData(base(), { texts: { "data/x.json": "{ bad" } }).some((p) => p.where === "data/x.json"));
  const m = base();
  m.texts = { "data/edition.json": "{}" };
  assert.ok(checkData(m).some((p) => p.where === "data/edition.json"), "the model's own texts are checked by default");
});

// ---- route definitions and traced files --------------------------------------------------------
function routeFixture() {
  const m = base();
  ev(m, "p2").route = { status: "map-seen", group: "g", note: "" };
  const def = {
    town: "Town", bbox: [30.38, -88.86, 30.44, -88.76], year: 2026, review: "unreviewed", directionKnown: true,
    start: { street: "A Street", cross: "B Street" }, legs: [{ along: "A Street", to: "C Street" }], "read from": ["org"], note: "",
  };
  const file = {
    type: "Feature",
    properties: { group: "g", year: 2026, lengthMiles: 1 },
    geometry: { type: "LineString", coordinates: [[-88.8, 30.4], [-88.79, 30.41]] },
  };
  return tracedNow({ m, routeDefs: { version: 1, routes: { g: def } }, routeFiles: { g: file } });
}
// The file as traced from the definition as it stands, with every layer worked out for it.
function tracedNow(f) {
  const hash = defHash(f.routeDefs.routes.g);
  Object.assign(f.routeFiles.g.properties, { defHash: hash, worked: { boxedIn: hash, lots: hash, sitDown: hash } });
  return f;
}
function routeProblems(mutate) {
  const f = routeFixture();
  mutate(f);
  return checkData(f.m, { routeDefs: f.routeDefs, routeFiles: f.routeFiles });
}
function assertRouteProblem(mutate, where, expected) {
  const found = routeProblems(mutate);
  assert.ok(found.some((p) => p.where.includes(where) && p.problem.includes(expected)), `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`);
}

test("routes: clean fixture, and skipped when not given", () => {
  assert.deepEqual(routeProblems(() => {}), []);
  assert.deepEqual(checkData(routeFixture().m), []);
});

test("routes: a map-seen group needs a definition unless pending", () => {
  assertRouteProblem((f) => { delete f.routeDefs.routes.g; delete f.routeFiles.g; }, "p2", "no route definition");
  assert.deepEqual(routeProblems((f) => { delete f.routeDefs.routes.g; delete f.routeFiles.g; f.routeDefs.pending = { g: "not traced yet" }; }), []);
  assert.deepEqual(routeProblems((f) => { ev(f.m, "p2").route.status = "text"; delete f.routeDefs.routes.g; delete f.routeFiles.g; }), []);
  // a season's own route counts too
  assertRouteProblem((f) => { ev(f.m).seasons["2027"].route = { status: "map-seen", group: "h", note: "" }; addId(f.m, { kind: "group", id: "h", appeared: "2026-11-23" }); }, "p1", "no route definition for group h");
});

test("routes: every definition is used by a series", () => {
  assertRouteProblem((f) => { f.routeDefs.routes.extra = { ...f.routeDefs.routes.g }; }, "extra", "not used by any series");
});

test("routes: definition shape", () => {
  assertRouteProblem((f) => { f.routeDefs.routes.g.bbox = [30.5, -88.86, 30.44, -88.76]; }, "g", "bbox");
  assertRouteProblem((f) => { f.routeDefs.routes.g.bbox = [30.38, -88.86]; }, "g", "bbox");
  assertRouteProblem((f) => { delete f.routeDefs.routes.g.start; }, "g", "start");
  assertRouteProblem((f) => { f.routeDefs.routes.g.legs = []; }, "g", "at least one leg");
  assertRouteProblem((f) => { f.routeDefs.routes.g.review = "maybe"; }, "g", "review");
  assertRouteProblem((f) => { f.routeDefs.routes.g["read from"] = ["nope"]; }, "g", "unknown source: nope");
});

test("routes: traced file", () => {
  assertRouteProblem((f) => { f.routeFiles.g.properties.defHash = "old"; }, "g", "stale, run trace-routes");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4]]; }, "g", "at least two points");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4], [-87, 30.41]]; }, "g", "outside the bbox");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4], [-88.8001, 30.4]]; }, "g", "length");
  for (const bad of [[[-88.8, 30.4], null], [[-88.8, 30.4], [1]], [[-88.8, 30.4], ["a", "b"]], [[-88.8, 30.4], [NaN, 30.4]]]) {
    assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = bad; }, "g", "coordinate");
  }
  assertRouteProblem((f) => { delete f.routeDefs.routes.g; }, "routes.g", "no definition for this route file");
  assert.ok(routeProblems((f) => { delete f.routeFiles.g.properties; }).length > 0);
  assert.ok(routeProblems((f) => { f.routeFiles.g = {}; }).length > 0);
});

test("routes: a traced line some layer was never worked out for fails, found or not", () => {
  for (const [layer, script] of [["boxedIn", "build-boxed-in"], ["lots", "build-lots"], ["sitDown", "build-sit-down"]]) {
    assertRouteProblem((f) => { delete f.routeFiles.g.properties.worked[layer]; }, "g", `${layer} not worked out for this line, run ${script}`);
    assertRouteProblem((f) => { f.routeFiles.g.properties.worked[layer] = "an older line"; }, "g", `${layer} not worked out`);
  }
});

test("routes: boxed-in streets and parking lots, when present", () => {
  const streets = [[[-88.8, 30.4], [-88.8, 30.41]]];
  const boxed = (over) => (f) => { f.routeFiles.g.properties.boxedIn = { streets, metres: 250, review: "unreviewed", ...over }; };
  assert.deepEqual(routeProblems(boxed({})), []);
  assertRouteProblem(boxed({ review: "maybe" }), "g", "boxedIn review");
  assertRouteProblem(boxed({ streets: [] }), "g", "boxedIn streets");
  assertRouteProblem(boxed({ metres: Infinity }), "g", "boxedIn metres");
  assertRouteProblem((f) => { f.routeFiles.g.properties.boxedIn = "yes"; }, "g", "boxedIn must be an object");
  const list = [{ id: 1, at: [-88.8, 30.4], name: "City Lot", metres: 220 }];
  const lots = (over) => (f) => { f.routeFiles.g.properties.lots = { list, review: "unreviewed", ...over }; };
  assert.deepEqual(routeProblems(lots({})), []);
  assertRouteProblem(lots({ review: "maybe" }), "g", "lots review");
  assertRouteProblem(lots({ list: [{ ...list[0], metres: 0 }] }), "g", "lots list");
  assertRouteProblem((f) => { f.routeFiles.g.properties.lots = "yes"; }, "g", "lots must be an object");
});

// ---- route history ------------------------------------------------------------------------------
const historyFile = (over = {}) => ({ type: "Feature", properties: { group: "g", year: 2026, ...over }, geometry: { type: "LineString", coordinates: [[-88.8, 30.4], [-88.79, 30.41]] } });
const historyProblems = (history) => checkData(base(), { history }).filter((p) => p.where.startsWith("routes/history"));

test("route history: a group in the ledger, the season in properties.year, a valid line", () => {
  assert.deepEqual(historyProblems({ "g.2026": historyFile() }), []);
  assert.ok(historyProblems({ "ghost.2026": historyFile({ group: "ghost" }) }).some((p) => p.problem.includes("group ghost has no entry")));
  assert.ok(historyProblems({ "g.2025": historyFile() }).some((p) => p.problem.includes("properties.year must be 2025")));
  assert.ok(historyProblems({ "g.26": historyFile() }).some((p) => p.problem.includes("name must be <group>.<season>")));
  const short = historyFile();
  short.geometry.coordinates = [[-88.8, 30.4]];
  assert.ok(historyProblems({ "g.2026": short }).some((p) => p.problem.includes("at least two points")));
  assert.ok(historyProblems({ "g.2026": null }).length > 0);
});

// ---- closure shapes -------------------------------------------------------------------------------
const goodDraw = [{ along: "Beach Boulevard", from: "Porter Avenue", to: "Caillavet Street" }, { on: "Howard Avenue", at: "Bellman Street" }];
const tracedFor = (draw, over = {}) => ({ closures: { n1: { lines: [], points: [], defHash: defHash(draw), review: "unreviewed", ...over } } });

test("draw: a good draw with a matching traced entry is clean; shape rules; a stale trace", () => {
  assert.deepEqual(checkData(withNotice({ draw: goodDraw }), { closures: tracedFor(goodDraw) }), []);
  assert.ok(hasNotice(checkData(withNotice({ kind: "tow", time: undefined, draw: goodDraw })), "draw is allowed only on a closure"));
  assert.ok(hasNotice(checkData(withNotice({ draw: [] })), "draw must be a non-empty list"));
  assert.ok(hasNotice(checkData(withNotice({ draw: [5] })), "draw[0]"));
  assert.ok(hasNotice(checkData(withNotice({ draw: [{ on: "A", at: "B", to: "C" }] })), "draw[0]"));
  assert.ok(hasNotice(checkData(withNotice({ draw: goodDraw }), { closures: { closures: {} } }), "scripts/trace-closures.mjs"));
  assert.ok(hasNotice(checkData(withNotice({ draw: goodDraw }), { closures: tracedFor(goodDraw, { defHash: "0000" }) }), "scripts/trace-closures.mjs"));
});

test("the real notices that carry draw all have traced entries", () => {
  const closures = JSON.parse(readFileSync(new URL("../data/closures.json", import.meta.url), "utf8"));
  const real = readModel(ROOT);
  assert.deepEqual(checkData(real, { closures }).filter((p) => p.where.startsWith("notices")), []);
  assert.ok(Object.values(real.regions).some((r) => r.notices.some((n) => n.draw)));
});

// ---- drive times ----------------------------------------------------------------------------------
function driveFixture() {
  const m = base();
  ev(m, "p2").place = "Other and Third";
  m.regions.r.region.places = ["Other and Third", "Town"];
  const dt = {
    built: "2026-11-24", method: "Shortest road route at typical speeds, no traffic.", attribution: "(c) OpenStreetMap contributors",
    towns: { Town: [-89, 30], Other: [-88.9, 30.1] }, pairs: { "Other|Town": { miles: 12.3, minutes: 25 } },
  };
  return { m, dt };
}
const driveProblems = (mutate) => {
  const { m, dt } = driveFixture();
  mutate(dt, m);
  return checkData(m, { driveTimes: dt });
};

test("drive times: absent is fine, a full table is clean (a place written A and B uses A)", () => {
  assert.deepEqual(checkData(driveFixture().m), []);
  assert.deepEqual(driveProblems(() => {}), []);
});

test("drive times: a missing pair is named; entries need positive numbers; junk is reported", () => {
  assert.ok(driveProblems((dt) => delete dt.pairs["Other|Town"]).some((p) => p.where === "drive-times.pairs" && p.problem.includes("Other|Town")));
  for (const bad of [{ miles: 0, minutes: 25 }, { miles: "3", minutes: 5 }, null]) {
    assert.ok(driveProblems((dt) => (dt.pairs["Other|Town"] = bad)).some((p) => p.where.includes("Other|Town")), JSON.stringify(bad));
  }
  assert.ok(checkData(driveFixture().m, { driveTimes: [] }).length > 0);
});

test("drive times: towns pair up within a region only", () => {
  const m = model({ regions: [region(), region({ id: "s", slug: "s" })], events: [series(), series({ id: "q1", region: "s", place: "Far" })] });
  const dt = { towns: {}, pairs: {} };
  assert.deepEqual(checkData(m, { driveTimes: dt }), []);
});

const watchNote = (over = {}) => ({ key: "p1@2027-02-06", source: "org", url: "https://example.org/", changed: "2027-02-01", words: "changed", ...over });
const watchFile = (notes, over = {}) => ({ version: 1, generated: "2027-02-01T13:20:00.000Z", notes, ...over });
const watchProblems = (watch) => checkData(base(), { watch }).filter((p) => p.where.startsWith("data/watch.json"));

test("watch file: good notes pass, an empty file passes, and no file is fine", () => {
  assert.deepEqual(watchProblems(watchFile([watchNote(), watchNote({ source: "news", url: "https://example.com/", words: "cancel" })])), []);
  assert.deepEqual(watchProblems({ version: 1, generated: null, notes: [] }), []);
  assert.deepEqual(checkData(base(), {}), []);
});

test("watch file: an unknown key, an unknown source, an http address, a bad date or unknown words is a problem", () => {
  const each = [
    [watchNote({ key: "nobody@2027-02-06" }), "unknown series"],
    [watchNote({ key: "p1@2027-02-30" }), "key must be"],
    [watchNote({ key: "p1" }), "key must be"],
    [watchNote({ source: "nowhere" }), "unknown source"],
    [watchNote({ url: "http://example.org/" }), "https://"],
    [watchNote({ changed: "2027-02-30" }), "changed"],
    [watchNote({ changed: "Feb 1" }), "changed"],
    [watchNote({ words: "cancelled" }), "words"],
  ];
  for (const [note, expected] of each) {
    const found = watchProblems(watchFile([note]));
    assert.ok(found.some((p) => p.problem.includes(expected)), `expected "${expected}" for ${JSON.stringify(note)}, got ${JSON.stringify(found)}`);
  }
});

test("watch file: a note on a date the data no longer holds passes, so moving a run never fails on the bot's file", () => {
  assert.deepEqual(watchProblems(watchFile([watchNote({ key: "p1@2027-02-13" })])), []);
});

test("watch file: the shape is checked", () => {
  assert.ok(watchProblems(watchFile([], { version: 2 })).length > 0);
  assert.ok(watchProblems(watchFile([], { generated: "yesterday" })).length > 0);
  assert.ok(watchProblems(watchFile("none")).length > 0);
  assert.ok(watchProblems(watchFile([{ ...watchNote(), extra: 1 }])).length > 0);
});
