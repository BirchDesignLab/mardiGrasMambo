import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkData } from "../lib/check-data.mjs";

const real = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));

function fixture() {
  return {
    version: 1,
    regions: { r: { name: "Region", counties: ["A", "B"] } },
    sources: {
      org: { name: "Org", kind: "organiser", url: "https://example.org/" },
      news: { name: "News", kind: "news", url: "https://example.com/" },
    },
    parades: [
      {
        id: "p1",
        name: "Parade one",
        region: "r",
        city: "Town",
        counties: ["A"],
        organiser: "Krewe One",
        tags: ["day"],
        slot: { type: "offset", days: -3 },
        usualTime: "12:00",
        follows: null,
        route: { status: "none", group: null, note: "" },
        years: {
          2027: { date: "2027-02-06", time: "12:00", status: "confirmed", sources: ["org"], checked: "2026-11-23" },
        },
      },
      {
        id: "p2",
        name: "Parade two",
        region: "r",
        city: "Town",
        counties: ["B"],
        organiser: null,
        tags: ["night"],
        slot: { type: "offset", days: 0 },
        usualTime: null,
        follows: "p1",
        route: { status: "text", group: "g", note: "" },
        years: {},
      },
    ],
  };
}

function problems(mutate) {
  const d = fixture();
  mutate(d);
  return checkData(d);
}

function assertProblem(mutate, where, expected) {
  const found = problems(mutate);
  assert.ok(
    found.some((p) => p.where.includes(where) && p.problem.includes(expected)),
    `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`,
  );
}

test("fixture is clean", () => {
  assert.deepEqual(checkData(fixture()), []);
});

test("real data is clean and has 175 parades", () => {
  assert.deepEqual(checkData(real), []);
  assert.equal(real.parades.length, 175);
});

test("never throws on junk", () => {
  for (const junk of [null, 5, "x", [], {}, { version: 1, regions: [], sources: 3, parades: {} }]) {
    assert.ok(checkData(junk).length > 0);
  }
});

test("rule 1: version, regions, sources, parades", () => {
  assertProblem((d) => { d.version = 2; }, "version", "must be 1");
  assertProblem((d) => { delete d.regions; }, "regions", "must be an object");
  assertProblem((d) => { d.sources = []; }, "sources", "must be an object");
  assertProblem((d) => { d.parades = {}; }, "parades", "must be a list");
});

test("rule 2: sources", () => {
  assertProblem((d) => { delete d.sources.org.name; }, "sources.org", "needs a name");
  assertProblem((d) => { d.sources.org.kind = "blog"; }, "sources.org", "kind is not allowed");
  assertProblem((d) => { d.sources.org.url = "http://example.org/"; }, "sources.org", "url must start with https://");
});

test("rule 3: ids unique and well formed", () => {
  assertProblem((d) => { d.parades[1].id = "p1"; d.parades[1].follows = null; }, "p1", "duplicate id");
  assertProblem((d) => { d.parades[1].id = "Bad_Id"; d.parades[1].follows = null; }, "Bad_Id", "id must be lowercase");
});

test("rule 4: region and counties", () => {
  assertProblem((d) => { d.parades[0].region = "nope"; }, "p1", "unknown region");
  assertProblem((d) => { d.parades[0].counties = ["Z"]; }, "p1", "county not in region");
  assertProblem((d) => { d.parades[0].counties = []; }, "p1", "counties must be a non-empty list");
});

test("rule 5: tags", () => {
  assertProblem((d) => { d.parades[0].tags = ["day", "bogus"]; }, "p1", "unknown tag");
  assertProblem((d) => { d.parades[0].tags = ["day", "night"]; }, "p1", "exactly one of day or night");
  assertProblem((d) => { d.parades[0].tags = ["kids"]; }, "p1", "exactly one of day or night");
});

test("rule 6: slot resolves", () => {
  assertProblem((d) => { d.parades[0].slot = { type: "bogus" }; }, "p1", "slot does not resolve");
  assertProblem((d) => { d.parades[0].slot = { type: "nth-weekday", month: 1, n: 9, weekday: "sat" }; }, "p1", "slot does not resolve");
});

