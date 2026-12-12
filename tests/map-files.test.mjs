import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run, series } from "./fixtures/build.mjs";
import { BASE, bandFileName, checkManifest, downloadPlan, drawnRegions, manifestItems, mapPlan, npmUrl, platformKey, releaseUrl, sha256, sri, toolItem, toolPath } from "../lib/map-files.mjs";
import { GLYPH_RANGES, MAP_LIBS, vendorCopies } from "../lib/map-vendor.mjs";
import { routesOffMap } from "../lib/map-coverage.mjs";
import { fetchMap } from "../scripts/fetch-map.mjs";
import { parseBuilds, releaseMaps } from "../scripts/maps/release-maps.mjs";

const B = (s) => Buffer.from(s);

function manifest() {
  return {
    release: "maps-2026-12-10",
    base: BASE,
    bands: { "ms-coast": { file: "region-ms-coast-z15.pmtiles", bytes: 4, sha256: sha256(B("band")), protomapsBuild: "20261210", boxes: [[-89, 30, -88, 31]] } },
    glyphs: { "noto-sans-regular-0-255.pbf": { bytes: 5, sha256: sha256(B("glyph")) } },
    npm: { pmtiles: { version: "4.5.0", integrity: sri(B("tgz")) } },
  };
}

// ---- lib/map-files.mjs

