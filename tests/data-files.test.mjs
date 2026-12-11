import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatJson } from "../lib/format-data.mjs";
import { readModel, writeModel, flat, readModelAtRef, appendIds, addSource, addEvent, modelFiles, readPublisherTable } from "../lib/data-files.mjs";
import { toModel, ledgerFor } from "../scripts/migrations/2026-12-events-with-runs.lib.mjs";
import { frozenData } from "./fixtures/data.mjs";
import { frozenModel } from "./fixtures/model.mjs";

const base = join(tmpdir(), `mambo-migrate-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const fresh = () => {
  const dir = join(base, `t${++n}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
};
const noTexts = ({ texts, ...rest }) => rest;

test("formatJson writes a short scalar array on one line, and nested objects never on one line", () => {
  const text = formatJson({ a: [1, "two", true, null], b: { c: [] }, d: [{ e: 1 }], f: {} });
  assert.equal(text, '{\n  "a": [1, "two", true, null],\n  "b": {\n    "c": []\n  },\n  "d": [\n    {\n      "e": 1\n    }\n  ],\n  "f": {}\n}\n');
});

test("formatJson keeps a scalar array on one line up to 100 columns, indent, key and comma included", () => {
  // `  "k": [` is 8 columns, `]` and `,` 2 more: 90 columns of items fit exactly at 100.
  const fits = ["x".repeat(88)];
  const line = formatJson({ k: fits, z: 1 }).split("\n")[1];
  assert.equal(line.length, 100);
  assert.equal(line, `  "k": ${JSON.stringify(fits)},`);
  const over = ["x".repeat(89)];
  assert.equal(formatJson({ k: over, z: 1 }).split("\n")[1], '  "k": [');
  // The last entry has no comma, so one more column fits.
  assert.equal(formatJson({ k: over }).split("\n")[1].length, 100);
});

test("formatJson ends with exactly one newline and keeps key order", () => {
  const text = formatJson({ z: 1, a: 2 });
  assert.ok(text.endsWith("}\n") && !text.endsWith("\n\n"));
  assert.deepEqual(Object.keys(JSON.parse(text)), ["z", "a"]);
  assert.equal(formatJson("s"), '"s"\n');
});

test("formatJson round-trips the value", () => {
  const v = { a: [[1, 2], [{ b: "x" }]], c: "é \"q\"", d: -1.5 };
  assert.deepEqual(JSON.parse(formatJson(v)), v);
});

function smallModel() {
  const region = (id) => ({ id, slug: id, name: `Region ${id}`, shortName: id, title: `Every parade in ${id}`, counties: ["A"], bbox: [1, 2, 3, 4], osm: `${id}.osm.pbf`, places: ["Town"], steward: null });
  const series = (id, region) => ({
    id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: id, region, place: "Town", counties: ["A"],
    organiser: null, tags: ["day"], slot: { type: "offset", days: -3 }, usualTime: "12:00",
    route: { status: "none", group: null, note: "" }, follows: null, retired: null,
    seasons: { 2027: { runs: [{ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: [`s-${region}`], checked: "2026-11-23" }] } },
  });
  return {
    edition: { name: "Mambo", storagePrefix: "mambo-" },
    regions: {
      "r-b": { region: region("r-b"), events: [series("b1", "r-b"), series("b2", "r-b")], notices: [], sources: { "s-r-b": { name: "B", kind: "city", url: "https://b.example/", publisher: "pb" } }, submitted: null },
      "r-a": {
        region: region("r-a"), events: [series("a1", "r-a")],
        notices: [{ id: "n1", kind: "parking", region: "r-a", season: "2027", places: ["Town"], text: "Park.", sources: ["s-r-a"], checked: "2026-11-23" }],
        sources: { "s-r-a": { name: "A", kind: "city", url: "https://a.example/", publisher: "pa" } },
        submitted: { kreweCards: [{ event: "a1", season: "2027", theme: "T", sources: ["s-r-a"], checked: "2026-11-23" }], openDuring: [] },
      },
    },
    publishers: { pa: { name: "PA", url: "https://a.example" }, pb: { name: "PB", url: "https://b.example" } },
    organisers: {},
    ids: [{ kind: "series", id: "a1", appeared: "2026-11-01" }],
  };
}

test("writeModel then readModel gives back the same model, with every file's text", () => {
  const dir = fresh();
  const model = smallModel();
  writeModel(dir, model);
  const back = readModel(dir);
  assert.deepEqual(noTexts(back), { ...model, regions: { "r-a": model.regions["r-a"], "r-b": model.regions["r-b"] } });
  assert.deepEqual(Object.keys(back.regions), ["r-a", "r-b"]);
  assert.equal(back.texts["data/regions/r-a/events.json"], readFileSync(join(dir, "data/regions/r-a/events.json"), "utf8"));
  assert.deepEqual(JSON.parse(back.texts["data/regions/r-a/events.json"]), { version: 1, events: model.regions["r-a"].events });
});

