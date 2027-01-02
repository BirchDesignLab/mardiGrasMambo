import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { regionChoice, pickable, regionSpan, regionByPath, regionGroups, regionPath } from "../lib/regions.mjs";
import { regionData, regionRoutes, regionDriveTimes, regionClosures, regionsIndex } from "../lib/region-split.mjs";
import { groupRegions, readPerRegion, regionAt, regionOfBox, regionOfLine, extractUrl, stateFileUrl } from "../lib/region-files.mjs";
import { parseHash, regionHash } from "../lib/links.mjs";
import { regionsView, listView } from "../lib/views.mjs";
import { seasonRoutes, seasonsOf } from "../lib/occurrences.mjs";
import { checkData } from "../lib/check-data.mjs";
import { model, notice, region, run, series } from "./fixtures/build.mjs";
import { flat, readModel } from "../lib/data-files.mjs";

const regions = [
  { id: "ms-coast", slug: "coast", name: "Mississippi Gulf Coast", count: 27, first: "2027-01-02", last: "2027-02-14" },
  { id: "la-nola", slug: "nola", name: "New Orleans area", count: 57, first: "2027-01-06", last: "2027-02-09" },
  { id: "al-mobile", slug: "mobile", name: "Mobile and Baldwin County", count: 0, first: null, last: null },
];

test("regionChoice: the address, then a parade's region, then home, then the only one", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, regions, home: "la-nola" }), { id: "la-nola", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, paradeRegion: "la-nola", regions, home: "la-nola" }), { id: "la-nola", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "list" }, regions, home: "ms-coast" }), { id: "ms-coast", via: "home" });
  assert.equal(regionChoice({ route: { view: "list" }, regions }), null); // two to pick from: the picker
  assert.deepEqual(regionChoice({ route: { view: "list" }, regions: regions.slice(0, 1) }), { id: "ms-coast", via: "only" });
  assert.deepEqual(regionChoice({ route: { view: "list" }, regions: regions.slice(0, 1), home: "ms-coast" }), { id: "ms-coast", via: "home" });
});

test("regionChoice: a tap in the picker is a pick, even of the home region", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, regions, home: "ms-coast", picked: "nola" }), { id: "la-nola", via: "pick" });
  assert.deepEqual(regionChoice({ route: { view: "list", region: "coast" }, regions, home: "ms-coast", picked: "coast" }), { id: "ms-coast", via: "pick" });
  // A pick of one place does not make another address a pick.
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, regions, home: "ms-coast", picked: "coast" }), { id: "la-nola", via: "link" });
});

test("regionChoice: a link to another place is a link, never home, and lasts for the visit", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, regions, home: "ms-coast" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, paradeRegion: "la-nola", regions, home: "ms-coast" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, paradeRegion: "la-nola", regions }), { id: "la-nola", via: "link" });
  // Moving about inside the linked place keeps it; going back home ends it.
  assert.deepEqual(regionChoice({ route: { view: "today" }, regions, home: "ms-coast", visiting: "la-nola" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "list", region: "coast" }, regions, home: "ms-coast", visiting: "la-nola" }), { id: "ms-coast", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "second-liners" }, paradeRegion: "ms-coast", regions, home: "ms-coast", visiting: "la-nola" }), { id: "ms-coast", via: "home" });
});

test("regionChoice: a region with no parades, or an unknown name, does not count", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "mobile" }, regions, home: "ms-coast" }), { id: "ms-coast", via: "home" });
  assert.equal(regionChoice({ route: { view: "list", region: "nowhere" }, regions, home: "al-mobile" }), null);
  assert.equal(regionChoice({ route: { view: "list" }, regions, visiting: "al-mobile" }), null);
  assert.deepEqual(pickable(regions).map((r) => r.id), ["ms-coast", "la-nola"]);
  assert.equal(regionByPath(regions, "nola").id, "la-nola");
});

test("regionSpan reads as month and day", () => {
  assert.equal(regionSpan(regions[0]), "Jan 2 to Feb 14");
  assert.equal(regionSpan({ first: "2027-02-09", last: "2027-02-09" }), "Feb 9");
  assert.equal(regionSpan(regions[2]), "");
});

