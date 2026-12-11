import { test, after } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  toModel, toLegacy, byRegion, roundTripProblem, publisherOf, organiserId, ledgerFrom, ledgerFor,
} from "../scripts/migrations/2026-12-events-with-runs.lib.mjs";
import { readModelAtRef, readPublisherTable } from "../lib/data-files.mjs";
import { convertAtRef, readModelAtAnyRef } from "../scripts/migrations/2026-12-events-with-runs.ref.mjs";
import { withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { loadAt } from "../scripts/ci/season-report.mjs";
import { dataDiff } from "../scripts/ci/season-lib.mjs";
import { frozenData } from "./fixtures/data.mjs";

const readJson = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const table = readPublisherTable();
const routeDefs = readJson("../data/route-defs.json");
// The frozen copy, so the test pins the migration and not what the weekly bot has changed since.
const inputs = { "tests/fixtures/parades-2026-12-10.json": frozenData };

const TABLE = {
  version: 1,
  publishers: {
    news: { name: "News Co", url: "https://news.example", hosts: ["news.example", "www.news.example"] },
    city: { name: "City of Town", url: "https://city.example", hosts: ["city.example"], sources: ["archived-map"] },
    spare: { name: "Spare", url: "https://spare.example", hosts: [] },
  },
};

const SITE = { name: "Mambo", shortName: "M", tagline: "T", origin: "https://x.example", corrections: null, live: "https://api.x.example", turnstileSiteKey: null, timeZone: "America/Chicago" };

const parade = (id, region, city, over = {}) => ({
  id, name: `Parade ${id}`, region, city, counties: ["A"], organiser: null, tags: ["day"],
  slot: { type: "offset", days: -3 }, usualTime: "12:00", follows: null, route: { status: "none", group: null, note: "" },
  years: { 2027: { date: "2027-02-06", time: "12:00", status: "confirmed", sources: [region === "r-two" ? "city-1" : "news-1"], checked: "2026-11-23" } },
  ...over,
});

function legacy() {
  return {
    version: 1,
    regions: {
      "r-two": { name: "Two", shortName: "two", title: "Every parade in two", slug: "two", counties: ["B"], bbox: [5, 6, 7, 8], osm: "two.osm.pbf" },
      "r-one": { name: "One", shortName: "one", title: "Every parade in one", slug: "one", counties: ["A"], bbox: [1, 2, 3, 4], osm: "one.osm.pbf" },
    },
    sources: {
      "news-1": { name: "News list", kind: "news", url: "https://www.news.example/list" },
      "city-1": { name: "City page", kind: "city", url: "https://city.example/page" },
      "archived-map": { name: "City map, archived", kind: "city", url: "https://web.archive.org/web/2025/https://city.example/map.pdf" },
    },
    parades: [
      parade("p1", "r-one", "Town One", {
        organiser: "St. Paul's Krewe & Co.",
        route: { status: "text", group: "g-one", note: "" },
        years: {
          2026: { date: "2026-02-14", time: null, status: "reported", sources: ["news-1"], checked: "2026-11-23", note: "Rained out." },
          2027: { date: "2027-02-06", time: "12:00", status: "confirmed", sources: ["news-1"], checked: "2026-11-23", slotException: "Moved for the game." },
        },
      }),
      parade("p2", "r-two", "Town Two", { organiser: "Krewe Two", follows: "p3" }),
      parade("p3", "r-one", "Town Three"),
    ],
    notices: [
      { id: "n1", kind: "closure", year: 2027, parades: ["p1"], time: "11:30", draw: [{ on: "Main", at: "First" }], text: "Main closes.", sources: ["news-1"], checked: "2026-11-23" },
      { id: "n2", kind: "parking", year: 2027, cities: ["Town Two"], text: "Park here.", sources: ["city-1"], checked: "2026-11-23" },
    ],
  };
}
const ROUTE_DEFS = { routes: { "g-one": { "read from": ["archived-map"] } } };
const convert = (x = legacy(), over = {}) => toModel(x, SITE, { table: TABLE, routeDefs: ROUTE_DEFS, ...over });

for (const [name, read] of Object.entries(inputs)) {
  test(`the round trip is exact on ${name}: toLegacy(toModel(x)) is x, its lists grouped by region`, () => {
    const x = read();
    const model = toModel(x, SITE, { table, routeDefs });
    const back = toLegacy(model);
    assert.ok(isDeepStrictEqual(back, byRegion(x)));
    assert.equal(roundTripProblem(x, SITE, model), null);
    // Grouping by region moves items between regions only: inside each region the order is the file's.
    for (const key of ["parades", "notices"]) {
      assert.equal(back[key].length, x[key].length);
      assert.ok(isDeepStrictEqual([...back[key]].sort(byId), [...x[key]].sort(byId)));
    }
    for (const r of Object.keys(x.regions)) {
      assert.deepEqual(back.parades.filter((p) => p.region === r), x.parades.filter((p) => p.region === r));
    }
  });

  test(`every source in ${name} maps to a publisher in the table, every organiser maps, and no id has two names`, () => {
    const x = read();
    const model = toModel(x, SITE, { table, routeDefs });
    for (const [id, s] of Object.entries(x.sources)) assert.ok(table.publishers[publisherOf(id, s, table)], id);
    const names = [...new Set(x.parades.map((p) => p.organiser).filter((o) => o != null))];
    assert.equal(Object.keys(model.organisers).length, names.length);
    for (const nm of names) assert.equal(model.organisers[organiserId(nm)].name, nm);
  });
}
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

test("the publisher table names each host and each source once, with an https home page", () => {
  const seen = new Map();
  for (const [id, p] of Object.entries(table.publishers)) {
    assert.deepEqual(Object.keys(p).filter((k) => !["name", "url", "hosts", "sources"].includes(k)), [], id);
    assert.match(p.url, /^https:\/\/[a-z0-9.-]+$/, id);
    for (const h of [...p.hosts, ...(p.sources ?? []).map((s) => `source ${s}`)]) {
      assert.ok(!seen.has(h), `${h} in ${id} and ${seen.get(h)}`);
      seen.set(h, id);
    }
  }
  assert.deepEqual(Object.keys(table.publishers), Object.keys(table.publishers).sort());
});

test("a series is the parade in S3 order, with its runs and the organiser's id", () => {
  const m = convert();
  assert.deepEqual(Object.keys(m.regions), ["r-one", "r-two"]);
  const p1 = m.regions["r-one"].events[0];
  assert.deepEqual(Object.keys(p1), ["id", "was", "kind", "shape", "calendar", "name", "region", "place", "counties", "organiser", "tags", "slot", "usualTime", "route", "follows", "retired", "seasons"]);
  assert.deepEqual(p1, {
    id: "p1", was: [], kind: "parade", shape: "route", calendar: "carnival", name: "Parade p1", region: "r-one", place: "Town One", counties: ["A"],
    organiser: "st-pauls-krewe-and-co", tags: ["day"], slot: { type: "offset", days: -3 }, usualTime: "12:00",
    route: { status: "text", group: "g-one", note: "" }, follows: null, retired: null,
    seasons: {
      2026: { runs: [{ date: "2026-02-14", time: null, evidence: "reported", sources: ["news-1"], checked: "2026-11-23", note: "Rained out." }] },
      2027: { runs: [{ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["news-1"], checked: "2026-11-23", slotException: "Moved for the game." }] },
    },
  });
  assert.deepEqual(Object.keys(p1.seasons[2027].runs[0]), ["date", "time", "evidence", "sources", "checked", "slotException"]);
  assert.deepEqual(m.regions["r-one"].events.map((e) => e.id), ["p1", "p3"]);
  assert.deepEqual(m.organisers, { "krewe-two": { name: "Krewe Two" }, "st-pauls-krewe-and-co": { name: "St. Paul's Krewe & Co." } });
});

test("regions, notices, sources, publishers and the edition take their new shapes", () => {
  const m = convert();
  assert.deepEqual(m.regions["r-two"].region, { id: "r-two", slug: "two", name: "Two", shortName: "two", title: "Every parade in two", counties: ["B"], bbox: [5, 6, 7, 8], osm: "two.osm.pbf", places: ["Town Two"], steward: null });
  assert.deepEqual(m.regions["r-one"].region.places, ["Town One", "Town Three"]);
  assert.deepEqual(m.regions["r-one"].notices, [{ id: "n1", kind: "closure", region: "r-one", season: "2027", events: ["p1"], time: "11:30", draw: [{ on: "Main", at: "First" }], text: "Main closes.", sources: ["news-1"], checked: "2026-11-23" }]);
  assert.deepEqual(m.regions["r-two"].notices, [{ id: "n2", kind: "parking", region: "r-two", season: "2027", places: ["Town Two"], text: "Park here.", sources: ["city-1"], checked: "2026-11-23" }]);
  assert.deepEqual(m.regions["r-one"].sources, {
    "news-1": { name: "News list", kind: "news", url: "https://www.news.example/list", publisher: "news" },
    "archived-map": { name: "City map, archived", kind: "city", url: "https://web.archive.org/web/2025/https://city.example/map.pdf", publisher: "city" },
  });
  assert.deepEqual(m.regions["r-two"].sources, { "city-1": { name: "City page", kind: "city", url: "https://city.example/page", publisher: "city" } });
  assert.deepEqual(m.publishers, { city: { name: "City of Town", url: "https://city.example" }, news: { name: "News Co", url: "https://news.example" }, spare: { name: "Spare", url: "https://spare.example" } });
  // regions keep the legacy file's order, the order the page lists them in
  assert.deepEqual(m.edition, { ...SITE, storagePrefix: "mambo-", calendars: ["carnival", "civil"], kinds: ["parade"], regions: ["r-two", "r-one"] });
  assert.deepEqual(Object.keys(m.edition), ["name", "shortName", "tagline", "origin", "live", "corrections", "turnstileSiteKey", "timeZone", "storagePrefix", "calendars", "kinds", "regions"]);
  assert.equal(m.regions["r-one"].submitted, null);
  assert.equal(m.ids, null);
  assert.equal(roundTripProblem(legacy(), SITE, m), null);
});

test("organiserId lowercases, spells & as and, drops apostrophes and periods, and hyphenates the rest", () => {
  assert.equal(organiserId("St. Paul's Carnival Association"), "st-pauls-carnival-association");
  assert.equal(organiserId("LuLu’s"), "lulus");
  assert.equal(organiserId("Krewe of Shoe-Be-Boozie"), "krewe-of-shoe-be-boozie");
  assert.equal(organiserId("Gulf Shores & Orange Beach"), "gulf-shores-and-orange-beach");
  assert.equal(organiserId("  (The)  Wharf!! "), "the-wharf");
  assert.throws(() => organiserId("..."), /organiser name "\.\.\." gives no id/);
});

test("publisherOf takes a listed source id first, then the URL's host", () => {
  assert.equal(publisherOf("archived-map", { url: "https://web.archive.org/x" }, TABLE), "city");
  assert.equal(publisherOf("any", { url: "https://www.news.example/a" }, TABLE), "news");
  assert.throws(() => publisherOf("odd", { url: "https://elsewhere.example/a" }, TABLE), /^Error: unknown publisher for odd \(elsewhere\.example\)$/);
});

test("the migration stops on a notice across two regions, naming it", () => {
  const x = legacy();
  x.notices[0].parades = ["p1", "p2"];
  assert.throws(() => convert(x), /notice n1 spans two regions: r-one, r-two/);
  const y = legacy();
  y.notices[1].cities = ["Town One", "Town Two"];
  assert.throws(() => convert(y), /notice n2 spans two regions: r-one, r-two/);
  const z = legacy();
  z.notices[1].cities = ["Nowhere"];
  assert.throws(() => convert(z), /notice n2 names a place no parade is in: Nowhere/);
});

test("the migration stops on a source cited from two regions, or from none, naming it", () => {
  const x = legacy();
  x.notices[1].sources = ["news-1"];
  assert.throws(() => convert(x), /source news-1 is cited from two regions: r-one, r-two/);
  const y = legacy();
  assert.throws(() => convert(y, { routeDefs: { routes: { "g-one": { "read from": ["city-1"] } } } }), /source city-1 is cited from two regions: r-one, r-two/);
  const z = legacy();
  z.sources.unused = { name: "U", kind: "news", url: "https://news.example/u" };
  assert.throws(() => convert(z), /source unused is cited by no region/);
});

test("the migration stops on a source with an unknown host, naming it", () => {
  const x = legacy();
  x.sources["news-1"].url = "https://stranger.example/list";
  assert.throws(() => convert(x), /unknown publisher for news-1 \(stranger\.example\)/);
});

test("the migration stops when two organiser names give one id, naming it", () => {
  const x = legacy();
  x.parades[2].organiser = "Krewe two";
  assert.throws(() => convert(x), /organiser id krewe-two has two names: "Krewe Two", "Krewe two"/);
});

test("the migration stops on a field it does not know, so nothing is dropped", () => {
  const x = legacy();
  x.parades[0].colour = "gold";
  assert.throws(() => convert(x), /parade p1 has a field the migration does not know: colour/);
  const y = legacy();
  y.parades[0].years[2027].state = "moved";
  assert.throws(() => convert(y), /parade p1 season 2027 has a field the migration does not know: state/);
  const z = legacy();
  z.notices[0].colour = "gold";
  assert.throws(() => convert(z), /notice n1 has a field the migration does not know: colour/);
  assert.throws(() => toModel(legacy(), { ...SITE, flags: {} }, { table: TABLE, routeDefs: ROUTE_DEFS }), /site has a field the migration does not know: flags/);
  assert.throws(() => convert({ ...legacy(), extra: [] }), /the parade file has a field the migration does not know: extra/);
  const w = legacy();
  w.parades[0].region = "r-nine";
  assert.throws(() => convert(w), /parade p1 is in an unknown region: r-nine/);
});

test("krewe cards and the business list move to submitted.json with their renames, and back", () => {
  const x = legacy();
  x.kreweCards = [
    { parade: "p2", year: 2027, theme: "Under the sea", floats: 12, sources: ["city-1"], checked: "2026-11-23" },
    { parade: "p1", year: 2026, signatureThrow: "Moon pies", sources: ["news-1"], checked: "2026-11-23" },
  ];
  x.places = [{ id: "shop", name: "Shop", where: "Main St", hours: "9 to 5", parades: ["p1", "p3"], offers: ["restroom"], year: 2027, sources: ["news-1"], checked: "2026-11-23" }];
  const m = convert(x);
  assert.deepEqual(m.regions["r-one"].submitted, {
    kreweCards: [{ event: "p1", season: "2026", signatureThrow: "Moon pies", sources: ["news-1"], checked: "2026-11-23" }],
    openDuring: [{ id: "shop", name: "Shop", where: "Main St", hours: "9 to 5", events: ["p1", "p3"], offers: ["restroom"], season: "2027", sources: ["news-1"], checked: "2026-11-23" }],
  });
  assert.deepEqual(Object.keys(m.regions["r-one"].submitted.openDuring[0]), ["id", "name", "where", "hours", "events", "offers", "season", "sources", "checked"]);
  assert.deepEqual(m.regions["r-two"].submitted, {
    kreweCards: [{ event: "p2", season: "2027", theme: "Under the sea", floats: 12, sources: ["city-1"], checked: "2026-11-23" }],
    openDuring: [],
  });
  assert.equal(roundTripProblem(x, SITE, m), null);
  assert.deepEqual(toLegacy(m).kreweCards, [x.kreweCards[1], x.kreweCards[0]]);
  assert.deepEqual(toLegacy(m).places, x.places);

  const y = legacy();
  y.places = [{ ...x.places[0], parades: ["p1", "p2"] }];
  assert.throws(() => convert(y), /business shop spans two regions: r-one, r-two/);
});

test("roundTripProblem names the first difference", () => {
  const m = convert();
  m.regions["r-one"].events[1].seasons[2027].runs[0].time = "13:00";
  assert.equal(roundTripProblem(legacy(), SITE, m), "parades[1].years.2027.time: \"12:00\" became \"13:00\"");
  const n = convert();
  n.edition.tagline = "Other";
  assert.equal(roundTripProblem(legacy(), SITE, n), "site.tagline: \"T\" became \"Other\"");
});

const commit = (date, { regions = ["r"], parades = [], notices = [], sources = [] }) => ({
  date,
  data: {
    version: 1,
    regions: Object.fromEntries(regions.map((r) => [r, { name: r }])),
    sources: Object.fromEntries(sources.map((s) => [s, { name: s, kind: "news", url: "https://news.example/" }])),
    parades: parades.map(([id, group]) => ({ id, region: regions[0], route: { status: group ? "text" : "none", group, note: "" } })),
    notices: notices.map((id) => ({ id })),
  },
});

test("ledgerFrom gives each id of each kind the date it first appeared, and marks one no longer there as gone", () => {
  const history = [
    commit("2026-11-01", { parades: [["a", "g1"]], sources: ["s1"], notices: ["n1"] }),
    commit("2026-11-05", { parades: [["a", "g1"], ["b", null]], sources: ["s1", "s2"], notices: ["n1", "n2"] }),
    commit("2026-11-09", { regions: ["r", "r2"], parades: [["a", "g1"], ["b", "g2"]], sources: ["s1", "s2"], notices: ["n2"] }),
  ];
  assert.deepEqual(ledgerFrom(history), [
    { kind: "group", id: "g1", appeared: "2026-11-01" },
    { kind: "group", id: "g2", appeared: "2026-11-09" },
    { kind: "notice", id: "n1", appeared: "2026-11-01", gone: "2026-11-09" },
    { kind: "notice", id: "n2", appeared: "2026-11-05" },
    { kind: "region", id: "r", appeared: "2026-11-01" },
    { kind: "region", id: "r2", appeared: "2026-11-09" },
    { kind: "series", id: "a", appeared: "2026-11-01" },
    { kind: "series", id: "b", appeared: "2026-11-05" },
    { kind: "source", id: "s1", appeared: "2026-11-01" },
    { kind: "source", id: "s2", appeared: "2026-11-05" },
  ]);
  // Out-of-order dates: the earliest date wins.
  assert.deepEqual(ledgerFrom([commit("2026-11-09", { notices: ["n1"] }), commit("2026-11-05", { notices: ["n1"] })]).find((e) => e.id === "n1"), { kind: "notice", id: "n1", appeared: "2026-11-05" });
  assert.deepEqual(ledgerFrom([]), []);
});

test("ledgerFrom leaves out a group no longer there (S4 allows gone only for notice and source) and stops on a gone series or region", () => {
  const history = [
    commit("2026-11-01", { regions: ["r", "r2"], parades: [["a", "g1"], ["b", "g2"]], notices: ["n1"] }),
    commit("2026-11-05", { regions: ["r", "r2"], parades: [["a", "g1"], ["b", null]], notices: [] }),
  ];
  const omitted = [];
  const ids = ledgerFrom(history, omitted);
  assert.equal(ids.find((e) => e.id === "g2"), undefined);
  assert.deepEqual(ids.find((e) => e.id === "g1"), { kind: "group", id: "g1", appeared: "2026-11-01" });
  assert.deepEqual(ids.find((e) => e.id === "n1"), { kind: "notice", id: "n1", appeared: "2026-11-01", gone: "2026-11-05" });
  assert.deepEqual(omitted, ["g2"]);
  // ledgerFor passes the omitted list through and keeps the group out.
  const viaFor = [];
  assert.equal(ledgerFor({ regions: {}, publishers: {}, organisers: {} }, history, "2026-12-01", viaFor).find((e) => e.id === "g2"), undefined);
  assert.deepEqual(viaFor, ["g2"]);
  assert.throws(() => ledgerFrom([history[0], commit("2026-11-05", { regions: ["r", "r2"], parades: [["a", "g1"]], notices: ["n1"] })]), /series b .*gone/);
  assert.throws(() => ledgerFrom([history[0], commit("2026-11-05", { regions: ["r"], parades: [["a", "g1"], ["b", "g2"]], notices: ["n1"] })]), /region r2 .*gone/);
});

test("ledgerFor adds publishers and organisers at the first date a source or series naming them appeared", () => {
  const m = convert();
  const x = legacy();
  const early = { ...x, parades: [x.parades[1]], notices: [x.notices[1]], sources: { "city-1": x.sources["city-1"] } };
  const ids = ledgerFor(m, [{ date: "2026-10-01", data: early }, { date: "2026-10-20", data: x }], "2026-12-01");
  const pick = (kind) => ids.filter((e) => e.kind === kind);
  assert.deepEqual(pick("publisher"), [
    { kind: "publisher", id: "city", appeared: "2026-10-01" },
    { kind: "publisher", id: "news", appeared: "2026-10-20" },
    { kind: "publisher", id: "spare", appeared: "2026-12-01" },
  ]);
  assert.deepEqual(pick("organiser"), [
    { kind: "organiser", id: "krewe-two", appeared: "2026-10-01" },
    { kind: "organiser", id: "st-pauls-krewe-and-co", appeared: "2026-10-20" },
  ]);
  assert.deepEqual(pick("series").map((e) => [e.id, e.appeared]), [["p1", "2026-10-20"], ["p2", "2026-10-01"], ["p3", "2026-10-20"]]);
  assert.deepEqual(pick("group"), [{ kind: "group", id: "g-one", appeared: "2026-10-20" }]);
  assert.deepEqual(ids.map((e) => e.kind), [...ids.map((e) => e.kind)].sort());
  // An id the model holds but no commit did gets the run's date.
  assert.deepEqual(ledgerFor(m, [], "2026-12-01").filter((e) => e.appeared !== "2026-12-01"), []);
});

// ---- a git ref still in the old single-file layout ----------------------------------------------------

const base = join(tmpdir(), `mambo-migrate-ref-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let repos = 0;

// A repository with one commit per entry of `versions` (each a parade file), dated as given.
function oldLayoutRepo(versions) {
  const dir = join(base, `r${++repos}`);
  mkdirSync(join(dir, "data"), { recursive: true });
  const git = (args, date) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` },
  });
  git(["init", "-q"], "2026-01-01");
  for (const [date, file] of versions) {
    writeFileSync(join(dir, "data/parades.json"), JSON.stringify(file));
    writeFileSync(join(dir, "data/site.json"), JSON.stringify(SITE));
    git(["add", "data"], date);
    git(["commit", "-q", "-m", `at ${date}`], date);
  }
  return dir;
}