test("writeModel returns only the paths whose text changed", () => {
  const dir = fresh();
  const model = smallModel();
  const first = writeModel(dir, model);
  assert.deepEqual(first.sort(), [
    "data/edition.json", "data/ids.json", "data/organisers.json", "data/publishers.json",
    "data/regions/r-a/events.json", "data/regions/r-a/notices.json", "data/regions/r-a/region.json", "data/regions/r-a/sources.json", "data/regions/r-a/submitted.json",
    "data/regions/r-b/events.json", "data/regions/r-b/notices.json", "data/regions/r-b/region.json", "data/regions/r-b/sources.json",
  ]);
  assert.deepEqual(writeModel(dir, model), []);
  model.regions["r-b"].events[0].name = "Renamed";
  assert.deepEqual(writeModel(dir, model), ["data/regions/r-b/events.json"]);
});

test("a file checked out with CRLF line ends counts as unchanged", () => {
  const dir = fresh();
  const model = smallModel();
  writeModel(dir, model);
  const p = join(dir, "data/edition.json");
  writeFileSync(p, readFileSync(p, "utf8").replaceAll("\n", "\r\n"));
  assert.deepEqual(writeModel(dir, model), []);
  assert.equal(readModel(dir).texts["data/edition.json"], formatJson(model.edition));
});

test("a model with no ledger writes no data/ids.json and reads back with ids null", () => {
  const dir = fresh();
  const model = { ...smallModel(), ids: null };
  assert.ok(!writeModel(dir, model).includes("data/ids.json"));
  assert.equal(readModel(dir).ids, null);
  assert.ok(!modelFiles(dir).includes("data/ids.json"));
  assert.ok(modelFiles(dir).includes("data/regions/r-a/submitted.json"));
});

test("readModel refuses a file of an unknown version", () => {
  const dir = fresh();
  writeModel(dir, smallModel());
  writeFileSync(join(dir, "data/organisers.json"), formatJson({ version: 2, organisers: {} }));
  assert.throws(() => readModel(dir), /data\/organisers\.json.*version 2/);
});

test("flat merges sources and keeps region order, sorted by region id", () => {
  const f = flat(smallModel());
  assert.deepEqual(f.events.map((e) => e.id), ["a1", "b1", "b2"]);
  assert.deepEqual(Object.keys(f.regions), ["r-a", "r-b"]);
  assert.equal(f.regions["r-a"].name, "Region r-a");
  assert.deepEqual(Object.keys(f.sources), ["s-r-a", "s-r-b"]);
  assert.deepEqual(f.notices.map((x) => x.id), ["n1"]);
  assert.deepEqual(f.kreweCards.map((c) => c.event), ["a1"]);
  assert.deepEqual(f.openDuring, []);
  assert.equal(f.edition.name, "Mambo");
  assert.deepEqual(Object.keys(f.publishers), ["pa", "pb"]);
  const one = flat(smallModel(), ["r-b"]);
  assert.deepEqual(one.events.map((e) => e.id), ["b1", "b2"]);
  assert.deepEqual(Object.keys(one.sources), ["s-r-b"]);
  assert.throws(() => flat(smallModel(), ["nowhere"]), /unknown region nowhere/);
});

test("flat follows the edition's region order when it has one", () => {
  const m = smallModel();
  m.edition.regions = ["r-b", "r-a"];
  const f = flat(m);
  assert.deepEqual(Object.keys(f.regions), ["r-b", "r-a"]);
  assert.deepEqual(f.events.map((e) => e.id), ["b1", "b2", "a1"]);
  assert.deepEqual(Object.keys(f.sources), ["s-r-b", "s-r-a"]);
  assert.deepEqual(Object.keys(flat(m, ["r-a", "r-b"]).regions), ["r-b", "r-a"]);
});

test("appendIds adds missing entries with the given date and never removes", () => {
  const model = smallModel();
  model.ids.push({ kind: "source", id: "gone-one", appeared: "2026-10-01", gone: "2026-10-09" });
  const added = appendIds(model, [{ kind: "series", id: "a1" }, { kind: "series", id: "b1" }, { kind: "group", id: "g" }], "2026-12-11");
  assert.deepEqual(added, [{ kind: "series", id: "b1", appeared: "2026-12-11" }, { kind: "group", id: "g", appeared: "2026-12-11" }]);
  assert.deepEqual(model.ids, [
    { kind: "group", id: "g", appeared: "2026-12-11" },
    { kind: "series", id: "a1", appeared: "2026-11-01" },
    { kind: "series", id: "b1", appeared: "2026-12-11" },
    { kind: "source", id: "gone-one", appeared: "2026-10-01", gone: "2026-10-09" },
  ]);
  assert.deepEqual(appendIds(model, [], "2026-12-12"), []);
  assert.equal(model.ids.length, 4);
});

