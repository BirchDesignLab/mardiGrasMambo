// The budget check's pure parts: what a phone saves, read from build.json (or, for a build from
// before packs, from the lists in sw.js), and the two lines measured. scripts/ci/budget.mjs prints.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CORE_BUDGET_KB, PARADE_BUDGET_BYTES, compareBuilds, measureBuild, transferBytes } from "../scripts/ci/budget-lib.mjs";

const KB = 1024;
const MB = 1024 * 1024;
const file = (path) => [path, "0".repeat(64), 1];

// A build with two regions and two map packs; sizes (raw, gz) by path.
const build = {
  packs: {
    core: { files: [file("index.html"), file("app.mjs"), file("fonts/a.woff2")] },
    "region:small": { files: [file("data/r/small/events.json")] },
    "region:big": { files: [file("data/r/big/events.json"), file("data/r/big/routes.json")] },
    "map:near": { files: [file("map/g/near.1a2b3c4d.pmtiles")] },
    "map:far": { files: [file("map/g/far.5e6f7a8b.pmtiles")] },
    mapcode: { files: [file("map.mjs"), file("vendor/lib.mjs")] },
    admin: { files: [file("admin/app.mjs")] },
  },
};
const SIZES = {
  "index.html": { raw: 30 * KB, gz: 10 * KB },
  "app.mjs": { raw: 100 * KB, gz: 30 * KB },
  "fonts/a.woff2": { raw: 20 * KB, gz: 20 * KB + 100 },
  "data/r/small/events.json": { raw: 50 * KB, gz: 5 * KB },
  "data/r/big/events.json": { raw: 200 * KB, gz: 20 * KB },
  "data/r/big/routes.json": { raw: 100 * KB, gz: 10 * KB },
  "map/g/near.1a2b3c4d.pmtiles": { raw: 1 * MB, gz: 1 * MB - 50 },
  "map/g/far.5e6f7a8b.pmtiles": { raw: 3 * MB, gz: 3 * MB - 50 },
  "map.mjs": { raw: 40 * KB, gz: 12 * KB },
  "vendor/lib.mjs": { raw: 800 * KB, gz: 200 * KB },
  "admin/app.mjs": { raw: 999 * KB, gz: 999 * KB },
};
const sizeOf = (path) => SIZES[path] ?? null;

test("transferBytes: gzipped for text, raw for what is already compressed", () => {
  const s = { raw: 1000, gz: 400 };
  assert.equal(transferBytes("app.mjs", s), 400);
  assert.equal(transferBytes("data/r/x/events.json", s), 400);
  for (const p of ["a.pmtiles", "tile.pbf", "fonts/x.woff2", "icons/i.png"]) assert.equal(transferBytes(p, s), 1000, p);
});

test("line 1 is core plus the largest region pack, gzipped", () => {
  const m = measureBuild({ build, sizeOf });
  assert.equal(m.mode, "packs");
  assert.deepEqual(m.core.map((f) => f.path).sort(), ["app.mjs", "data/r/big/events.json", "data/r/big/routes.json", "fonts/a.woff2", "index.html"]);
  assert.equal(m.gz, 10 * KB + 30 * KB + 20 * KB + 100 + 20 * KB + 10 * KB);
  assert.equal(m.raw, 30 * KB + 100 * KB + 20 * KB + 200 * KB + 100 * KB);
  assert.equal(m.region, "region:big");
  assert.equal(m.ok, true);
  assert.ok(CORE_BUDGET_KB < 200, "the temporary 200 KB budget is gone");
});

test("line 1 fails a byte over the budget and passes at it", () => {
  const rest = 10 * KB + 20 * KB + 100 + 20 * KB + 10 * KB; // every line-1 file but app.mjs
  const at = (gz) => measureBuild({ build, sizeOf: (p) => ({ ...SIZES, "app.mjs": { raw: 900 * KB, gz } })[p] ?? null });
  assert.equal(at(CORE_BUDGET_KB * KB - rest).ok, true);
  assert.equal(at(CORE_BUDGET_KB * KB - rest + 1).ok, false);
});

test("line 2 adds mapcode and the largest map pack, as transfer bytes", () => {
  const m = measureBuild({ build, sizeOf });
  assert.equal(m.parade.none, false);
  assert.equal(m.parade.map, "map:far");
  assert.deepEqual(m.parade.files.map((f) => f.path).sort(), [...m.core.map((f) => f.path), "map.mjs", "vendor/lib.mjs", "map/g/far.5e6f7a8b.pmtiles"].sort());
  const core = 10 * KB + 30 * KB + 20 * KB + 20 * KB + 10 * KB; // the woff2 counts raw
  assert.equal(m.parade.bytes, core + 12 * KB + 200 * KB + 3 * MB);
  assert.equal(PARADE_BUDGET_BYTES, 5 * MB);
  assert.equal(m.parade.ok, true);
});

test("line 2 fails over 5 MB", () => {
  const fat = { ...SIZES, "map/g/far.5e6f7a8b.pmtiles": { raw: 5 * MB, gz: 5 * MB } };
  const m = measureBuild({ build, sizeOf: (p) => fat[p] ?? null });
  assert.equal(m.parade.ok, false);
});

test("no map packs: line 2 says so and does not fail", () => {
  const bare = { packs: Object.fromEntries(Object.entries(build.packs).filter(([id]) => !id.startsWith("map:"))) };
  const m = measureBuild({ build: bare, sizeOf });
  assert.equal(m.parade.none, true);
  assert.match(m.parade.reason, /no map packs/);
  assert.equal(m.parade.ok, true);
});

