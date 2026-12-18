import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { seriesNeeds } from "../lib/offline.mjs";
import { FEATURE_PACKS, MAP_LIBS, UNCACHED, mapPackName, needsFor, packOf, planPacks } from "../lib/packs.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const sha32 = (b) => sha(b).slice(0, 32);

test("packOf: each row of the table", () => {
  const rows = [
    ["data/r/ms-coast/events.json", "region:ms-coast"],
    ["data/r/la-nola/routes.json", "region:la-nola"],
    ["data/r/al-mobile/drive-times.json", "region:al-mobile"],
    ["data/r/ms-coast/closures.json", "region:ms-coast"],
    ["map/g/biloxi-main.1a2b3c4d.pmtiles", "map:biloxi-main"],
    ["map.mjs", "mapcode"],
    ["vendor/maplibre/maplibre-gl.mjs", "mapcode"],
    ["map/layers-light.json", "mapcode"],
    ["map/layers-dark.json", "mapcode"],
    ["map/no-fflate.mjs", "mapcode"],
    ["lib/walk-rings.mjs", "mapcode"],
    ["lib/map-data.mjs", "mapcode"],
    ["lib/map-legend.mjs", "core"],
    ["admin/app.mjs", "admin"],
    ["admin/lib/admin.mjs", "admin"],
    ["card/p1.svg", UNCACHED],
    ["fonts/OFL-hepta-slab.txt", UNCACHED],
    ["fonts/OFL-archivo.txt", UNCACHED],
    ["_headers", UNCACHED],
    ["p/x/index.html", UNCACHED],
    ["feed/all.json", UNCACHED],
    ["embed/x.html", UNCACHED],
    ["sitemap.xml", UNCACHED],
    ["build.json", UNCACHED],
    ["sw.js", UNCACHED],
    ["index.html", "core"],
    ["app.css", "core"],
    ["app.mjs", "core"],
    ["theme.js", "core"],
    ["lib/views.mjs", "core"],
    ["data/index.json", UNCACHED],
    ["data/regions.json", "core"],
    ["data/edition.json", "core"],
    ["fonts/hepta-slab-900.woff2", "core"],
    ["icons/icon-192.png", UNCACHED],
    ["coast/index.html", UNCACHED],
    ["manifest.webmanifest", "core"],
    ["something-new.txt", "core"],
  ];
  for (const [path, pack] of rows) assert.equal(packOf(path), pack, path);
});

test("packOf: each map lib is in the map code pack, and a core lib with a similar name is not", () => {
  assert.deepEqual(MAP_LIBS, ["walk-rings.mjs", "map-data.mjs"]);
  for (const name of MAP_LIBS) assert.equal(packOf(`lib/${name}`), "mapcode", name);
  assert.equal(packOf("walk-rings.mjs"), "core");
  assert.equal(packOf("lib/map-data.mjs"), "mapcode");
  assert.equal(packOf("lib/map-legend.mjs"), "core");
});

test("packOf: a feature's modules are its own pack with its flag off, core with it on or no flags given", () => {
  for (const [flag, paths] of Object.entries(FEATURE_PACKS)) {
    for (const path of paths) {
      assert.equal(packOf(path, { [flag]: false }), `feature:${flag}`, path);
      assert.equal(packOf(path, {}), `feature:${flag}`, path);
      assert.equal(packOf(path, { [flag]: true }), "core", path);
      assert.equal(packOf(path), "core", path);
    }
  }
  assert.equal(packOf("app.mjs", { "my-block": false }), "core");
  const { packs } = planPacks(new Map([["block.mjs", "a"], ["lib/block.mjs", "b"], ["app.mjs", "c"]]), { "my-block": false });
  assert.deepEqual(Object.keys(packs), ["core", "feature:my-block"]);
  assert.deepEqual(packs["feature:my-block"].files.map((f) => f[0]), ["block.mjs", "lib/block.mjs"]);
});

