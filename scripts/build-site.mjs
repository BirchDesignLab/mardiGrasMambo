// Builds the site into dist/. Run: npm run build
//   node scripts/build-site.mjs [--flags=none|all|<name,name>]   (default MAMBO_FLAGS, else none)
//   node scripts/build-site.mjs --preview <n>   a pull request preview: every flag on (--flags is ignored),
//   no send addresses, a no-index header
// The map files are not in the repo: fetch them with scripts/fetch-map.mjs. Each region's map source must match
// its hash in data/map-files.json; the build cuts one map pack per route group from it (lib/map-cut.mjs, with
// the go-pmtiles tool fetched the same way) and checks each cut holds its route. Without the sources, the tool
// or the map library the build still succeeds and says so; the page then shows routes in words only.
// The two web fonts are committed under site/fonts/ (scripts/fetch-fonts.mjs refreshes them); without
// them the page uses system fonts.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { previewJobs } from "../lib/previews.mjs";
import { drawPreviews } from "./draw-previews.mjs";
import { planBuild, publicInputs, resolveCommit, writeBuild } from "../lib/build-site.mjs";
import { combinePhone } from "../lib/combine-phone.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { regionOfGroups, routesOffMap } from "../lib/map-coverage.mjs";
import { MAP_ZOOMS, cutFile, cutPacks, missingPacks, packPlan, packsOffRoute, pmtilesHeader } from "../lib/map-cut.mjs";
import { bandFileName, checkManifest, drawnRegions, mapPlan, sha256, toolPath } from "../lib/map-files.mjs";
import { flagMode, readFlagList, resolveFlags } from "../lib/flags.mjs";
import { groupsOf } from "../lib/region-split.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (...p) => readFileSync(join(root, ...p), "utf8");
const CACHE = join(root, ".cache", "map");
const BAND = join(CACHE, "band");

