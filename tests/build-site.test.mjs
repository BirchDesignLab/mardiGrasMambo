import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BROWSER_LIBS, planBuild, resolveCommit } from "../lib/build-site.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { isPublicOnly } from "../lib/pages.mjs";
import { FEATURE_PACKS, MAP_LIBS, UNCACHED, mapPackName, packOf } from "../lib/packs.mjs";
import { decodeEvents } from "../lib/route-code.mjs";
import { readFlagList, resolveFlags } from "../lib/flags.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { withRuns } from "../lib/occurrences.mjs";
import { edition, model as buildModel, notice, region, run, series, source } from "./fixtures/build.mjs";

const EM = String.fromCharCode(0x2014);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BUILD_SCRIPT = fileURLToPath(new URL("../scripts/build-site.mjs", import.meta.url));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const feature = (group) => ({ type: "Feature", properties: { group, town: "A", year: 2026, review: "unreviewed", directionKnown: true, lengthMiles: 0.6, legs: [{ along: "A Street", to: "B Street", lengthMiles: 0.6 }] }, geometry: { type: "LineString", coordinates: [[-88.9, 30.39], [-88.89, 30.39]] } });

function input(over = {}) {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = "${n}";\n`]));
  return {
    siteFiles: {
      "index.html": `<!doctype html><html lang="en"><head><meta name="description" content="{{tagline}}"><title>{{name}}</title>{{head}}<link rel="manifest" href="manifest.webmanifest"><meta name="theme-color" content="#4b2a7b"><link rel="stylesheet" href="app.css"><script type="module" src="app.mjs"></script></head><body><p>{{tagline}}</p><main id="app" tabindex="-1"></main><a href="#/about">About</a><a href="https://example.org/">x</a></body></html>`,
      "app.css": "body{margin:0}",
      "app.mjs": "export {};",
      "sw.js": `const VERSION = /*VERSION*/;
const PREFIX = /*PREFIX*/;
`,
      "manifest.webmanifest": JSON.stringify({ start_url: "./", display: "standalone", icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml" }] }),
      "icon.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3"/></svg>`,
    },
    libFiles,
    model: flat(buildModel({
      regions: [region({ id: "r1", name: "Region One", slug: "one", counties: ["X"] }), region({ id: "r2", name: "Region Two", slug: "two", counties: ["Y"] })],
      sources: { s1: source({ name: "S", kind: "city", url: "https://example.org/s" }), s2: source({ name: "T", kind: "city", url: "https://example.org/t" }) },
      events: [series({ id: "p1", name: "P1", region: "r1", place: "A", counties: ["X"], usualTime: null,
        route: { status: "text", group: "a-group", note: "" }, seasons: { 2027: { runs: [run({ date: "2027-02-06", time: null, sources: ["s1"] })] } } })],
    })),
    routeFeatures: { "a-group": feature("a-group") },
    edition: (({ shortName, ...e }) => e)(edition({ name: "Parade Day", tagline: "Not official.", origin: null })),
    builtIso: "2026-11-23T12:00:00.000Z",
    ...over,
  };
}

test("output paths", () => {
  const { files, version } = planBuild(input());
  const want = ["index.html", "app.css", "app.mjs", "sw.js", "manifest.webmanifest", "icon.svg", ...BROWSER_LIBS.filter((n) => !MAP_LIBS.includes(n)).map((n) => `lib/${n}`),
    "data/regions.json", "data/index.json", "data/r/r1/events.json", "data/r/r1/routes.json", "data/r/r1/watch.json", "mississippi/one/index.html", "p/p1/index.html", "card/p1.svg", "data/edition.json", "facts.json", "build.json", "404.html", "robots.txt"].sort();
  assert.deepEqual([...files.keys()].sort(), want);
  assert.match(version, /^[0-9a-f]{12}$/);
  const b = JSON.parse(files.get("build.json"));
  assert.deepEqual(Object.keys(b), ["version", "built", "commit", "dirty", "flags", "flagWords", "minified", "packs", "needs"]);
  assert.deepEqual({ ...b, packs: null }, { version, built: "2026-11-23T12:00:00.000Z", commit: null, dirty: null, flags: {}, flagWords: {}, minified: false, packs: null, needs: {} });
  assert.ok(!("map" in b) && !("maps" in b));
  assert.deepEqual(Object.keys(b.packs), ["core", "feature:display", "feature:my-block", "feature:near-here", "feature:offline-ui", "feature:reports", "feature:weather", "region:r1"]);
});

test("facts.json is in the core, from the data, and does not move with the build clock", () => {
  const { files } = planBuild(input());
  // Only the counts About shows.
  const f = JSON.parse(files.get("facts.json"));
  assert.deepEqual(f["2027"].r1, [1, 1], "all, then confirmed");
  assert.equal(JSON.parse(files.get("build.json")).packs.core.files.some(([path]) => path === "facts.json"), true);
  assert.equal(planBuild(input({ builtIso: "2027-03-01T00:00:00.000Z" })).files.get("facts.json"), files.get("facts.json"));
});

const packsOfBuild = (files) => JSON.parse(files.get("build.json")).packs;

test("build.json lists every cached file in exactly one pack, with its hash and size", () => {
  const { files } = planBuild(input());
  const listed = new Map();
  for (const [id, pack] of Object.entries(packsOfBuild(files))) {
    for (const [path, hash, bytes] of pack.files) {
      assert.ok(!listed.has(path), `${path} is in two packs`);
      listed.set(path, id);
      assert.equal(packOf(path, JSON.parse(files.get("build.json")).flags), id, path);
      const body = files.get(path);
      assert.equal(hash, createHash("sha256").update(body).digest("hex").slice(0, 32), path);
      assert.equal(bytes, typeof body === "string" ? Buffer.byteLength(body) : body.length, path);
    }
    assert.deepEqual(pack.files.map((f) => f[0]), pack.files.map((f) => f[0]).sort(), `${id} is sorted`);
  }
  for (const path of files.keys()) assert.equal(listed.has(path), packOf(path) !== UNCACHED, path);
  assert.ok(!listed.has("build.json") && !listed.has("sw.js") && !listed.has("card/p1.svg"));
  assert.equal(listed.get("data/regions.json"), "core");
  assert.ok(!listed.has("mississippi/one/index.html"));
  assert.equal(listed.get("data/r/r1/events.json"), "region:r1");
});