test("links: #/r/<slug> is a region's list, #/regions the picker", () => {
  assert.deepEqual(parseHash("#/r/nola"), { view: "list", region: "nola" });
  assert.deepEqual(parseHash("#/regions"), { view: "regions" });
  assert.deepEqual(parseHash("#/r/Bad Slug"), { view: "list" });
  assert.equal(regionHash("mobile"), "#/r/mobile");
});

test("views: the picker lists places with counts and spans; the list takes the region's title", () => {
  const h = regionsView({ regions: pickable(regions), current: "la-nola", config: { name: "Mardi Gras Mambo" } });
  assert.match(h, /href="#\/r\/coast\/towns"/);
  assert.match(h, /57 parades · Jan 6 to Feb 9/);
  assert.match(h, /href="#\/r\/nola\/towns" aria-current="true"/);
  assert.doesNotMatch(h, /Mobile and Baldwin/);
  const l = listView({ rows: [], cities: [], tags: [], filters: { city: null, tags: [], showPast: false }, year: 2027, config: {}, title: "Every parade in the New Orleans area", otherRegions: true });
  assert.match(l, /Every parade in the New Orleans area, 2027/);
  assert.match(l, /href="#\/regions"/);
});

const data = flat(model({
  regions: [region({ id: "a", name: "A", counties: ["X"], slug: "a", title: undefined }), region({ id: "b", name: "B", counties: ["Y"], slug: "b", title: undefined })],
  sources: { s1: { name: "1" }, s2: { name: "2" }, s3: { name: "3" } },
  organisers: { k1: { name: "Krewe One" }, k2: { name: "Krewe Two" } },
  events: [
    series({ id: "p1", region: "a", place: "Town", organiser: "k1", route: { status: "text", group: "g1", note: "" }, usualTime: null, seasons: { 2027: { runs: [run({ date: "2027-02-06", time: null, sources: ["s1"], checked: "2026-12-09" })] } } }),
    series({ id: "p2", region: "b", place: "Other", organiser: "k2", slot: { type: "offset", days: -1 }, route: { status: "text", group: "g2", note: "" }, usualTime: null, seasons: { 2027: { runs: [run({ date: "2027-02-08", time: null, evidence: "reported", sources: ["s2"], checked: "2026-12-09" })] } } }),
  ],
  notices: [notice({ id: "n1", region: "a", events: ["p1"], sources: ["s3"] }), notice({ id: "n2", region: "b", events: ["p2"], sources: [] })],
}));

test("regionData keeps the region's series, the notices naming them and only the sources and organisers they cite", () => {
  const a = regionData(data, "a");
  assert.deepEqual(Object.keys(a), ["version", "region", "events", "notices", "sources", "organisers"]);
  assert.equal(a.version, 1);
  assert.equal(a.region.id, "a");
  assert.deepEqual(a.events.map((p) => p.id), ["p1"]);
  assert.deepEqual(a.notices.map((n) => n.id), ["n1"]);
  assert.deepEqual(Object.keys(a.sources), ["s1", "s3"]);
  assert.deepEqual(a.organisers, { k1: { name: "Krewe One" } });
  assert.deepEqual(Object.keys(regionRoutes({ g1: {}, g2: {} }, a.events)), ["g1"]);
  assert.deepEqual(regionDriveTimes({ towns: { Town: [0, 0], Other: [1, 1] }, pairs: { "Other|Town": {} } }, a.events).towns, { Town: [0, 0] });
  assert.equal(regionDriveTimes({ towns: { Other: [1, 1] }, pairs: {} }, a.events), undefined);
  assert.deepEqual(Object.keys(regionClosures({ closures: { n1: {}, n2: {} } }, a.notices).closures), ["n1"]);
});

