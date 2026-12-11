// What .cache/map/vendor/ holds and where each file comes from. Pure. Used by
// scripts/build-map-assets.mjs and scripts/fetch-map.mjs, so both write the same files.
import { join } from "node:path";

// The map library and the tile reader, at the versions data/map-files.json pins by integrity.
export const MAP_LIBS = { "maplibre-gl": "6.19.0", pmtiles: "4.5.0" };

// The Noto Sans Regular glyph ranges the street names need, as .cache/map/fonts/noto-sans-regular-<range>.pbf.
export const GLYPH_RANGES = ["0-255", "256-511", "8192-8447"];
export const glyphFile = (range) => `noto-sans-regular-${range}.pbf`;

export const MAP_FONT = "noto"; // the name the map style uses, and the folder under vendor/fonts/

// Where npm's tarball for a package unpacks to (it holds one package/ folder).
export const packageDir = (cacheDir, name) => join(cacheDir, "npm", `${name}-${MAP_LIBS[name]}`, "package");

// [from, to] pairs, both absolute under cacheDir.
export function vendorCopies(cacheDir) {
  const vendor = join(cacheDir, "vendor");
  const maplibre = packageDir(cacheDir, "maplibre-gl");
  return [
    ...["maplibre-gl.mjs", "maplibre-gl-worker.mjs", "maplibre-gl.css"].map((f) => [join(maplibre, "dist", f), join(vendor, "maplibre", f)]),
    [join(maplibre, "LICENSE.txt"), join(vendor, "maplibre", "LICENSE.txt")],
    [join(packageDir(cacheDir, "pmtiles"), "dist", "esm", "index.js"), join(vendor, "pmtiles", "pmtiles.mjs")],
    ...GLYPH_RANGES.map((r) => [join(cacheDir, "fonts", glyphFile(r)), join(vendor, "fonts", MAP_FONT, `${r}.pbf`)]),
  ];
}
