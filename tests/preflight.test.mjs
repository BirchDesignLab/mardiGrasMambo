import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

function fakeDist({ build = {}, maps = { "ms-coast": "coast", "la-nola": "nola" } } = {}) {
  const dist = mkdtempSync(join(tmpdir(), "mambo-preflight-"));
  writeFileSync(join(dist, "build.json"), JSON.stringify({ version: "abc", commit: SHA, dirty: false, flags: { "preview-note": false }, ...build }));
  mkdirSync(join(dist, "map"));
  for (const [id, body] of Object.entries(maps)) writeFileSync(join(dist, "map", `region-${id}.pmtiles`), body);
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

test("a missing region map fails with --maps required and is a notice with --maps optional", () => {
  const dist = fakeDist({ maps: { "ms-coast": "coast" } });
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

test("a map in dist whose hash differs from the manifest fails in both modes", () => {
  const dist = fakeDist({ maps: { "ms-coast": "other", "la-nola": "nola" } });
  try {
    for (const maps of ["required", "optional"]) {
      const r = run(dist, { maps });
      assert.equal(r.code, 1);
      assert.match(r.text, /ms-coast/);
    }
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
  const dist = fakeDist({ maps: { "ms-coast": "coast" } });
  try {
    const r = run(dist, { drawn: ["ms-coast"] });
    assert.equal(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /la-nola/);
    assert.equal(run(dist, { drawn: ["ms-coast", "la-nola"] }).code, 1);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