test("a file the build lists but the folder lacks is an error", () => {
  assert.throws(() => measureBuild({ build, sizeOf: (p) => (p === "app.mjs" ? null : SIZES[p]) }), /app\.mjs/);
});

const SW = `const PRECACHE = ["./","index.html","app.mjs"];
const EXTRA = [["map/region-big.pmtiles",1]];
const REGIONS = {"big":[["data/r/big/events.json",1]],"small":[["data/r/small/events.json",1]]};
`;

test("a build with no packs is read from the sw.js lists: line 1 only, line 2 says so", () => {
  const m = measureBuild({ build: {}, sw: SW, sizeOf });
  assert.equal(m.mode, "sw");
  assert.deepEqual(m.core.map((f) => f.path).sort(), ["app.mjs", "data/r/big/events.json", "index.html"]);
  assert.equal(m.gz, 10 * KB + 30 * KB + 20 * KB);
  assert.equal(m.parade.none, true);
  assert.match(m.parade.reason, /lists no packs/);
  assert.equal(m.parade.ok, true);
});

test("compareBuilds: per line against a base; an old base has line 1 only", () => {
  const now = measureBuild({ build, sizeOf });
  const old = measureBuild({ build: {}, sw: SW, sizeOf });
  const vsOld = compareBuilds(now, old);
  assert.equal(vsOld.core, now.gz - old.gz);
  assert.equal(vsOld.parade, null);
  const same = compareBuilds(now, now);
  assert.deepEqual(same, { core: 0, parade: 0 });
  assert.equal(compareBuilds(now, null), null);
  const none = measureBuild({ build: { packs: { core: build.packs.core, "region:big": build.packs["region:big"] } }, sizeOf });
  assert.equal(compareBuilds(none, now).parade, null);
});

test("held: build.json and sw.js, gzipped, are reported and are not in line 1", () => {
  const withHeld = { ...SIZES, "build.json": { raw: 60 * KB, gz: 17 * KB }, "sw.js": { raw: 15 * KB, gz: 5 * KB } };
  const m = measureBuild({ build, sizeOf: (p) => withHeld[p] ?? null });
  assert.deepEqual(m.held.map((f) => [f.path, f.gz]), [["build.json", 17 * KB], ["sw.js", 5 * KB]]);
  assert.equal(m.gz, 10 * KB + 30 * KB + 20 * KB + 100 + 20 * KB + 10 * KB, "line 1 does not count them");
  assert.ok(!m.core.some((f) => f.path === "build.json" || f.path === "sw.js"));
  assert.deepEqual(measureBuild({ build, sizeOf }).held, [], "a folder without them reports none");
});

test("every-flag line: a second build is measured against the core budget and lists its own files", () => {
  const all = {
    packs: {
      ...build.packs,
      core: { files: [...build.packs.core.files, file("extra.mjs")] },
      "region:big": { files: [...build.packs["region:big"].files, file("data/r/big/extra.json")] },
    },
  };
  const more = { ...SIZES, "extra.mjs": { raw: 10 * KB, gz: 4 * KB }, "data/r/big/extra.json": { raw: 20 * KB, gz: 6 * KB } };
  const m = measureBuild({ build, sizeOf, all: { build: all, sizeOf: (p) => more[p] ?? null } });
  assert.equal(m.every.gz, m.gz + 10 * KB);
  assert.equal(m.every.ok, true);
  assert.deepEqual(m.every.only, ["data/r/big/extra.json", "extra.mjs"]);
  const fat = { ...more, "extra.mjs": { raw: 900 * KB, gz: CORE_BUDGET_KB * KB } };
  const over = measureBuild({ build, sizeOf, all: { build: all, sizeOf: (p) => fat[p] ?? null } });
  assert.equal(over.every.ok, false);
  assert.equal(over.coreOk, true, "line 1 alone is within budget");
  assert.equal(over.ok, false, "an every-flag line over the budget fails the measure");
  assert.equal(m.ok, true, "within budget on both lines passes");
  assert.equal(measureBuild({ build, sizeOf }).every, null);
});

test("every-flag line: only the core and the largest region are measured, so a missing optional map file is no error", () => {
  const all = { packs: { ...build.packs, "map:gone": { files: [file("map/g/gone.pmtiles")] } } };
  const m = measureBuild({ build, sizeOf, all: { build: all, sizeOf } });
  assert.equal(m.every.gz, m.gz);
  assert.equal(m.every.error, undefined);
  assert.equal(m.ok, true, "the primary result is untouched");
});

test("every-flag line: an optional build that cannot be measured is reported, and the primary result stands", () => {
  const lacksCore = { packs: { ...build.packs, core: { files: [file("index.html"), file("nowhere.mjs")] } } };
  const a = measureBuild({ build, sizeOf, all: { build: lacksCore, sizeOf } });
  assert.match(a.every.error, /nowhere\.mjs/);
  assert.equal(a.gz, 10 * KB + 30 * KB + 20 * KB + 100 + 20 * KB + 10 * KB);
  assert.equal(a.ok, true);
  const b = measureBuild({ build, sizeOf, all: { build: {}, sw: null, sizeOf } });
  assert.match(b.every.error, /no packs/);
  const c = measureBuild({ build, sizeOf, all: { error: "build.json is not valid JSON" } });
  assert.equal(c.every.error, "build.json is not valid JSON");
  assert.throws(() => measureBuild({ build: lacksCore, sizeOf }), /nowhere\.mjs/, "a primary build error stays fatal");
});
