import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAP_ZOOMS, cutFile, cutPacks, missingPacks, packPlan, packsOffRoute, pmtilesHeader } from "../lib/map-cut.mjs";
import { routeBox } from "../lib/map-data.mjs";
import { toolPath } from "../lib/map-files.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const line = (w, s, e, n) => [[w, s], [e, n]];
const groups = { alpha: line(-88.9, 30.39, -88.89, 30.395), beta: line(-89.1, 30.3, -89.05, 30.31), gamma: line(-90.0, 29.95, -89.99, 29.96) };
const regionOfGroup = { alpha: "coast", beta: "coast", gamma: "nola" };
const sources = { coast: { file: "region-coast-z15.pmtiles", sha256: sha("coast") } };

const outward = ([[w, s], [e, n]]) => [Math.floor(w * 1e6) / 1e6, Math.floor(s * 1e6) / 1e6, Math.ceil(e * 1e6) / 1e6, Math.ceil(n * 1e6) / 1e6];

// A 127-byte PMTiles v3 header with the fields this file reads.
function header({ magic = "PMTiles", version = 3, min = 11, max = 14, bounds = [-89.1, 30.3, -88.9, 30.4] } = {}) {
  const b = Buffer.alloc(127);
  b.write(magic, 0, "latin1");
  b[7] = version;
  b[100] = min;
  b[101] = max;
  bounds.forEach((v, i) => b.writeInt32LE(Math.round(v * 1e7), 102 + i * 4));
  return b;
}

test("MAP_ZOOMS: zoom 11 to 14, exported once", () => {
  assert.deepEqual(MAP_ZOOMS, { min: 11, max: 14 });
});

test("packPlan: one entry per group whose region has a source, with the route's box rounded outward", () => {
  const { entries, skipped } = packPlan({ groups, regionOfGroup, sources, toolVersion: "1.31.2" });
  assert.deepEqual(entries.map((e) => e.group), ["alpha", "beta"]);
  const a = entries[0];
  assert.equal(a.region, "coast");
  assert.deepEqual(a.box, outward(routeBox(groups.alpha)));
  assert.deepEqual(a.source, sources.coast);
  assert.equal(a.minzoom, 11);
  assert.equal(a.maxzoom, 14);
  assert.match(a.key, /^[0-9a-f]{64}$/);
  assert.deepEqual(packPlan({ groups, regionOfGroup, sources }).sourced, ["coast"]);
  assert.deepEqual(skipped, [{ group: "gamma", region: "nola", reason: "no map source for nola" }]);
});

test("packPlan: the key moves with the source, the box, the zooms and the tool version, and with nothing else", () => {
  const key = (over = {}) => packPlan({ groups, regionOfGroup, sources, toolVersion: "1.31.2", ...over }).entries[0].key;
  const base = key();
  assert.equal(key(), base);
  assert.notEqual(key({ sources: { coast: { ...sources.coast, sha256: sha("other") } } }), base);
  assert.notEqual(key({ groups: { ...groups, alpha: line(-88.9, 30.39, -88.88, 30.395) } }), base);
  assert.notEqual(key({ toolVersion: "1.32.0" }), base);
  assert.equal(key({ sources: { coast: { ...sources.coast, file: "renamed.pmtiles" } } }), base);
  assert.notEqual(packPlan({ groups, regionOfGroup, sources, toolVersion: "1.31.2" }).entries[1].key, base);
});

test("packPlan: a group no series uses is skipped with its reason", () => {
  const { entries, skipped } = packPlan({ groups: { ...groups, orphan: groups.alpha }, regionOfGroup, sources });
  assert.ok(!entries.some((e) => e.group === "orphan"));
  assert.deepEqual(skipped.find((s) => s.group === "orphan"), { group: "orphan", region: null, reason: "no series uses it" });
});

test("pmtilesHeader: reads the magic, version, zooms and bounds", () => {
  const h = pmtilesHeader(header());
  assert.deepEqual(h, { minzoom: 11, maxzoom: 14, bounds: [-89.1, 30.3, -88.9, 30.4] });
  assert.deepEqual(pmtilesHeader(header({ bounds: [-90.5, 29.25, -89.5, 30.75], min: 0, max: 15 })).bounds, [-90.5, 29.25, -89.5, 30.75]);
});