test("version does not move with built or commit, and does with any packed file", () => {
  const a = planBuild(input());
  assert.equal(planBuild(input({ builtIso: "2027-01-01T00:00:00.000Z" })).version, a.version);
  assert.equal(planBuild(input({ commit: { sha: "c".repeat(40), dirty: true } })).version, a.version);
  const changed = input();
  changed.libFiles["ics.mjs"] += "export const y = 1;\n";
  assert.notEqual(planBuild(changed).version, a.version);
  const withPack = input({ mapPacks: { "a-group": Buffer.from([1]) }, mapLibraryFiles: { "vendor/x.mjs": "x" } });
  const other = input({ mapPacks: { "a-group": Buffer.from([2]) }, mapLibraryFiles: { "vendor/x.mjs": "x" } });
  assert.notEqual(planBuild(withPack).version, planBuild(other).version);
  assert.notEqual(planBuild(withPack).version, a.version);
});

test("sw.js: the version and the edition's prefix, no marker left, the same for builds that differ only in built", () => {
  const a = planBuild(input());
  const sw = a.files.get("sw.js");
  assert.ok(sw.includes(JSON.stringify(a.version)));
  assert.ok(sw.includes(JSON.stringify(input().edition.storagePrefix)));
  assert.ok(!sw.includes("/*"));
  const other = planBuild(input({ builtIso: "2027-03-03T00:00:00.000Z", commit: { sha: "d".repeat(40), dirty: false } }));
  assert.equal(other.files.get("sw.js"), sw);
  const prefixed = input();
  prefixed.edition = { ...prefixed.edition, storagePrefix: "other-" };
  assert.ok(planBuild(prefixed).files.get("sw.js").includes('"other-"'));
});

test("sw.js: a missing storagePrefix stops the build", () => {
  const i = input();
  delete i.edition.storagePrefix;
  assert.throws(() => planBuild(i), /storagePrefix/);
});

test("mapPacks: each group at its hashed name in its pack, the map library with the map code; regions.json marks the region", () => {
  const bytes = Buffer.from([9, 8, 7]);
  const lib = { "vendor/maplibre/maplibre-gl.mjs": "export {};\n", "map/layers-light.json": "{}", "map/no-fflate.mjs": "export {};\n" };
  const { files } = planBuild(input({ mapPacks: { "a-group": bytes }, mapLibraryFiles: lib }));
  const name = mapPackName("a-group", bytes);
  assert.deepEqual(files.get(name), bytes);
  const b = JSON.parse(files.get("build.json"));
  assert.deepEqual(b.packs["map:a-group"].files.map((f) => f[0]), [name]);
  assert.deepEqual(b.packs.mapcode.files.map((f) => f[0]), ["lib/map-data.mjs", "lib/walk-rings.mjs", "map/layers-light.json", "map/no-fflate.mjs", "vendor/maplibre/maplibre-gl.mjs"]);
  assert.deepEqual(b.needs, { r1: ["map:a-group", "mapcode"] });
  const idx = JSON.parse(files.get("data/regions.json"));
  assert.deepEqual(idx.regions.map((r) => [r.id, r.map]), [["r1", true], ["r2", false]]);
});

test("build.json: each map pack's cut is written as bounds, read from its PMTiles header", () => {
  const header = Buffer.alloc(127);
  header.write("PMTiles", 0, "latin1");
  header[7] = 3; header[100] = 11; header[101] = 14;
  [-889500000, 303500000, -888000000, 304500000].forEach((n, i) => header.writeInt32LE(n, 102 + i * 4));
  const lib = { "vendor/x.mjs": "x" };
  assert.equal(JSON.parse(planBuild(input({ mapPacks: { "a-group": Buffer.from([1]) }, mapLibraryFiles: lib })).files.get("build.json")).mapBounds, undefined);
  const out = planBuild(input({ mapPacks: { "a-group": header }, mapLibraryFiles: lib }));
  assert.deepEqual(JSON.parse(out.files.get("build.json")).mapBounds, { "a-group": [-88.95, 30.35, -88.8, 30.45] });
});

test("mapPacks: with none, the map library is left out and no region has a map", () => {
  const { files } = planBuild(input({ mapLibraryFiles: { "vendor/x.mjs": "x", "map/layers-light.json": "{}" } }));
  assert.ok(![...files.keys()].some((p) => p.startsWith("vendor/") || p.startsWith("map/")));
  assert.ok(!("mapcode" in packsOfBuild(files)));
  assert.deepEqual(JSON.parse(files.get("data/regions.json")).regions.map((r) => r.map), [false, false]);
});

test("mapPacks: a series lists the pack of every group it uses in any season", () => {
  const i = input({ mapPacks: { "a-group": Buffer.from([1]), "b-group": Buffer.from([2]) }, mapLibraryFiles: { "vendor/x.mjs": "x" } });
  const p1 = i.model.events[0];
  const seasons = { 2026: { route: { status: "text", group: "b-group", note: "" } }, 2027: { runs: [run({ date: "2027-02-06", time: null, sources: ["s1"] })] } };
  i.model.events = [{ ...p1, seasons }];
  assert.deepEqual(JSON.parse(planBuild(i).files.get("build.json")).needs, { r1: ["map:a-group", "map:b-group", "mapcode"] });
});