test("regionData with the build's day: a dated parade leaves last season's runs behind; one still expected, called off or retired keeps them", () => {
  const ran = { date: "2026-02-07", time: null, evidence: "confirmed", sources: ["s-2026"], checked: "2026-02-01" };
  const now = { date: "2027-01-30", time: null, evidence: "confirmed", sources: ["s-2027"], checked: "2026-12-01" };
  const series = (id, seasons, more) => ({ id, name: id, region: "a", place: "A", calendar: "carnival", slot: { type: "offset", days: -10 }, usualTime: null, retired: null, route: { status: "none", group: null, note: "" }, seasons, ...more });
  const past = { 2026: { runs: [ran], route: { status: "text", group: "g", note: "" } } };
  const d = { events: [
    series("dated", { ...past, 2027: { runs: [now] } }),
    series("expected", { 2026: { runs: [ran] } }),
    series("called-off", { 2026: { runs: [ran] }, 2027: { runs: [{ ...now, state: "cancelled" }] } }),
    series("retired", { 2026: { runs: [ran] }, 2027: { runs: [now] } }, { retired: { since: "2027", sources: [] } }),
    series("next-year-too", { 2027: { runs: [now] }, 2028: { runs: [{ ...now, date: "2028-02-19" }] } }),
  ], sources: { "s-2026": {}, "s-2027": {} } };
  const seasons = (day) => Object.fromEntries(regionData(d, "a", day).events.map((e) => [e.id, [...seasonsOf(e), ...seasonRoutes(e).map(([y]) => y + " route")].sort()]));
  assert.deepEqual(seasons("2027-01-02"), { dated: ["2026 route", "2027"], expected: ["2026"], "called-off": ["2026", "2027"], retired: ["2026", "2027"], "next-year-too": ["2027", "2028"] });
  assert.deepEqual(seasons(undefined).dated, ["2026", "2026 route", "2027"], "without a day everything stays");
  const only = { ...d, events: [series("dated", { 2026: { runs: [ran] }, 2027: { runs: [now] } })] };
  assert.deepEqual(Object.keys(regionData(only, "a", "2027-01-02").sources), ["s-2027"], "a source only the past run cites stays behind too");
});

test("regionData: a notice for a place reaches the phone as that place's series in the region", () => {
  const d = { ...data, notices: [notice({ id: "c1", region: "a", events: undefined, places: ["Town"], sources: ["s3"] }), notice({ id: "c2", region: "b", events: undefined, places: ["Other"], sources: [] })] };
  const a = regionData(d, "a");
  assert.deepEqual(a.notices.map(({ id, events, places }) => ({ id, events, places })), [{ id: "c1", events: ["p1"], places: undefined }]);
});

test("regionData: krewe cards and business entries go with their series; sources they cite come too", () => {
  const d = {
    ...data,
    kreweCards: [{ event: "p1", season: "2027", sources: ["s2"] }, { event: "p2", season: "2027", sources: [] }],
    openDuring: [{ id: "cafe", season: "2027", events: ["p2", "p1"], sources: [] }, { id: "bar", season: "2027", events: ["p2"], sources: [] }],
  };
  const a = regionData(d, "a");
  assert.deepEqual(a.kreweCards.map((c) => c.event), ["p1"]);
  assert.deepEqual(a.openDuring.map((o) => o.id), ["cafe"]);
  assert.deepEqual(Object.keys(a.sources), ["s1", "s2", "s3"]);
  assert.ok(!("kreweCards" in regionData(data, "a")));
});

test("regionRoutes: every route group any season of a series uses", () => {
  const own = { ...data.events[0], seasons: { 2026: { runs: [run({ date: "2026-02-14" })], route: { status: "text", group: "g-old", note: "" } }, 2027: { runs: [run()] } } };
  assert.deepEqual(Object.keys(regionRoutes({ g1: {}, g2: {}, "g-old": {} }, [own])), ["g1", "g-old"]);
});

test("regionRoutes: a season with no runs but its own route still counts", () => {
  const own = { ...data.events[0], seasons: { 2027: { runs: [run()] }, 2028: { runs: [], route: { status: "text", group: "g-next", note: "" } } } };
  assert.deepEqual(Object.keys(regionRoutes({ g1: {}, g2: {}, "g-next": {} }, [own])), ["g1", "g-next"]);
});

test("regionsIndex: every region with its count and span, without the parade index", () => {
  const idx = regionsIndex(data, "2027", ["a"]);
  assert.equal(idx.season, "2027");
  assert.deepEqual(Object.keys(idx).sort(), ["regions", "season", "states"]);
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count, r.first, r.map, r.title]), [["a", 1, "2027-02-06", true, "Every parade in A"], ["b", 1, "2027-02-08", false, "Every parade in B"]]);
});