test("addSource and addEvent add to a region and refuse a second copy of an id", () => {
  const model = smallModel();
  addSource(model, "r-b", "s-new", { name: "N", kind: "news", url: "https://n.example/", publisher: "pb" });
  assert.deepEqual(Object.keys(model.regions["r-b"].sources), ["s-r-b", "s-new"]);
  assert.throws(() => addSource(model, "r-b", "s-r-a", {}), /source s-r-a is already in r-a/);
  assert.throws(() => addSource(model, "nowhere", "x", {}), /unknown region nowhere/);
  const s = { ...model.regions["r-b"].events[0], id: "b3" };
  addEvent(model, s);
  assert.deepEqual(model.regions["r-b"].events.map((e) => e.id), ["b1", "b2", "b3"]);
  assert.throws(() => addEvent(model, { ...s, id: "a1" }), /series a1 is already in r-a/);
  assert.throws(() => addEvent(model, { ...s, id: "z", region: "nowhere" }), /unknown region nowhere/);
});

const legacyFile = () => ({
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
const siteFile = () => ({ name: "Mambo", shortName: "M", tagline: "T", origin: "https://x.example", corrections: null, live: null, turnstileSiteKey: null, timeZone: "America/Chicago" });

function gitRepo() {
  const dir = fresh();
  const git = (args, date) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` },
  });
  git(["init", "-q"], "2026-01-01");
  mkdirSync(join(dir, "data"), { recursive: true });
  return { dir, git };
}

test("readModelAtRef on a ref with only data/parades.json returns the converted model, ledger from its history", () => {
  const { dir, git } = gitRepo();
  const first = legacyFile();
  writeFileSync(join(dir, "data/parades.json"), JSON.stringify(first));
  writeFileSync(join(dir, "data/site.json"), JSON.stringify(siteFile()));
  git(["add", "data"], "2026-11-01");
  git(["commit", "-q", "-m", "one"], "2026-11-01");
  const second = legacyFile();
  second.parades.push({ ...second.parades[0], id: "p2", organiser: null });
  writeFileSync(join(dir, "data/parades.json"), JSON.stringify(second));
  git(["commit", "-q", "-am", "two"], "2026-11-05");

  const model = readModelAtRef("HEAD", dir);
  const expected = toModel(second, siteFile(), { table: readPublisherTable(), routeDefs: { routes: {} } });
  expected.ids = ledgerFor(expected, [{ date: "2026-11-01", data: first }, { date: "2026-11-05", data: second }], "2026-11-05");
  assert.deepEqual(noTexts(model), expected);
  assert.deepEqual(model.ids.filter((e) => e.kind === "series"), [
    { kind: "series", id: "p1", appeared: "2026-11-01" },
    { kind: "series", id: "p2", appeared: "2026-11-05" },
  ]);
  assert.equal(model.regions["ms-coast"].sources["wlox-1"].publisher, "wlox");

  // The ref before p2 existed converts as it was then.
  assert.deepEqual(readModelAtRef("HEAD~1", dir).regions["ms-coast"].events.map((e) => e.id), ["p1"]);
});

test("frozenModel is the frozen parade file converted, flat, and a fresh copy each call", () => {
  const routeDefs = JSON.parse(readFileSync(new URL("../data/route-defs.json", import.meta.url), "utf8"));
  const model = toModel(frozenData(), siteFile(), { table: readPublisherTable(), routeDefs });
  const frozen = frozenModel();
  const converted = flat(model);
  for (const key of ["events", "notices", "sources", "regions", "organisers", "kreweCards", "openDuring"]) assert.deepEqual(frozen[key], converted[key], key);
  assert.equal(frozen.events.length, 177);
  frozen.events[0].name = "Changed";
  assert.notEqual(frozenModel().events[0].name, "Changed");
});

test("readModelAtRef on a ref holding the new files reads them as they are", () => {
  const { dir, git } = gitRepo();
  const model = smallModel();
  writeModel(dir, model);
  git(["add", "data"], "2026-11-01");
  git(["commit", "-q", "-m", "model"], "2026-11-01");
  rmSync(join(dir, "data"), { recursive: true, force: true });
  const back = readModelAtRef("HEAD", dir);
  assert.deepEqual(noTexts(back), model);
  assert.equal(back.texts["data/edition.json"], formatJson(model.edition));
});