test("rule 7: times", () => {
  assertProblem((d) => { d.parades[0].usualTime = "24:00"; }, "p1", "usualTime is not HH:MM");
  assertProblem((d) => { d.parades[0].usualTime = "9:00"; }, "p1", "usualTime is not HH:MM");
  assertProblem((d) => { d.parades[0].years["2027"].time = "12:60"; }, "p1", "time is not HH:MM");
});

test("rule 8: follows", () => {
  assertProblem((d) => { d.parades[1].follows = "ghost"; }, "p2", "follows unknown parade");
  assertProblem((d) => { d.parades[1].follows = "p2"; }, "p2", "follows itself");
});

test("rule 9: route", () => {
  assertProblem((d) => { d.parades[0].route.status = "bogus"; }, "p1", "route.status is not allowed");
  assertProblem((d) => { d.parades[0].route.group = "g"; }, "p1", "route.group must be null");
  assertProblem((d) => { d.parades[1].route.group = null; }, "p2", "route.group must be null");
});

test("rule 10: year entries", () => {
  assertProblem((d) => { d.parades[0].years.abc = d.parades[0].years["2027"]; delete d.parades[0].years["2027"]; }, "p1", "year key is not four digits");
  assertProblem((d) => { d.parades[0].years["2027"].date = "2027-13-40"; }, "p1", "date is not a valid ISO date");
  assertProblem((d) => { d.parades[0].years["2027"].status = "maybe"; }, "p1", "status is not confirmed or reported");
  assertProblem((d) => { d.parades[0].years["2027"].sources = []; }, "p1", "needs at least one source");
  assertProblem((d) => { d.parades[0].years["2027"].sources = ["ghost"]; }, "p1", "unknown source");
  assertProblem((d) => { d.parades[0].years["2027"].checked = "yesterday"; }, "p1", "checked is not a valid ISO date");
});

test("rule 11: confirmed needs a primary source", () => {
  assertProblem((d) => { d.parades[0].years["2027"].sources = ["news"]; }, "p1", "confirmed needs");
  assert.deepEqual(problems((d) => {
    d.parades[0].years["2027"].sources = ["news"];
    d.parades[0].years["2027"].status = "reported";
  }), []);
});

test("rule 12: slot agreement and exception", () => {
  assertProblem((d) => { d.parades[0].years["2027"].date = "2027-02-07"; }, "p1", "does not match slot");
  assert.deepEqual(problems((d) => {
    d.parades[0].years["2027"].date = "2027-02-07";
    d.parades[0].years["2027"].slotException = "moved for weather";
  }), []);
});

test("rule 13: stray text", () => {
  assertProblem((d) => { d.parades[0].name = "Parade \u2014 one"; }, "name", "em dash");
  assertProblem((d) => { d.parades[0].route.note = "word@word"; }, "note", "@ sign");
  assertProblem((d) => { d.parades[0].years["2027"].note = "call 12345678901"; }, "note", "ten or more digits");
  assert.deepEqual(problems((d) => { d.parades[0].route.note = "year 2027 and 123456789"; }), []);
});

// Rules 14 to 17: route definitions and traced files (only run when given).
import { defHash } from "../lib/street-data.mjs";

function routeFixture() {
  const d = fixture();
  d.parades[1].route = { status: "map-seen", group: "g", note: "" };
  const def = {
    town: "Town",
    bbox: [30.38, -88.86, 30.44, -88.76],
    year: 2026,
    review: "unreviewed",
    directionKnown: true,
    start: { street: "A Street", cross: "B Street" },
    legs: [{ along: "A Street", to: "C Street" }],
    "read from": ["org"],
    note: "",
  };
  const file = {
    type: "Feature",
    properties: { group: "g", defHash: defHash(def), lengthMiles: 1 },
    geometry: { type: "LineString", coordinates: [[-88.8, 30.4], [-88.79, 30.41]] },
  };
  return { d, routeDefs: { version: 1, routes: { g: def } }, routeFiles: { g: file } };
}

function routeProblems(mutate) {
  const f = routeFixture();
  mutate(f);
  return checkData(f.d, { routeDefs: f.routeDefs, routeFiles: f.routeFiles });
}

