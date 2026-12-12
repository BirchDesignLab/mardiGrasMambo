import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { stripCommentLines } from "../lib/strip-comments.mjs";
import { flat } from "../lib/data-files.mjs";
import { edition, model as buildModel, region, run, series, source } from "./fixtures/build.mjs";

const site = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");
const root = fileURLToPath(new URL("..", import.meta.url));

test("the page's live and report code lives in site/live.mjs and site/report.mjs, not in the glue", () => {
  const glue = stripCommentLines(site("app.mjs"));
  for (const word of ["crowdTimer", "sightTimer", "parkReports", "poller", "myParking", "fixUi", "sightingsView", "parkingLive", "fixView", "unsentBarView", "fetchCrowd", "fetchParking", "fetchLive", "validateReport"]) {
    assert.ok(!glue.includes(word), `site/app.mjs still holds ${word}`);
  }
  for (const word of ["sightTimer", "poller", "myParking"]) assert.ok(site("live.mjs").includes(word), word);
  for (const word of ["fixUi", "validateReport"]) assert.ok(site("report.mjs").includes(word), word);
});

test("every parade page starts the live part, routed or not: the status banner's age is re-aged there only", () => {
  assert.match(stripCommentLines(site("app.mjs")), /if \(row && route\.view === "parade"\) live\.start\(\);/);
});

test("the live part says its words through the shared constants, never a copy of them", async () => {
  const { CROWD_WORDS, LIVE_WORDS } = await import("../lib/live-words.mjs");
  const { PARK_WORDS } = await import("../lib/parking-reports.mjs");
  const code = stripCommentLines(site("live.mjs"));
  for (const w of [...Object.values(CROWD_WORDS), ...Object.values(LIVE_WORDS), ...Object.values(PARK_WORDS)]) assert.ok(!code.includes(w), w);
});

test("the page modules import only browser libs, and the views module is one of them", () => {
  assert.ok(BROWSER_LIBS.includes("live-views.mjs"));
  for (const name of ["app.mjs", "live.mjs", "report.mjs", "location-help.mjs"]) {
    for (const m of stripCommentLines(site(name)).matchAll(/from\s*"\.\/lib\/([^"]+)"/g)) assert.ok(BROWSER_LIBS.includes(m[1]), `${name} imports lib/${m[1]}`);
  }
});

test("the build reads site/live.mjs and site/report.mjs and ships both in the core, comments stripped", () => {
  const inputs = readBuildInputs(root, { flags: {} });
  for (const name of ["live.mjs", "report.mjs"]) assert.equal(inputs.siteFiles[name], site(name));
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, readFileSync(new URL(`../lib/${n}`, import.meta.url), "utf8")]));
  const m = flat(buildModel({ regions: [region()], series: [series({ runs: [run()], sources: [source()] })] }));
  const out = planBuild({
    siteFiles: {
      "index.html": "<!doctype html><title>{{name}}</title><p>{{tagline}}</p>", "app.css": "", "app.mjs": "export {};", "live.mjs": site("live.mjs"), "report.mjs": site("report.mjs"),
      "sw.js": "const V = /*VERSION*/; const P = /*PREFIX*/;", "manifest.webmanifest": "{}", "icon.svg": "<svg/>",
    },
    libFiles, model: m, routeFeatures: {}, edition: edition({ name: "N", tagline: "T", origin: null }), builtIso: "2026-12-11T00:00:00.000Z",
  });
  const core = JSON.parse(out.files.get("build.json")).packs.core.files.map(([p]) => p);
  for (const name of ["live.mjs", "report.mjs", "lib/live-views.mjs"]) {
    assert.ok(core.includes(name), name);
    assert.equal(out.files.get(name), stripCommentLines(name.startsWith("lib/") ? libFiles["live-views.mjs"] : site(name)));
  }
});

test("the admin screen is handed the build, so it can list the built flags with their sentences", () => {
  const call = stripCommentLines(site("app.mjs")).match(/m\.mountAdmin\(\{([^}]*)\}\)/);
  assert.ok(call, "site/app.mjs calls mountAdmin");
  assert.match(call[1], /\bbuild: state\.build\b/);
});