const oldFile = () => ({
  version: 1,
  regions: { "ms-coast": { name: "Coast", shortName: "the Coast", title: "Every parade", slug: "coast", counties: ["Harrison"], bbox: [1, 2, 3, 4], osm: "ms.osm.pbf" } },
  sources: { "wlox-1": { name: "WLOX list", kind: "news", url: "https://www.wlox.com/list" } },
  parades: [{
    id: "p1", name: "Parade one", region: "ms-coast", city: "Biloxi", counties: ["Harrison"], organiser: "Krewe One", tags: ["day"],
    slot: { type: "offset", days: -3 }, usualTime: "12:00", follows: null, route: { status: "none", group: null, note: "" },
    years: { 2027: { date: "2027-02-06", time: "12:00", status: "reported", sources: ["wlox-1"], checked: "2026-11-23" } },
  }],
  notices: [],
});

test("convertAtRef converts the old files at a ref, the ledger from the history of the parade file", () => {
  const first = oldFile();
  const second = oldFile();
  second.parades.push({ ...second.parades[0], id: "p2", organiser: null });
  const dir = oldLayoutRepo([["2026-11-01", first], ["2026-11-05", second]]);

  const { model, omitted } = convertAtRef("HEAD", dir);
  assert.deepEqual(omitted, []);
  assert.deepEqual(model.ids.filter((e) => e.kind === "series"), [
    { kind: "series", id: "p1", appeared: "2026-11-01" },
    { kind: "series", id: "p2", appeared: "2026-11-05" },
  ]);
  assert.equal(model.regions["ms-coast"].sources["wlox-1"].publisher, "wlox");
  // The ref before p2 existed converts as it was then.
  assert.deepEqual(convertAtRef("HEAD~1", dir).model.regions["ms-coast"].events.map((e) => e.id), ["p1"]);
  assert.equal(convertAtRef("HEAD", dir, { ledger: false }).model.ids, null);
});

