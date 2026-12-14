import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { flat } from "../lib/data-files.mjs";
import { feedFiles, checkFeed } from "../lib/feed.mjs";
import { feedSchema } from "../lib/feed-schema.mjs";
import { validate } from "../lib/schema-check.mjs";
import { model, notice, region, run, series } from "./fixtures/build.mjs";

const built = "2026-12-01T00:00:00.000Z";
const root = "feed/v1/";
const origin = "https://example.test";
const repo = "https://github.com/BirchDesignLab/mardiGrasMambo";
const org = { name: "Org", url: "https://example.org/" };
const news = { name: "News", url: "https://example.com/" };
const checked = "2026-11-23";
const line = [[-89, 30], [-88.99, 30]];
const legs = [{ along: "Main", to: "First", lengthMiles: 0.6 }];
const route = { group: "main", status: "map-seen" };
const trace = {
  type: "Feature",
  properties: { year: 2026, review: "unreviewed", lengthMiles: 0.6, legs, defHash: "internal" },
  geometry: { type: "MultiLineString", coordinates: [[line[0], [-88.995, 30], [-88.990001, 30]], line] },
};

function fixture(events = [series({ was: ["old"], organiser: "krewe-one", route })], options = {}) {
  const data = flat(model({
    regions: [region({ slug: "coast" })], events,
    notices: [notice(), notice({ id: "other" })],
  }));
  const closures = { closures: { n1: { points: [line[0]], lines: [line], defHash: "internal" } } };
  return feedFiles({
    data, config: data.edition, routes: { main: trace, unused: trace }, closures, built, flags: { events: false }, ...options,
  });
}

const read = (files, path) => JSON.parse(files[root + path]);
const eventsOf = (files) => read(files, "r/events.json").events;

test("region pages use slugs and the four absolute feed addresses use permanent region ids", () => {
  const files = fixture();
  const url = origin + "/feed/v1/r/";
  assert.deepEqual(read(files, "regions.json").regions, [{
    id: "r", slug: "coast", name: "Region", timeZone: "America/Chicago", page: origin + "/coast/",
    events: url + "events.json", routes: url + "routes.geojson", closures: url + "closures.geojson", calendar: url + "season.ics",
  }]);
  assert.deepEqual(fixture(undefined, { config: { origin: null } }), {});
});

test("the build date in UTC selects two seasons with published and computed provenance", () => {
  const file = read(fixture(), "r/events.json");
  assert.deepEqual(file.region, { id: "r", name: "Region" });
  assert.deepEqual(file.seasons, ["2027", "2028"]);
  assert.deepEqual(file.events, [{
    id: "p1", was: ["old"], kind: "parade", shape: "route", name: "Parade one", place: "Town", counties: ["A"],
    organiser: { id: "krewe-one", name: "Krewe One" }, tags: ["day"], page: origin + "/p/p1/",
    route: { ...route, review: "unreviewed" }, retired: null,
    occurrences: [
      { key: "p1@2027-02-06", season: "2027", date: "2027-02-06", time: "12:00", timeIsUsual: false,
        evidence: "confirmed", state: "scheduled", movedFrom: null, sources: [org], checked },
      { key: "p1@2028-02-26", season: "2028", date: "2028-02-26", time: "12:00", timeIsUsual: true,
        evidence: "expected", state: "scheduled", movedFrom: null, sources: [], checked: null },
    ],
  }]);
  const earlier = fixture(undefined, { built: "2026-11-30T23:59:59.999Z" });
  assert.deepEqual(read(earlier, "r/events.json").seasons, ["2026", "2027"]);
});

test("state and original dates survive sorting, including runs without a new date or key", () => {
  const files = fixture([series({ seasons: {
    2027: { runs: [
      run({ state: "postponed", movedFrom: "2027-02-08", date: null, time: null }),
      run({ state: "cancelled", evidence: "reported", sources: ["news"], time: null }),
      run({ state: "moved", movedFrom: "2027-02-05", date: "2027-02-07", time: null }),
    ] },
    2028: { runs: [run({ state: "not-held", date: null, time: null })] },
  } })]);
  assert.deepEqual(validate(feedSchema, read(files, "r/events.json")), []);
  const [event] = eventsOf(files);
  assert.equal(event.route, null);
  assert.equal(event.organiser, null);
  assert.deepEqual(event.occurrences.map((o) => [o.state, o.date, o.movedFrom, o.key, o.time, o.timeIsUsual]), [
    ["cancelled", "2027-02-06", null, "p1@2027-02-06", null, false],
    ["moved", "2027-02-07", "2027-02-05", "p1@2027-02-07", "12:00", true],
    ["postponed", null, "2027-02-08", "p1@2027-02-08", null, false],
    ["not-held", null, null, null, null, false],
  ]);
  assert.equal(event.occurrences[0].evidence, "reported");
  assert.deepEqual(event.occurrences[0].sources, [news]);
});

