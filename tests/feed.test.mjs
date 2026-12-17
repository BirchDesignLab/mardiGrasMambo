import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { publicInputs } from "../lib/build-site.mjs";
import { checkData, SOURCE_KINDS } from "../lib/check-data.mjs";
import { flat } from "../lib/data-files.mjs";
import { feedFiles, checkFeed } from "../lib/feed.mjs";
import { feedSchema } from "../lib/feed-schema.mjs";
import { validate } from "../lib/schema-check.mjs";
import { edition, model, notice, region, run, series, source } from "./fixtures/build.mjs";

const built = "2026-12-01T06:00:00.000Z";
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
  const shared = publicInputs({
    model: options.data ?? data, edition: options.config ?? data.edition,
    routeFeatures: { main: trace, unused: trace }, flags: options.flags ?? { events: false },
  });
  return feedFiles({ ...shared, closures: options.closures ?? closures, built: options.built ?? built });
}

const read = (files, path) => JSON.parse(files[root + path]);
const eventsOf = (files) => read(files, "r/events.json").events;

test("region pages use slugs and the four absolute feed addresses use permanent region ids", () => {
  const files = fixture();
  const url = origin + "/feed/v1/r/";
  assert.deepEqual(read(files, "regions.json").regions, [{
    id: "r", slug: "coast", state: "MS", name: "Region", timeZone: "America/Chicago", page: origin + "/mississippi/coast/",
    events: url + "events.json", routes: url + "routes.geojson", closures: url + "closures.geojson", calendar: url + "season.ics",
  }]);
  assert.deepEqual(fixture(undefined, { config: { origin: null } }), {});
});

test("local midnight on December 1 selects two Carnival seasons with published and computed provenance", () => {
  const file = read(fixture(), "r/events.json");
  assert.deepEqual(file.region, { id: "r", name: "Region" });
  const { seasons } = file;
  assert.deepEqual(seasons, ["2027", "2028"]);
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
  const earlier = fixture(undefined, { built: "2026-12-01T05:59:59.999Z" });
  const { seasons: earlySeasons } = read(earlier, "r/events.json");
  assert.deepEqual(earlySeasons, ["2026", "2027"]);
  assert.match(earlier[root + "r/season.ics"], /UID:p1-2026@mambo/);
});

test("in December a civil series and a Carnival series each use their own two seasons", () => {
  const civil = series({ id: "fair", calendar: "civil", slot: { type: "date", month: 12, day: 3 }, seasons: {} });
  const files = fixture([series(), civil], { flags: { events: true } });
  const file = read(files, "r/events.json");
  const { seasons: allSeasons } = file;
  assert.deepEqual(allSeasons, ["2026", "2027", "2028"]);
  assert.deepEqual(file.events.map((e) => e.occurrences.map((o) => o.season)), [["2027", "2028"], ["2026", "2027"]]);
  assert.deepEqual(files[root + "r/season.ics"].match(/UID:fair-\d+/g), ["UID:fair-2026", "UID:fair-2027"]);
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
    license: { name: "Open Database License (ODbL) 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" },
    source: repo, docs: repo + "/blob/main/docs/feed.md",
  };
  for (const [path, text] of Object.entries(files)) {
    if (path.endsWith(".ics")) continue;
    assert.deepEqual(Object.entries(JSON.parse(text)).slice(0, 6), Object.entries(header));
  }
  assert.equal(Object.keys(files).length, 6);
});

test("the feed gets its project and docs links from About when present", () => {
  const url = "https://example.test/project";
  const file = read(fixture(undefined, { config: edition({ about: { source: { url } } }) }), "regions.json");
  assert.equal(file.source, url);
  assert.equal(file.docs, url + "/blob/main/docs/feed.md");
});

test("closures follow the data check's rule for which sources can confirm a run", () => {
  for (const kind of SOURCE_KINDS) {
    const input = model({ sources: { org: source({ kind }) }, notices: [notice()] });
    const [feature] = read(fixture(undefined, { data: flat(input) }), "r/closures.geojson").features;
    assert.equal(feature.properties.evidence, checkData(input).length ? "reported" : "confirmed", kind);
  }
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
    if (path.endsWith(".ics")) continue;
    const file = JSON.parse(text);
    assert.deepEqual(validate(schema, file), [], path);
    for (const key of ["license", "attribution", "generated"]) {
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
    { timeIsUsual: 0 }, { time: "25:30" }, { sources: [{ name: "Org" }] },
  ]) {
    const file = read(files, "r/events.json");
    Object.assign(file.events[0].occurrences[0], change);
    assert.ok(validate(schema, file).length, JSON.stringify(change));
  }
  assert.ok(validate(schema, { ...read(files, "regions.json"), feed: "v2" }).length);
  assert.ok(validate({ oneOf: [{ type: "number" }, { type: "integer" }] }, 1).length);
});

