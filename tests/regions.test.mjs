import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseRegion, pickable, regionSpan, regionBySlug } from "../lib/regions.mjs";
import { regionData, regionRoutes, regionDriveTimes, regionClosures, regionsIndex } from "../lib/region-split.mjs";
import { regionAt, regionOfBox, regionOfLine, extractUrl, stateFileUrl } from "../lib/region-files.mjs";
import { parseHash, regionHash } from "../lib/links.mjs";
import { regionsView, listView } from "../lib/views.mjs";
import { checkData } from "../lib/check-data.mjs";
import { model, region } from "./fixtures/build.mjs";

const regions = [
  { id: "ms-coast", slug: "coast", name: "Mississippi Gulf Coast", count: 27, first: "2027-01-02", last: "2027-02-14" },
  { id: "la-nola", slug: "nola", name: "New Orleans area", count: 57, first: "2027-01-06", last: "2027-02-09" },
  { id: "al-mobile", slug: "mobile", name: "Mobile and Baldwin County", count: 0, first: null, last: null },
];
const index = { "second-liners": "ms-coast", rex: "la-nola" };

test("chooseRegion: the address, then a parade's region, then the saved pick, then the only one", () => {
  assert.equal(chooseRegion({ route: { view: "list", region: "nola" }, index, regions, saved: "ms-coast" }), "la-nola");
  assert.equal(chooseRegion({ route: { view: "parade", id: "rex" }, index, regions, saved: "ms-coast" }), "la-nola");
  assert.equal(chooseRegion({ route: { view: "list" }, index, regions, saved: "ms-coast" }), "ms-coast");
  assert.equal(chooseRegion({ route: { view: "list" }, index, regions }), null); // two to pick from: the picker
  assert.equal(chooseRegion({ route: { view: "list" }, index, regions: regions.slice(0, 1) }), "ms-coast");
});

test("chooseRegion: a region with no parades, or an unknown name, does not count", () => {
  assert.equal(chooseRegion({ route: { view: "list", region: "mobile" }, index, regions, saved: "ms-coast" }), "ms-coast");
  assert.equal(chooseRegion({ route: { view: "list", region: "nowhere" }, index, regions, saved: "al-mobile" }), null);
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

const data = {
  version: 1,
  regions: { a: { name: "A", counties: ["X"], slug: "a" }, b: { name: "B", counties: ["Y"], slug: "b" } },
  sources: { s1: { name: "1" }, s2: { name: "2" }, s3: { name: "3" } },
  parades: [
    { id: "p1", region: "a", city: "Town", route: { group: "g1" }, slot: { type: "offset", days: -3 }, usualTime: null, years: { 2027: { date: "2027-02-06", time: null, status: "confirmed", sources: ["s1"], checked: "2026-12-09" } } },
    { id: "p2", region: "b", city: "Other", route: { group: "g2" }, slot: { type: "offset", days: -1 }, usualTime: null, years: { 2027: { date: "2027-02-08", time: null, status: "reported", sources: ["s2"], checked: "2026-12-09" } } },
  ],
  notices: [{ id: "n1", parades: ["p1"], sources: ["s3"] }, { id: "n2", parades: ["p2"], sources: [] }],
};

test("regionData keeps the region's parades, the notices naming them and only the sources they cite", () => {
  const a = regionData(data, "a");
  assert.deepEqual(a.parades.map((p) => p.id), ["p1"]);
  assert.deepEqual(a.notices.map((n) => n.id), ["n1"]);
  assert.deepEqual(Object.keys(a.sources), ["s1", "s3"]);
  assert.deepEqual(Object.keys(a.regions), ["a"]);
  assert.deepEqual(Object.keys(regionRoutes({ g1: {}, g2: {} }, a.parades)), ["g1"]);
  assert.deepEqual(regionDriveTimes({ towns: { Town: [0, 0], Other: [1, 1] }, pairs: { "Other|Town": {} } }, a.parades).towns, { Town: [0, 0] });
  assert.equal(regionDriveTimes({ towns: { Other: [1, 1] }, pairs: {} }, a.parades), undefined);
  assert.deepEqual(Object.keys(regionClosures({ closures: { n1: {}, n2: {} } }, a.notices).closures), ["n1"]);
});

test("regionData: a notice for a city reaches the phone as that city's parades in the region", () => {
  const d = { ...data, notices: [{ id: "c1", cities: ["Town"], sources: ["s3"] }, { id: "c2", cities: ["Other"], sources: [] }] };
  const a = regionData(d, "a");
  assert.deepEqual(a.notices, [{ id: "c1", parades: ["p1"], sources: ["s3"] }]);
});

test("regionsIndex: every region with its count and span, and each parade's region", () => {
  const idx = regionsIndex(data, 2027, ["a"]);
  assert.deepEqual(idx.index, { p1: "a", p2: "b" });
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count, r.first, r.map, r.title]), [["a", 1, "2027-02-06", true, "Every parade in A"], ["b", 1, "2027-02-08", false, "Every parade in B"]]);
});

test("region-files: a box, a point or a line belongs to the region holding it", () => {
  const real = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8")).regions;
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