function assertRouteProblem(mutate, where, expected) {
  const found = routeProblems(mutate);
  assert.ok(
    found.some((p) => p.where.includes(where) && p.problem.includes(expected)),
    `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`,
  );
}

test("rules 14 to 17: clean fixture, and skipped when not given", () => {
  assert.deepEqual(routeProblems(() => {}), []);
  const f = routeFixture();
  assert.deepEqual(checkData(f.d), []);
});

test("rule 14: map-seen group needs a definition unless pending", () => {
  assertRouteProblem((f) => { delete f.routeDefs.routes.g; delete f.routeFiles.g; }, "p2", "no route definition");
  assert.deepEqual(routeProblems((f) => {
    delete f.routeDefs.routes.g;
    delete f.routeFiles.g;
    f.routeDefs.pending = { g: "not traced yet" };
  }), []);
  // only map-seen needs one
  assert.deepEqual(routeProblems((f) => {
    f.d.parades[1].route.status = "text";
    delete f.routeDefs.routes.g;
    delete f.routeFiles.g;
  }), []);
});

test("rule 15: every definition is used by a parade", () => {
  assertRouteProblem((f) => { f.routeDefs.routes.extra = { ...f.routeDefs.routes.g }; }, "extra", "not used by any parade");
});

test("rule 16: definition shape", () => {
  assertRouteProblem((f) => { f.routeDefs.routes.g.bbox = [30.5, -88.86, 30.44, -88.76]; }, "g", "bbox");
  assertRouteProblem((f) => { f.routeDefs.routes.g.bbox = [30.38, -88.7, 30.44, -88.76]; }, "g", "bbox");
  assertRouteProblem((f) => { f.routeDefs.routes.g.bbox = [30.38, -88.86]; }, "g", "bbox");
  assertRouteProblem((f) => { delete f.routeDefs.routes.g.start; }, "g", "start");
  assertRouteProblem((f) => { f.routeDefs.routes.g.legs = []; }, "g", "at least one leg");
  assertRouteProblem((f) => { f.routeDefs.routes.g.review = "maybe"; }, "g", "review");
  assertRouteProblem((f) => { f.routeDefs.routes.g["read from"] = ["nope"]; }, "g", "unknown source: nope");
});

test("rule 17: traced file", () => {
  assertRouteProblem((f) => { f.routeFiles.g.properties.defHash = "old"; }, "g", "stale, run trace-routes");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4]]; }, "g", "at least two points");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4], [-87, 30.41]]; }, "g", "outside the bbox");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.8, 30.4], [-88.8001, 30.4]]; }, "g", "length");
  assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = [[-88.86, 30.38], [-88.76, 30.44], [-88.86, 30.38], [-88.76, 30.44], [-88.86, 30.38], [-88.76, 30.44]]; }, "g", "length");
});

test("rule 17: bad coordinates do not throw, and a file needs a definition", () => {
  for (const bad of [[[-88.8, 30.4], null], [[-88.8, 30.4], [1]], [[-88.8, 30.4], ["a", "b"]], [[-88.8, 30.4], [NaN, 30.4]]]) {
    assertRouteProblem((f) => { f.routeFiles.g.geometry.coordinates = bad; }, "g", "coordinate");
  }
  assertRouteProblem((f) => { delete f.routeDefs.routes.g; }, "routes.g", "no definition for this route file");
});

// Rules 18 to 22: notices.
function withNotice(over = {}) {
  const d = fixture();
  d.notices = [{
    id: "n1", kind: "closure", year: 2027, parades: ["p1"], time: "10:00", text: "The route closes.",
    sources: ["org"], checked: "2026-11-23", ...over,
  }];
  return d;
}
function noticeProblems(over, edit) {
  const d = withNotice(over);
  if (edit) edit(d);
  return checkData(d);
}
const hasProblem = (found, expected) => found.some((p) => p.where.includes("notices") && p.problem.includes(expected));

