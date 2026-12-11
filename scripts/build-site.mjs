// Builds the site into dist/. Run: npm run build
//   node scripts/build-site.mjs [--flags=none|all|<name,name>]   (default MAMBO_FLAGS, else none)
//   node scripts/build-site.mjs --preview <n>   a pull request preview: every flag on (--flags is ignored),
//   no send addresses, a no-index header
// The map files are not in the repo: fetch them with scripts/fetch-map.mjs. Each must match its hash
// in data/map-files.json. Without them the build still succeeds and says so; the page then shows
// routes in words only. The two web fonts are committed under site/fonts/ (scripts/fetch-fonts.mjs
// refreshes them); without them the page uses system fonts.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_LIBS, BROWSER_LIBS, FONT_FILES, FONT_LICENCES, planBuild, resolveCommit, writeBuild } from "../lib/build-site.mjs";
import { regionOfGroups, routesOffMap } from "../lib/map-coverage.mjs";
import { tintDark } from "../lib/map-tint.mjs";
import { bandFileName, checkManifest, drawnRegions, mapPlan, sha256 } from "../lib/map-files.mjs";
import { flagMode, readFlagList, resolveFlags } from "../lib/flags.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { groupsOf } from "../lib/region-split.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (...p) => readFileSync(join(root, ...p), "utf8");
const BAND = join(root, ".cache", "map", "band");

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
const model = flat(readModel(root));
const siteFiles = Object.fromEntries(["index.html", "theme.js", "app.css", "app.mjs", "map.mjs", "status.mjs", "offline.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg", "_headers"].map((n) => [n, read("site", n)]));
const libFiles = Object.fromEntries([...BROWSER_LIBS, ...ADMIN_LIBS].map((n) => [n, read("lib", n)]));
const routeFeatures = {};
for (const f of readdirSync(join(root, "data", "routes")).filter((f) => f.endsWith(".geojson")).sort()) {
  routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read("data", "routes", f));
}

// Only regions with a traced route: a phone that picks a region with nothing to draw is spared
// its map file. Each map file is used only when its SHA-256 matches data/map-files.json.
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
const mapFiles = maps.use.map((id) => [id, join(BAND, bandFileName(manifest, id))]);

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

// The map: style layers from the repo; the library, font and map file from the local cache
// (see site/map/README.md for why they are not committed). All copied as they are, except the
// dark style, whose greys are tinted to the page's palette (lib/map-tint.mjs).
const VENDOR = join(root, ".cache", "map", "vendor");
const extraFiles = {};
const walk = (base, dir) => {
  for (const e of readdirSync(join(base, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(base, rel);
    else if (!e.name.endsWith(".md")) extraFiles[rel] = readFileSync(join(base, rel));
  }
};
const hasMap = mapFiles.length > 0 && existsSync(VENDOR);
if (hasMap) {
  walk(join(root, "site"), "map");
  walk(join(root, ".cache", "map"), "vendor");
  for (const [id, file] of mapFiles) extraFiles[`map/region-${id}.pmtiles`] = readFileSync(file);
  extraFiles["map/layers-dark.json"] = JSON.stringify(tintDark(JSON.parse(extraFiles["map/layers-dark.json"]))) + "\n";
}

// The two web fonts and their licences, committed under site/fonts/ (see site/fonts/README.md).
// Both must be there; otherwise the page uses system fonts.
const FONT_DIR = join(root, "site", "fonts");
const hasFonts = FONT_FILES.every((p) => existsSync(join(FONT_DIR, p.replace(/^fonts\//, ""))));
const fontFiles = {};
if (hasFonts) {
  for (const p of [...FONT_FILES, ...FONT_LICENCES]) {
    const file = join(FONT_DIR, p.replace(/^fonts\//, ""));
    if (existsSync(file)) fontFiles[p] = readFileSync(file);
  }
}

// The commit this build came from (see resolveCommit).
const git = (...args) => {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return r.error || r.status !== 0 ? null : r.stdout.trim();
};
const commit = resolveCommit({ env: process.env, git });
const sha = commit.sha;

const plan = planBuild({
  siteFiles, libFiles, routeFeatures, extraFiles, fontFiles,
  driveTimes: existsSync(join(root, "data", "drive-times.json")) ? JSON.parse(read("data", "drive-times.json")) : undefined,
  closures: existsSync(join(root, "data", "closures.json")) ? JSON.parse(read("data", "closures.json")) : undefined,
  model,
  edition: model.edition,
  builtIso: new Date().toISOString(),
  commit,
  flags,
  preview,
});
writeBuild(plan, join(root, "dist"));
const bytes = [...plan.files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0);
console.log(`dist/: ${plan.files.size} files, ${(bytes / 1048576).toFixed(1)} MB, version ${plan.version}`);
for (const n of maps.notices) console.log(n);
if (mapFiles.length > 0 && !hasMap) console.log("no map library in .cache/map/vendor/: built without the map (fetch it: node scripts/fetch-map.mjs)");
else if (!hasMap) console.log("no map file found: built without the map (fetch it: node scripts/fetch-map.mjs)");
if (!hasFonts) console.log("no fonts found: built without them, the page uses system fonts (see scripts/fetch-fonts.mjs)");
console.log(`commit ${sha ?? "unknown"}${commit.dirty ? " (dirty)" : ""}`);
const onNames = Object.keys(flags).filter((n) => flags[n]);
if (preview) console.log(`preview of pull request ${preview.pr}: --flags ignored`);
console.log(`flags on: ${onNames.length ? onNames.join(", ") : "none"}`);