test("mapPacks: a library file outside vendor/ and map/ throws", () => {
  const mapPacks = { "a-group": Buffer.from([1]) };
  assert.throws(() => planBuild(input({ mapPacks, mapLibraryFiles: { "elsewhere.bin": "x" } })), /vendor\/ or map\//);
  assert.throws(() => planBuild(input({ mapPacks, mapLibraryFiles: { "admin/x.mjs": "x" } })), /vendor\/ or map\//);
});

test("icons: the png files in siteFiles are written but saved in no pack (the system fetches them at install); the manifest describes the page with the tagline", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const i = input();
  i.siteFiles["icons/icon-192.png"] = png;
  i.siteFiles["icons/icon-512.png"] = png;
  const { files } = planBuild(i);
  assert.deepEqual(files.get("icons/icon-192.png"), png);
  const core = packsOfBuild(files).core.files.map((f) => f[0]);
  assert.ok(!core.includes("icons/icon-192.png") && !core.includes("icons/icon-512.png"));
  assert.equal(JSON.parse(files.get("manifest.webmanifest")).description, i.edition.tagline);
  assert.ok(!planBuild(input()).files.has("icons/icon-192.png"));
});

test("the phone gets events.json per region and the edition", () => {
  const { files } = planBuild(input());
  assert.ok(files.has("data/r/r1/events.json") && files.has("data/edition.json"));
  // What only the build reads (states, old addresses, kinds, calendars) is not on the phone.
  const { states, oldPaths, kinds, calendars, ...forPhone } = input().edition;
  assert.deepEqual(JSON.parse(files.get("data/edition.json")), forPhone);
  const phone = JSON.parse(files.get("data/r/r1/events.json"));
  assert.deepEqual(Object.keys(phone), ["version", "region", "events", "notices", "sources", "organisers"]);
  assert.equal(phone.version, 1);
  assert.deepEqual(phone.region, { id: "r1" });
  assert.deepEqual(decodeEvents(phone).events.map((e) => e.id), ["p1"]);
  assert.equal(phone.events[0].counties, undefined, "only the feeds and the data check read counties");
});

test("flag events: a series of another kind reaches the phone only with the flag on", () => {
  const talk = series({ id: "t1", name: "Talk", kind: "talk", region: "r1", place: "A", seasons: { 2027: { runs: [run({ date: "2027-02-06", sources: ["s1"] })] } } });
  const i = (events) => {
    const x = input({ flags: { events } });
    x.model = { ...x.model, events: [...x.model.events, talk], edition: { ...x.model.edition, kinds: ["parade", "talk"] } };
    x.model.notices = [notice({ id: "n-talk", region: "r1", events: ["t1"], sources: ["s2"] })];
    return x;
  };
  const off = planBuild(i(false)).files;
  assert.deepEqual(decodeEvents(JSON.parse(off.get("data/r/r1/events.json"))).events.map((e) => e.id), ["p1"]);
  assert.deepEqual(JSON.parse(off.get("data/r/r1/events.json")).notices, []);
  assert.deepEqual(Object.keys(JSON.parse(off.get("data/index.json")).index), ["p1"]);
  const on = planBuild(i(true)).files;
  assert.deepEqual(decodeEvents(JSON.parse(on.get("data/r/r1/events.json"))).events.map((e) => e.id), ["p1", "t1"]);
  assert.deepEqual(JSON.parse(on.get("data/r/r1/events.json")).notices.map((n) => n.events), [[1]], "the talk's notice came too, naming it by its place");
  // A civil-calendar parade is held back the same way.
  const civil = input({ flags: { events: false } });
  civil.model = { ...civil.model, events: [...civil.model.events, { ...talk, kind: "parade", calendar: "civil" }] };
  assert.deepEqual(decodeEvents(JSON.parse(planBuild(civil).files.get("data/r/r1/events.json"))).events.map((e) => e.id), ["p1"]);
  // Data with only carnival parades needs no events flag; other data without one is refused.
  assert.throws(() => planBuild({ ...i(false), flags: {} }), /unknown flag: events/);
});

test("the build records its commit, and the version does not move with it", () => {
  const sha = "a".repeat(40);
  const a = planBuild(input({ commit: { sha, dirty: false } }));
  const b = planBuild(input({ commit: { sha: "b".repeat(40), dirty: true } }));
  const none = planBuild(input());
  assert.deepEqual(JSON.parse(a.files.get("build.json")), { version: a.version, built: "2026-11-23T12:00:00.000Z", commit: sha, dirty: false, flags: {}, flagWords: {}, minified: false, packs: JSON.parse(a.files.get("build.json")).packs, needs: {} });
  assert.equal(JSON.parse(b.files.get("build.json")).dirty, true);
  assert.equal(a.version, b.version);
  assert.equal(a.version, none.version);
  assert.equal(a.files.get("sw.js"), none.files.get("sw.js"));
  assert.equal(JSON.parse(planBuild(input({ commit: { sha } })).files.get("build.json")).dirty, null);
});

test("flags: none gives every flag false, all every flag true, and the version differs", () => {
  const names = ["preview-note", "b-two"];
  const off = planBuild(input({ flags: resolveFlags(names, "none") }));
  const on = planBuild(input({ flags: resolveFlags(names, "all") }));
  assert.deepEqual(JSON.parse(off.files.get("build.json")).flags, { "preview-note": false, "b-two": false });
  assert.deepEqual(JSON.parse(on.files.get("build.json")).flags, { "preview-note": true, "b-two": true });
  assert.notEqual(off.version, on.version);
  assert.notEqual(off.files.get("sw.js"), on.files.get("sw.js"));
  assert.deepEqual(Object.keys(JSON.parse(on.files.get("build.json"))), ["version", "built", "commit", "dirty", "flags", "flagWords", "minified", "packs", "needs"]);
});

test("build.json carries each built flag's sentence, and only flags the build knows", () => {
  const b = JSON.parse(planBuild(input({ flags: { "b-two": false, "preview-note": true }, flagWords: { "preview-note": "Shows a note.", "b-two": "Does two.", stray: "Not built." } })).files.get("build.json"));
  assert.deepEqual(b.flagWords, { "b-two": "Does two.", "preview-note": "Shows a note." });
  assert.deepEqual(JSON.parse(planBuild(input({ flags: { a: false } })).files.get("build.json")).flagWords, { a: "" });
});

test("readBuildInputs reads the flag sentences from data/flags.json", () => {
  const words = readBuildInputs(ROOT, { flags: {} }).flagWords;
  assert.deepEqual(words, JSON.parse(read("data/flags.json")).flags);
});

test("the build script stops on an unknown flag name, before writing anything", () => {
  const names = readFlagList(JSON.parse(read("data/flags.json")));
  assert.throws(() => resolveFlags(names, "preview-note,nope"), /nope/);
  const r = spawnSync(process.execPath, [BUILD_SCRIPT, "--flags=nope"], { encoding: "utf8", env: { ...process.env, MAMBO_FLAGS: "" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nope/);
  assert.doesNotMatch(r.stdout, /dist\//);
});

test("MAMBO_FLAGS is the default when --flags is absent", () => {
  const r = spawnSync(process.execPath, [BUILD_SCRIPT], { encoding: "utf8", env: { ...process.env, MAMBO_FLAGS: "nope" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nope/);
});

test("the root base precedes every resource and the head slot is filled", () => {
  const i = input();
  i.siteFiles["index.html"] = read("site/index.html");
  assert.match(i.siteFiles["index.html"], /<\/title>\s*{{head}}/);
  const html = planBuild(i).files.get("index.html");
  assert.match(html, /<head>\s*<meta charset="utf-8">\s*<base href="\/">/);
  assert.equal(html.search(/\b(?:src|href)=/), html.indexOf('href="/"'));
  assert.ok(!html.includes("{{"));
});

test("no public writer may replace an app file", () => {
  const bad = { "app.mjs": "replacement" };
  for (const options of [{ pageFiles: () => bad }, { feedFiles: () => bad }, { previewFiles: bad }, { previewFiles: { "og/../app.mjs": "" } }]) {
    assert.throws(() => planBuild(input(options)), /app\.mjs/);
  }
});

test("placeholders filled and escaped", () => {
  const cfg = { name: 'A <b> "q"', tagline: "T & U", origin: null, corrections: null, storagePrefix: "mambo-", timeZone: "America/Chicago" };
  const html = planBuild(input({ edition: cfg })).files.get("index.html");
  assert.ok(html.includes("<title>A &lt;b&gt; &quot;q&quot;</title>"));
  assert.ok(html.includes("T &amp; U"));
  assert.ok(!html.includes("{{"));
});

test("version is stable and sensitive to one byte", () => {
  const a = planBuild(input()).version;
  assert.equal(planBuild(input()).version, a);
  const i = input();
  i.siteFiles["app.css"] = "body{margin:1}";
  assert.notEqual(planBuild(i).version, a);
});

test("version does not depend on the build time", () => {
  assert.equal(planBuild(input()).version, planBuild(input({ builtIso: "2027-01-01T00:00:00.000Z" })).version);
});

test("a lib importing node: throws", () => {
  const i = input();
  i.libFiles["ics.mjs"] = `import { readFileSync } from "node:fs";\n`;
  assert.throws(() => planBuild(i), /node:fs/);
});

test("a lib importing a file outside the list throws", () => {
  const i = input();
  i.libFiles["ics.mjs"] = `import { x } from "./check-data.mjs";\n`;
  assert.throws(() => planBuild(i), /check-data/);
  i.libFiles["ics.mjs"] = `export * from "./nope.mjs";\n`;
  assert.throws(() => planBuild(i), /nope/);
});

test("a lib importing a listed file is fine", () => {
  const i = input();
  i.libFiles["ics.mjs"] = `import { x } from "./links.mjs";\n`;
  planBuild(i);
});

test("the import guard reads each specifier against the importing file's folder", () => {
  const i = input();
  i.libFiles["occurrences.mjs"] = `import { fatTuesday } from "./calendars/carnival.mjs";\n`;
  i.libFiles["calendars/slots.mjs"] = `import { addDays } from "./dates.mjs";\nimport * as c from "../calendars/civil.mjs";\n`;
  const { files } = planBuild(i);
  assert.ok(files.has("lib/calendars/carnival.mjs") && files.has("lib/calendars/dates.mjs"));
  i.libFiles["occurrences.mjs"] = `import { x } from "../x.mjs";\n`;
  assert.throws(() => planBuild(i), /lib\/occurrences\.mjs imports \.\.\/x\.mjs/);
  i.libFiles["occurrences.mjs"] = `import { x } from "./dates.mjs";\n`;
  assert.throws(() => planBuild(i), /imports \.\/dates\.mjs/);
  i.libFiles["occurrences.mjs"] = `import { x } from "calendars/dates.mjs";\n`;
  assert.throws(() => planBuild(i), /imports calendars\/dates\.mjs/);
});

test("the browser gets the occurrences, the notices and the calendars, and no carnival.mjs", () => {
  for (const n of ["occurrences.mjs", "notices.mjs", "calendars/dates.mjs", "calendars/slots.mjs", "calendars/carnival.mjs", "calendars/civil.mjs"]) assert.ok(BROWSER_LIBS.includes(n), n);
  assert.ok(!BROWSER_LIBS.includes("carnival.mjs"));
});

test("a leftover placeholder throws", () => {
  const i = input();
  i.siteFiles["index.html"] += "{{other}}";
  assert.throws(() => planBuild(i), /placeholder/);
});

test("routes.json is keyed by group, per region, with only the groups its parades use", () => {
  const files = planBuild(input({ routeFeatures: { "a-group": feature("a-group"), other: feature("other") } })).files;
  assert.deepEqual(Object.keys(JSON.parse(files.get("data/r/r1/routes.json"))), ["a-group"]);
});

test("data/index.json maps every series to its region outside all packs, and each region gets only its own former ids", () => {
  const i = input();
  i.model.events.push({ ...i.model.events[0], id: "p2", region: "r2", counties: ["Y"], was: ["old-two"] });
  i.model.ids = [{ kind: "series", id: "old-one", resolves: "p1" }];
  const { files } = planBuild(i);
  const path = "data/index.json";
  assert.ok(files.has(path));
  assert.deepEqual(JSON.parse(files.get(path)), {
    index: { p1: "r1", p2: "r2" },
    former: { "old-one": "p1", "old-two": "p2" },
  });
  for (const pack of Object.values(packsOfBuild(files))) assert.ok(!pack.files.some(([p]) => p === path));
  assert.deepEqual(JSON.parse(files.get("data/r/r1/events.json")).former, { "old-one": "p1" });
  assert.deepEqual(JSON.parse(files.get("data/r/r2/events.json")).former, { "old-two": "p2" });
});

test("regions: the list without parade lookups, a short address, and no files for an empty region", () => {
  const { files } = planBuild(input());
  const idx = JSON.parse(files.get("data/regions.json"));
  assert.equal(idx.season, "2027");
  assert.ok(!("year" in idx));
  assert.ok(!("index" in idx));
  assert.ok(!("former" in idx));
  assert.deepEqual(idx.regions.map((r) => [r.id, r.slug, r.count, r.first]), [["r1", "one", 1, "2027-02-06"], ["r2", "two", 0, null]]);
  assert.ok(![...files.keys()].some((p) => p.startsWith("data/r/r2/") || p.startsWith("mississippi/two/")));
  assert.match(files.get("mississippi/one/index.html"), /<title>Every parade in Region \| Parade Day<\/title>/);
  assert.ok(!files.get("mississippi/one/index.html").includes("http-equiv"));
  const data = JSON.parse(files.get("data/r/r1/events.json"));
  assert.equal(data.sources.length, 1); // only the sources its parades cite
});

test("regions: a region whose every run is cancelled still gets its files; its count is the rolling runs", () => {
  const i = input();
  i.model.events[0] = withRuns(i.model.events[0], "2027", [run({ date: "2027-02-06", time: null, sources: ["s1"], state: "cancelled" })]);
  const { files } = planBuild(i);
  const idx = JSON.parse(files.get("data/regions.json"));
  assert.deepEqual(idx.regions.map((r) => [r.id, r.count]), [["r1", 0], ["r2", 0]]);
  assert.ok(files.has("data/r/r1/events.json"));
  assert.ok(![...files.keys()].some((p) => p.startsWith("data/r/r2/")));
});

test("region files are in their region's pack, never the core", () => {
  const i = input();
  i.model.events = [...i.model.events, { ...i.model.events[0], id: "p2", region: "r2", counties: ["Y"] }];
  const packs = packsOfBuild(planBuild(i).files);
  assert.deepEqual(packs["region:r1"].files.map(([p]) => p), ["data/r/r1/events.json", "data/r/r1/routes.json", "data/r/r1/watch.json"]);
  assert.deepEqual(packs["region:r2"].files.map(([p]) => p), ["data/r/r2/events.json", "data/r/r2/routes.json", "data/r/r2/watch.json"]);
  assert.ok(!packs.core.files.some(([p]) => p.startsWith("data/r/")));
  assert.ok(packs.core.files.some(([p]) => p === "data/regions.json"));
});

test("every relative href and src in index.html names a planned file", () => {
  const { files } = planBuild(input());
  const html = files.get("index.html");
  const refs = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1])
    .filter((r) => !r.startsWith("#") && !/^[a-z]+:/.test(r));
  assert.ok(refs.length >= 2);
  for (const r of refs) assert.ok(files.has(r), r);
});

test("a build from the real repo files succeeds", () => {
  const siteFiles = {};
  for (const n of ["index.html", "theme.js", "address.js", "app.css", "app.mjs", "sw.js", "manifest.webmanifest", "icon.svg"]) siteFiles[n] = read(`site/${n}`);
  for (const n of readdirSync(new URL("../site/icons/", import.meta.url)).filter((f) => f.endsWith(".png"))) {
    siteFiles[`icons/${n}`] = readFileSync(new URL(`../site/icons/${n}`, import.meta.url));
  }
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, read(`lib/${n}`)]));
  const routeFeatures = {};
  for (const f of readdirSync(new URL("../data/routes/", import.meta.url)).filter((f) => f.endsWith(".geojson"))) {
    routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read(`data/routes/${f}`));
  }
  const { files, version } = planBuild({
    siteFiles, libFiles, routeFeatures,
    model: flat(readModel(fileURLToPath(new URL("..", import.meta.url)))),
    edition: JSON.parse(read("data/edition.json")),
    builtIso: "2026-11-23T12:00:00.000Z",
  });
  assert.match(version, /^[0-9a-f]{12}$/);
  const html = files.get("index.html");
  assert.match(html, /href="#\/about"/);
  // light or dark is set before the stylesheet draws anything, and works with no signal
  assert.ok(files.has("theme.js"));
  assert.ok(JSON.parse(files.get("build.json")).packs.core.files.some(([p]) => p === "address.js"));
  for (const [path, page] of files) {
    if (path.endsWith("index.html") && page.includes('src="app.mjs"')) {
      assert.match(page, /<script src="address\.js"><\/script>[\s\S]*<\/head>[\s\S]*src="app.mjs"/, path);
    }
  }
  assert.ok(html.indexOf('src="theme.js"') < html.indexOf('href="app.css"'));
  assert.ok(JSON.parse(files.get("build.json")).packs.core.files.some(([p]) => p === "theme.js"));
  assert.match(html, /data-action="theme" aria-pressed="false"/);
  assert.match(html, /href="#\/today" class="tab-today"/);
  for (const [path, text] of files) assert.ok(!text.includes(EM), `em dash in ${path}`);
  for (const r of [...html.replace('<base href="/">', "").matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1])
    .filter((r) => !r.startsWith("#") && !/^[a-z]+:/.test(r))) assert.ok(files.has(r), r);
});