test("regionsIndex: a region's towns, the most parades first, then A to Z, with no town whose parade is off", () => {
  const at = (id, place, state = "scheduled") => ({ ...data.events[0], id, place, seasons: { 2027: { runs: [run({ date: "2027-02-06", state })] } } });
  const { regions } = regionsIndex({ ...data, events: [at("x1", "Pass Christian"), at("x2", "Biloxi"), at("x3", "Waveland"), at("x4", "Waveland"), at("x5", "Lizana", "cancelled")] }, "2027");
  assert.equal(regions.find((r) => r.id === "a").towns, "Waveland|Biloxi|Pass Christian");
  assert.equal(regions.find((r) => r.id === "b").towns, undefined);
});

test("regionsIndex: the count and span are the rolling runs only", () => {
  const d = { ...data, events: data.events.map((e) => (e.id === "p2" ? { ...e, seasons: { 2027: { runs: [run({ date: "2027-02-08", time: null, state: "cancelled" })] } } } : e)) };
  const idx = regionsIndex(d, "2027");
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count, r.first, r.last]), [["a", 1, "2027-02-06", "2027-02-06"], ["b", 0, null, null]]);
});

test("regions by state: each region's path is its state's slug and its own; the index lists the states in order", () => {
  const m = model({ regions: [region({ id: "ms-a", slug: "a" }), region({ id: "la-b", slug: "b" }), region({ id: "al-c", slug: "north" }), region({ id: "la-d", slug: "north" })],
    events: [series({ id: "p1", region: "ms-a" }), series({ id: "p2", region: "la-b", place: "Town" }), series({ id: "p3", region: "la-d", place: "Town" })],
    edition: undefined });
  m.edition.states = [
    { id: "la", slug: "louisiana", name: "Louisiana", regions: ["la-b", "la-d"] },
    { id: "ms", slug: "mississippi", name: "Mississippi", regions: ["ms-a"] },
    { id: "al", slug: "alabama", name: "Alabama", regions: ["al-c"] },
  ];
  const d = flat(m);
  assert.deepEqual(Object.keys(d.regions), ["la-b", "la-d", "ms-a", "al-c"], "page order: states, then regions within");
  assert.deepEqual(Object.values(d.regions).map(regionPath), ["louisiana/b", "louisiana/north", "mississippi/a", "alabama/north"]);
  const idx = regionsIndex(d, "2027");
  assert.deepEqual(idx.regions.map((r) => [r.id, r.state, r.path]), [["la-b", "LA", "louisiana/b"], ["la-d", "LA", "louisiana/north"], ["ms-a", "MS", "mississippi/a"], ["al-c", "AL", "alabama/north"]]);
  assert.deepEqual(idx.states.map((s) => [s.slug, s.regions, s.count]), [["louisiana", ["la-b", "la-d"], 2], ["mississippi", ["ms-a"], 1], ["alabama", ["al-c"], 0]]);
  assert.deepEqual(idx.regions.find((r) => r.id === "al-c").box, [-89.75, 30.1, -88.35, 30.75], "no drawn route: the region's bbox, west south east north");
  const groups = regionGroups(idx.states, pickable(idx.regions));
  assert.deepEqual(groups.map((g) => [g.state.name, g.regions.map((r) => r.id)]), [["Louisiana", ["la-b", "la-d"]], ["Mississippi", ["ms-a"]]], "a state with nothing to pick has no heading");
  assert.deepEqual(regionGroups([], idx.regions).map((g) => [g.state, g.regions.length]), [[null, 4]]);
  assert.equal(checkData(m).filter((p) => p.where.startsWith("regions") || p.where === "edition").length, 0, "the same slug in two states is fine");
});