test("pmtilesHeader: not a version 3 file, or too short, throws", () => {
  assert.throws(() => pmtilesHeader(header({ magic: "PMTilex" })), /PMTiles/);
  assert.throws(() => pmtilesHeader(header({ version: 2 })), /version 3/);
  assert.throws(() => pmtilesHeader(header().subarray(0, 100)), /short/);
});

const planOf = () => packPlan({ groups, regionOfGroup, sources, toolVersion: "1.31.2" });
const goodHeaders = (plan) => Object.fromEntries(plan.entries.map((e) => [e.group, { minzoom: 11, maxzoom: 14, bounds: [...e.box] }]));

test("packsOffRoute: a cut that holds its box at the planned zooms is clean", () => {
  const plan = planOf();
  assert.deepEqual(packsOffRoute({ plan, headers: goodHeaders(plan) }), []);
});

test("packsOffRoute: bounds a hair inside the box are clean (1e-6), further in are reported", () => {
  const plan = planOf();
  const headers = goodHeaders(plan);
  const [w, s, e, n] = plan.entries[0].box;
  headers.alpha.bounds = [w + 5e-7, s, e, n - 5e-7];
  assert.deepEqual(packsOffRoute({ plan, headers }), []);
  headers.alpha.bounds = [w + 1e-4, s, e, n];
  const r = packsOffRoute({ plan, headers });
  assert.equal(r.length, 1);
  assert.equal(r[0].group, "alpha");
  assert.equal(r[0].region, "coast");
  assert.match(r[0].problem, /does not hold its route/);
});

test("packsOffRoute: zooms that differ from MAP_ZOOMS, and a group with no header, are reported", () => {
  const plan = planOf();
  const headers = goodHeaders(plan);
  headers.alpha.maxzoom = 15;
  delete headers.beta;
  const r = packsOffRoute({ plan, headers });
  assert.deepEqual(r.map((x) => x.group), ["alpha", "beta"]);
  assert.match(r[0].problem, /zoom 11 to 15, not 11 to 14/);
  assert.match(r[1].problem, /no cut/);
});

test("missingPacks: a series with a drawn route in a region with a source but no pack is reported", () => {
  const plan = planOf();
  const rows = [{ series: "s1", region: "coast", group: "alpha" }, { series: "s2", region: "nola", group: "gamma" }];
  assert.deepEqual(missingPacks({ needsGroups: rows, plan }), []);
  const cut = { ...plan, entries: plan.entries.filter((e) => e.group !== "alpha") };
  assert.deepEqual(missingPacks({ needsGroups: rows, plan: cut }), [{ series: "s1", region: "coast", group: "alpha", problem: "has no map pack" }]);
});

test("missingPacks: a group the plan never saw is reported once per series, in a region with a source", () => {
  const plan = planOf();
  const rows = [{ series: "s1", region: "coast", group: "delta" }, { series: "s3", region: "coast", group: "delta" }];
  assert.deepEqual(missingPacks({ needsGroups: rows, plan }).map((m) => m.series), ["s1", "s3"]);
});

// ---- cutPacks (the tool is a fake)

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "mambo-cut-"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const fakeRun = (log) => (tool, args) => {
  log.push([tool, ...args]);
  writeFileSync(args[2], Buffer.from(`cut:${args[1]}`));
  return { status: 0 };
};

test("cutPacks: runs the tool once per group with its box and zooms, returns the bytes by group", () => {
  const { dir, done } = scratch();
  try {
    const plan = planOf();
    const log = [];
    const out = cutPacks({ plan, tool: "pmtiles-tool", cacheDir: dir, run: fakeRun(log) });
    assert.deepEqual(Object.keys(out), ["alpha", "beta"]);
    assert.ok(Buffer.isBuffer(out.alpha));
    assert.equal(log.length, 2);
    const [cmd, verb, src, dst, bbox, minzoom, maxzoom, quiet] = log[0];
    assert.equal(cmd, "pmtiles-tool");
    assert.equal(verb, "extract");
    assert.equal(src, sources.coast.file);
    assert.equal(dst, join(dir, `alpha-${plan.entries[0].key}.pmtiles.cut`));
    assert.equal(bbox, `--bbox=${plan.entries[0].box.join(",")}`);
    assert.equal(minzoom, "--minzoom=11");
    assert.equal(maxzoom, "--maxzoom=14");
    assert.equal(quiet, "-q");
    assert.ok(existsSync(cutFile(dir, plan.entries[0])));
    assert.equal(cutFile(dir, plan.entries[0]), join(dir, `alpha-${plan.entries[0].key}.pmtiles`));
    assert.ok(!readdirSync(dir).some((f) => f.endsWith(".cut")), "no half-written file is left");
  } finally {
    done();
  }
});