test("notices: a good list is clean, and the list is optional", () => {
  assert.deepEqual(checkData(withNotice()), []);
  assert.deepEqual(checkData(withNotice({ time: null })), []);
  const d = withNotice();
  delete d.notices[0].time;
  d.notices.push({ id: "n2", kind: "tow", year: 2026, parades: ["p1", "p2"], text: "Tow rule.", sources: ["news"], checked: "2026-11-23" });
  assert.deepEqual(checkData(d), []);
});

test("rule 18: notices is a list of objects with unique ids", () => {
  assert.ok(hasProblem(noticeProblems({}, (d) => { d.notices = {}; }), "must be a list"));
  assert.ok(hasProblem(noticeProblems({}, (d) => { d.notices = [5]; }), "not an object"));
  assert.ok(hasProblem(noticeProblems({ id: "Bad_Id" }), "id must be lowercase"));
  assert.ok(hasProblem(noticeProblems({}, (d) => { d.notices.push({ ...d.notices[0] }); }), "duplicate id"));
});

test("rule 19: kind, year and parades", () => {
  assert.ok(hasProblem(noticeProblems({ kind: "parking" }), "kind is not"));
  assert.ok(hasProblem(noticeProblems({ year: 27 }), "year must be"));
  assert.ok(hasProblem(noticeProblems({ year: "2027" }), "year must be"));
  assert.ok(hasProblem(noticeProblems({ year: 2027.5 }), "year must be"));
  assert.ok(hasProblem(noticeProblems({ parades: [] }), "parades must be a non-empty list"));
  assert.ok(hasProblem(noticeProblems({ parades: ["nope"] }), "unknown parade: nope"));
  assert.ok(hasProblem(noticeProblems({ parades: ["p1", "p1"] }), "repeats parade: p1"));
  assert.ok(hasProblem(noticeProblems({ parades: ["__proto__"] }), "unknown parade"));
});

test("rule 19: cities, in place of or beside parades", () => {
  const city = fixture().parades.find((p) => p.id === "p1").city;
  const d = withNotice({ kind: "rule", cities: [city] });
  delete d.notices[0].parades;
  delete d.notices[0].time;
  assert.deepEqual(checkData(d), []);
  assert.deepEqual(checkData(withNotice({ kind: "rule", time: undefined, cities: [city] })), []);
  assert.ok(hasProblem(noticeProblems({ cities: [] }), "cities must be a non-empty list"));
  assert.ok(hasProblem(noticeProblems({ cities: ["Nowhere"] }), "no parade is in the city: Nowhere"));
  assert.ok(hasProblem(noticeProblems({ cities: [city, city] }), `repeats city: ${city}`));
  assert.ok(hasProblem(noticeProblems({ cities: [city], parades: [] }), "parades must be a non-empty list when given"));
});

test("rule 20: text is a non-empty string of at most 240 characters", () => {
  assert.ok(hasProblem(noticeProblems({ text: "" }), "text must be"));
  assert.ok(hasProblem(noticeProblems({ text: 5 }), "text must be"));
  assert.ok(hasProblem(noticeProblems({ text: "x".repeat(241) }), "text must be"));
  assert.deepEqual(checkData(withNotice({ text: "x".repeat(240) })), []);
  assert.ok(checkData(withNotice({ text: `a ${String.fromCharCode(0x2014)} b` })).length > 0);
});

test("rule 21: sources and checked", () => {
  assert.ok(hasProblem(noticeProblems({ sources: [] }), "needs at least one source"));
  assert.ok(hasProblem(noticeProblems({ sources: ["nope"] }), "unknown source: nope"));
  assert.ok(hasProblem(noticeProblems({ sources: ["__proto__"] }), "unknown source"));
  assert.ok(hasProblem(noticeProblems({ checked: "2026-02-30" }), "checked is not a valid ISO date"));
  assert.ok(hasProblem(noticeProblems({ checked: undefined }), "checked is not a valid ISO date"));
});