test("sha256 and sri give the standard digests", () => {
  assert.equal(sha256(B("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(sri(B("abc")), "sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==");
});

test("checkManifest accepts a well formed manifest and returns it", () => {
  const m = manifest();
  assert.equal(checkManifest(m), m);
  assert.equal(BASE, "https://github.com/BirchDesignLab/mardiGrasMambo/releases/download/");
});

test("checkManifest refuses each malformed field", () => {
  const cases = [
    [(m) => { m.base = "https://example.org/"; }, /base/],
    [(m) => { m.release = ""; }, /release/],
    [(m) => { m.bands["ms-coast"].sha256 = "abc"; }, /sha256/],
    [(m) => { m.bands["ms-coast"].sha256 = "A".repeat(64); }, /sha256/],
    [(m) => { m.bands["ms-coast"].bytes = 0; }, /bytes/],
    [(m) => { m.bands["ms-coast"].protomapsBuild = "2026-12-10"; }, /protomapsBuild/],
    [(m) => { m.bands["ms-coast"].boxes = []; }, /boxes/],
    [(m) => { m.bands["ms-coast"].boxes = [[-88, 30, -89, 31]]; }, /boxes/],
    [(m) => { m.bands["ms-coast"].boxes = [[-89, 30, -88]]; }, /boxes/],
    [(m) => { m.bands["ms-coast"].file = "band/region.pmtiles"; }, /\.file: a flat file name/],
    [(m) => { m.glyphs["noto-sans-regular-0-255.pbf"].sha256 = "0"; }, /sha256/],
    [(m) => { m.glyphs["region-ms-coast-z15.pmtiles"] = { bytes: 1, sha256: "0".repeat(64) }; }, /unique/],
    [(m) => { m.npm.pmtiles.integrity = "sha256-abc"; }, /integrity/],
    [(m) => { m.npm.pmtiles.version = "latest"; }, /version/],
    [(m) => { m.npm["@scope/x"] = { version: "1.0.0", integrity: sri(B("x")) }; }, /npm/],
    [(m) => { delete m.glyphs; }, /glyphs/],
    [(m) => { m.extra = 1; }, /extra/],
  ];
  for (const [mutate, message] of cases) {
    const m = manifest();
    mutate(m);
    assert.throws(() => checkManifest(m), message, String(mutate));
  }
});

test("releaseUrl and npmUrl", () => {
  assert.equal(releaseUrl(manifest(), "region-ms-coast-z15.pmtiles"), `${BASE}maps-2026-12-10/region-ms-coast-z15.pmtiles`);
  assert.equal(npmUrl("maplibre-gl", "6.19.0"), "https://registry.npmjs.org/maplibre-gl/-/maplibre-gl-6.19.0.tgz");
  assert.throws(() => npmUrl("@protomaps/basemaps", "5.7.2"), /unscoped/);
});

test("manifestItems names where each file goes and how it is checked", () => {
  const items = manifestItems(manifest());
  assert.deepEqual(items.map((i) => [i.kind, i.path, i.algo]), [
    ["band", "band/region-ms-coast-z15.pmtiles", "sha256"],
    ["glyph", "fonts/noto-sans-regular-0-255.pbf", "sha256"],
    ["npm", "npm/pmtiles-4.5.0.tgz", "sri"],
  ]);
  assert.equal(items[2].url, "https://registry.npmjs.org/pmtiles/-/pmtiles-4.5.0.tgz");
  assert.equal(items[2].unpackTo, "npm/pmtiles-4.5.0");
});

test("downloadPlan lists only what is missing or wrong", () => {
  const m = manifest();
  const all = { "band/region-ms-coast-z15.pmtiles": sha256(B("band")), "fonts/noto-sans-regular-0-255.pbf": sha256(B("glyph")), "npm/pmtiles-4.5.0.tgz": sri(B("tgz")) };
  assert.deepEqual(downloadPlan(m, all), []);
  const plan = downloadPlan(m, { ...all, "band/region-ms-coast-z15.pmtiles": sha256(B("old")), "npm/pmtiles-4.5.0.tgz": undefined });
  assert.deepEqual(plan.map((i) => [i.path, i.present]), [["band/region-ms-coast-z15.pmtiles", true], ["npm/pmtiles-4.5.0.tgz", false]]);
});

test("drawnRegions keeps the regions with a traced route, in region order", () => {
  const route = (group) => ({ status: "text", group, note: "" });
  const data = { regions: { a: {}, b: {}, c: {} }, events: [
    series({ id: "x", region: "c", route: route("g1") }), series({ id: "y", region: "a", route: route("g2") }),
    series({ id: "z", region: "b", route: route("none") }), series({ id: "w", region: "b" }),
  ] };
  assert.deepEqual(drawnRegions(data, ["g1", "g2"]), ["a", "c"]);
  // A season's own route counts too.
  data.events[2] = series({ id: "z", region: "b", route: route("none"), seasons: { 2027: { runs: [run()], route: route("g1") } } });
  assert.deepEqual(drawnRegions(data, ["g1", "g2"]), ["a", "b", "c"]);
  // So does a season with no runs yet that carries its own route.
  data.events[2] = series({ id: "z", region: "b", route: route("none"), seasons: { 2027: { runs: [], route: route("g1") } } });
  assert.deepEqual(drawnRegions(data, ["g1", "g2"]), ["a", "b", "c"]);
});

// ---- the build's map choice (scripts/build-site.mjs)

test("mapPlan uses a map file whose hash matches, with the manifest's boxes", () => {
  const p = mapPlan({ manifest: manifest(), drawn: ["ms-coast"], present: { "ms-coast": sha256(B("band")) } });
  assert.deepEqual(p.use, ["ms-coast"]);
  assert.deepEqual(p.boxes, { "ms-coast": [[-89, 30, -88, 31]] });
  assert.deepEqual(p.errors, []);
});

test("mapPlan stops on a map file whose hash differs from the manifest", () => {
  const p = mapPlan({ manifest: manifest(), drawn: ["ms-coast"], present: { "ms-coast": sha256(B("recut")) } });
  assert.deepEqual(p.use, []);
  assert.equal(p.errors.length, 1);
  assert.match(p.errors[0], /ms-coast/);
  assert.match(p.errors[0], /cut again or fetch: node scripts\/fetch-map\.mjs/);
});

test("mapPlan stops on a map file for a region not in the manifest", () => {
  const p = mapPlan({ manifest: manifest(), drawn: ["ms-coast", "la-nola"], present: { "ms-coast": sha256(B("band")), "la-nola": sha256(B("x")) } });
  assert.deepEqual(p.use, ["ms-coast"]);
  assert.equal(p.errors.length, 1);
  assert.match(p.errors[0], /la-nola/);
  assert.match(p.errors[0], /add it: node scripts\/maps\/release-maps\.mjs/);
});

test("mapPlan without the map source uses none and keeps the manifest boxes for the route check", () => {
  const p = mapPlan({ manifest: manifest(), drawn: ["ms-coast", "la-nola"], present: {} });
  assert.deepEqual(p.use, []);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.boxes, { "ms-coast": [[-89, 30, -88, 31]] });
  assert.ok(!("notices" in p));
});

test("the route-on-map check runs from the manifest boxes with no map file on the machine", () => {
  const p = mapPlan({ manifest: manifest(), drawn: ["ms-coast"], present: {} });
  const far = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[-87.5, 30.5], [-87.4, 30.5]] } };
  const off = routesOffMap({ routeFeatures: { g: far }, regionOfGroup: { g: "ms-coast" }, bandsByRegion: p.boxes });
  assert.deepEqual(off.map((o) => [o.group, o.outside]), [["g", 81]]);
});

test("bandFileName: the manifest's name, else the cut's default", () => {
  assert.equal(bandFileName(manifest(), "ms-coast"), "region-ms-coast-z15.pmtiles");
  assert.equal(bandFileName(manifest(), "la-nola"), "region-la-nola-z15.pmtiles");
});

// ---- lib/map-vendor.mjs

test("MAP_LIBS pins the two libraries", () => {
  assert.deepEqual(MAP_LIBS, { "maplibre-gl": "6.19.0", pmtiles: "4.5.0" });
  assert.deepEqual(GLYPH_RANGES, ["0-255", "256-511", "8192-8447"]);
});

