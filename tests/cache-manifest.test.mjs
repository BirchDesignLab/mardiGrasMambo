import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { manifest, KNOWN, summary } from "../scripts/cache-manifest.mjs";

const script = fileURLToPath(new URL("../scripts/cache-manifest.mjs", import.meta.url));

function cache(files) {
  const dir = mkdtempSync(join(tmpdir(), "cache-manifest-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("manifest lists each file with size, hash and source, sorted, with / paths", () => {
  const dir = cache({ "osm/b.osm.pbf": "bb", "a.txt": "hello", "osm/sub/c.json": "{}" });
  try {
    const rows = manifest(dir, { known: [["osm/*.osm.pbf", "the state-file download page"]] });
    assert.deepEqual(rows.map((r) => r.path), ["a.txt", "osm/b.osm.pbf", "osm/sub/c.json"]);
    assert.equal(rows[0].bytes, 5);
    assert.equal(rows[0].sha256, createHash("sha256").update("hello").digest("hex"));
    assert.equal(rows[0].from, null);
    assert.equal(rows[1].from, "the state-file download page");
    assert.equal(rows[2].from, null);
  } finally { rmSync(dir, { recursive: true }); }
});

test("a source may be computed from the path", () => {
  const dir = cache({ "map/npm/pmtiles-4.5.0/package.json": "{}", "map/npm/pmtiles-4.5.0.tgz": "x" });
  try {
    const rows = manifest(dir, { known: KNOWN });
    assert.deepEqual(rows.map((r) => r.from), ["npm package pmtiles-4.5.0", "npm package pmtiles-4.5.0"]);
  } finally { rmSync(dir, { recursive: true }); }
});

test("the real table names the map band and the state files", () => {
  const dir = cache({ "map/band/region-x-z15.pmtiles": "x", "osm/alabama-latest.osm.pbf": "x", "other/y": "y" });
  try {
    const from = Object.fromEntries(manifest(dir, { known: KNOWN }).map((r) => [r.path, r.from]));
    assert.match(from["map/band/region-x-z15.pmtiles"], /build-map-extract\.mjs/);
    assert.match(from["osm/alabama-latest.osm.pbf"], /download\.geofabrik\.de/);
    assert.equal(from["other/y"], null);
  } finally { rmSync(dir, { recursive: true }); }
});

test("a band whose hash matches the band table names its Protomaps build", () => {
  const dir = cache({ "map/band/a.pmtiles": "x", "map/band/b.pmtiles": "y" });
  const sha256 = createHash("sha256").update("x").digest("hex");
  try {
    const bands = { one: { file: "a.pmtiles", sha256, protomapsBuild: "20261210" }, two: { file: "b.pmtiles", sha256: "0".repeat(64), protomapsBuild: "20200101" } };
    const from = Object.fromEntries(manifest(dir, { known: KNOWN, bands }).map((r) => [r.path, r.from]));
    assert.equal(from["map/band/a.pmtiles"], "cut by scripts/build-map-extract.mjs from Protomaps build 20261210");
    assert.doesNotMatch(from["map/band/b.pmtiles"], /20200101/);
    assert.match(from["map/band/b.pmtiles"], /build-map-extract\.mjs/);
  } finally { rmSync(dir, { recursive: true }); }
});

test("the CLI fails on a missing folder or a flag without a value", () => {
  const missing = spawnSync(process.execPath, [script, "--dir", join(tmpdir(), "no-such-cache-dir-y")], { encoding: "utf8" });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /not found|does not exist/i);
  assert.equal(missing.stdout, "");
  const dir = cache({ "a.txt": "hi" });
  try {
    for (const args of [["--dir"], ["--dir", dir, "--out"]]) {
      const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
      assert.notEqual(r.status, 0, args.join(" "));
      assert.match(r.stderr, /needs a value/);
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test("a missing folder gives an empty manifest", () => {
  assert.deepEqual(manifest(join(tmpdir(), "no-such-cache-dir-x"), { known: [] }), []);
});

test("summary gives count and total size", () => {
  assert.equal(summary([{ bytes: 1048576 }, { bytes: 1048576 }]), "2 files, 2.0 MB");
});

test("the CLI writes to --out and prints without it", () => {
  const dir = cache({ "a.txt": "hi" });
  const out = join(dir, "..", `manifest-${process.pid}.json`);
  try {
    const printed = spawnSync(process.execPath, [script, "--dir", dir], { encoding: "utf8" });
    assert.equal(printed.status, 0);
    assert.equal(JSON.parse(printed.stdout).files[0].path, "a.txt");
    assert.match(printed.stderr, /1 files?, /);
    const wrote = spawnSync(process.execPath, [script, "--dir", dir, "--out", out], { encoding: "utf8" });
    assert.equal(wrote.status, 0);
    assert.equal(wrote.stdout, "");
    assert.equal(JSON.parse(readFileSync(out, "utf8")).files.length, 1);
  } finally { rmSync(dir, { recursive: true }); rmSync(out, { force: true }); }
});

test("manifest hashes a file larger than one read whole, and walks a linked folder", () => {
  const big = Buffer.alloc(2.5 * 1048576, 7);
  const dir = cache({ "osm/big.osm.pbf": big });
  const outside = cache({ "x.json": "{}" });
  try {
    symlinkSync(outside, join(dir, "linked"), "junction");
    const rows = manifest(dir, { known: [] });
    assert.deepEqual(rows.map((r) => r.path), ["linked/x.json", "osm/big.osm.pbf"]);
    assert.equal(rows[1].bytes, big.length);
    assert.equal(rows[1].sha256, createHash("sha256").update(big).digest("hex"));
  } finally {
    rmSync(join(dir, "linked"), { recursive: true });
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
