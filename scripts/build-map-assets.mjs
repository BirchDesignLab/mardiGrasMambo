// Copies the map library, the tile reader and the font into .cache/map/vendor/, and writes the two
// map style layer files into site/map/. Authoring time only. First run 11-23-26.
//
// Needs, once, under .cache/map/ (not committed; fetched with the developer's yes):
//   npm/maplibre-gl-6.19.0/        npm pack maplibre-gl@6.19.0, unpacked
//   npm/pmtiles-4.5.0/             npm pack pmtiles@4.5.0, unpacked
//   npm/protomaps-basemaps-5.7.2/  npm pack @protomaps/basemaps@5.7.2, unpacked (style generator only)
//   fonts/noto-sans-regular-<range>.pbf  from https://protomaps.github.io/basemaps-assets/fonts/Noto%20Sans%20Regular/<range>.pbf
//
// Usage: node scripts/build-map-assets.mjs
// To move to a newer version: fetch it, change the folder names below, run this, run the tests,
// and look at the map in a browser before committing.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const cache = join(root, ".cache", "map");
const MAPLIBRE = join(cache, "npm", "maplibre-gl-6.19.0", "package");
const PMTILES = join(cache, "npm", "pmtiles-4.5.0", "package");
const BASEMAPS = join(cache, "npm", "protomaps-basemaps-5.7.2", "package");
const FONT = "noto"; // the name the style uses, and the folder under vendor/fonts/

for (const p of [MAPLIBRE, PMTILES, BASEMAPS, join(cache, "fonts")]) {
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
const vendor = join(cache, "vendor");
for (const f of ["maplibre-gl.mjs", "maplibre-gl-worker.mjs", "maplibre-gl.css"]) {
  copy(join(MAPLIBRE, "dist", f), join(vendor, "maplibre", f));
}
copy(join(MAPLIBRE, "LICENSE.txt"), join(vendor, "maplibre", "LICENSE.txt"));
copy(join(PMTILES, "dist", "esm", "index.js"), join(vendor, "pmtiles", "pmtiles.mjs"));
for (const f of readdirSync(join(cache, "fonts")).filter((f) => f.endsWith(".pbf"))) {
  copy(join(cache, "fonts", f), join(vendor, "fonts", FONT, f.replace("noto-sans-regular-", "")));
}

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