test("picker: the states first; #/s/<state> shows that state's regions only, with the way back", () => {
  const rs = [
    { id: "la-b", slug: "b", path: "louisiana/b", name: "B place", count: 2 },
    { id: "ms-a", slug: "a", path: "mississippi/a", name: "A place", count: 1 },
  ];
  const states = [{ id: "la", slug: "louisiana", name: "Louisiana", regions: ["la-b"] }, { id: "ms", slug: "mississippi", name: "Mississippi", regions: ["ms-a"] }];
  const all = regionsView({ regions: rs, states, config: { name: "Mambo" } });
  assert.match(all, /href="#\/s\/louisiana"/);
  assert.match(all, /href="#\/s\/mississippi"/);
  assert.doesNotMatch(all, /region-pick/);
  assert.ok(all.indexOf("Louisiana") < all.indexOf("Mississippi"));
  const one = regionsView({ regions: rs, states, state: "mississippi", config: { name: "Mambo" } });
  assert.match(one, /<h1>Mississippi<\/h1>/);
  assert.match(one, /class="region-pick choice" href="#\/r\/mississippi\/a\/towns"/);
  assert.doesNotMatch(one, /louisiana\/b/);
  assert.match(one, /href="#\/regions"[^>]*>[^<]*All states/);
  assert.match(regionsView({ regions: rs, states, state: "nowhere", config: { name: "Mambo" } }), /Louisiana[\s\S]*Mississippi/, "an unknown state shows the states");
});

test("region-files: a route takes its parade's region before any box", () => {
  const events = [series({ id: "a", region: "la-nola", route: { status: "text", group: "picayune", note: "" } }), series({ id: "b", region: "ms-coast", route: { status: "text", group: "picayune", note: "" } })];
  assert.deepEqual(groupRegions(events), { picayune: "la-nola" }, "the first series that uses a group names its region");
  const regions = { "ms-coast": { bbox: [30, -90, 31, -89], osm: "x.osm.pbf" }, "la-nola": { bbox: [30, -90, 31, -89], osm: "y.osm.pbf" } };
  const routes = [{ file: "picayune.geojson", feature: { geometry: { coordinates: [[-89.5, 30.5]] } } }];
  const seen = [];
  assert.throws(() => readPerRegion("C:/nowhere/", routes, regions, 1, (s, b, id) => seen.push(id), null, groupRegions(events)), /state file for la-nola not found/);
  assert.throws(() => readPerRegion("C:/nowhere/", routes, regions, 1, () => {}, null, {}), /state file for ms-coast not found/, "no parade: the first box that holds it");
});

test("region-files: a box, a point or a line belongs to the region holding it", () => {
  const real = flat(readModel(fileURLToPath(new URL("..", import.meta.url)))).regions;
  assert.equal(regionAt([30.396, -88.885], real), "ms-coast"); // Biloxi
  assert.equal(regionAt([29.951, -90.071], real), "la-nola"); // New Orleans
  assert.equal(regionAt([30.694, -88.043], real), "al-mobile"); // Mobile
  assert.equal(regionAt([32.3, -90.18], real), null); // Jackson, Mississippi
  assert.equal(regionOfBox([30.38, -88.93, 30.42, -88.86], real), "ms-coast");
  assert.equal(regionOfLine([[-90.07, 29.95], [-90.08, 29.93]], real), "la-nola");
  assert.match(extractUrl("C:/repo/", "la-nola").href, /\.cache\/osm\/streets-la-nola\.json$/);
  assert.match(stateFileUrl(new URL("file:///repo/"), real["al-mobile"]).href, /alabama-latest\.osm\.pbf$/);
});

function has(mutate, where, expected) {
  const m = model();
  mutate(m);
  const found = checkData(m);
  assert.ok(found.some((p) => p.where.includes(where) && p.problem.includes(expected)), `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`);
}

test("check-data: region slug, box and state file are checked, and slugs are unique", () => {
  const two = model({ regions: [region(), region({ id: "s", slug: "r", places: [] })] });
  assert.ok(checkData(two).some((p) => p.problem === "slug r is used twice in Mississippi"));
  has((m) => { m.regions.r.region.slug = "Not Ok"; }, "regions.r", "slug must be lowercase");
  has((m) => { m.regions.r.region.bbox = [31, -88, 30, -87]; }, "regions.r", "bbox must be");
  has((m) => { m.regions.r.region.osm = "x.zip"; }, "regions.r", "osm must be a state file name");
});