test("retirement keeps its sources and stops computed runs", () => {
  const retired = { since: "2028", note: "Last season", sources: ["org"], checked };
  const files = fixture([series({ retired })]);
  assert.deepEqual(validate(feedSchema, read(files, "r/events.json")), []);
  const [event] = eventsOf(files);
  assert.deepEqual(event.retired, { ...retired, sources: [org] });
  assert.equal(event.occurrences.length, 1);
});

test("the events flag also controls which regions, routes and notices are public", () => {
  const events = [series({ kind: "festival", route }), series({ id: "p2" })];
  const off = fixture(events);
  assert.deepEqual(eventsOf(off).map((e) => e.id), ["p2"]);
  for (const file of ["routes", "closures"]) assert.deepEqual(read(off, "r/" + file + ".geojson").features, []);
  assert.deepEqual(read(fixture([events[0]]), "regions.json").regions, []);
  const on = fixture(events, { flags: { events: true } });
  assert.deepEqual(eventsOf(on).map((e) => e.id), ["p1", "p2"]);
});

test("route groups appear once with the phone's precision and thinning, including a season override", () => {
  const files = fixture([series({ seasons: { 2027: { route } } }), series({ id: "p2", route })]);
  assert.deepEqual(eventsOf(files)[0].route, { ...route, review: "unreviewed" });
  const file = read(files, "r/routes.geojson");
  assert.equal(file.type, "FeatureCollection");
  assert.deepEqual(file.features, [{
    type: "Feature", geometry: { type: "MultiLineString", coordinates: [line, line] },
    properties: { group: "main", year: 2026, review: "unreviewed", lengthMiles: 0.6, legs },
  }]);
});

test("a drawn notice keeps both its streets and corners, title and provenance", () => {
  const file = read(fixture(), "r/closures.geojson");
  assert.equal(file.type, "FeatureCollection");
  assert.deepEqual(file.features, [{
    type: "Feature", geometry: { type: "GeometryCollection", geometries: [
      { type: "MultiLineString", coordinates: [line] }, { type: "MultiPoint", coordinates: [line[0]] },
    ] },
    properties: { notice: "n1", title: "The route closes.", season: "2027", evidence: "confirmed", sources: [org], checked },
  }]);
});

test("every feed document starts with its version, build time, credit, license and links", () => {
  const files = fixture();
  const header = {
    feed: "v1", generated: built,
    attribution: "Mardi Gras Mambo, https://example.test. Route lines and drawn closures (c) OpenStreetMap contributors.",
    licence: { name: "Open Database License (ODbL) 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" },
    source: repo, docs: repo + "/blob/main/docs/feed.md",
  };
  for (const text of Object.values(files)) {
    assert.deepEqual(Object.entries(JSON.parse(text)).slice(0, 6), Object.entries(header));
  }
  assert.equal(Object.keys(files).length, 5);
});

test("a line from a news notice is reported and carries its own source", () => {
  const data = flat(model({ notices: [notice({ sources: ["news"] })] }));
  const closures = { closures: { n1: { lines: [line], points: [] } } };
  const [feature] = read(fixture(undefined, { data, closures }), "r/closures.geojson").features;
  assert.deepEqual(feature.geometry, { type: "MultiLineString", coordinates: [line] });
  assert.equal(feature.properties.evidence, "reported");
  assert.deepEqual(feature.properties.sources, [news]);
});

test("the published schema validates every feed file and requires credit, license and build time", () => {
  const files = fixture();
  const schema = read(files, "schema.json");
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  for (const [path, text] of Object.entries(files)) {
    const file = JSON.parse(text);
    assert.deepEqual(validate(schema, file), [], path);
    for (const key of ["licence", "attribution", "generated"]) {
      const copy = { ...file };
      delete copy[key];
      assert.match(validate(schema, copy).join(), new RegExp(key), path);
    }
  }
});

test("the schema checks dates, patterns, enums, constants, nested properties and types", () => {
  const files = fixture();
  const schema = read(files, "schema.json");
  for (const change of [
    { checked: "2027-02-29" }, { season: "27" }, { state: "late" }, { evidence: "official" },
    { timeIsUsual: 0 }, { time: "25:30" }, { sources: [{ name: "Org" }] }, { internal: true },
  ]) {
    const file = read(files, "r/events.json");
    Object.assign(file.events[0].occurrences[0], change);
    assert.ok(validate(schema, file).length, JSON.stringify(change));
  }
  assert.ok(validate(schema, { ...read(files, "regions.json"), feed: "v2" }).length);
  assert.ok(validate({ oneOf: [{ type: "number" }, { type: "integer" }] }, 1).length);
});