test("no output text holds an em dash", () => {
  for (const [path, text] of planBuild(input()).files) assert.ok(!text.includes(EM), path);
});

// With every flag off, each feature's own modules are a feature pack, not core.
const FEATURE_OUT = Object.values(FEATURE_PACKS).flat();
test("the core pack leaves out the worker, build record, route cards, region files and flagged-off feature modules", () => {
  const { files } = planBuild(input());
  const core = packsOfBuild(files).core.files.map((f) => f[0]);
  assert.ok(!core.includes("sw.js") && !core.includes("build.json"));
  assert.ok(core.includes("index.html"));
  for (const p of files.keys()) if (!["sw.js", "build.json", "data/index.json", "mississippi/one/index.html", "p/p1/index.html", "404.html", "robots.txt", "sitemap.xml"].includes(p) && !p.startsWith("card/") && !p.startsWith("data/r/") && !FEATURE_OUT.includes(p)) assert.ok(core.includes(p), p);
});

test("version changes when sw.js, the manifest or the icon changes", () => {
  const a = planBuild(input()).version;
  for (const n of ["sw.js", "manifest.webmanifest", "icon.svg"]) {
    const i = input();
    i.siteFiles[n] = n === "manifest.webmanifest" ? i.siteFiles[n].replace("standalone", "browser") : i.siteFiles[n] + " ";
    assert.notEqual(planBuild(i).version, a, n);
  }
});

