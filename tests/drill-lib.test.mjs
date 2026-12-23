import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { askScript, drillArgs, drillPick, drillReport, installCheck, mapExpectation, publishDrill, readyLine, reportNameFor, scenariosFor, serverRoutes, standInPacks, tweakData, updateVerdict, needsOfSeries } from "../scripts/ci/drill-lib.mjs";

test("drillArgs: dist/ and no older build by default", () => {
  assert.deepEqual(drillArgs([]), { dist: "dist", before: null });
});

test("drillArgs reads --dist and --before, spaced or with =", () => {
  assert.deepEqual(drillArgs(["--dist", "out"]), { dist: "out", before: null });
  assert.deepEqual(drillArgs(["--before", "old", "--dist", "new"]), { dist: "new", before: "old" });
  assert.deepEqual(drillArgs(["--dist=new", "--before=old"]), { dist: "new", before: "old" });
  assert.deepEqual(drillArgs(["--dist", "new", "--region", "ms-coast"]), { dist: "new", before: null, region: "ms-coast" });
  assert.throws(() => drillArgs(["--region"]), /--region needs a region id/);
});

test("drillArgs refuses --before naming the --dist build, however it is written", () => {
  assert.throws(() => drillArgs(["--before", "dist"]), /--before and --dist name the same build/);
  assert.throws(() => drillArgs(["--before", "./dist/", "--dist", "dist"]), /same build/);
  assert.throws(() => drillArgs(["--dist", "out", "--before", resolve("out")]), /same build/);
});

test("drillArgs refuses an unknown option or a missing value", () => {
  assert.throws(() => drillArgs(["--flags=all"]), /unknown argument: --flags=all/);
  assert.throws(() => drillArgs(["dist"]), /unknown argument: dist/);
  assert.throws(() => drillArgs(["--dist"]), /--dist needs a folder/);
  assert.throws(() => drillArgs(["--before", "--dist", "x"]), /--before needs a folder/);
  assert.throws(() => drillArgs(["--before="]), /--before needs a folder/);
});

test("the report is offline-drill, or offline-drill-flags when the build has any flag on", () => {
  assert.equal(reportNameFor({}), "offline-drill");
  assert.equal(reportNameFor(undefined), "offline-drill");
  assert.equal(reportNameFor({ events: false, "offline-ui": false }), "offline-drill");
  assert.equal(reportNameFor({ events: false, "offline-ui": true }), "offline-drill-flags");
});

const inputs = () => ({
  flags: {},
  routeFeatures: { "gp-main": {}, "bil-main": {}, "mob-main": {} },
  model: {
    regions: { "la-nola": { name: "New Orleans" }, "ms-coast": { name: "Coast" }, "al-mobile": { name: "Mobile" } },
    events: [
      { id: "nola-words", region: "la-nola", name: "Words Only" },
      { id: "nola-undrawn", region: "la-nola", name: "Not Traced", route: { group: "nola-none" } },
      { id: "coast-plain", region: "ms-coast", name: "Plain" },
      { id: "coast-gp", region: "ms-coast", name: "Gulfport Krewe", seasons: { 2027: { route: { group: "gp-main" } } } },
      { id: "coast-bil", region: "ms-coast", name: "Biloxi Krewe", route: { group: "bil-main" } },
      { id: "mob-one", region: "al-mobile", name: "Mobile Krewe", route: { group: "mob-main" } },
    ],
  },
});

test("tweakData renames the first drawn series of the first region with a drawn route, on a copy", () => {
  const given = inputs();
  const before = structuredClone(given);
  const { inputs: out, series, name } = tweakData(given);
  assert.equal(series, "coast-gp");
  assert.equal(name, "Gulfport Krewe (drill)");
  assert.equal(out.model.events.find((e) => e.id === "coast-gp").name, name);
  assert.deepEqual(given, before, "the inputs given are untouched");
  const others = (m) => m.events.filter((e) => e.id !== "coast-gp");
  assert.deepEqual(others(out.model), others(before.model));
  assert.equal(out.routeFeatures, given.routeFeatures, "everything else is passed through");
});

