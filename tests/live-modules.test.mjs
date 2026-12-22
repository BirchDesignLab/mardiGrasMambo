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

test("the page modules import only browser libs, and the views module is one of them", () => {
  assert.ok(BROWSER_LIBS.includes("live-views.mjs"));
  for (const name of ["app.mjs", "live.mjs", "report.mjs", "location-help.mjs"]) {
    for (const m of stripCommentLines(site(name)).matchAll(/from\s*"\.\/lib\/([^"]+)"/g)) assert.ok(BROWSER_LIBS.includes(m[1]), `${name} imports lib/${m[1]}`);
  }
});

test("the build ships site/live.mjs in the core, and site/report.mjs only with its flag, comments stripped", () => {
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
  const { packs } = JSON.parse(out.files.get("build.json"));
  const core = packs.core.files.map(([p]) => p);
  assert.deepEqual(packs["feature:reports"].files.map(([p]) => p), ["lib/report-form.mjs", "report.mjs"]);
  for (const name of ["live.mjs", "report.mjs", "lib/live-views.mjs"]) {
    assert.equal(core.includes(name), name !== "report.mjs", name);
    assert.equal(out.files.get(name), stripCommentLines(name.startsWith("lib/") ? libFiles["live-views.mjs"] : site(name)));
  }
});