// --preview <n> or --preview=<n>: a positive integer, checked before anything is read or written.
const argv = process.argv.slice(2);
// Only --flags=<v>, --preview <n> and --preview=<n> exist; anything else (--flags all, --flag=all) stops the build.
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--preview") i++;
  else if (!argv[i].startsWith("--flags=") && !argv[i].startsWith("--preview=")) {
    console.error(`unknown argument ${JSON.stringify(argv[i])}: use --flags=<list>, --preview <n> or --preview=<n>`);
    process.exit(1);
  }
}
const pi = argv.findIndex((a) => a === "--preview" || a.startsWith("--preview="));
let preview;
if (pi >= 0) {
  const raw = argv[pi].includes("=") ? argv[pi].slice("--preview=".length) : argv[pi + 1];
  if (!/^[1-9][0-9]*$/.test(raw ?? "")) {
    console.error("--preview needs a positive whole number (the pull request number)");
    process.exit(1);
  }
  preview = { pr: Number(raw) };
}
// The flags first (data/flags.json): an unknown name stops the build before anything is read or written.
const flagArg = process.argv.slice(2).find((a) => a.startsWith("--flags="))?.slice("--flags=".length);
let flags;
try {
  const names = readFlagList(JSON.parse(read("data", "flags.json")));
  if (preview && flagArg !== undefined) resolveFlags(names, flagArg); // ignored, but a typo still stops the build
  flags = resolveFlags(names, preview ? "all" : flagMode(flagArg, process.env));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const inputs = readBuildInputs(root, { flags, preview });
const { model, routeFeatures } = inputs;

// Only regions with a traced route have a map. A map source is used only when its SHA-256 matches data/map-files.json.
const manifest = checkManifest(JSON.parse(read("data", "map-files.json")));
const drawn = drawnRegions(model, Object.keys(routeFeatures));
const present = {};
for (const id of drawn) {
  const file = join(BAND, bandFileName(manifest, id));
  if (existsSync(file)) present[id] = sha256(readFileSync(file));
}
const maps = mapPlan({ manifest, drawn, present });
for (const e of maps.errors) console.error(e);
if (maps.errors.length > 0) process.exit(1);
const unsourced = drawn.filter((id) => !maps.use.includes(id));

// A route whose map box leaves its region's map would draw on a blank base: stop before dist/.
// The boxes come from the manifest when the band file is not here, so this runs in CI too.
let regionOfGroup;
try {
  regionOfGroup = regionOfGroups(model.events.flatMap((e) => groupsOf(e).map((group) => ({ region: e.region, route: { group } }))));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const offMap = routesOffMap({ routeFeatures, regionOfGroup, bandsByRegion: maps.boxes });
for (const o of offMap) console.error(`${o.group} (${o.region}): ${o.outside} of 81 points off the map; cut ${o.region} again`);
if (offMap.length > 0) process.exit(1);

// The commit this build came from (see resolveCommit).
const git = (...args) => {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return r.error || r.status !== 0 ? null : r.stdout.trim();
};
const commit = resolveCommit({ env: process.env, git });
const sha = commit.sha;

// One map pack per route group, cut from its region's map source. A region with no source, no tool to cut with
// (unless every cut is already in the cache) or no map library gets none, and the build says so in one line.
const mapPacks = {};
const sources = Object.fromEntries(maps.use.map((id) => [id, { file: join(BAND, bandFileName(manifest, id)), sha256: manifest.bands[id].sha256 }]));
const tool = existsSync(toolPath(CACHE)) ? toolPath(CACHE) : null;
const cutPlan = packPlan({
  groups: Object.fromEntries(Object.entries(routeFeatures).map(([group, f]) => [group, f.geometry.coordinates])),
  regionOfGroup, sources, toolVersion: manifest.tool?.version,
});
const cutDir = join(CACHE, "g");
let mapNote = null;
let cutSeconds = 0;
let mapChecked = null;
if (cutPlan.entries.length === 0) mapNote = `no map source for ${unsourced.join(", ") || "any region"}: built without map packs (fetch it: node scripts/fetch-map.mjs)`;
else if (Object.keys(inputs.mapLibraryFiles).length === 0) mapNote = "no map library in .cache/map/vendor: built without map packs (fetch it: node scripts/fetch-map.mjs)";
else if (!tool && cutPlan.entries.some((e) => !existsSync(cutFile(cutDir, e)))) mapNote = `no cutting tool at ${toolPath(CACHE)}: built without map packs (fetch it: node scripts/fetch-map.mjs)`;
else {
  const started = Date.now();
  try {
    Object.assign(mapPacks, cutPacks({ plan: cutPlan, tool, cacheDir: cutDir }));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  cutSeconds = (Date.now() - started) / 1000;
  // A cut that does not hold its route would draw on a blank base; a series left without its pack would fall back to words unsaid.
  const headers = Object.fromEntries(Object.entries(mapPacks).map(([group, bytes]) => [group, pmtilesHeader(bytes.subarray(0, 127))]));
  const needsGroups = model.events.flatMap((e) => groupsOf(e).filter((group) => group in routeFeatures).map((group) => ({ series: e.id, region: e.region, group })));
  const bad = [
    ...packsOffRoute({ plan: cutPlan, headers }).map((o) => `${o.group} (${o.region}): ${o.problem}; cut ${o.region}'s map source again`),
    ...missingPacks({ needsGroups, plan: cutPlan }).map((m) => `${m.group} (${m.region}): series ${m.series} ${m.problem}; cut ${m.region}'s map source again`),
  ];
  for (const line of bad) console.error(line);
  if (bad.length > 0) process.exit(1);
  mapChecked = `map checks passed: every route inside its map source, ${Object.keys(mapPacks).length} cuts hold their route at zoom ${MAP_ZOOMS.min} to ${MAP_ZOOMS.max}, every series with a drawn route has its pack`;
}
const jobs = previewJobs(publicInputs(inputs));
const previewFiles = await drawPreviews(jobs, {
  mode: process.env.MAMBO_PREVIEWS || "auto",
  cssFile: join(root, "site", "app.css"),
  fontDir: join(root, "site", "fonts"),
});
// The phone's JavaScript is minified with esbuild, pinned in tools/minify (npm ci --prefix tools/minify
// --ignore-scripts). Without it the build still works, unminified, except in CI (GitHub sets CI): every
// build there, the deployed one included, must be minified.
let minifyJs = null, esbuild;
try {
  esbuild = createRequire(join(root, "tools", "minify", "package.json"))("esbuild");
  minifyJs = (text, path) => esbuild.transformSync(text, { loader: "js", format: path.endsWith(".mjs") ? "esm" : undefined, minify: true, treeShaking: path.endsWith(".mjs"), charset: "utf8", legalComments: "none" }).code;
} catch {
  if (process.env.CI) {
    console.error("esbuild is not installed: run npm ci --prefix tools/minify --ignore-scripts before the build");
    process.exit(1);
  }
  console.warn("esbuild is not installed (npm ci --prefix tools/minify --ignore-scripts): the JavaScript goes out unminified");
}
const combined = await combinePhone(esbuild, inputs);
const plan = planBuild({ ...inputs, combined, previewFiles, mapPacks, builtIso: new Date().toISOString(), commit, minifyJs });
writeBuild(plan, join(root, "dist"));
const bytes = [...plan.files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0);
console.log(`dist/: ${plan.files.size} files, ${(bytes / 1048576).toFixed(1)} MB, version ${plan.version}`);
// The renderer can mark cache hits on jobs without adding metadata to the file map.
const ready = jobs.filter(({ path }) => Object.hasOwn(previewFiles, path));
const cached = ready.filter((job) => job.cached).length;
console.log(`previews: ${ready.length - cached} drawn, ${cached} cached, ${jobs.length - ready.length} missing`);
if (mapNote) console.log(mapNote);
else if (unsourced.length) console.log(`no map source for ${unsourced.join(", ")}: built without their map packs (fetch it: node scripts/fetch-map.mjs)`);
const packNames = Object.keys(mapPacks);
if (packNames.length) {
  const largest = packNames.reduce((a, b) => (mapPacks[b].length > mapPacks[a].length ? b : a));
  const total = packNames.reduce((n, g) => n + mapPacks[g].length, 0);
  console.log(mapChecked);
  console.log(`map packs: ${packNames.length}, ${(total / 1048576).toFixed(1)} MB, largest ${largest} ${Math.round(mapPacks[largest].length / 1024)} KB, cut in ${cutSeconds.toFixed(1)} s`);
}
if (Object.keys(inputs.fontFiles).length === 0) console.log("no fonts found: built without them, the page uses system fonts (see scripts/fetch-fonts.mjs)");
console.log(`commit ${sha ?? "unknown"}${commit.dirty ? " (dirty)" : ""}`);
const onNames = Object.keys(flags).filter((n) => flags[n]);
if (preview) console.log(`preview of pull request ${preview.pr}: --flags ignored`);
console.log(`flags on: ${onNames.length ? onNames.join(", ") : "none"}`);
