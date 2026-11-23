import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";

const EM = String.fromCharCode(0x2014);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function input(over = {}) {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = "${n}";\n`]));
  return {
    siteFiles: {
      "index.html": `<!doctype html><html lang="en"><head><title>{{name}}</title><link rel="stylesheet" href="app.css"><script type="module" src="app.mjs"></script></head><body><p>{{tagline}}</p><a href="#/about">About</a><a href="https://example.org/">x</a></body></html>`,
      "app.css": "body{margin:0}",
      "app.mjs": "export {};",
    },
    libFiles,
    parades: { version: 1, parades: [] },
    routeFeatures: { "a-group": { type: "Feature", properties: { group: "a-group" } } },
    siteConfig: { name: "Parade Day", tagline: "Not official.", origin: null, corrections: null, timeZone: "America/Chicago" },
    builtIso: "2026-11-23T12:00:00.000Z",
    ...over,
  };
}

test("output paths", () => {
  const { files, version } = planBuild(input());
  const want = ["index.html", "app.css", "app.mjs", ...BROWSER_LIBS.map((n) => `lib/${n}`),
    "data/parades.json", "data/routes.json", "data/site.json", "build.json"].sort();
  assert.deepEqual([...files.keys()].sort(), want);
  assert.match(version, /^[0-9a-f]{12}$/);
  const b = JSON.parse(files.get("build.json"));
  assert.deepEqual(b, { version, built: "2026-11-23T12:00:00.000Z" });
});

test("placeholders filled and escaped", () => {
  const cfg = { name: 'A <b> "q"', tagline: "T & U", origin: null, corrections: null, timeZone: "America/Chicago" };
  const html = planBuild(input({ siteConfig: cfg })).files.get("index.html");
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

test("a leftover placeholder throws", () => {
  const i = input();
  i.siteFiles["index.html"] += "{{other}}";
  assert.throws(() => planBuild(i), /placeholder/);
});

test("routes.json is keyed by group", () => {
  const files = planBuild(input()).files;
  assert.deepEqual(Object.keys(JSON.parse(files.get("data/routes.json"))), ["a-group"]);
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
  for (const n of ["index.html", "app.css", "app.mjs"]) siteFiles[n] = read(`site/${n}`);
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, read(`lib/${n}`)]));
  const routeFeatures = {};
  for (const f of readdirSync(new URL("../data/routes/", import.meta.url)).filter((f) => f.endsWith(".geojson"))) {
    routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read(`data/routes/${f}`));
  }
  const { files, version } = planBuild({
    siteFiles, libFiles, routeFeatures,
    parades: JSON.parse(read("data/parades.json")),
    siteConfig: JSON.parse(read("data/site.json")),
    builtIso: "2026-11-23T12:00:00.000Z",
  });
  assert.match(version, /^[0-9a-f]{12}$/);
  const html = files.get("index.html");
  assert.match(html, /Not official/);
  assert.match(html, /href="#\/about"/);
  for (const [path, text] of files) assert.ok(!text.includes(EM), `em dash in ${path}`);
  for (const r of [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1])
    .filter((r) => !r.startsWith("#") && !/^[a-z]+:/.test(r))) assert.ok(files.has(r), r);
});

test("no output text holds an em dash", () => {
  for (const [path, text] of planBuild(input()).files) assert.ok(!text.includes(EM), path);
});