test("tweakData renames a named series, and refuses one it cannot rename", () => {
  assert.equal(tweakData(inputs(), "mob-one").name, "Mobile Krewe (drill)");
  assert.throws(() => tweakData(inputs(), "nobody"), /no series nobody/);
  const none = inputs();
  none.routeFeatures = {};
  assert.throws(() => tweakData(none), /no region has a series with a drawn route/);
});

test("standInPacks: a few bytes per drawn group a series uses, the same bytes every time", () => {
  const packs = standInPacks(inputs());
  assert.deepEqual(Object.keys(packs), ["bil-main", "gp-main", "mob-main"]);
  for (const bytes of Object.values(packs)) {
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 0 && bytes.length < 100);
  }
  assert.deepEqual(standInPacks(inputs()), packs);
  assert.notDeepEqual(packs["gp-main"], packs["bil-main"]);
});

const regions = {
  regions: [{ id: "la-nola", slug: "nola" }, { id: "ms-coast", slug: "coast" }, { id: "al-mobile", slug: "mobile" }],
  index: { "nola-words": "la-nola", "coast-plain": "ms-coast", "coast-bil": "ms-coast", "coast-gp": "ms-coast", "mob-one": "al-mobile" },
};

test("drillPick: the first region with a series that needs a map, and that series", () => {
  const build = { needs: {
    "nola-words": ["region:la-nola"], "coast-plain": ["region:ms-coast"],
    "coast-bil": ["region:ms-coast", "map:bil-main", "mapcode"], "coast-gp": ["region:ms-coast", "map:gp-main", "mapcode"],
    "mob-one": ["region:al-mobile", "map:mob-main", "mapcode"],
  } };
  assert.deepEqual(drillPick(build, regions), { region: "ms-coast", slug: "coast", path: "coast", series: "coast-bil", packs: ["region:ms-coast", "map:bil-main", "mapcode"], map: "map:bil-main" });
});

test("drillPick: a build that lists maps per division gets each series' maps from the region's series", () => {
  const build = { packs: { "map:bil-main": { files: [] }, mapcode: { files: [] } }, needs: { "ms-coast": ["map:bil-main", "mapcode"] } };
  const events = { "la-nola": [{ id: "nola-words", region: "la-nola" }], "ms-coast": [{ id: "coast-plain", region: "ms-coast" }, { id: "coast-bil", region: "ms-coast", route: { group: "bil-main" } }], "al-mobile": [{ id: "mob-one", region: "al-mobile" }] };
  assert.deepEqual(drillPick(build, regions, (r) => events[r]), { region: "ms-coast", slug: "coast", path: "coast", series: "coast-bil", packs: ["region:ms-coast", "map:bil-main", "mapcode"], map: "map:bil-main" });
  const list = { regions: regions.regions };
  assert.deepEqual(drillPick(build, list, (r) => events[r], () => ({ index: regions.index })), drillPick(build, regions, (r) => events[r]));
  assert.deepEqual(needsOfSeries(build, "coast-plain", events["ms-coast"]), ["region:ms-coast"]);
  assert.equal(needsOfSeries(build, "unknown", events["ms-coast"]), null);
  assert.equal(needsOfSeries({}, "coast-bil", events["ms-coast"]), null, "no needs at all");
  // main's older build lists the series themselves
  assert.deepEqual(needsOfSeries({ needs: { "coast-bil": ["region:ms-coast", "map:old", "mapcode"] } }, "coast-bil", []), ["region:ms-coast", "map:old", "mapcode"]);
});

test("drillPick: a series sharing its id with a division gets its own needs, not the division's list", () => {
  const idx = { regions: [{ id: "r", slug: "r" }], index: { r: "r", other: "r" } };
  const build = { packs: { "map:g": { files: [] }, mapcode: { files: [] } }, needs: { r: ["map:g", "mapcode"] } };
  const events = [{ id: "r", region: "r" }, { id: "other", region: "r", route: { group: "g" } }];
  assert.deepEqual(needsOfSeries(build, "r", events), ["region:r"], "the mapless series needs only its region");
  assert.deepEqual(drillPick(build, idx, () => events), { region: "r", slug: "r", path: "r", series: "other", packs: ["region:r", "map:g", "mapcode"], map: "map:g" });
  // the legacy per-series list under the same id still reads as the series' own
  assert.deepEqual(needsOfSeries({ needs: { r: ["region:r", "map:old", "mapcode"] } }, "r", events), ["region:r", "map:old", "mapcode"]);
});