test("manifest names the app and the icon; index links it", () => {
  const { files } = planBuild(input());
  const m = JSON.parse(files.get("manifest.webmanifest"));
  assert.equal(m.name, "Parade Day");
  assert.equal(m.short_name, "Parade Day");
  assert.equal(m.start_url, "./");
  assert.equal(m.display, "standalone");
  assert.ok(m.icons.some((ic) => files.has(ic.src)));
  assert.match(files.get("index.html"), /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(files.get("index.html"), /name="theme-color"/);
});

test("map.mjs is copied when there is a map pack, and left out (so no orphan mapcode pack) when there is none", () => {
  const i = input({ mapPacks: { "a-group": Buffer.from([1]) } });
  i.siteFiles["map.mjs"] = "export const m = 1;\n";
  assert.equal(planBuild(i).files.get("map.mjs"), "export const m = 1;\n");
  assert.deepEqual(JSON.parse(planBuild(i).files.get("build.json")).packs.mapcode.files.map((f) => f[0]), ["lib/map-data.mjs", "lib/walk-rings.mjs", "map.mjs"]);
  const none = input();
  none.siteFiles["map.mjs"] = "export const m = 1;\n";
  const { files } = planBuild(none);
  assert.ok(!files.has("map.mjs"));
  assert.ok(!("mapcode" in packsOfBuild(files)));
});

test("a map lib goes with the map code: built with a map pack, left out without one", () => {
  const withMap = planBuild(input({ mapPacks: { "a-group": Buffer.from([1]) } }));
  assert.ok(withMap.files.has("lib/walk-rings.mjs"));
  assert.ok(JSON.parse(withMap.files.get("build.json")).packs.mapcode.files.some((f) => f[0] === "lib/walk-rings.mjs"));
  assert.ok(!JSON.parse(withMap.files.get("build.json")).packs.core.files.some((f) => f[0] === "lib/walk-rings.mjs"));
  const { files } = planBuild(input());
  assert.ok(!files.has("lib/map-data.mjs"));
  assert.ok(files.has("lib/map-legend.mjs"));
  assert.ok(!files.has("lib/walk-rings.mjs"));
  assert.ok(!("mapcode" in packsOfBuild(files)));
});

test("a core lib importing a map lib stops the build", () => {
  const bodies = [
    `import { walkRings } from "./walk-rings.mjs";\nexport const x = walkRings;\n`,
    `export const x = () => import("./walk-rings.mjs");\n`,
    `export const x = () => import(/* optional */ "./walk-rings.mjs");\n`,
    `export const x = () => import( /* a */ /* b */ './walk-rings.mjs');\n`,
    // A comment match stops at its own */: it must not run on to a later import's comment and swallow
    // the forbidden import between them.
    `import /* note */ { walkRings } from "./walk-rings.mjs";\nexport const x = walkRings;\nexport const y = () => import(/* later */ "./tools.mjs");\n`,
  ];
  for (const mapPacks of [{}, { "a-group": Buffer.from([1]) }]) {
    for (const body of bodies) {
      const i = input({ mapPacks });
      i.libFiles["views.mjs"] = body;
      assert.throws(() => planBuild(i), /views\.mjs imports \.\/walk-rings\.mjs/, body);
    }
  }
  const ok = input({ mapPacks: { "a-group": Buffer.from([1]) } });
  ok.libFiles["walk-rings.mjs"] = `import { esc } from "./views.mjs";\nexport const w = esc;\n`;
  assert.doesNotThrow(() => planBuild(ok));
});

test("offline.mjs is read from site/ and goes to dist with its comments stripped", () => {
  assert.match(read("lib/build-inputs.mjs"), /"status\.mjs", "offline\.mjs"/);
  const i = input();
  i.siteFiles["offline.mjs"] = "// a comment\nexport const o = 1;\n";
  assert.equal(planBuild(i).files.get("offline.mjs"), "export const o = 1;\n");
});

test("the report rules ship to the browser, and the report service stays off until set", () => {
  assert.ok(BROWSER_LIBS.includes("report.mjs"));
  const site = JSON.parse(read("data/edition.json"));
  assert.equal(site.corrections, null);
  assert.equal(site.turnstileSiteKey, null);
});

test("drive-times.json keeps the pairs between the region's towns, and is left out when not given", () => {
  assert.equal(planBuild(input()).files.has("data/r/r1/drive-times.json"), false);
  const dt = { built: "2026-11-24", towns: { A: [0, 0], B: [1, 1] }, pairs: { "A|B": { miles: 1, minutes: 2 } } };
  const { files } = planBuild(input({ driveTimes: dt }));
  assert.deepEqual(JSON.parse(files.get("data/r/r1/drive-times.json")), { towns: [], miles: [], minutes: [] });
});

test("the manifest's short name is the site's shortName when it has one", () => {
  const i = input();
  i.edition.shortName = "Short";
  const m = JSON.parse(planBuild(i).files.get("manifest.webmanifest"));
  assert.equal(m.short_name, "Short");
  assert.equal(m.name, "Parade Day");
});

test("closures.json keeps the region's notices without the build key, and is left out when not given", () => {
  assert.equal(planBuild(input()).files.has("data/r/r1/closures.json"), false);
  const c = { closures: { n1: { lines: [[[-88.9, 30.39], [-88.89, 30.39]]], points: [], defHash: "abc", review: "unreviewed" }, n2: { lines: [], points: [], review: "unreviewed" } } };
  const i = input({ closures: c });
  i.model.notices = ["n1", "n3"].map((id) => notice({ id, region: "r1", season: "2027", events: ["p1"], text: "x", sources: ["s2"] }));
  const { files } = planBuild(i);
  assert.deepEqual(JSON.parse(files.get("data/r/r1/events.json")).notices.map((n) => n.id), ["n1", undefined], "only a drawn closure needs its notice's id");
  const out = JSON.parse(files.get("data/r/r1/closures.json"));
  assert.deepEqual(Object.keys(out.closures), ["n1"]);
  assert.equal(out.closures.n1.defHash, undefined);
  assert.equal(JSON.parse(files.get("data/r/r1/events.json")).sources.length, 2);
});

const fakeGit = (answers, calls = []) => (...args) => { calls.push(args.join(" ")); return answers[args.join(" ")] ?? null; };
const HEAD = "rev-parse HEAD";
const STATUS = "status --porcelain --untracked-files=no";

test("resolveCommit: MAMBO_COMMIT wins over GITHUB_SHA and never asks git", () => {
  const calls = [];
  assert.deepEqual(resolveCommit({ env: { MAMBO_COMMIT: "x", GITHUB_SHA: "y" }, git: fakeGit({}, calls) }), { sha: "x", dirty: false });
  assert.deepEqual(calls, []);
});

test("resolveCommit: GITHUB_SHA is next, and an empty MAMBO_COMMIT falls through", () => {
  const calls = [];
  assert.deepEqual(resolveCommit({ env: { MAMBO_COMMIT: "", GITHUB_SHA: "y" }, git: fakeGit({}, calls) }), { sha: "y", dirty: false });
  assert.deepEqual(calls, []);
});

test("resolveCommit: without env it reads git, clean or dirty", () => {
  assert.deepEqual(resolveCommit({ env: {}, git: fakeGit({ [HEAD]: "abc", [STATUS]: "" }) }), { sha: "abc", dirty: false });
  assert.deepEqual(resolveCommit({ env: { MAMBO_COMMIT: "", GITHUB_SHA: "" }, git: fakeGit({ [HEAD]: "abc", [STATUS]: " M lib/x.mjs" }) }), { sha: "abc", dirty: true });
});

test("resolveCommit: git missing gives no sha and not dirty", () => {
  assert.deepEqual(resolveCommit({ env: {}, git: fakeGit({}) }), { sha: null, dirty: false });
});

const HEADERS = "/*\n  Content-Security-Policy: {{csp}}\n  Referrer-Policy: no-referrer\n\n/sw.js\n  Cache-Control: no-cache\n";
const withHeaders = (over = {}) => { const i = input(over); i.siteFiles["_headers"] = HEADERS; return i; };

test("preview: build.json, flags, edition.json and headers", () => {
  const cfg = { name: "N", tagline: "T", origin: null, live: "https://api.example.org/", corrections: "https://r.example.org/", turnstileSiteKey: "k", storagePrefix: "mambo-", timeZone: "America/Chicago" };
  const p = planBuild(withHeaders({ edition: cfg, flags: { a: false, b: false }, preview: { pr: 12 } }));
  const b = JSON.parse(p.files.get("build.json"));
  assert.deepEqual(b.preview, { pr: 12 });
  assert.deepEqual(b.flags, { a: true, b: true });
  const site = JSON.parse(p.files.get("data/edition.json"));
  assert.equal(site.live, null);
  assert.equal(site.corrections, null);
  assert.equal(site.turnstileSiteKey, null);
  assert.equal(site.name, "N");
  const h = p.files.get("_headers");
  assert.match(h, /connect-src 'self';/);
  assert.doesNotMatch(h, /api\.example\.org|r\.example\.org|challenges/);
  assert.match(h, /^\/\*\n(  .*\n)*  X-Robots-Tag: noindex\n/m);
  assert.equal(h.match(/X-Robots-Tag/g).length, 1);
  assert.ok(h.indexOf("X-Robots-Tag") < h.indexOf("/sw.js"));
});

test("no preview: no preview key, no X-Robots-Tag", () => {
  const p = planBuild(withHeaders({ flags: { a: false } }));
  assert.ok(!("preview" in JSON.parse(p.files.get("build.json"))));
  assert.doesNotMatch(p.files.get("_headers"), /X-Robots-Tag/);
});

test("the version and build.json do not depend on the key order of the flags", () => {
  const a = planBuild(input({ flags: { b: true, a: false } }));
  const b = planBuild(input({ flags: { a: false, b: true } }));
  assert.equal(a.version, b.version);
  assert.deepEqual(Object.keys(JSON.parse(a.files.get("build.json")).flags), ["a", "b"]);
});

test("--preview must be a positive integer; exits before writing dist", () => {
  for (const bad of ["0", "-1", "x", "1.5", ""]) {
    const r = spawnSync(process.execPath, [BUILD_SCRIPT, `--preview=${bad}`], { encoding: "utf8" });
    assert.equal(r.status, 1, bad);
    assert.match(r.stderr, /--preview/);
    assert.doesNotMatch(r.stdout, /dist\//);
  }
});

test("--preview still checks the names given in --flags, and exits before writing dist", () => {
  const r = spawnSync(process.execPath, [BUILD_SCRIPT, "--preview", "1", "--flags=nope"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown flag nope/);
  assert.doesNotMatch(r.stdout, /dist\//);
});

test("preview: the no-index line is added to a _headers file with CRLF line endings too", () => {
  const i = input({ preview: { pr: 3 } });
  i.siteFiles["_headers"] = HEADERS.replaceAll("\n", "\r\n");
  const h = planBuild(i).files.get("_headers");
  assert.match(h, /Referrer-Policy: no-referrer\r\n  X-Robots-Tag: noindex\r\n/);
});

test("preview: a _headers file whose /* rule cannot be found makes the build throw", () => {
  const i = input({ preview: { pr: 3 } });
  i.siteFiles["_headers"] = "/sw.js\n  Cache-Control: no-cache\n\n/* \n  Referrer-Policy: no-referrer\n";
  assert.throws(() => planBuild(i), /X-Robots-Tag/);
});

test("preview over the real site/_headers: one noindex line inside /*, with LF or CRLF", () => {
  const real = read("site/_headers");
  for (const text of [real.replaceAll("\r\n", "\n"), real.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n")]) {
    const i = input({ preview: { pr: 3 } });
    i.siteFiles["_headers"] = text;
    const h = planBuild(i).files.get("_headers");
    assert.equal(h.match(/X-Robots-Tag: noindex/g).length, 1);
    assert.match(h, /Permissions-Policy: [^\r\n]*\r?\n  X-Robots-Tag: noindex\r?\n\r?\n/);
  }
});

test("an unknown argument stops the build before writing dist", () => {
  for (const bad of ["--flags", "--flag=all", "all"]) {
    const r = spawnSync(process.execPath, [BUILD_SCRIPT, bad, "all"], { encoding: "utf8" });
    assert.notEqual(r.status, 0, bad);
    assert.match(r.stderr, /unknown argument/, bad);
  }
});

test("watch.json: each region gets only its own notes, and an empty list is written as []", () => {
  const i = input();
  i.model.events = [...i.model.events, { ...i.model.events[0], id: "p2", region: "r2", counties: ["Y"] }];
  const note = (key) => ({ key, source: "s1", url: "https://example.org/s", changed: "2027-02-01", words: "changed" });
  const watch = { version: 1, generated: "2027-02-01T13:20:00.000Z", notes: [note("p1@2027-02-06"), note("p2@2027-02-06")] };
  const { files } = planBuild({ ...i, watch });
  assert.deepEqual(JSON.parse(files.get("data/r/r1/watch.json")), [note("p1@2027-02-06")]);
  assert.deepEqual(JSON.parse(files.get("data/r/r2/watch.json")), [note("p2@2027-02-06")]);
  const empty = planBuild({ ...i, watch: { version: 1, generated: null, notes: [] } }).files;
  assert.equal(empty.get("data/r/r1/watch.json"), "[]");
  assert.equal(planBuild(i).files.get("data/r/r2/watch.json"), "[]");
});

test("with a minifier, an export no phone file imports loses export before minifying; without one nothing changes", () => {
  const seen = new Map();
  const i = input({ minifyJs: (text, path) => { seen.set(path, text); return text; } });
  i.siteFiles["app.mjs"] = `import { x } from "./lib/links.mjs";\nexport {};`;
  planBuild(i);
  assert.match(seen.get("lib/links.mjs"), /^export const x/);
  assert.match(seen.get("lib/regions.mjs"), /^const x/);
  assert.match(planBuild(input()).files.get("lib/regions.mjs"), /^export const x/);
});

test("with a minifier, sw.js is filled first and then minified; the version still hashes the unfilled template", () => {
  const seen = new Map();
  const minifyJs = (text, path) => { seen.set(path, text); return path === "sw.js" ? "/*stub*/" + text : text; };
  const { files, version } = planBuild(input({ minifyJs }));
  assert.match(seen.get("sw.js"), new RegExp(version));
  assert.ok(!seen.get("sw.js").includes("/*VERSION*/") && !seen.get("sw.js").includes("/*PREFIX*/"));
  assert.equal(files.get("sw.js"), "/*stub*/" + seen.get("sw.js"));
  assert.ok(files.get("sw.js").includes("const VERSION = " + JSON.stringify(version) + ";"));
  const other = planBuild(input({ minifyJs: (text, path) => (path === "sw.js" ? "other" : text) }));
  assert.equal(other.version, version);
});

test("the version hashes the pack assignment, so moving a file between packs sends phones an update", () => {
  const i = input({ mapPacks: { "a-group": Buffer.from([1]) } });
  const { files, version } = planBuild(i);
  const body = new Map([...files].filter(([path]) => path !== "build.json" && !isPublicOnly(path)));
  body.set("sw.js", i.siteFiles["sw.js"]);
  const digest = (packs) => {
    const hash = createHash("sha256");
    for (const path of [...body.keys()].sort()) hash.update(path).update("\0").update(body.get(path)).update("\0");
    hash.update("flags").update("\0").update(JSON.stringify({}));
    hash.update("packs").update("\0").update(JSON.stringify(packs));
    return hash.digest("hex").slice(0, 12);
  };
  const { packs } = JSON.parse(files.get("build.json"));
  assert.equal(version, digest(packs));
  // The same bytes with one library listed in the core instead of the map code: another version.
  const moved = structuredClone(packs);
  const row = moved.mapcode.files.splice(moved.mapcode.files.findIndex((f) => f[0] === "lib/walk-rings.mjs"), 1)[0];
  moved.core.files.push(row);
  assert.notEqual(version, digest(moved));
});

test("two builds: the same input gives the same version and packs; a changed phone file moves it", () => {
  const make = () => input({ mapPacks: { "a-group": Buffer.from([1]) } });
  const first = planBuild(make());
  const second = planBuild(make());
  assert.equal(first.version, second.version);
  assert.deepEqual(JSON.parse(first.files.get("build.json")).packs, JSON.parse(second.files.get("build.json")).packs);
  // A phone file changed in a second build moves the version.
  const changed = make();
  changed.libFiles["walk-rings.mjs"] = changed.libFiles["walk-rings.mjs"] + "\nexport const extra = 1;\n";
  assert.notEqual(planBuild(changed).version, first.version);
});
