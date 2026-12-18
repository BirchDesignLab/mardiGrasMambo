import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { readFlagList, resolveFlags } from "../lib/flags.mjs";
import { dayInfo, paradeRows, routeInfo } from "../lib/view-model.mjs";
import { listView, todayView, paradeView, signView, aboutView } from "../lib/views.mjs";
import { FEATURE_PACKS, packOf, UNCACHED } from "../lib/packs.mjs";
import { coreImportsOutside, strandedExports } from "../lib/tree-shake.mjs";

const flags = JSON.parse(readFileSync("data/flags.json", "utf8"));
const names = readFlagList(flags);
const inputs = readBuildInputs(".");
const build = (mode) => planBuild({ ...inputs, flags: resolveFlags(names, mode), builtIso: "2026-12-01T00:00:00Z" }).files;
const policy = (files) => files.get("_headers").match(/Content-Security-Policy: (.*)/)[1];

test("seven new flags have descriptions and default off", () => {
  for (const name of ["my-block", "broadside", "weather", "near-here", "changes", "embed", "display"]) {
    assert.match(flags.flags[name], /^.+\.$/);
    assert.equal(resolveFlags(names, "none")[name], false);
  }
  assert.ok(!names.includes("push"));
});

test("build flags gate pages; a feature's modules are core with its flag on, its own pack with it off", () => {
  const none = build("none");
  const all = build("all");
  assert.ok(![...none.keys()].some((p) => /^(print|changes|embed|near)\//.test(p)));
  assert.ok(!none.get("_headers").includes("/embed/*"));
  assert.equal(policy(all), policy(none));
  assert.match(all.get("near/index.html"), /<title>Parades near this spot<\/title>/);
  assert.match(all.get("near/index.html"), /name="robots" content="noindex"/);
  assert.ok(all.has("embed/weekend.mjs"));
  assert.ok(all.has("changes/mississippi/coast/index.html") && all.has("embed/mississippi/coast/weekend/index.html") && all.has("embed/index.html"));
  assert.ok(all.get("near/index.html").includes('<script src="address.js"></script>'));
  const flagOf = { "block.mjs": "my-block", "near.mjs": "near-here", "display.mjs": "display", "weather.mjs": "weather" };
  for (const [files, on] of [[none, false], [all, true]]) {
    const { packs } = JSON.parse(files.get("build.json"));
    for (const file of ["block.mjs", "near.mjs", "display.mjs", "weather.mjs"]) {
      assert.ok(files.get("_headers").includes("/" + file + "\n  Cache-Control: no-cache"));
      const id = on ? "core" : "feature:" + flagOf[file];
      for (const path of [file, "lib/" + file]) {
        assert.ok(files.has(path), path);
        assert.ok(packs[id].files.some(([p]) => p === path), path);
      }
    }
    assert.equal(Object.keys(packs).some((k) => k.startsWith("feature:")), !on);
  }
  for (const dir of ["print", "changes", "embed"]) assert.equal(packOf(dir + "/town/index.html"), UNCACHED);
});

test("a single flag writes its page and rejects unavailable imports", () => {
  const files = build("near-here");
  assert.ok(files.has("near/index.html") && files.has("near.mjs") && files.has("lib/near.mjs"));
  assert.ok(!files.has("embed/weekend.mjs"));
  assert.ok(!files.get("_headers").includes("/embed/*"));
  assert.throws(() => planBuild({
    ...inputs, builtIso: "2026-12-01T00:00:00Z", flags: resolveFlags(names, "near-here"),
    siteFiles: { ...inputs.siteFiles, "near.mjs": 'import "./absent.mjs";' },
  }), /browser does not get/);
});

test("the embed detaches the earlier policy before setting exactly one replacement", () => {
  const all = build("all");
  let matching = false;
  const policies = [];
  for (const line of all.get("_headers").split(/\r?\n/)) {
    if (line.startsWith("/")) matching = line === "/*" || line === "/embed/*";
    if (!matching) continue;
    if (line.trim() === "! Content-Security-Policy") policies.length = 0;
    if (line.trim().startsWith("Content-Security-Policy: ")) policies.push(line.trim().split(": ").slice(1).join(": "));
  }
  assert.equal(policies.length, 1);
  assert.match(policies[0], /frame-ancestors https:/);
  assert.doesNotMatch(policies[0], /worker-src|manifest-src/);
  assert.equal(policies[0].match(/connect-src[^;]*/)[0], policy(all).match(/connect-src[^;]*/)[0]);
});

test("each view renders its feature slot", () => {
  const config = inputs.edition;
  const rows = paradeRows(inputs.model, "2027", "2027-01-01");
  const row = rows.find((r) => r.date);
  const links = { block: "#/block", print: "/print/town/", display: "#/display/town", changes: "/changes/town/" };
  const filters = { city: null, tags: [], showPast: false };
  const list = listView({ rows: [row], cities: [], tags: [], filters, year: 2027, config, links });
  for (const href of Object.values(links)) assert.ok(list.includes('href="' + href + '"'), href);
  assert.ok(todayView({ day: dayInfo([row], row.date), nowMinutes: 0, block: links.block }).includes('href="#/block"'));
  assert.match(paradeView({ row, config, routeInfo: routeInfo(row, null, 2027), weather: true }), /data-weather hidden/);
  const sign = signView({ row, config, spot: { lat: 30, lon: -90 }, display: links.display });
  assert.ok(sign.includes('href="#/display/town"'));
  const news = { changes: links.changes, embed: "/embed/town/weekend/", near: "#/near" };
  const about = aboutView({ config, build: { built: "2026-12-01" }, counts: { total: 1, confirmed: 1, expected: 0 }, links: news });
  assert.ok(about.includes("<h2>For news sites</h2>"));
  for (const href of Object.values(news)) assert.ok(about.includes('href="' + href + '"'), href);
});

// Main's pack assignments grouped by path so new events and regions need no fixture edits.
test("every flags-off path keeps its original pack", () => {
  const uncached = ["build.json", "sw.js", "_headers", "_redirects", "sitemap.xml", "robots.txt"];
  const off = resolveFlags(names, "none");
  const featureOf = new Map(Object.entries(FEATURE_PACKS).flatMap(([flag, paths]) => paths.map((p) => [p, flag])));
  for (const path of build("none").keys()) {
    const [dir, sub, id] = path.split("/");
    let expected = "core";
    if (featureOf.has(path)) expected = "feature:" + featureOf.get(path);
    if (uncached.includes(path) || ["card", "p", "og", "feed", "icons"].includes(dir)
        || sub === "index.html" || (dir !== "admin" && id === "index.html") || path.startsWith("fonts/OFL-")) expected = "uncached";
    else if (dir === "admin") expected = "admin";
    else if (dir === "data" && sub === "r") expected = "region:" + id;
    else if (dir === "map" && sub === "g") expected = "map:" + id.split(".")[0];
    else if (["vendor", "map", "map.mjs"].includes(dir)) expected = "mapcode";
    assert.equal(packOf(path, off), expected, path);
  }
});

// Today's stranded exports: core code that only the map runs. The list may shrink, never grow.
const KNOWN = [
  ...["routeBox", "inBounds", "routeMarks", "routeLayers", "waitLayers", "boxedInLayers", "closureMarks", "closureLayers", "lotMarks", "lotLayers",
    "sitDownMarks", "sitDownLayers", "ringLayers", "mapStyle", "positionNote"].map((n) => "lib/map-data.mjs:" + n),
  "lib/walk-rings.mjs:walkRings", "lib/walk-rings.mjs:RING_MINUTES", "lib/along.mjs:sliceAlong", "lib/boxed-in.mjs:whereNote",
];

test("a core file imports only core files, and code only the map or admin uses is the known list", () => {
  for (const mode of ["none", "all"]) {
    // A stand-in map pack, so that map.mjs is built.
    const { files } = planBuild({ ...inputs, flags: resolveFlags(names, mode), mapPacks: { standin: Buffer.from("map") }, builtIso: "2026-12-01T00:00:00Z" });
    assert.ok(files.has("map.mjs"));
    const code = new Map([...files].filter(([p, body]) => /\.m?js$/.test(p) && typeof body === "string" && (p === "map.mjs" || packOf(p) !== "mapcode")));
    const flagged = resolveFlags(names, mode);
    const pack = (p) => packOf(p, flagged);
    assert.deepEqual(coreImportsOutside(code, pack), [], mode);
    const stranded = [...strandedExports(code, pack)].flatMap(([path, list]) => list.map((n) => `${path}:${n}`));
    assert.deepEqual(stranded.filter((s) => !KNOWN.includes(s)), [], mode);
  }
});

test("planBuild stops when a core file imports a map file, an admin file or a feature file that is not core", () => {
  const withApp = (extra, mode = "none") => () => planBuild({ ...inputs, flags: resolveFlags(names, mode), mapPacks: { standin: Buffer.from("map") },
    siteFiles: { ...inputs.siteFiles, "app.mjs": inputs.siteFiles["app.mjs"] + "\n" + extra }, builtIso: "2026-12-01T00:00:00Z" });
  assert.throws(withApp('import { x } from "./map.mjs";'), /app\.mjs imports map\.mjs, which is in the mapcode pack, not the core/);
  assert.throws(withApp('import "./admin/app.mjs";'), /imports admin\/app\.mjs, which is in the admin pack/);
  assert.throws(withApp('export * from "./near.mjs";'), /imports near\.mjs, which is in the feature:near-here pack/);
  assert.doesNotThrow(withApp('export * from "./near.mjs";', "all"));
  assert.doesNotThrow(withApp('const late = () => import("./map.mjs");'));
  // A site-root path, a query suffix and a comment before the path reach the map file all the same.
  assert.throws(withApp('import "/map.mjs";'), /app\.mjs imports map\.mjs, which is in the mapcode pack/);
  assert.throws(withApp('import "./map.mjs?v=1";'), /app\.mjs imports map\.mjs, which is in the mapcode pack/);
  assert.throws(withApp('import /* optional */ "./map.mjs";'), /app\.mjs imports map\.mjs, which is in the mapcode pack/);
  // The same words inside a string are not an import.
  assert.doesNotThrow(withApp(`const example = 'import "./map.mjs";';`));
});