test("readModelAtAnyRef converts a ref in the old layout, and readModelAtRef refuses it", () => {
  const dir = oldLayoutRepo([["2026-11-01", oldFile()]]);
  const model = readModelAtAnyRef("HEAD", dir);
  assert.deepEqual(model.texts, {});
  assert.deepEqual(model.regions["ms-coast"].events.map((e) => e.id), ["p1"]);
  assert.throws(() => readModelAtRef("HEAD", dir), /HEAD has no data\/edition\.json/);
});

test("loadAt reads the data and routes at a ref still in the old layout, converted", () => {
  const dir = oldLayoutRepo([["2026-11-01", oldFile()]]);
  const { data, routes } = loadAt("HEAD", dir);
  assert.deepEqual(routes, []);
  assert.deepEqual(data.events.map((e) => [e.id, e.place, writtenRuns(e, "2027").map((r) => [r.date, r.evidence])]), [["p1", "Biloxi", [["2027-02-06", "reported"]]]]);
  assert.equal(data.organisers[data.events[0].organiser].name, "Krewe One");
  assert.deepEqual(Object.keys(data.sources), ["wlox-1"]);
});

test("a base in the old layout diffs against a head in the new files", () => {
  const dir = oldLayoutRepo([["2026-11-01", oldFile()]]);
  const was = loadAt("HEAD", dir).data;
  const now = structuredClone(was);
  now.events[0] = withRuns(now.events[0], "2027", [{ ...writtenRuns(now.events[0], "2027")[0], evidence: "confirmed" }]);
  assert.deepEqual(dataDiff(was, now), ["**Parade one** 2027: `2027-02-06 12:00 reported` → `2027-02-06 12:00 confirmed`"]);
  assert.deepEqual(dataDiff(was, was), []);
});