test("vendorCopies gives the pairs build-map-assets copied by hand", () => {
  const c = join("x", "cache");
  const ml = join(c, "npm", "maplibre-gl-6.19.0", "package");
  const v = join(c, "vendor");
  assert.deepEqual(vendorCopies(c), [
    [join(ml, "dist", "maplibre-gl.mjs"), join(v, "maplibre", "maplibre-gl.mjs")],
    [join(ml, "dist", "maplibre-gl-worker.mjs"), join(v, "maplibre", "maplibre-gl-worker.mjs")],
    [join(ml, "dist", "maplibre-gl.css"), join(v, "maplibre", "maplibre-gl.css")],
    [join(ml, "LICENSE.txt"), join(v, "maplibre", "LICENSE.txt")],
    [join(c, "npm", "pmtiles-4.5.0", "package", "dist", "esm", "index.js"), join(v, "pmtiles", "pmtiles.mjs")],
    [join(c, "fonts", "noto-sans-regular-0-255.pbf"), join(v, "fonts", "noto", "0-255.pbf")],
    [join(c, "fonts", "noto-sans-regular-256-511.pbf"), join(v, "fonts", "noto", "256-511.pbf")],
    [join(c, "fonts", "noto-sans-regular-8192-8447.pbf"), join(v, "fonts", "noto", "8192-8447.pbf")],
  ]);
});

// ---- scripts/fetch-map.mjs

// A manifest whose npm entries are the two real library names, so vendorCopies applies.
function fullManifest() {
  const glyphs = Object.fromEntries(GLYPH_RANGES.map((r) => [`noto-sans-regular-${r}.pbf`, { bytes: 1, sha256: sha256(B(`glyph ${r}`)) }]));
  return {
    release: "maps-2026-12-10",
    base: BASE,
    bands: { "ms-coast": { file: "region-ms-coast-z15.pmtiles", bytes: 4, sha256: sha256(B("band")), protomapsBuild: "20261210", boxes: [[-89, 30, -88, 31]] } },
    glyphs,
    npm: { "maplibre-gl": { version: "6.19.0", integrity: sri(B("tgz maplibre-gl")) }, pmtiles: { version: "4.5.0", integrity: sri(B("tgz pmtiles")) } },
  };
}

function responses(m) {
  const map = new Map();
  map.set(releaseUrl(m, "region-ms-coast-z15.pmtiles"), B("band"));
  for (const r of GLYPH_RANGES) map.set(releaseUrl(m, `noto-sans-regular-${r}.pbf`), B(`glyph ${r}`));
  map.set(npmUrl("maplibre-gl", "6.19.0"), B("tgz maplibre-gl"));
  map.set(npmUrl("pmtiles", "4.5.0"), B("tgz pmtiles"));
  return map;
}

function fakeFetch(map, calls = []) {
  return async (url) => {
    calls.push(url);
    const body = map.get(url);
    if (body === undefined) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
}

// Writes what each real tarball holds that vendorCopies reads.
const PACKAGE_FILES = {
  "maplibre-gl": ["dist/maplibre-gl.mjs", "dist/maplibre-gl-worker.mjs", "dist/maplibre-gl.css", "LICENSE.txt"],
  pmtiles: ["dist/esm/index.js"],
};
function fakeUnpack(calls = []) {
  return async (file, dir) => {
    calls.push([file, dir]);
    const name = Object.keys(PACKAGE_FILES).find((n) => file.endsWith(`${n}-${MAP_LIBS[n]}.tgz`));
    for (const f of PACKAGE_FILES[name]) {
      const p = join(dir, "package", f);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, `${name} ${f}`);
    }
  };
}

const NOW = () => new Date(2026, 11, 10, 15, 30, 5);
const listDir = (d) => (existsSync(d) ? readdirSync(d) : []);
const tempCache = () => mkdtempSync(join(tmpdir(), "mambo-fetch-"));
const quiet = () => {
  const lines = [];
  return { lines, log: (s) => lines.push(s) };
};

test("fetchMap fetches, checks, unpacks and writes vendor/ into an empty cache", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    const out = quiet();
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: out.log });
    assert.equal(code, 0, out.lines.join("\n"));
    assert.equal(readFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles"), "utf8"), "band");
    assert.equal(readFileSync(join(cache, "fonts", "noto-sans-regular-256-511.pbf"), "utf8"), "glyph 256-511");
    assert.equal(readFileSync(join(cache, "npm", "pmtiles-4.5.0.tgz"), "utf8"), "tgz pmtiles");
    assert.equal(readFileSync(join(cache, "vendor", "pmtiles", "pmtiles.mjs"), "utf8"), "pmtiles dist/esm/index.js");
    assert.equal(readFileSync(join(cache, "vendor", "maplibre", "LICENSE.txt"), "utf8"), "maplibre-gl LICENSE.txt");
    assert.equal(readFileSync(join(cache, "vendor", "fonts", "noto", "8192-8447.pbf"), "utf8"), "glyph 8192-8447");
    assert.deepEqual(readdirSync(join(cache, "band")), ["region-ms-coast-z15.pmtiles"]);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("fetchMap skips what is already present with the right hash", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: () => {} });
    const calls = [];
    const unpacks = [];
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m), calls), unpack: fakeUnpack(unpacks), now: NOW, log: () => {} });
    assert.equal(code, 0);
    assert.deepEqual(calls, []);
    // Only the verification copies are unpacked, beside the real folders, never into them.
    assert.deepEqual(unpacks.map(([, dir]) => dir.endsWith(".verify")), [true, true]);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