test("all GeoJSON geometry types validate, with coordinate nesting and geometry collections checked", () => {
  const files = fixture();
  const schema = read(files, "schema.json");
  const routes = read(files, "r/routes.geojson");
  const ring = [...line, [-89, 31], line[0]];
  for (const [type, coordinates] of Object.entries({
    Point: line[0], MultiPoint: line, LineString: line, MultiLineString: [line], Polygon: [ring], MultiPolygon: [[ring]],
  })) {
    routes.features[0].geometry = { type, coordinates };
    assert.deepEqual(validate(schema, routes), [], type);
  }
  for (const geometry of [{ type: "Bad", coordinates: line }, { type: "Polygon", coordinates: line },
    { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: ["bad"] }] }]) {
    routes.features[0].geometry = geometry;
    assert.ok(validate(schema, routes).length);
  }
});

function site() {
  return new Map([...Object.entries(fixture()), ["coast/index.html", "region"], ["p/p1/index.html", "event"]]);
}

test("the distribution check validates by file and requires every region and event page", () => {
  assert.deepEqual(checkFeed(site()), []);
  for (const page of ["coast/index.html", "p/p1/index.html"]) {
    const files = site();
    files.delete(page);
    assert.ok(checkFeed(files).some(({ problem }) => problem.includes(page)), page);
  }
  for (const [path, text] of site()) {
    if (!path.startsWith(root)) continue;
    const files = site();
    const file = JSON.parse(text);
    delete file.licence;
    files.set(path, JSON.stringify(file));
    assert.ok(checkFeed(files).some(({ where, problem }) => where === path && problem.includes("licence")), path);
  }
});

test("the distribution check reports unreadable, misplaced and mislinked data", () => {
  const routes = root + "r/routes.geojson";
  const events = root + "r/events.json";
  for (const [path, body] of [
    [routes, "{"], [routes, site().get(root + "r/closures.geojson")], [events, site().get(root + "regions.json")],
    [events, site().get(events).replace("/p/p1/", "/coast/")],
  ]) {
    const files = site().set(path, body);
    assert.ok(checkFeed(files).some(({ where }) => where === path), path);
  }
});

test("the distribution check rejects a damaged published schema and the wrong document with a stray field", () => {
  const schema = root + "schema.json";
  const routes = root + "r/routes.geojson";
  const damaged = read(fixture(), "schema.json");
  delete damaged.$defs.occurrence;
  const stray = { ...read(fixture(), "regions.json"), features: "bad" };
  for (const [path, value] of [[routes, stray], [schema, damaged]]) {
    const files = site().set(path, JSON.stringify(value));
    assert.ok(checkFeed(files).some(({ where }) => where === path), path);
  }
});

const frozen = new URL("./fixtures/feed-schema-v1.json", import.meta.url);

// Freeze once. The exclusive write keeps a later run from moving the baseline.
if (process.env.FREEZE_FEED_V1 === "1") {
  writeFileSync(frozen, JSON.stringify(feedSchema, null, 2) + "\n", { flag: "wx" });
}

function assertAdditive(before, after, path = "$") {
  assert.ok(after, path);
  assert.deepEqual(new Set(after.required), new Set(before.required), path + ".required");
  for (const key of ["const", "$ref"]) assert.equal(after[key], before[key], path + "." + key);
  if (!before.type) assert.equal(after.type, undefined, path + ".type");
  if (before.type && after.type) {
    const types = [after.type].flat();
    for (const type of [before.type].flat()) {
      assert.ok(types.includes(type) || (type === "integer" && types.includes("number")), path + ".type");
    }
  }
  for (const value of before.enum ?? []) assert.ok(after.enum?.includes(value), path + ".enum");
  for (const key of ["properties", "$defs"]) {
    for (const [name, child] of Object.entries(before[key] ?? {})) {
      assertAdditive(child, after[key]?.[name], path + "." + key + "." + name);
    }
  }
  if (before.items) assertAdditive(before.items, after.items, path + ".items");
  const tag = (option) => option.$ref ?? option.properties.type.const;
  for (const option of before.oneOf ?? []) {
    const match = after.oneOf?.find((candidate) => tag(candidate) === tag(option));
    assertAdditive(option, match, path + ".oneOf." + tag(option));
  }
}

test("the published contract stays additive against the frozen v1 schema", () => {
  assertAdditive(JSON.parse(readFileSync(frozen, "utf8")), feedSchema);
});

test("the compatibility check rejects lost fields, changed requirements and narrower types or enums", () => {
  for (const change of [
    (def) => delete def.event.properties.place,
    (def) => def.occurrence.required.pop(),
    (def) => def.route.required.push("note"),
    (def) => def.occurrence.properties.state.enum.pop(),
    (def) => def.occurrence.properties.date.type = "string",
    (def) => def.event.properties.route.properties.review.type = "string",
    (def) => def.geometry.oneOf.pop(),
  ]) {
    const copy = structuredClone(feedSchema);
    change(copy.$defs);
    assert.throws(() => assertAdditive(feedSchema, copy), assert.AssertionError);
  }
  const next = structuredClone(feedSchema);
  next.$defs.event.properties.extra = { type: "string" };
  next.$defs.occurrence.properties.state.enum.push("extra");
  assertAdditive(feedSchema, next);
});
