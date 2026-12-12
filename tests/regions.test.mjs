import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { regionChoice, pickable, regionSpan, regionBySlug } from "../lib/regions.mjs";
import { regionData, regionRoutes, regionDriveTimes, regionClosures, regionsIndex } from "../lib/region-split.mjs";
import { regionAt, regionOfBox, regionOfLine, extractUrl, stateFileUrl } from "../lib/region-files.mjs";
import { parseHash, regionHash } from "../lib/links.mjs";
import { regionsView, listView } from "../lib/views.mjs";
import { checkData } from "../lib/check-data.mjs";
import { model, notice, region, run, series } from "./fixtures/build.mjs";
import { flat, readModel } from "../lib/data-files.mjs";

const regions = [
  { id: "ms-coast", slug: "coast", name: "Mississippi Gulf Coast", count: 27, first: "2027-01-02", last: "2027-02-14" },
  { id: "la-nola", slug: "nola", name: "New Orleans area", count: 57, first: "2027-01-06", last: "2027-02-09" },
  { id: "al-mobile", slug: "mobile", name: "Mobile and Baldwin County", count: 0, first: null, last: null },
];
const index = { "second-liners": "ms-coast", rex: "la-nola" };

test("regionChoice: the address, then a parade's region, then home, then the only one", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, index, regions, home: "la-nola" }), { id: "la-nola", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, index, regions, home: "la-nola" }), { id: "la-nola", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "list" }, index, regions, home: "ms-coast" }), { id: "ms-coast", via: "home" });
  assert.equal(regionChoice({ route: { view: "list" }, index, regions }), null); // two to pick from: the picker
  assert.deepEqual(regionChoice({ route: { view: "list" }, index, regions: regions.slice(0, 1) }), { id: "ms-coast", via: "only" });
  assert.deepEqual(regionChoice({ route: { view: "list" }, index, regions: regions.slice(0, 1), home: "ms-coast" }), { id: "ms-coast", via: "home" });
});

test("regionChoice: a tap in the picker is a pick, even of the home region", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, index, regions, home: "ms-coast", picked: "nola" }), { id: "la-nola", via: "pick" });
  assert.deepEqual(regionChoice({ route: { view: "list", region: "coast" }, index, regions, home: "ms-coast", picked: "coast" }), { id: "ms-coast", via: "pick" });
  // A pick of one place does not make another address a pick.
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, index, regions, home: "ms-coast", picked: "coast" }), { id: "la-nola", via: "link" });
});

test("regionChoice: a link to another place is a link, never home, and lasts for the visit", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "nola" }, index, regions, home: "ms-coast" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, index, regions, home: "ms-coast" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "rex" }, index, regions }), { id: "la-nola", via: "link" });
  // Moving about inside the linked place keeps it; going back home ends it.
  assert.deepEqual(regionChoice({ route: { view: "today" }, index, regions, home: "ms-coast", visiting: "la-nola" }), { id: "la-nola", via: "link" });
  assert.deepEqual(regionChoice({ route: { view: "list", region: "coast" }, index, regions, home: "ms-coast", visiting: "la-nola" }), { id: "ms-coast", via: "home" });
  assert.deepEqual(regionChoice({ route: { view: "parade", id: "second-liners" }, index, regions, home: "ms-coast", visiting: "la-nola" }), { id: "ms-coast", via: "home" });
});

test("regionChoice: a region with no parades, or an unknown name, does not count", () => {
  assert.deepEqual(regionChoice({ route: { view: "list", region: "mobile" }, index, regions, home: "ms-coast" }), { id: "ms-coast", via: "home" });
  assert.equal(regionChoice({ route: { view: "list", region: "nowhere" }, index, regions, home: "al-mobile" }), null);
  assert.equal(regionChoice({ route: { view: "list" }, index, regions, visiting: "al-mobile" }), null);
  assert.deepEqual(pickable(regions).map((r) => r.id), ["ms-coast", "la-nola"]);
  assert.equal(regionBySlug(regions, "nola").id, "la-nola");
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
  assert.match(h, /href="#\/r\/coast"/);
  assert.match(h, /57 parades, Jan 6 to Feb 9/);
  assert.match(h, /href="#\/r\/nola" aria-current="true"/);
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

test("regionsIndex: every region with its count and span, and each series' region", () => {
  const idx = regionsIndex(data, "2027", ["a"]);
  assert.equal(idx.season, "2027");
  assert.deepEqual(idx.index, { p1: "a", p2: "b" });
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count, r.first, r.map, r.title]), [["a", 1, "2027-02-06", true, "Every parade in A"], ["b", 1, "2027-02-08", false, "Every parade in B"]]);
});

test("regionsIndex: the count and span are the rolling runs only", () => {
  const d = { ...data, events: data.events.map((e) => (e.id === "p2" ? { ...e, seasons: { 2027: { runs: [run({ date: "2027-02-08", time: null, state: "cancelled" })] } } } : e)) };
  const idx = regionsIndex(d, "2027");
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count, r.first, r.last]), [["a", 1, "2027-02-06", "2027-02-06"], ["b", 0, null, null]]);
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
  assert.ok(checkData(two).some((p) => p.problem === "slug r is used twice"));
  has((m) => { m.regions.r.region.slug = "Not Ok"; }, "regions.r", "slug must be lowercase");
  has((m) => { m.regions.r.region.bbox = [31, -88, 30, -87]; }, "regions.r", "bbox must be");
  has((m) => { m.regions.r.region.osm = "x.zip"; }, "regions.r", "osm must be a state file name");
});
