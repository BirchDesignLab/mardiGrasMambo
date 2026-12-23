import { test } from "node:test";
import assert from "node:assert/strict";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { flat } from "../lib/data-files.mjs";
import { isPublicOnly } from "../lib/pages.mjs";
import { previewPath } from "../lib/previews.mjs";
import { measureBuild } from "../scripts/ci/budget-lib.mjs";
import { model, series } from "./fixtures/build.mjs";

test("public pages, previews, feeds and discovery files stay separate from app files", () => {
  for (const path of ["p/x/index.html", "og/p/x.png", "feed/v1/regions.json", "sitemap.xml", "robots.txt", "404.html", "_redirects", "coast/index.html", "one/index.html"]) {
    assert.equal(isPublicOnly(path), true, path);
  }
  for (const path of ["index.html", "app.mjs", "lib/views.mjs", "data/r/ms-coast/events.json", "map/layers-light.json", "map/index.html", "admin/index.html", "data/index.html", "build.json"]) {
    assert.equal(isPublicOnly(path), false, path);
  }
});

test("site, region and parade previews have distinct PNG paths", () => {
  assert.equal(previewPath("site"), "og/site.png");
  assert.equal(previewPath("region", "r"), "og/r/r.png");
  assert.equal(previewPath("parade", "x"), "og/p/x.png");
});

test("the public writers see the published data and their files stay out of packs and the core budget", () => {
  const data = flat(model({ events: [series(), series({ id: "other", calendar: "civil", slot: { type: "date", month: 2, day: 6 } })] }));
  data.edition.live = "https://live.example.org";
  const previewFiles = { "og/p/x.png": Buffer.from([1, 2]) };
  const builtIso = "2026-12-11T12:00:00.000Z";
  const inputs = {
    siteFiles: { "index.html": "<title>{{name}}</title>", "app.css": "", "app.mjs": "", "sw.js": "", "manifest.webmanifest": "{}", "icon.svg": "" },
    libFiles: Object.fromEntries(BROWSER_LIBS.map((name) => [name, ""])),
    model: data, edition: data.edition, routeFeatures: {}, closures: {}, builtIso,
    flags: { events: false }, previewFiles,
    pageFiles({ data, config, routes, previews, built, flags }) {
      assert.equal(data.edition.live, config.live);
      assert.deepEqual(data.events.map((e) => e.id), flags.events ? ["p1", "other"] : ["p1"]);
      assert.equal(config.live, flags.events ? null : inputs.edition.live);
      assert.equal(routes, inputs.routeFeatures);
      assert.equal(previews, previewFiles);
      assert.equal(built, builtIso);
      return { "p/x/index.html": "page" };
    },
    feedFiles({ data, config, routes, closures, built, flags }) {
      assert.equal(data.events.length, flags.events ? 2 : 1);
      assert.equal(config.live, flags.events ? null : inputs.edition.live);
      assert.equal(routes, inputs.routeFeatures);
      assert.equal(closures, inputs.closures);
      assert.equal(built, builtIso);
      return { "feed/v1/regions.json": "[]" };
    },
  };
  for (const preview of [undefined, { pr: 1 }]) {
    const { files } = planBuild({ ...inputs, preview });
    const build = JSON.parse(files.get("build.json"));
    const packed = Object.values(build.packs).flatMap((p) => p.files.map(([path]) => path));
    const budget = measureBuild({ build, sizeOf: () => ({ raw: 1, gz: 1 }) });
    for (const [path, body] of Object.entries({ "p/x/index.html": "page", "feed/v1/regions.json": "[]", ...previewFiles })) {
      assert.equal(files.get(path), body, path);
      assert.ok(!packed.includes(path), path);
      assert.ok(!budget.core.some((f) => f.path === path), path);
    }
  }
});