test("packOf: a name under map/g/ that is not <group>.<8 hex>.pmtiles throws", () => {
  for (const bad of ["map/g/biloxi-main.pmtiles", "map/g/biloxi-main.1a2b3c.pmtiles", "map/g/biloxi-main.1A2B3C4D.pmtiles", "map/g/x.1a2b3c4d.json", "map/g/sub/x.1a2b3c4d.pmtiles", "map/g/.1a2b3c4d.pmtiles"]) {
    assert.throws(() => packOf(bad), /map\/g\//, bad);
  }
});

test("mapPackName: group and the first 8 hex of the bytes' SHA-256", () => {
  const bytes = Buffer.from([1, 2, 3, 4]);
  assert.equal(mapPackName("biloxi-main", bytes), `map/g/biloxi-main.${sha(bytes).slice(0, 8)}.pmtiles`);
  assert.equal(packOf(mapPackName("biloxi-main", bytes)), "map:biloxi-main");
});

test("planPacks: [path, first 32 hex of sha256, bytes] per file, sorted, text counted as UTF-8", () => {
  const bin = Buffer.from([0, 1, 2, 255]);
  const files = new Map([
    ["index.html", "<p>café</p>"],
    ["app.mjs", "export {};\n"],
    ["data/r/r1/events.json", "{}"],
    ["map/layers-light.json", "{}"],
    ["map/g/g1.00000000.pmtiles", bin],
    ["admin/app.mjs", "x"],
  ]);
  const { packs } = planPacks(files);
  assert.deepEqual(Object.keys(packs), ["admin", "core", "map:g1", "mapcode", "region:r1"]);
  assert.deepEqual(packs.core.files, [["app.mjs", sha32("export {};\n"), 11], ["index.html", sha32("<p>café</p>"), Buffer.byteLength("<p>café</p>")]]);
  assert.equal(packs.core.files[1][2], 12, "the e acute is two bytes");
  assert.deepEqual(packs["map:g1"].files, [["map/g/g1.00000000.pmtiles", sha32(bin), 4]]);
  assert.deepEqual(packs["region:r1"].files, [["data/r/r1/events.json", sha32("{}"), 2]]);
});

test("planPacks: every cached path once; build.json, sw.js and the uncached never appear", () => {
  const files = new Map([
    ["index.html", "a"], ["build.json", "{}"], ["sw.js", "w"], ["card/p1.svg", "<svg/>"], ["_headers", "h"],
    ["p/x/index.html", "p"], ["fonts/OFL-archivo.txt", "t"], ["lib/x.mjs", "y"], ["vendor/a.mjs", "v"],
  ]);
  const { packs } = planPacks(files);
  const listed = Object.values(packs).flatMap((p) => p.files.map(([path]) => path));
  assert.deepEqual([...listed].sort(), ["index.html", "lib/x.mjs", "vendor/a.mjs"]);
  assert.equal(new Set(listed).size, listed.length);
  for (const path of files.keys()) assert.equal(listed.includes(path), packOf(path) !== UNCACHED, path);
});

const packsOf = (...ids) => Object.fromEntries(ids.map((id) => [id, { files: [] }]));

const withGroups = (id, region, ...groups) => ({ id, region, ...(groups[0] ? { route: { group: groups[0] } } : {}), seasons: Object.fromEntries(groups.slice(1).map((g, i) => [String(2020 + i), { route: { group: g } }])) });

test("needsFor: a division lists the maps its series use, then the map code", () => {
  const series = [withGroups("p1", "ms-coast", "biloxi-main"), withGroups("p2", "ms-coast"), withGroups("p3", "la-nola")];
  const needs = needsFor({ series, packs: packsOf("core", "region:ms-coast", "map:biloxi-main", "mapcode") });
  assert.deepEqual(needs, { "ms-coast": ["map:biloxi-main", "mapcode"] });
});

test("needsFor: a group with no pack is left out; every group with a pack is listed once, sorted, seasons included", () => {
  const series = [withGroups("p1", "r", "no-pack", "g-b"), withGroups("p2", "r", "g-b", "g-a"), withGroups("p3", "r", "g-a", "g-a")];
  const needs = needsFor({ series, packs: packsOf("region:r", "map:g-a", "map:g-b", "mapcode") });
  assert.deepEqual(needs, { r: ["map:g-a", "map:g-b", "mapcode"] });
});

test("needsFor: no group at all, or no map packs in the build, lists no division", () => {
  assert.deepEqual(needsFor({ series: [withGroups("p1", "r")], packs: packsOf("region:r") }), {});
  assert.deepEqual(needsFor({ series: [withGroups("p1", "r", "g")], packs: packsOf("region:r") }), {});
  assert.deepEqual(needsFor({ series: [{ id: "p1", region: "r" }], packs: packsOf("region:r", "map:g", "mapcode") }), {});
});

test("needsFor: the division list is the maps of its series' seriesNeeds, so the two cannot drift", () => {
  const series = [withGroups("p1", "r", "g-b", "g-a"), withGroups("p2", "r", "g-c")];
  const packs = packsOf("region:r", "map:g-a", "map:g-b", "map:g-c", "mapcode");
  const maps = new Set(series.flatMap((s) => seriesNeeds(s, packs)).filter((id) => id.startsWith("map:")));
  assert.deepEqual(needsFor({ series, packs }).r, [...[...maps].sort(), "mapcode"]);
});

test("needsFor: a map pack with no mapcode pack in the build throws", () => {
  assert.throws(() => needsFor({ series: [withGroups("p1", "r", "g")], packs: packsOf("region:r", "map:g") }), /mapcode/);
  assert.throws(() => needsFor({ series: [], packs: packsOf("map:g") }), /mapcode/);
});

test("needsFor: keys are sorted by division, and core and the division's own pack are never listed", () => {
  const series = [withGroups("a", "z", "g"), withGroups("b", "a", "g")];
  const needs = needsFor({ series, packs: packsOf("core", "region:z", "region:a", "map:g", "mapcode") });
  assert.deepEqual(Object.keys(needs), ["a", "z"]);
  for (const list of Object.values(needs)) assert.ok(!list.includes("core") && !list.some((id) => id.startsWith("region:")));
});