test("rule 22: time only on a closure, HH:MM or null, and not after the start", () => {
  assert.ok(hasProblem(noticeProblems({ time: "25:00" }), "time is not HH:MM or null"));
  assert.ok(hasProblem(noticeProblems({ time: 900 }), "time is not HH:MM or null"));
  assert.ok(hasProblem(noticeProblems({ kind: "bus", time: "10:00" }), "time is allowed only on a closure"));
  assert.ok(hasProblem(noticeProblems({ kind: "tow", time: null }), "time is allowed only on a closure"));
  // p1 starts at 12:00 in 2027
  assert.deepEqual(checkData(withNotice({ time: "12:00" })), []);
  assert.ok(hasProblem(noticeProblems({ time: "12:01" }), "later than the parade start"));
  // p2 has no 2027 entry and no usual time: nothing to compare with
  assert.deepEqual(checkData(withNotice({ parades: ["p2"], time: "23:00" })), []);
  // no year entry: the usual time (p1 is 12:00)
  assert.ok(hasProblem(noticeProblems({ year: 2030, time: "13:00" }), "later than the parade start"));
});

// ---- drive times ----------------------------------------------------------------------------
function driveFixture() {
  const d = fixture();
  d.parades[1].city = "Other and Third";
  const dt = {
    built: "2026-11-24",
    method: "Shortest road route at typical speeds, no traffic.",
    attribution: "(c) OpenStreetMap contributors",
    towns: { Town: [-89, 30], Other: [-88.9, 30.1] },
    pairs: { "Other|Town": { miles: 12.3, minutes: 25 } },
  };
  return { d, dt };
}
const driveProblems = (mutate) => {
  const { d, dt } = driveFixture();
  mutate(dt, d);
  return checkData(d, { driveTimes: dt });
};

test("drive times: absent file is fine, a full table is clean (a city written A and B uses A)", () => {
  assert.deepEqual(checkData(driveFixture().d), []);
  assert.deepEqual(driveProblems(() => {}), []);
});

test("drive times: a missing pair is reported by name", () => {
  const found = driveProblems((dt) => delete dt.pairs["Other|Town"]);
  assert.ok(found.some((p) => p.where === "drive-times.pairs" && p.problem.includes("Other|Town")), JSON.stringify(found));
});

test("drive times: entries need positive numbers", () => {
  for (const bad of [{ miles: 0, minutes: 25 }, { miles: 3, minutes: -5 }, { miles: "3", minutes: 5 }, { miles: 3 }, null, { miles: NaN, minutes: 5 }]) {
    const found = driveProblems((dt) => (dt.pairs["Other|Town"] = bad));
    assert.ok(found.some((p) => p.where.includes("Other|Town")), JSON.stringify(bad));
  }
});

test("drive times: a malformed table is reported, not thrown", () => {
  assert.ok(checkData(driveFixture().d, { driveTimes: [] }).length > 0);
  assert.ok(driveProblems((dt) => (dt.pairs = null)).length > 0);
});

test("rule 17: boxed-in streets shape, when present", () => {
  const streets = [[[-88.8, 30.4], [-88.8, 30.41]], [[-88.79, 30.4], [-88.79, 30.41], [-88.78, 30.41]]];
  const set = (over) => (f) => { f.routeFiles.g.properties.boxedIn = { streets, metres: 250, review: "unreviewed", ...over }; };
  assert.deepEqual(routeProblems(set({})), []);
  assert.deepEqual(routeProblems(set({ review: "developer-reviewed" })), []);
  assertRouteProblem(set({ review: "maybe" }), "g", "boxedIn review");
  assertRouteProblem(set({ streets: [] }), "g", "boxedIn streets");
  assertRouteProblem(set({ streets: "x" }), "g", "boxedIn streets");
  assertRouteProblem(set({ streets: [[[-88.8, 30.4]]] }), "g", "boxedIn streets");
  assertRouteProblem(set({ streets: [[[-88.8, 30.4], [-88.8, "x"]]] }), "g", "boxedIn streets");
  assertRouteProblem(set({ metres: 0 }), "g", "boxedIn metres");
  assertRouteProblem(set({ metres: "5" }), "g", "boxedIn metres");
  assertRouteProblem(set({ metres: Infinity }), "g", "boxedIn metres");
  assertRouteProblem(set({ metres: NaN }), "g", "boxedIn metres");
  assertRouteProblem((f) => { f.routeFiles.g.properties.boxedIn = "yes"; }, "g", "boxedIn must be an object");
});