test("cutPacks: a cut already in the cache is reused and the tool is not run", () => {
  const { dir, done } = scratch();
  try {
    const plan = planOf();
    cutPacks({ plan, tool: "t", cacheDir: dir, run: fakeRun([]) });
    const log = [];
    const again = cutPacks({ plan, tool: "t", cacheDir: dir, run: fakeRun(log) });
    assert.equal(log.length, 0);
    assert.deepEqual(Object.keys(again), ["alpha", "beta"]);
    const moved = packPlan({ groups: { ...groups, alpha: line(-88.9, 30.39, -88.88, 30.4) }, regionOfGroup, sources, toolVersion: "1.31.2" });
    cutPacks({ plan: moved, tool: "t", cacheDir: dir, run: fakeRun(log) });
    assert.equal(log.length, 1, "only the group whose box moved is cut again");
  } finally {
    done();
  }
});

test("cutPacks: a tool that fails stops with the group named, and leaves no file for it", () => {
  const { dir, done } = scratch();
  try {
    const plan = planOf();
    const run = () => ({ status: 1, stderr: Buffer.from("boom") });
    assert.throws(() => cutPacks({ plan, tool: "t", cacheDir: dir, run }), /alpha.*boom/s);
    assert.deepEqual(readdirSync(dir), []);
    const noOut = () => ({ status: 0 });
    assert.throws(() => cutPacks({ plan, tool: "t", cacheDir: dir, run: noOut }), /alpha/);
    assert.throws(() => cutPacks({ plan, tool: "t", cacheDir: dir, run: () => ({ error: new Error("ENOENT") }) }), /alpha.*ENOENT/s);
  } finally {
    done();
  }
});

test("cutPacks: with every cut cached no tool is needed", () => {
  const { dir, done } = scratch();
  try {
    const plan = planOf();
    cutPacks({ plan, tool: "t", cacheDir: dir, run: fakeRun([]) });
    assert.deepEqual(Object.keys(cutPacks({ plan, tool: null, cacheDir: dir, run: () => assert.fail("ran") })), ["alpha", "beta"]);
    assert.throws(() => cutPacks({ plan: planOf(), tool: null, cacheDir: join(dir, "empty"), run: () => assert.fail("ran") }), /no tool/);
  } finally {
    done();
  }
});

// ---- a real cut, when this machine has one

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CUTS = join(ROOT, ".cache", "map", "g");
const TOOL = toolPath(join(ROOT, ".cache", "map"));
const realCut = existsSync(CUTS) ? readdirSync(CUTS).find((f) => f.endsWith(".pmtiles")) : undefined;

test("pmtilesHeader agrees with `pmtiles show` on a real cut", { skip: !realCut || !existsSync(TOOL) }, () => {
  const file = join(CUTS, realCut);
  const h = pmtilesHeader(readFileSync(file).subarray(0, 127));
  const r = spawnSync(TOOL, ["show", file], { encoding: "utf8" });
  assert.equal(r.status, 0);
  const num = (name) => Number(new RegExp(`^${name}: (-?\\d+)`, "m").exec(r.stdout)?.[1]);
  assert.equal(num("min zoom"), h.minzoom);
  assert.equal(num("max zoom"), h.maxzoom);
  const shown = /^bounds: \(long: (-?[\d.]+), lat: (-?[\d.]+)\) \(long: (-?[\d.]+), lat: (-?[\d.]+)\)/m.exec(r.stdout).slice(1).map(Number);
  assert.deepEqual(h.bounds.map((v) => Math.round(v * 1e5)), shown.map((v) => Math.round(v * 1e5)));
});