const MAPLIBRE_MJS = (cache) => join(cache, "npm", "maplibre-gl-6.19.0", "package", "dist", "maplibre-gl.mjs");

test("a cached tarball with an altered unpacked file is repaired from the tarball, and logged", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: () => {} });
    writeFileSync(MAPLIBRE_MJS(cache), "tampered");
    const out = quiet();
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: out.log });
    assert.equal(code, 0, out.lines.join("\n"));
    assert.equal(readFileSync(MAPLIBRE_MJS(cache), "utf8"), "maplibre-gl dist/maplibre-gl.mjs");
    assert.equal(readFileSync(join(cache, "vendor", "maplibre", "maplibre-gl.mjs"), "utf8"), "maplibre-gl dist/maplibre-gl.mjs");
    assert.match(out.lines.join("\n"), /replaced .*maplibre-gl\.mjs.*differs from the tarball/);
    assert.deepEqual(listDir(join(cache, "npm")).sort(), ["maplibre-gl-6.19.0", "maplibre-gl-6.19.0.tgz", "pmtiles-4.5.0", "pmtiles-4.5.0.tgz"]);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("a cached tarball with intact unpacked files replaces nothing", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: () => {} });
    const out = quiet();
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: out.log });
    assert.equal(code, 0);
    assert.doesNotMatch(out.lines.join("\n"), /replaced/);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("a cached tarball that lacks a needed file fails the run instead of trusting the unpacked copy", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: () => {} });
    writeFileSync(MAPLIBRE_MJS(cache), "planted");
    rmSync(join(cache, "vendor"), { recursive: true, force: true });
    const omitting = async (file, dir) => {
      await fakeUnpack()(file, dir);
      rmSync(join(dir, "package", "dist", "maplibre-gl.mjs"), { force: true });
    };
    const out = quiet();
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: omitting, now: NOW, log: out.log });
    assert.equal(code, 1, out.lines.join("\n"));
    assert.match(out.lines.join("\n"), /maplibre-gl\.mjs.*(absent from|not in) the tarball/);
    assert.equal(existsSync(join(cache, "vendor", "maplibre", "maplibre-gl.mjs")), false);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("a cached tarball with a missing unpacked file is unpacked as before", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: () => {} });
    rmSync(MAPLIBRE_MJS(cache));
    const unpacks = [];
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(unpacks), now: NOW, log: () => {} });
    assert.equal(code, 0);
    assert.equal(readFileSync(MAPLIBRE_MJS(cache), "utf8"), "maplibre-gl dist/maplibre-gl.mjs");
    assert.ok(unpacks.some(([, dir]) => dir.endsWith("maplibre-gl-6.19.0")));
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("fetchMap refuses an npm tarball whose integrity does not match, even with --optional, and leaves none in place", async () => {
  for (const optional of [false, true]) {
    const cache = tempCache();
    try {
      const m = fullManifest();
      const r = responses(m);
      r.set(npmUrl("pmtiles", "4.5.0"), B("tampered tarball"));
      const out = quiet();
      const code = await fetchMap({ manifest: m, cache, optional, fetch: fakeFetch(r), unpack: fakeUnpack(), now: NOW, log: out.log });
      assert.equal(code, 1);
      assert.match(out.lines.join("\n"), /pmtiles-4\.5\.0\.tgz.*sha512.*does not match/);
      assert.equal(existsSync(join(cache, "npm", "pmtiles-4.5.0.tgz")), false);
      assert.equal(existsSync(join(cache, "npm", "pmtiles-4.5.0.tgz.download")), false);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  }
});

test("fetchMap fails on a download whose hash is wrong, even with --optional, and writes nothing for it", async () => {
  for (const optional of [false, true]) {
    const cache = tempCache();
    try {
      const m = fullManifest();
      const r = responses(m);
      r.set(releaseUrl(m, "region-ms-coast-z15.pmtiles"), B("tampered"));
      const out = quiet();
      const code = await fetchMap({ manifest: m, cache, optional, fetch: fakeFetch(r), unpack: fakeUnpack(), now: NOW, log: out.log });
      assert.equal(code, 1);
      assert.match(out.lines.join("\n"), /region-ms-coast-z15\.pmtiles.*does not match/);
      assert.deepEqual(listDir(join(cache, "band")), []);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  }
});

test("a failed download is an error, and with --optional a notice and exit 0", async () => {
  for (const [optional, want] of [[false, 1], [true, 0]]) {
    const cache = tempCache();
    try {
      const m = fullManifest();
      const r = responses(m);
      r.delete(releaseUrl(m, "region-ms-coast-z15.pmtiles"));
      for (const g of GLYPH_RANGES) r.delete(releaseUrl(m, `noto-sans-regular-${g}.pbf`));
      const out = quiet();
      const code = await fetchMap({ manifest: m, cache, optional, fetch: fakeFetch(r), unpack: fakeUnpack(), now: NOW, log: out.log });
      assert.equal(code, want);
      const text = out.lines.join("\n");
      assert.match(text, optional ? /notice: band\/region-ms-coast-z15\.pmtiles.*404/ : /error: band\/region-ms-coast-z15\.pmtiles.*404/);
      // The npm half still lands; the glyphs it could not fetch are not written to vendor/.
      assert.equal(readFileSync(join(cache, "vendor", "maplibre", "maplibre-gl.mjs"), "utf8"), "maplibre-gl dist/maplibre-gl.mjs");
      assert.equal(existsSync(join(cache, "vendor", "fonts")), false);
      assert.equal(existsSync(join(cache, "band", "region-ms-coast-z15.pmtiles")), false);
      assert.deepEqual(listDir(join(cache, "band")), []);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  }
});

test("a local file with a different hash is moved aside, never deleted, before the download takes its place", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    mkdirSync(join(cache, "band"), { recursive: true });
    writeFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles"), "fresh recut");
    const out = quiet();
    const code = await fetchMap({ manifest: m, cache, fetch: fakeFetch(responses(m)), unpack: fakeUnpack(), now: NOW, log: out.log });
    assert.equal(code, 0);
    assert.equal(readFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles"), "utf8"), "band");
    assert.equal(readFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles.replaced-20261210-153005"), "utf8"), "fresh recut");
    assert.match(out.lines.join("\n"), /moved .*region-ms-coast-z15\.pmtiles aside to region-ms-coast-z15\.pmtiles\.replaced-20261210-153005/);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("a failed download leaves a local file with a different hash where it was", async () => {
  const cache = tempCache();
  try {
    const m = fullManifest();
    const r = responses(m);
    r.delete(releaseUrl(m, "region-ms-coast-z15.pmtiles"));
    mkdirSync(join(cache, "band"), { recursive: true });
    writeFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles"), "fresh recut");
    const code = await fetchMap({ manifest: m, cache, optional: true, fetch: fakeFetch(r), unpack: fakeUnpack(), now: NOW, log: () => {} });
    assert.equal(code, 0);
    assert.deepEqual(readdirSync(join(cache, "band")), ["region-ms-coast-z15.pmtiles"]);
    assert.equal(readFileSync(join(cache, "band", "region-ms-coast-z15.pmtiles"), "utf8"), "fresh recut");
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

// ---- scripts/maps/release-maps.mjs

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];

function releaseRoot() {
  const root = mkdtempSync(join(tmpdir(), "mambo-release-"));
  const band = join(root, ".cache", "map", "band");
  const fonts = join(root, ".cache", "map", "fonts");
  mkdirSync(band, { recursive: true });
  mkdirSync(fonts, { recursive: true });
  writeFileSync(join(band, "region-ms-coast-z15.pmtiles"), "coast tiles");
  writeFileSync(join(band, "region-ms-coast.geojson"), JSON.stringify({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[ring([-88.1234567, 30.1234561, -88.0000001, 30.9999999])]] } }));
  for (const r of GLYPH_RANGES) writeFileSync(join(fonts, `noto-sans-regular-${r}.pbf`), `glyph ${r}`);
  return root;
}

const registry = (calls = []) => async (url) => {
  calls.push(url);
  const name = Object.keys(MAP_LIBS).find((n) => url === `https://registry.npmjs.org/${n}/${MAP_LIBS[n]}`);
  if (!name) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ name, version: MAP_LIBS[name], dist: { integrity: sri(B(`tgz ${name}`)) } }) };
};

test("parseBuilds reads region=build pairs", () => {
  assert.deepEqual(parseBuilds("ms-coast=20261210,la-nola=20261208"), { "ms-coast": "20261210", "la-nola": "20261208" });
  assert.throws(() => parseBuilds("ms-coast"), /--build/);
  assert.throws(() => parseBuilds("ms-coast=2026"), /--build/);
});

test("releaseMaps writes the manifest and the notes, and only prints the upload", async () => {
  const root = releaseRoot();
  try {
    const spawned = [];
    const out = quiet();
    const r = await releaseMaps({ root, regions: ["ms-coast"], tag: "maps-2026-12-10", builds: { "ms-coast": "20261210" }, upload: false, fetch: registry(), spawn: (...a) => { spawned.push(a); return { status: 0 }; }, now: NOW, log: out.log });
    const m = JSON.parse(readFileSync(join(root, "data", "map-files.json"), "utf8"));
    assert.equal(checkManifest(m), m);
    assert.deepEqual(m.bands["ms-coast"], { file: "region-ms-coast-z15.pmtiles", bytes: 11, sha256: sha256(B("coast tiles")), protomapsBuild: "20261210", boxes: [[-88.123457, 30.123456, -88, 31]] });
    assert.deepEqual(Object.keys(m.glyphs), GLYPH_RANGES.map((g) => `noto-sans-regular-${g}.pbf`));
    assert.equal(m.npm["maplibre-gl"].integrity, sri(B("tgz maplibre-gl")));
    assert.equal(m.npm.pmtiles.version, "4.5.0");
    assert.equal(m.release, "maps-2026-12-10");
    // Boxes stay on one line each.
    assert.match(readFileSync(join(root, "data", "map-files.json"), "utf8"), /"boxes": \[\[-88\.123457, 30\.123456, -88, 31\]\]/);
    const notes = readFileSync(join(root, ".cache", "map", "release-notes.md"), "utf8");
    assert.match(notes, /Map data \(c\) OpenStreetMap contributors, Open Database License, through the Protomaps basemap build 20261210\. Glyphs: Noto Sans, SIL Open Font License 1\.1\./);
    assert.match(notes, new RegExp(`region-ms-coast-z15\\.pmtiles: 11 bytes, SHA-256 ${sha256(B("coast tiles"))}`));
    assert.match(notes, /noto-sans-regular-8192-8447\.pbf: 15 bytes, SHA-256 [0-9a-f]{64}/);
    assert.deepEqual(spawned, []);
    assert.deepEqual(r.command, ["gh", "release", "create", "maps-2026-12-10", ".cache/map/band/region-ms-coast-z15.pmtiles",
      ...GLYPH_RANGES.map((g) => `.cache/map/fonts/noto-sans-regular-${g}.pbf`), "--title", "Map files 2026-12-10", "--notes-file", ".cache/map/release-notes.md"]);
    assert.ok(out.lines.some((l) => l.includes("gh release create maps-2026-12-10 .cache/map/band/region-ms-coast-z15.pmtiles")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("releaseMaps with --upload runs gh release create, and fails when gh does", async () => {
  const root = releaseRoot();
  try {
    const spawned = [];
    const args = { root, regions: ["ms-coast"], tag: "maps-2026-12-10", builds: { "ms-coast": "20261210" }, upload: true, fetch: registry(), now: NOW, log: () => {} };
    await releaseMaps({ ...args, spawn: (cmd, a, o) => { spawned.push([cmd, a, o.cwd]); return { status: 0 }; } });
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0][0], "gh");
    assert.deepEqual(spawned[0][1].slice(0, 3), ["release", "create", "maps-2026-12-10"]);
    assert.equal(spawned[0][2], root);
    await assert.rejects(releaseMaps({ ...args, spawn: () => ({ status: 1 }) }), /gh release create/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("releaseMaps refuses a region without a protomaps build, or without its band file", async () => {
  const root = releaseRoot();
  try {
    const args = { root, tag: "maps-2026-12-10", upload: false, fetch: registry(), spawn: () => ({ status: 0 }), now: NOW, log: () => {} };
    await assert.rejects(releaseMaps({ ...args, regions: ["ms-coast"], builds: {} }), /--build ms-coast=/);
    await assert.rejects(releaseMaps({ ...args, regions: ["ms-coast", "la-nola"], builds: { "ms-coast": "20261210", "la-nola": "20261208" } }), /region-la-nola-z15\.pmtiles/);
    assert.equal(existsSync(join(root, "data", "map-files.json")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("releaseMaps defaults the tag to today's date", async () => {
  const root = releaseRoot();
  try {
    const r = await releaseMaps({ root, regions: ["ms-coast"], builds: { "ms-coast": "20261210" }, upload: false, fetch: registry(), spawn: () => ({ status: 0 }), now: NOW, log: () => {} });
    assert.equal(r.manifest.release, "maps-2026-12-10");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// CI saves the map cache only when every file is in place, so a partial cache (release not yet
// published, or a failed download) is never kept under the manifest's key.
test("fetchMap reports complete=true only when every map file is in place", async () => {
  for (const [drop, want] of [[false, "true"], [true, "false"]]) {
    const cache = tempCache();
    try {
      const m = fullManifest();
      const r = responses(m);
      if (drop) r.delete(releaseUrl(m, "region-ms-coast-z15.pmtiles"));
      const outputs = [];
      const code = await fetchMap({ manifest: m, cache, optional: true, fetch: fakeFetch(r), unpack: fakeUnpack(), now: NOW, log: () => {}, output: (k, v) => outputs.push([k, v]) });
      assert.equal(code, 0);
      assert.deepEqual(outputs, [["complete", want]]);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  }
});

// ---- the cutting tool (go-pmtiles), fetched like a map file

const TOOL_URL = "https://github.com/protomaps/go-pmtiles/releases/download/v1.31.2/";
const LINUX_URL = `${TOOL_URL}go-pmtiles_1.31.2_Linux_x86_64.tar.gz`;
function withTool(m = fullManifest()) {
  return {
    ...m,
    tool: {
      name: "go-pmtiles",
      version: "1.31.2",
      assets: {
        "linux-x86_64": { url: LINUX_URL, bytes: 10, sha256: sha256(B("linux tool")), binary: "pmtiles" },
        "windows-x86_64": { url: `${TOOL_URL}go-pmtiles_1.31.2_Windows_x86_64.zip`, bytes: 8, sha256: sha256(B("win tool")), binary: "pmtiles.exe" },
      },
    },
  };
}

test("checkManifest accepts a tool entry and refuses each malformed field of it", () => {
  const m = withTool();
  assert.equal(checkManifest(m), m);
  const cases = [
    [(t) => { t.name = "other"; }, /tool\.name/],
    [(t) => { t.version = "1.31"; }, /tool\.version/],
    [(t) => { t.assets = {}; }, /tool\.assets/],
    [(t) => { t.assets["linux-x86_64"].url = "https://example.org/pmtiles.tar.gz"; }, /url/],
    [(t) => { t.assets["linux-x86_64"].url = `${TOOL_URL.replace("v1.31.2", "v1.30.0")}go-pmtiles_1.30.0_Linux_x86_64.tar.gz`; }, /url/],
    [(t) => { t.assets["linux-x86_64"].url = `${TOOL_URL}notes.txt`; }, /url/],
    [(t) => { t.assets["linux-x86_64"].sha256 = "abc"; }, /sha256/],
    [(t) => { t.assets["linux-x86_64"].bytes = 0; }, /bytes/],
    [(t) => { t.assets["linux-x86_64"].binary = "bin/pmtiles"; }, /binary/],
    [(t) => { t.assets["plan9-x86_64"] = t.assets["linux-x86_64"]; }, /platform/],
  ];
  for (const [change, message] of cases) {
    const bad = withTool();
    change(bad.tool);
    assert.throws(() => checkManifest(bad), message);
  }
  assert.throws(() => checkManifest({ ...withTool(), tool: 5 }), /tool/);
});

test("toolItem names the archive for the platform, its hash and the binary it holds", () => {
  const m = withTool();
  assert.deepEqual(toolItem(m, "windows-x86_64"), { kind: "tool", path: "tool/pmtiles.zip", url: `${TOOL_URL}go-pmtiles_1.31.2_Windows_x86_64.zip`, algo: "sha256", want: sha256(B("win tool")), unpackTo: "tool", binary: "pmtiles.exe" });
  assert.equal(toolItem(m, "linux-x86_64").path, "tool/pmtiles.tar.gz");
  assert.equal(toolItem(m, "darwin-arm64"), null);
  assert.equal(toolItem(fullManifest(), "linux-x86_64"), null);
});

test("manifestItems adds the tool only when a platform is asked for", () => {
  const m = withTool();
  assert.ok(!manifestItems(m).some((i) => i.kind === "tool"));
  assert.equal(manifestItems(m, { platform: "linux-x86_64" }).filter((i) => i.kind === "tool").length, 1);
  assert.ok(!manifestItems(m, { platform: "darwin-arm64" }).some((i) => i.kind === "tool"));
  assert.ok(downloadPlan(m, {}, { platform: "linux-x86_64" }).some((i) => i.kind === "tool"));
  assert.ok(!downloadPlan(m, { "tool/pmtiles.tar.gz": sha256(B("linux tool")) }, { platform: "linux-x86_64" }).some((i) => i.kind === "tool"));
});

test("platformKey and toolPath: the binary sits at <cache>/tool/pmtiles, with .exe on Windows", () => {
  assert.equal(platformKey({ platform: "win32", arch: "x64" }), "windows-x86_64");
  assert.equal(platformKey({ platform: "linux", arch: "x64" }), "linux-x86_64");
  assert.equal(platformKey({ platform: "darwin", arch: "arm64" }), "darwin-arm64");
  assert.equal(toolPath(join("c", "map"), "windows-x86_64"), join("c", "map", "tool", "pmtiles.exe"));
  assert.equal(toolPath(join("c", "map"), "linux-x86_64"), join("c", "map", "tool", "pmtiles"));
});

test("the committed manifest pins go-pmtiles 1.31.2 for Linux and Windows by hash", () => {
  const m = checkManifest(JSON.parse(readFileSync(new URL("../data/map-files.json", import.meta.url), "utf8")));
  assert.equal(m.tool.version, "1.31.2");
  assert.equal(m.tool.assets["linux-x86_64"].sha256, "3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f");
  assert.equal(m.tool.assets["windows-x86_64"].sha256, "a658baa4d7e55020aef6ca17bd9ff9faa1582671266b36f58c52db0ac8e785a1");
});

// Unpacks the libraries as fakeUnpack does, and the tool archive to the binary it holds.
const toolUnpack = (calls = [], binary = "pmtiles") => async (file, dir) => {
  calls.push(file);
  if (!/[\\/]tool[\\/]pmtiles\.(tar\.gz|zip)$/.test(file)) return fakeUnpack()(file, dir);
  mkdirSync(dir, { recursive: true });
  if (binary) writeFileSync(join(dir, binary), "binary");
};
const toolResponses = (m) => responses(m).set(LINUX_URL, B("linux tool"));
const toolArgs = (m, cache, over = {}) => ({ manifest: m, cache, platform: "linux-x86_64", fetch: fakeFetch(toolResponses(m)), unpack: toolUnpack(), now: NOW, log: () => {}, ...over });

test("fetchMap fetches the tool for the platform, checks it, unpacks it to <cache>/tool/", async () => {
  const cache = tempCache();
  try {
    const m = withTool();
    const calls = [];
    const unpacks = [];
    assert.equal(await fetchMap(toolArgs(m, cache, { fetch: fakeFetch(toolResponses(m), calls), unpack: toolUnpack(unpacks) })), 0);
    assert.ok(calls.includes(LINUX_URL));
    assert.ok(!calls.some((u) => u.includes("Windows")), "only this platform's archive");
    assert.equal(readFileSync(join(cache, "tool", "pmtiles.tar.gz"), "utf8"), "linux tool");
    assert.equal(readFileSync(join(cache, "tool", "pmtiles"), "utf8"), "binary");
    assert.ok(unpacks.includes(join(cache, "tool", "pmtiles.tar.gz")));
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("fetchMap keeps a tool archive with the right hash and its binary, and unpacks again only when the binary is gone", async () => {
  const cache = tempCache();
  try {
    const m = withTool();
    await fetchMap(toolArgs(m, cache));
    const calls = [];
    const unpacks = [];
    const again = () => fetchMap(toolArgs(m, cache, { fetch: fakeFetch(toolResponses(m), calls), unpack: toolUnpack(unpacks) }));
    assert.equal(await again(), 0);
    assert.deepEqual(calls, []);
    assert.equal(readFileSync(join(cache, "tool", "pmtiles"), "utf8"), "binary");
    // A binary that differs from the archive's copy is replaced: the build runs it.
    writeFileSync(join(cache, "tool", "pmtiles"), "swapped");
    assert.equal(await again(), 0);
    assert.deepEqual(calls, []);
    assert.equal(readFileSync(join(cache, "tool", "pmtiles"), "utf8"), "binary");
    rmSync(join(cache, "tool", "pmtiles"));
    assert.equal(await again(), 0);
    assert.deepEqual(calls, [], "the archive is still good, so nothing is downloaded");
    assert.ok(unpacks.some((f) => f.endsWith("pmtiles.tar.gz")));
    assert.ok(existsSync(join(cache, "tool", "pmtiles")));
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("fetchMap: a tool download with the wrong hash is an error and leaves nothing; an unlisted platform is a notice", async () => {
  const cache = tempCache();
  const other = tempCache();
  try {
    const m = withTool();
    const out = quiet();
    const code = await fetchMap(toolArgs(m, cache, { fetch: fakeFetch(toolResponses(m).set(LINUX_URL, B("tampered"))), log: out.log }));
    assert.equal(code, 1);
    assert.match(out.lines.join("\n"), /tool\/pmtiles\.tar\.gz.*does not match/);
    assert.ok(!existsSync(join(cache, "tool", "pmtiles.tar.gz")));
    const notice = quiet();
    assert.equal(await fetchMap(toolArgs(m, other, { platform: "darwin-arm64", log: notice.log })), 0);
    assert.match(notice.lines.join("\n"), /notice: no go-pmtiles download for darwin-arm64/);
  } finally {
    rmSync(cache, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test("fetchMap: an archive that does not hold the binary is an error", async () => {
  const cache = tempCache();
  try {
    const out = quiet();
    const m = withTool();
    const code = await fetchMap(toolArgs(m, cache, { unpack: toolUnpack([], null), log: out.log }));
    assert.equal(code, 1);
    assert.match(out.lines.join("\n"), /pmtiles is missing from tool\/pmtiles\.tar\.gz/);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test("releaseMaps keeps the manifest's tool entry", async () => {
  const root = releaseRoot();
  try {
    mkdirSync(join(root, "data"), { recursive: true });
    const before = withTool();
    writeFileSync(join(root, "data", "map-files.json"), JSON.stringify(before));
    const r = await releaseMaps({ root, regions: ["ms-coast"], tag: "maps-2026-12-10", builds: { "ms-coast": "20261210" }, upload: false, fetch: registry(), spawn: () => ({ status: 0 }), now: NOW, log: () => {} });
    assert.deepEqual(r.manifest.tool, before.tool);
    assert.deepEqual(JSON.parse(readFileSync(join(root, "data", "map-files.json"), "utf8")).tool, before.tool);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
