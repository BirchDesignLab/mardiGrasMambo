// Copies the map library, the tile reader and the font into .cache/map/vendor/ (the same files
// scripts/fetch-map.mjs writes, from lib/map-vendor.mjs), and writes the two map style layer files
// into site/map/. Authoring time only. First run 11-23-26.
//
// Needs, once, under .cache/map/ (not committed; scripts/fetch-map.mjs fetches the first two and the glyphs):
//   npm/maplibre-gl-6.19.0/        npm pack maplibre-gl@6.19.0, unpacked
//   npm/pmtiles-4.5.0/             npm pack pmtiles@4.5.0, unpacked
//   npm/protomaps-basemaps-5.7.2/  npm pack @protomaps/basemaps@5.7.2, unpacked (style generator only)
//   fonts/noto-sans-regular-<range>.pbf  from https://protomaps.github.io/basemaps-assets/fonts/Noto%20Sans%20Regular/<range>.pbf
//
// Usage: node scripts/build-map-assets.mjs
// To move to a newer version: fetch it, change MAP_LIBS in lib/map-vendor.mjs (and the basemaps
// folder below), run this, run the tests, look at the map in a browser, then run
// scripts/maps/release-maps.mjs so data/map-files.json pins the new versions.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join } from "node:path";
import { MAP_FONT as FONT, packageDir, vendorCopies } from "../lib/map-vendor.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const cache = join(root, ".cache", "map");
const BASEMAPS = join(cache, "npm", "protomaps-basemaps-5.7.2", "package");

for (const p of [packageDir(cache, "maplibre-gl"), packageDir(cache, "pmtiles"), BASEMAPS, join(cache, "fonts")]) {
  if (!existsSync(p)) {
    console.error(`missing ${p}: see the top of this script`);
    process.exit(1);
  }
}

const copy = (from, to) => {
  mkdirSync(join(to, ".."), { recursive: true });
  copyFileSync(from, to);
};

// Kept out of the repo: the library's licence text names individuals, and this repo names none.
// The build copies these into dist/, licence text included, as the licences ask.
for (const [from, to] of vendorCopies(cache)) copy(from, to);

// The style: the basemap's own layers, cut down to what works with one font and no icon sheet.
const { layers, namedFlavor } = await import(pathToFileURL(join(BASEMAPS, "dist", "esm", "index.js")).href);
const ICON_KEYS = /^icon-/;

function simplify(list) {
  const out = [];
  for (const layer of list) {
    const layout = { ...(layer.layout ?? {}) };
    const hadIcon = "icon-image" in layout;
    for (const k of Object.keys(layout)) if (ICON_KEYS.test(k)) delete layout[k];
    if (hadIcon && !("text-field" in layout)) continue; // an icon-only layer has nothing left to draw
    if ("text-font" in layout) layout["text-font"] = [FONT];
    const paint = { ...(layer.paint ?? {}) };
    for (const k of Object.keys(paint)) if (ICON_KEYS.test(k)) delete paint[k];
    out.push({ ...layer, layout, paint });
  }
  return out;
}

mkdirSync(join(root, "site", "map"), { recursive: true });
for (const flavor of ["light", "dark"]) {
  const list = simplify(layers("basemap", namedFlavor(flavor), { lang: "en" }));
  writeFileSync(join(root, "site", "map", `layers-${flavor}.json`), JSON.stringify(list) + "\n");
  console.log(`${flavor}: ${list.length} layers`);
}
console.log("copied the map library, the tile reader and the font into .cache/map/vendor/");