test("v1 readers accept added fields while the build rejects undeclared fields", () => {
  const files = fixture();
  const schema = read(files, "schema.json");
  for (const [path, select] of [
    ["regions.json", (f) => f],
    ["regions.json", (f) => f.regions[0]],
    ["r/events.json", (f) => f.events[0]],
    ["r/events.json", (f) => f.events[0].occurrences[0]],
    ["r/events.json", (f) => f.events[0].occurrences[0].sources[0]],
    ["r/routes.geojson", (f) => f.features[0].properties.legs[0]],
    ["r/closures.geojson", (f) => f.features[0].properties],
  ]) {
    const file = read(files, path);
    select(file).extra = true;
    assert.deepEqual(validate(schema, file), [], path);
    assert.ok(problemsAfter(path, (f) => select(f).extra = true).length, path);
  }
});

test("a position needs two numbers, a line two positions and a ring four", () => {
  const files = fixture();
  const schema = read(files, "schema.json");
  const routes = read(files, "r/routes.geojson");
  for (const [type, coordinates] of [
    ["Point", [-89]], ["LineString", [line[0]]], ["MultiLineString", [[]]],
    ["Polygon", [[...line, line[0]]]], ["MultiPolygon", [[line]]],
  ]) {
    routes.features[0].geometry = { type, coordinates };
    assert.ok(validate(schema, routes).length, type);
  }
  routes.features[0].geometry = { type: "MultiPoint", coordinates: [line[0]] };
  assert.deepEqual(validate(schema, routes), []);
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

function site(files = fixture()) {
  return new Map([...Object.entries(files), ["data/edition.json", JSON.stringify(edition())],
    ["mississippi/coast/index.html", "region"], ["p/p1/index.html", "event"]]);
}

function problemsAfter(path, change, files = site()) {
  const where = root + path;
  const file = JSON.parse(files.get(where));
  change(file);
  files.set(where, JSON.stringify(file));
  return checkFeed(files).filter((p) => p.where === where).map((p) => p.problem);
}

test("the distribution check validates by file and requires every region and event page", () => {
  assert.deepEqual(checkFeed(site()), []);
  for (const page of ["mississippi/coast/index.html", "p/p1/index.html"]) {
    const files = site();
    files.delete(page);
    assert.ok(checkFeed(files).some(({ problem }) => problem.includes(page)), page);
  }
  for (const [path, text] of site()) {
    if (!path.startsWith(root) || path.endsWith(".ics")) continue;
    const files = site();
    const file = JSON.parse(text);
    delete file.license;
    files.set(path, JSON.stringify(file));
    assert.ok(checkFeed(files).some(({ where, problem }) => where === path && problem.includes("license")), path);
  }
});

test("a partial feed cannot lose its region index or schema", () => {
  for (const name of ["regions.json", "schema.json"]) {
    const files = site();
    files.delete(root + name);
    assert.ok(checkFeed(files).some(({ where }) => where === root + name));
  }
});

test("region links must use the built origin and point to the right existing files", () => {
  for (const key of ["events", "routes", "closures", "calendar"]) {
    const link = read(fixture(), "regions.json").regions[0][key];
    const path = link.slice(origin.length + 1);
    for (const bad of [link.replace(origin, "https://other.example"), link.replace("/r/", "/wrong/")]) {
      assert.ok(problemsAfter("regions.json", (f) => f.regions[0][key] = bad).length, key);
    }
    const files = site();
    files.delete(path);
    assert.ok(checkFeed(files).some(({ problem }) => problem.includes(path)), path);
  }
});

test("a season calendar must be a complete calendar for its own region", () => {
  const path = root + "r/season.ics";
  const text = site().get(path);
  for (const bad of ["", text.split("END:VCALENDAR")[0], text.replace("/r/season.ics", "/wrong/season.ics")]) {
    assert.ok(checkFeed(site().set(path, bad)).some(({ where }) => where === path));
  }
});

for (const [path, key] of [["regions.json", "regions"], ["r/events.json", "events"]]) {
  test(`the distribution check requires the complete canonical page URL in ${path}`, () => {
    for (const change of [(url) => url.replace(origin, "https://elsewhere.example"), (url) => url + "?extra"]) {
      const problems = problemsAfter(path, (file) => {
        const row = file[key][0];
        row.page = change(row.page);
      });
      assert.match(problems.join(), /expected page/);
    }
  });
}

test("the distribution check takes its origin from the built edition and fails closed without it", () => {
  for (const body of [JSON.stringify({ origin: "https://other.example" }), "{", "null", '{"origin":42}']) {
    const problems = checkFeed(site().set("data/edition.json", body));
    assert.ok(problems.length, body);
  }
  const files = site();
  files.delete("data/edition.json");
  assert.ok(checkFeed(files).length);
  assert.deepEqual(checkFeed(new Map()), []);
});

test("the distribution check reports unreadable, misplaced and mislinked data", () => {
  const routes = root + "r/routes.geojson";
  const events = root + "r/events.json";
  for (const [path, body] of [
    [routes, "{"], [routes, site().get(root + "r/closures.geojson")], [events, site().get(root + "regions.json")],
    [events, site().get(events).replace("/p/p1/", "/mississippi/coast/")],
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

test("the distribution check rejects extra restrictions on the published schema", () => {
  const problems = problemsAfter("schema.json", (file) => file.additionalProperties = false);
  assert.match(problems.join(), /published schema differs/);
});

for (const [evidence, changes] of [
  ["expected", [{ sources: [org] }, { checked }]],
  ["confirmed", [{ sources: [] }, { checked: null }]],
  ["reported", [{ sources: [] }, { checked: null }]],
]) {
  test(`the distribution check requires consistent sources and checked dates for ${evidence} runs`, () => {
    for (const change of changes) {
      const problems = problemsAfter("r/events.json", (file) => {
        const occurrence = file.events[0].occurrences[evidence === "expected" ? 1 : 0];
        Object.assign(occurrence, { evidence }, change);
      });
      assert.match(problems.join(), /provenance/, JSON.stringify(change));
    }
  });
}

test("the distribution check rejects a computed run relabeled as confirmed", () => {
  const problems = problemsAfter("r/events.json", (file) => file.events[0].occurrences[1].evidence = "confirmed");
  assert.match(problems.join(), /provenance/);
});

test("drawn notices and retirement records require sources", () => {
  const retired = { since: "2028", note: "Last season", sources: ["org"], checked };
  const files = site(fixture([series({ retired })]));
  assert.deepEqual(checkFeed(files), []);
  assert.match(problemsAfter("r/events.json", (file) => file.events[0].retired.sources = [], files).join(), /provenance/);
  assert.match(problemsAfter("r/closures.geojson", (file) => file.features[0].properties.sources = []).join(), /provenance/);
});

test("the distribution check rejects impossible UTC calendar days in build timestamps", () => {
  const problems = problemsAfter("regions.json", (file) => file.generated = "2026-02-31T12:30:00Z");
  assert.match(problems.join(), /generated/);
  assert.deepEqual(problemsAfter("regions.json", (file) => file.generated = "2028-02-29T23:59:59Z"), []);
});

test("the distribution check rejects impossible UTC clock readings in build timestamps", () => {
  for (const time of ["24:00:00", "23:60:00", "23:59:60.001"]) {
    const problems = problemsAfter("schema.json", (file) => file.generated = `2026-02-28T${time}Z`);
    assert.match(problems.join(), /generated/, time);
  }
});

test("the feed guide names every field in the region, event and map tables", () => {
  const guide = readFileSync(new URL("../docs/feed.md", import.meta.url), "utf8");
  const { regions, event, occurrence, route, closure } = feedSchema.$defs;
  for (const rule of [feedSchema, regions.properties.regions.items, event, occurrence, route, route.properties.legs.items, closure]) {
    for (const key of Object.keys(rule.properties)) assert.ok(guide.includes("`" + key + "`"), key);
  }
});

const frozen = new URL("./fixtures/feed-schema-v1.json", import.meta.url);

// Freeze once. The exclusive write keeps a later run from moving the baseline.
if (process.env.FREEZE_FEED_V1 === "1") {
  writeFileSync(frozen, JSON.stringify(feedSchema, null, 2) + "\n", { flag: "wx" });
}

function assertAdditive(before, after, path = "$") {
  assert.ok(after, path);
  // Only the keywords checked below have known compatible extensions.
  const fixed = ({ required, type, enum: values, properties, $defs, items, oneOf, ...rest }) => rest;
  assert.deepEqual(fixed(after), fixed(before), path);
  assert.deepEqual(new Set(after.required), new Set(before.required), path + ".required");
  // A new type (including null) can break a reader of the original field.
  assert.deepEqual(new Set([after.type].flat()), new Set([before.type].flat()), path + ".type");
  if (!before.enum) assert.equal(after.enum, undefined, path + ".enum");
  for (const value of before.enum ?? []) assert.ok(after.enum?.includes(value), path + ".enum");
  const enumTypes = (rule) => new Set(rule.enum?.map((value) => value === null ? "null" : typeof value));
  assert.deepEqual(enumTypes(after), enumTypes(before), path + ".enum");
  for (const key of ["properties", "$defs"]) {
    for (const [name, child] of Object.entries(before[key] ?? {})) {
      assertAdditive(child, after[key]?.[name], path + "." + key + "." + name);
    }
  }
  if (before.items) assertAdditive(before.items, after.items, path + ".items");
  else assert.equal(after.items, undefined, path + ".items");
  // An extra matching branch invalidates a value under oneOf.
  assert.equal(after.oneOf?.length, before.oneOf?.length, path + ".oneOf");
  const tag = (option) => option.$ref ?? option.properties?.type?.const;
  for (const option of before.oneOf ?? []) {
    const match = after.oneOf?.find((candidate) => tag(candidate) === tag(option));
    assertAdditive(option, match, path + ".oneOf." + tag(option));
  }
}

test("the published contract stays additive against the frozen v1 schema", () => {
  assertAdditive(JSON.parse(readFileSync(frozen, "utf8")), feedSchema);
});

for (const [name, change] of [
  ["a new enum", (def) => def.event.properties.place.enum = ["Town"]],
  ["a new oneOf", (def) => def.occurrence.properties.date.oneOf = [{ type: "string" }]],
  ["a tighter pattern", (def) => def.occurrence.properties.season.pattern = "^2027$"],
  ["an extra overlapping alternative", (def) => def.geometry.oneOf.push(def.geometry.oneOf[0])],
  ["a new restriction on object keys", (def) => def.regions.additionalProperties = false],
  ["a closed event", (def) => def.event.additionalProperties = false],
  ["a newly nullable field", (def) => def.event.properties.place.type = ["string", "null"]],
  ["a newly nullable enum", (def) => def.occurrence.properties.state.enum.push(null)],
  ["a missing type", (def) => delete def.event.properties.place.type],
  ["a new string restriction", (def) => def.event.properties.place.minLength = 3],
]) {
  test(`the compatibility check rejects ${name} on an existing rule`, () => {
    const copy = structuredClone(feedSchema);
    change(copy.$defs);
    assert.throws(() => assertAdditive(feedSchema, copy), assert.AssertionError);
  });
}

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

test("each region has a subscribable season calendar for the current and next season", () => {
  const files = fixture([series({ route })]);
  const text = files[root + "r/season.ics"].replace(/\r\n /g, "");
  const lines = text.split("\r\n");
  assert.ok(lines.includes("X-WR-CALNAME:" + (edition().shortName ?? edition().name) + ": Region"));
  assert.ok(lines.includes("REFRESH-INTERVAL;VALUE=DURATION:PT12H"));
  assert.ok(lines.some((l) => l.startsWith("X-WR-CALDESC:") && l.includes("Open Database License")));
  assert.ok(lines.includes("DTSTAMP:20261201T060000Z"));
  const header = lines.slice(0, lines.indexOf("BEGIN:VEVENT"));
  assert.ok(header.includes("URL:" + origin + "/mississippi/coast/"));
  assert.ok(header.includes("SOURCE;VALUE=URI:" + origin + "/feed/v1/r/season.ics"));
  assert.deepEqual(lines.filter((l) => l.startsWith("UID:")), ["UID:p1-2027@mambo", "UID:p1-2028@mambo"]);
  assert.ok(lines.includes("URL:" + origin + "/p/p1/"));
  assert.deepEqual(fixture(undefined, { config: { origin: null } }), {});
});

test("the feed labels both a confirmed run's fallback time and the next season's usual time", () => {
  const files = fixture([series({ seasons: { 2027: { runs: [run({ time: null })] } } })]);
  const descriptions = files[root + "r/season.ics"].replace(/\r\n /g, "").split("\r\n").filter((l) => l.startsWith("DESCRIPTION:"));
  assert.equal(descriptions.length, 2);
  for (const line of descriptions) assert.match(line, /Time not published.*usual/i);
});