test("drillPick with no map anywhere takes the first series, and with no needs says so", () => {
  const build = { needs: { "nola-words": ["region:la-nola"], "coast-plain": ["region:ms-coast"] } };
  assert.deepEqual(drillPick(build, regions), { region: "la-nola", slug: "nola", path: "nola", series: "nola-words", packs: ["region:la-nola"], map: null });
  assert.deepEqual(drillPick({}, regions), { region: "la-nola", slug: "nola", path: "nola", series: "nola-words", packs: null, map: null });
});

test("readyLine: the ready strip's words, with the list's day where the parades are", () => {
  assert.equal(readyLine("2027-01-31T02:00:00.000Z", "America/Chicago"), "Ready for no signal. List from Sat, Jan 30.");
  assert.equal(readyLine("2027-01-31T02:00:00.000Z", "UTC"), "Ready for no signal. List from Sun, Jan 31.");
});

test("serverRoutes maps / and /<dir>/ to their index.html, and files under the root", () => {
  const root = resolve("served");
  const r = serverRoutes(root);
  assert.deepEqual(r.route("/"), { status: 200, file: join(root, "index.html"), type: "text/html; charset=utf-8" });
  assert.deepEqual(r.route("/coast/"), { status: 200, file: join(root, "coast", "index.html"), type: "text/html; charset=utf-8" });
  assert.equal(r.route("/data/r/ms-coast/events.json?x=1").file, join(root, "data", "r", "ms-coast", "events.json"));
  assert.equal(r.route("/data/r/ms-coast/events.json").type, "application/json; charset=utf-8");
  assert.equal(r.route("/map/g/a.12345678.pmtiles").type, "application/octet-stream");
  assert.equal(r.route("/app.mjs").type, "text/javascript; charset=utf-8");
  assert.equal(r.route("/manifest.webmanifest").type, "application/manifest+json; charset=utf-8");
});

test("serverRoutes refuses paths outside the root", () => {
  const root = resolve("served");
  const r = serverRoutes(root);
  for (const url of ["/..%2f..%2fsecret.txt", "/..%5csecret.txt", "/a/..%2f..%2f..%2fsecret"]) {
    assert.equal(r.route(url).status, 403, url);
  }
  // The address itself climbs no higher than the root.
  assert.equal(r.route("/%2e%2e/secret.txt").file, join(root, "secret.txt"));
  assert.equal(r.route("/%E0%A4%A").status, 400);
});

test("serverRoutes switches its root, and answers 500 for the one path it is told to", () => {
  const a = resolve("a");
  const b = resolve("b");
  const r = serverRoutes(a);
  r.root = b;
  assert.equal(r.route("/").file, join(b, "index.html"));
  r.fail("/data/r/ms-coast/events.json");
  assert.deepEqual(r.route("/data/r/ms-coast/events.json"), { status: 500 });
  assert.equal(r.route("/data/r/ms-coast/routes.json").status, 200);
  r.fail(null);
  assert.equal(r.route("/data/r/ms-coast/events.json").status, 200);
});

const step = (scenario, label, ok, detail = "") => ({ scenario, label, ok, detail });

