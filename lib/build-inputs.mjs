// Reads everything the build starts from, so the build script and anything that makes a second build
// (the offline drill) read the tree the same way. Node side only.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_LIBS, BROWSER_LIBS, FONT_FILES, FONT_LICENCES } from "./build-site.mjs";
import { featureModules } from "./packs.mjs";
import { tintDark } from "./map-tint.mjs";
import { flat, readModel } from "./data-files.mjs";

const SITE_FILES = ["index.html", "address.js", "theme.js", "app.css", "app.mjs", "map.mjs", "status.mjs", "offline.mjs", "live.mjs", "location-help.mjs", "report.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg", "_headers"];

// Returns what planBuild takes, except the build's own stamp (builtIso, commit) and the map packs, which the
// caller adds. `flags` is name -> boolean (lib/flags.mjs resolveFlags); `preview` is { pr } or undefined.
// mapLibraryFiles is empty when the map library is not in the cache; fontFiles when the fonts are not in the repo.
export function readBuildInputs(root, { flags, preview } = {}) {
  const read = (...p) => readFileSync(join(root, ...p), "utf8");
  const has = (...p) => existsSync(join(root, ...p));
  const source = readModel(root);
  const model = { ...flat(source), ids: source.ids };
  const siteFiles = Object.fromEntries(SITE_FILES.map((n) => [n, read("site", n)]));
  // Icons for the home screen, when the site has them (site/icons/*.png), as bytes.
  const iconDir = join(root, "site", "icons");
  if (existsSync(iconDir)) {
    for (const f of readdirSync(iconDir).filter((f) => f.endsWith(".png")).sort()) siteFiles[`icons/${f}`] = readFileSync(join(iconDir, f));
  }
  const libFiles = Object.fromEntries([...BROWSER_LIBS, ...ADMIN_LIBS].map((n) => [n, read("lib", n)]));
  for (const name of Object.keys(featureModules)) {
    siteFiles[name + ".mjs"] = read("site", name + ".mjs");
    libFiles[name + ".mjs"] = read("lib", name + ".mjs");
  }
  siteFiles["embed.mjs"] = read("site", "embed.mjs");
  const history = {};
  if (has("data", "routes", "history")) {
    for (const file of readdirSync(join(root, "data", "routes", "history")).sort()) {
      const match = /^([a-z0-9-]+)\.(\d{4})\.geojson$/i.exec(file);
      if (match) (history[match[1]] ??= {})[match[2]] = JSON.parse(read("data", "routes", "history", file));
    }
  }
  const routeFeatures = {};
  for (const f of readdirSync(join(root, "data", "routes")).filter((f) => f.endsWith(".geojson")).sort()) {
    routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read("data", "routes", f));
  }

  // The map's style layers from the repo; the library and its font from the local cache (see
  // site/map/README.md for why they are not committed). Copied as they are, except the dark style,
  // whose greys are tinted to the page's palette (lib/map-tint.mjs). The build uses them only with a map pack.
  const mapLibraryFiles = {};
  const walk = (base, dir) => {
    for (const e of readdirSync(join(base, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(base, rel);
      else if (!e.name.endsWith(".md")) mapLibraryFiles[rel] = readFileSync(join(base, rel));
    }
  };
  if (has(".cache", "map", "vendor")) {
    walk(join(root, "site"), "map");
    walk(join(root, ".cache", "map"), "vendor");
    mapLibraryFiles["map/layers-dark.json"] = JSON.stringify(tintDark(JSON.parse(mapLibraryFiles["map/layers-dark.json"]))) + "\n";
  }

  // The two web fonts and their licences, committed under site/fonts/ (see site/fonts/README.md).
  // Both must be there; otherwise the page uses system fonts.
  const fontDir = join(root, "site", "fonts");
  const fontFiles = {};
  if (FONT_FILES.every((p) => existsSync(join(fontDir, p.replace(/^fonts\//, ""))))) {
    for (const p of [...FONT_FILES, ...FONT_LICENCES]) {
      const file = join(fontDir, p.replace(/^fonts\//, ""));
      if (existsSync(file)) fontFiles[p] = readFileSync(file);
    }
  }

  return {
    flagWords: JSON.parse(read("data", "flags.json")).flags,
    siteFiles, libFiles, routeFeatures, history, mapLibraryFiles, fontFiles, model, flags, preview,
    edition: model.edition,
    driveTimes: has("data", "drive-times.json") ? JSON.parse(read("data", "drive-times.json")) : undefined,
    closures: has("data", "closures.json") ? JSON.parse(read("data", "closures.json")) : undefined,
    watch: has("data", "watch.json") ? JSON.parse(read("data", "watch.json")) : undefined,
  };
}