test("rule 17: parking lots shape, when present", () => {
  const list = [{ id: 1, at: [-88.8, 30.4], name: "City Lot", fee: "yes", capacity: 40, metres: 220 }];
  const set = (over) => (f) => { f.routeFiles.g.properties.lots = { list, review: "unreviewed", ...over }; };
  assert.deepEqual(routeProblems(set({})), []);
  assert.deepEqual(routeProblems(set({ review: "developer-reviewed" })), []);
  assertRouteProblem(set({ review: "maybe" }), "g", "lots review");
  assertRouteProblem(set({ list: [] }), "g", "lots list");
  assertRouteProblem(set({ list: "x" }), "g", "lots list");
  assertRouteProblem(set({ list: [{ ...list[0], at: [-88.8] }] }), "g", "lots list");
  assertRouteProblem(set({ list: [{ ...list[0], metres: 0 }] }), "g", "lots list");
  assertRouteProblem(set({ list: [null] }), "g", "lots list");
  assertRouteProblem((f) => { f.routeFiles.g.properties.lots = "yes"; }, "g", "lots must be an object");
});

test("rule 17: a route file with no properties is reported, not thrown", () => {
  assert.ok(routeProblems((f) => { delete f.routeFiles.g.properties; }).length > 0);
  assert.ok(routeProblems((f) => { f.routeFiles.g = {}; }).length > 0);
});

// Closure shapes (draw) and their traced file.
const drawNotice = (draw) => withNotice({ draw });
const hasDraw = (found, expected) => found.some((p) => p.where.includes("notices") && p.problem.includes(expected));
const goodDraw = [{ along: "Beach Boulevard", from: "Porter Avenue", to: "Caillavet Street" }, { on: "Howard Avenue", at: "Bellman Street" }];
function tracedFor(draw, over = {}) {
  return { closures: { n1: { lines: [], points: [], defHash: defHash(draw), review: "unreviewed", ...over } } };
}

test("draw: a good draw with a matching traced entry is clean", () => {
  assert.deepEqual(checkData(drawNotice(goodDraw), { closures: tracedFor(goodDraw) }), []);
});

test("draw: only on a closure notice, a non-empty list of well-shaped items", () => {
  assert.ok(hasDraw(checkData(withNotice({ kind: "tow", time: undefined, draw: goodDraw })), "draw is allowed only on a closure"));
  assert.ok(hasDraw(checkData(drawNotice([])), "draw must be a non-empty list"));
  assert.ok(hasDraw(checkData(drawNotice("x")), "draw must be a non-empty list"));
  assert.ok(hasDraw(checkData(drawNotice([5])), "draw[0]"));
  assert.ok(hasDraw(checkData(drawNotice([{ along: "A", from: "B" }])), "draw[0]"));
  assert.ok(hasDraw(checkData(drawNotice([{ on: "A", at: "" }])), "draw[0]"));
  assert.ok(hasDraw(checkData(drawNotice([{ on: "A", at: "B", to: "C" }])), "draw[0]"));
  assert.ok(hasDraw(checkData(drawNotice([{ along: "A", from: "B", to: "C", on: "D", at: "E" }])), "draw[0]"));
});

test("draw: needs a traced entry whose hash matches", () => {
  const missing = checkData(drawNotice(goodDraw), { closures: { closures: {} } });
  assert.ok(missing.some((p) => p.where === "notices.n1" && p.problem.includes("scripts/trace-closures.mjs")));
  const stale = checkData(drawNotice(goodDraw), { closures: tracedFor(goodDraw, { defHash: "0000" }) });
  assert.ok(stale.some((p) => p.problem.includes("scripts/trace-closures.mjs")));
  const noFile = checkData(drawNotice(goodDraw), { closures: { closures: {} } });
  assert.ok(noFile.length > 0);
});

test("the real notices that carry draw all have traced entries", () => {
  const closures = JSON.parse(readFileSync(new URL("../data/closures.json", import.meta.url), "utf8"));
  const found = checkData(real, { closures });
  assert.deepEqual(found.filter((p) => p.where.startsWith("notices")), []);
  assert.ok(real.notices.some((n) => n.draw));
});