test("drillReport: a pass says what was proved", () => {
  const md = drillReport({ maps: "real", steps: [step("The update", "Saved on A", true, "region:ms-coast, map:bil-main, mapcode")], install: [], notes: [] });
  assert.match(md, /^## Offline drill/);
  assert.match(md, /Every step passed/);
  assert.match(md, /\| The update \| Saved on A \| pass \| region:ms-coast, map:bil-main, mapcode \|/);
  assert.doesNotMatch(md, /stand-ins/);
});

test("drillReport: each failed step is named with what went wrong", () => {
  const md = drillReport({ maps: "real", steps: [
    step("The update", "Saved on A", true),
    step("The update", "B installed beside A", false, "no waiting worker in 30 s"),
    step("A failed install", "Saved on A", false, "the worker did not answer pack-status | in 10 s"),
  ], install: null, notes: [] });
  assert.match(md, /\*\*2 of 3 steps failed\.\*\*/);
  assert.match(md, /\| The update \| B installed beside A \| \*\*fail\*\* \| no waiting worker in 30 s \|/);
  assert.match(md, /\| A failed install \| Saved on A \| \*\*fail\*\* \| the worker did not answer pack-status \\\| in 10 s \|/);
  assert.match(md, /- The update: B installed beside A: no waiting worker in 30 s/);
  assert.match(md, /Install check: not reached/);
});

test("drillReport says when the maps were stand-ins, and lists install errors and notes", () => {
  const md = drillReport({ maps: "stand-in", steps: [step("The update", "Saved on A", true)], install: ["no-icon-available"], notes: ["the page did not save the map on its own"] });
  assert.match(md, /maps were stand-ins/);
  assert.match(md, /no-icon-available/);
  assert.match(md, /the page did not save the map on its own/);
});

test("installCheck: a failed DevTools call is never a clean check", async () => {
  const check = await installCheck(async () => { throw new Error("'Page.getInstallabilityErrors' wasn't found"); });
  assert.equal(check.install, null);
  assert.equal(check.error, "'Page.getInstallabilityErrors' wasn't found");
});

test("installCheck: an answer with no error list is not a clean check", async () => {
  const check = await installCheck(async () => ({}));
  assert.equal(check.install, null);
  assert.match(check.error, /no installability error list/);
});

test("installCheck: fails only on a manifest or icon error", async () => {
  const send = (ids) => async (method) => {
    assert.equal(method, "Page.getInstallabilityErrors");
    return { installabilityErrors: ids.map((errorId) => ({ errorId, errorArguments: [] })) };
  };
  assert.deepEqual(await installCheck(send([])), { install: [], error: null, ok: true, detail: "0 other error(s)" });
  assert.deepEqual(await installCheck(send(["not-from-secure-origin"])), { install: ["not-from-secure-origin"], error: null, ok: true, detail: "1 other error(s)" });
  assert.deepEqual(await installCheck(send(["manifest-missing-name", "no-icon-available", "in-incognito"])),
    { install: ["manifest-missing-name", "no-icon-available", "in-incognito"], error: null, ok: false, detail: "manifest-missing-name, no-icon-available" });
});

test("drillReport: an install check that could not run says so, never clean", () => {
  const md = drillReport({ maps: "real", steps: [step("The update", "Saved on A", true)], install: null, installError: "the session closed", notes: [] });
  assert.match(md, /Install check: could not run: the session closed./);
  assert.doesNotMatch(md, /no installability errors/);
  assert.doesNotMatch(md, /Install check: not reached/);
});

test("askScript: one handshake for both drivers, tagged and bounded", () => {
  const js = askScript({ type: "pack-status" }, ["status"], 5000, "phone");
  assert.doesNotThrow(() => new Function(`return ${js}`));
  assert.match(js, /'phone-'/);
  assert.match(js, /\["status"\]\.includes/);
  assert.match(js, /setTimeout\(\(\) => \{ c\.removeEventListener\('message', on\); done\(null\); \}, 5000\)/);
  assert.match(js, /"type":"pack-status"/);
  assert.match(askScript({ type: "x" }, ["y"], 1, "drill"), /'drill-'/);
});

test("drillReport: a title of its own heads the section", () => {
  const md = drillReport({ title: "Offline drill, from main's version to this one", maps: "real", steps: [step("The update", "Saved on A", true)], install: [], notes: [] });
  assert.match(md, /^## Offline drill, from main's version to this one\n/);
});

test("publish: append adds a section to the report file, and the default overwrites it", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { publish } = await import("../scripts/ci/publish.mjs");
  const dir = mkdtempSync(join(tmpdir(), "publish-test-"));
  const was = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = join(dir, "summary.md");
  const log = console.log;
  console.log = () => {};
  try {
    publish("x", "## One", { dir });
    publish("x", "## Two", { dir, append: true });
    assert.equal(readFileSync(join(dir, "report-x.md"), "utf8"), "## One\n\n## Two\n");
    publish("x", "## Three", { dir });
    assert.equal(readFileSync(join(dir, "report-x.md"), "utf8"), "## Three\n");
    publish("y", "## First", { dir, append: true });
    assert.equal(readFileSync(join(dir, "report-y.md"), "utf8"), "## First\n");
    assert.equal(readFileSync(join(dir, "summary.md"), "utf8"), "## One\n\n## Two\n\n## Three\n\n## First\n\n");
  } finally {
    console.log = log;
    if (was === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = was;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scenariosFor: the plain run has all three, a --before run only the update", () => {
  assert.deepEqual(scenariosFor(null), ["The update", "A failed install", "Repeatable packs"]);
  assert.deepEqual(scenariosFor("old/dist"), ["The update"]);
});

test("updateVerdict: different versions reach the offline checks, equal ones are an explicit skip in a --before run only", () => {
  assert.deepEqual(updateVerdict(null, "a1", "b2"), { run: true, ok: true, skip: null });
  assert.deepEqual(updateVerdict("old", "a1", "b2"), { run: true, ok: true, skip: null });
  const same = updateVerdict("old", "a1", "a1");
  assert.equal(same.run, false);
  assert.match(same.skip, /skipped.*same version \(a1\)/);
  // the plain run keeps its failure: B must differ from A
  assert.deepEqual(updateVerdict(null, "a1", "a1"), { run: true, ok: false, skip: null });
});

test("mapExpectation: a map saved on A must still be listed for the parade on B, under any id", () => {
  assert.deepEqual(mapExpectation("map:bil-main", ["region:x", "map:bil-main", "mapcode"]), { ok: true, map: "map:bil-main", detail: "map:bil-main" });
  const moved = mapExpectation("map:bil-main", ["region:x", "map:bil-v2"]);
  assert.equal(moved.ok, true);
  assert.equal(moved.map, "map:bil-v2");
  // B keeps the parade and its data but drops the map: the saved map is lost, never a skip
  for (const needs of [["region:x", "mapcode"], [], undefined]) {
    const lost = mapExpectation("map:bil-main", needs);
    assert.equal(lost.ok, false);
    assert.equal(lost.map, null);
    assert.match(lost.detail, /map:bil-main/);
  }
  // an A with no usable map is a skip, said so
  const none = mapExpectation(null, ["region:x"]);
  assert.equal(none.ok, true);
  assert.equal(none.map, null);
  assert.match(none.detail, /saved no map/);
});

test("drillReport: a completed update claims only what a --before run did", () => {
  const md = drillReport({ title: "T", outcome: "update", maps: "real", steps: [step("The update", "Saved on A", true)], install: [], notes: [] });
  assert.match(md, /Every step passed/);
  assert.match(md, /this version installed whole/);
  assert.doesNotMatch(md, /data change/);
  assert.doesNotMatch(md, /failed install/);
});

test("drillReport: an equal-version skip says nothing ran, and never claims recovery", () => {
  const md = drillReport({ title: "T", outcome: "skipped", maps: "real", steps: [], install: null, notes: ["The update: skipped, same version (a1)."] });
  assert.match(md, /Skipped/);
  assert.match(md, /No step ran/);
  assert.doesNotMatch(md, /Every step passed|reopened|everything saved/);
});

test("drillReport: failures take precedence over a completed or skipped outcome", () => {
  for (const outcome of ["update", "skipped", "plain"]) {
    const md = drillReport({ outcome, maps: "real", steps: [step("The update", "Build A", false, "gone")], install: null, notes: [] });
    assert.match(md, /1 of 1 steps failed/);
    assert.doesNotMatch(md, /Every step passed|Skipped/);
  }
});

test("publishDrill: a plain run then a --before run leave both sections, in order, in one report file", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "publish-drill-"));
  const summary = join(dir, "summary.md");
  const was = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = summary;
  const log = console.log;
  console.log = () => {};
  const flags = { "offline-ui": true };
  try {
    publishDrill({ before: null, flags, results: { maps: "real", steps: [step("The update", "Plain row", true)], install: [], notes: [] }, dir });
    publishDrill({ before: "old/dist", flags, results: { maps: "real", outcome: "update", steps: [step("The update", "Before row", true)], install: [], notes: [] }, dir });
    const text = readFileSync(join(dir, "report-offline-drill-flags.md"), "utf8");
    const heads = [...text.matchAll(/^## .*$/gm)].map((m) => m[0]);
    assert.deepEqual(heads, ["## Offline drill", "## Offline drill, from main's version to this one"]);
    const second = text.indexOf("## Offline drill, from main");
    assert.ok(second > 0, "the --before heading is in the file");
    assert.ok(text.indexOf("Plain row") >= 0 && text.indexOf("Plain row") < second, "the plain row is in the first section");
    assert.ok(text.indexOf("Before row") > second, "the before row is in the second");
    assert.match(readFileSync(summary, "utf8"), /Plain row[\s\S]*Before row/);
  } finally {
    console.log = log;
    if (was === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = was;
    rmSync(dir, { recursive: true, force: true });
  }
});

// The driver needs real Chrome, so these read its source: they hold the wiring the pure helpers
// above are tested for. Each fails if the driver stops using the helper it names.
const driver = () => readFileSync(new URL("../scripts/ci/offline-drill.mjs", import.meta.url), "utf8");

test("offline-drill reports through publishDrill only, passing its own --before", () => {
  const src = driver();
  assert.match(src, /^publishDrill\(\{ before: args\.before, flags: distBuild\.flags, results \}\);$/m);
  assert.doesNotMatch(src, /(^|[^.\w])publish\(/m, "no direct publish call that could overwrite the plain run's section");
  assert.doesNotMatch(src, /from "\.\/publish\.mjs"/);
});

test("offline-drill selects scenarios with scenariosFor and stops the update on updateVerdict's skip", () => {
  const src = driver();
  for (const name of ["A failed install", "Repeatable packs"]) {
    assert.match(src, new RegExp(`^if \\(scenariosFor\\(args\\.before\\)\\.includes\\("${name}"\\)\\) await scenario\\("${name}"`, "m"), `${name} is gated by scenariosFor`);
  }
  assert.match(src, /^await scenario\("The update"/m, "the update always runs");
  assert.match(src, /const verdict = updateVerdict\(args\.before, a\.build\.version, distBuild\.version\);\s*if \((args\.before && )?!verdict\.run\) \{\s*results\.outcome = "skipped";\s*results\.notes\.push\(verdict\.skip\);\s*return;/,
    "an equal-version --before run is an explicit skip and drills nothing");
  assert.match(src, /say\("Build B", updateVerdict\(args\.before, a\.build\.version, b\.build\.version\)\.ok,/, "the plain run's same-version B stays a failure");
});

test("scenario selection: plain, --before with a new version, --before with the same version", () => {
  const plan = (before, a, b) => ({ scenarios: scenariosFor(before), ...updateVerdict(before, a, b) });
  const plain = plan(null, "a1", "b2");
  assert.deepEqual(plain.scenarios, ["The update", "A failed install", "Repeatable packs"]);
  assert.equal(plain.run && plain.ok, true);
  const moved = plan("base/dist", "a1", "b2");
  assert.deepEqual(moved.scenarios, ["The update"]);
  assert.equal(moved.run && moved.ok, true, "a new version goes on to the offline checks");
  const same = plan("base/dist", "a1", "a1");
  assert.equal(same.run, false);
  assert.match(same.skip, /skipped/);
  const plainSame = plan(null, "a1", "a1");
  assert.equal(plainSame.run, true);
  assert.equal(plainSame.ok, false, "a plain run whose B equals A is still a failure");
});

test("drillReport: a completed update with no saved map does not claim the map came back", () => {
  const md = drillReport({ title: "T", outcome: "update", mapSkipped: true, maps: "real", steps: [step("The update", "Saved on A", true)], install: [], notes: [] });
  assert.match(md, /Every step passed/);
  assert.doesNotMatch(md, /its map/);
  assert.match(md, /no map/);
  const withMap = drillReport({ title: "T", outcome: "update", maps: "real", steps: [step("The update", "Saved on A", true)], install: [], notes: [] });
  assert.match(withMap, /its map/);
});
