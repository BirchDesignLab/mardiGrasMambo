import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE, sha256, sri } from "../lib/map-files.mjs";
import { parseArgs, runPreflight } from "../scripts/deploy/preflight.mjs";

const SHA = "a".repeat(40);
const B = (s) => Buffer.from(s);
const manifest = {
  release: "maps-2026-12-10",
  base: BASE,
  bands: {
    "ms-coast": { file: "region-ms-coast-z15.pmtiles", bytes: 5, sha256: sha256(B("coast")), protomapsBuild: "20261210", boxes: [[-89, 30, -88, 31]] },
    "la-nola": { file: "region-la-nola-z15.pmtiles", bytes: 4, sha256: sha256(B("nola")), protomapsBuild: "20261208", boxes: [[-91, 29, -89, 31]] },
  },
  glyphs: {},
  npm: { pmtiles: { version: "4.5.0", integrity: sri(B("t")) } },
};

// build.json lists `needs` per division, as lib/packs.mjs needsFor writes it: { <region>: ["map:<group>", ..., "mapcode"] }.
// `packs` maps a map pack's group to { region, body, onDisk, listed }: the file written to dist/map/g/ (when onDisk is not
// false) and the bytes whose hash build.json lists.
const PACKS = { "coast-a": { region: "ms-coast", body: "coast" }, "nola-a": { region: "la-nola", body: "nola" } };
function fakeDist({ build = {}, packs = PACKS } = {}) {
  const dist = mkdtempSync(join(tmpdir(), "mambo-preflight-"));
  const listed = {};
  const needs = {};
  mkdirSync(join(dist, "map", "g"), { recursive: true });
  for (const [group, p] of Object.entries(packs)) {
    const name = `map/g/${group}.${sha256(B(p.body)).slice(0, 8)}.pmtiles`;
    if (p.onDisk !== false) writeFileSync(join(dist, name), p.onDisk ?? p.body);
    listed[`map:${group}`] = { files: [[name, sha256(B(p.listed ?? p.body)).slice(0, 32), p.body.length]] };
    needs[p.region] = [...(needs[p.region] ?? []).filter((id) => id !== "mapcode"), `map:${group}`, "mapcode"];
  }
  writeFileSync(join(dist, "build.json"), JSON.stringify({ version: "abc", commit: SHA, dirty: false, flags: { "preview-note": false }, packs: { core: { files: [] }, ...listed }, needs, ...build }));
  return dist;
}

function run(dist, over = {}) {
  const lines = [];
  const code = runPreflight({ dist, manifest, commit: SHA, maps: "required", log: (s) => lines.push(s), ...over });
  return { code, text: lines.join("\n") };
}

test("a production build of this commit with every map passes", () => {
  const dist = fakeDist();
  try {
    assert.equal(run(dist).code, 0);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a region with no map pack fails with --maps required and is a notice with --maps optional", () => {
  const dist = fakeDist({ packs: { "coast-a": PACKS["coast-a"] } });
  try {
    const strict = run(dist);
    assert.equal(strict.code, 1);
    assert.match(strict.text, /error: .*la-nola/);
    const loose = run(dist, { maps: "optional" });
    assert.equal(loose.code, 0);
    assert.match(loose.text, /notice: .*la-nola/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("the commit, flag and preview rules fail in both modes", () => {
  const cases = [
    [{ commit: "b".repeat(40) }, /commit/],
    [{ commit: null }, /commit/],
    [{ flags: { "preview-note": true } }, /preview-note/],
    [{ flags: undefined }, /flags/],
    [{ preview: { pr: 3 } }, /preview/],
  ];
  for (const [build, message] of cases) {
    const dist = fakeDist({ build });
    try {
      for (const maps of ["required", "optional"]) {
        const r = run(dist, { maps });
        assert.equal(r.code, 1, `${JSON.stringify(build)} ${maps}`);
        assert.match(r.text, message);
      }
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  }
});

test("a map pack whose file differs from its listed hash, or is not in dist, fails in both modes", () => {
  const cases = [
    [{ ...PACKS, "coast-a": { ...PACKS["coast-a"], onDisk: "other" } }, /map:coast-a.*map\/g\/coast-a\..*SHA-256/],
    [{ ...PACKS, "coast-a": { ...PACKS["coast-a"], onDisk: false } }, /map:coast-a.*map\/g\/coast-a\..* is not in /],
  ];
  for (const [packs, message] of cases) {
    const dist = fakeDist({ packs });
    try {
      for (const maps of ["required", "optional"]) {
        const r = run(dist, { maps });
        assert.equal(r.code, 1, maps);
        assert.match(r.text, message);
      }
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  }
});

test("a build with no map pack at all: every drawn region lacks one (an error when required, a notice when optional)", () => {
  const dist = fakeDist({ packs: {} });
  try {
    assert.equal(run(dist).code, 1);
    const loose = run(dist, { maps: "optional" });
    assert.equal(loose.code, 0);
    assert.match(loose.text, /notice: .*ms-coast/);
    assert.match(loose.text, /notice: .*la-nola/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a pack of another region does not stand in for a region's own", () => {
  const dist = fakeDist({ packs: { "coast-a": PACKS["coast-a"], "coast-b": { region: "ms-coast", body: "coast b" } } });
  try {
    const r = run(dist);
    assert.equal(r.code, 1);
    assert.match(r.text, /error: .*la-nola/);
    assert.doesNotMatch(r.text, /error: .*ms-coast/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a dist with no build.json fails", () => {
  const dist = mkdtempSync(join(tmpdir(), "mambo-preflight-"));
  try {
    const r = run(dist);
    assert.equal(r.code, 1);
    assert.match(r.text, /build\.json/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("parseArgs: --commit is needed, --dist defaults to dist, --maps to required", () => {
  assert.deepEqual(parseArgs(["--commit", SHA]), { commit: SHA, dist: "dist", maps: "required" });
  assert.deepEqual(parseArgs(["--commit", SHA, "--dist", "out", "--maps", "optional"]), { commit: SHA, dist: "out", maps: "optional" });
  assert.throws(() => parseArgs([]), /--commit/);
  assert.throws(() => parseArgs(["--commit", ""]), /--commit/);
  assert.throws(() => parseArgs(["--commit", SHA, "--maps", "maybe"]), /--maps/);
});

test("only drawn regions need a map: a manifest band with no drawn route is skipped", () => {
  const dist = fakeDist({ packs: { "coast-a": PACKS["coast-a"] } });
  try {
    const r = run(dist, { drawn: ["ms-coast"] });
    assert.equal(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /la-nola/);
    assert.equal(run(dist, { drawn: ["ms-coast", "la-nola"] }).code, 1);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a needs row naming a map pack the build does not list does not count as that region's map", () => {
  const dist = fakeDist({ packs: { "coast-a": PACKS["coast-a"] } });
  try {
    const file = join(dist, "build.json");
    const build = JSON.parse(readFileSync(file, "utf8"));
    build.needs["la-nola"] = ["map:nola-ghost", "mapcode"];
    writeFileSync(file, JSON.stringify(build));
    const r = run(dist);
    assert.equal(r.code, 1);
    assert.match(r.text, /error: .*la-nola/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
