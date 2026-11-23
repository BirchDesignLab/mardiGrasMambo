// Cuts the offline map: a small vector map file covering a band around every traced route.
// Authoring time only; the page never runs this. First run 11-23-26, with the developer's yes
// for the downloads.
//
// Needs, once (all under .cache/map/, which is not committed):
//   1. The map-cutting tool: the go-pmtiles release for this machine from
//      https://github.com/protomaps/go-pmtiles/releases (1.31.2 was used), unzipped to .cache/map/tool/
//   2. A network connection: the tool reads only the tiles it needs from the daily world build.
//
// Usage: node scripts/build-map-extract.mjs <build> [maxzoom] [padKm]
//   <build> is a daily build name such as 20261123 (list: https://build-metadata.protomaps.dev/builds.json)
// Writes .cache/map/band/band.geojson and .cache/map/band/band-z<maxzoom>.pmtiles and prints the size.
// Measured 11-23-26, 17 routes, 1.5 km pad, boxes grown to fit upright and wide screens:
// 7.1 MB at zoom 15. (Tight boxes were 6.1 MB, but a long route could not be seen whole.)
// Map data: (c) OpenStreetMap contributors, through the Protomaps basemap build.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { routeBox, MAP_PAD_KM } from "../lib/map-data.mjs";

const root = new URL("../", import.meta.url);
const [build, maxzoom = "15", padKm = String(MAP_PAD_KM)] = process.argv.slice(2);
if (!/^\d{8}$/.test(build ?? "")) {
  console.error("usage: node scripts/build-map-extract.mjs <build, e.g. 20261123> [maxzoom] [padKm]");
  process.exit(1);
}

// One box per route (see routeBox). Boxes may overlap; the tool takes their union.
function bandFor(features, pad) {
  const boxes = features.map((f) => {
    const [[w, s], [e, n]] = routeBox(f.geometry.coordinates, pad);
    return [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
  });
  return { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: boxes } };
}

const routesDir = new URL("data/routes/", root);
const features = readdirSync(routesDir)
  .filter((f) => f.endsWith(".geojson"))
  .map((f) => JSON.parse(readFileSync(new URL(f, routesDir), "utf8")));

const outDir = new URL(".cache/map/band/", root);
mkdirSync(outDir, { recursive: true });
const bandFile = new URL("band.geojson", outDir);
writeFileSync(bandFile, JSON.stringify(bandFor(features, Number(padKm))));

const tool = fileURLToPath(new URL(`.cache/map/tool/pmtiles${process.platform === "win32" ? ".exe" : ""}`, root));
const outFile = fileURLToPath(new URL(`band-z${maxzoom}.pmtiles`, outDir));
execFileSync(tool, [
  "extract", `https://build.protomaps.com/${build}.pmtiles`, outFile,
  `--region=${fileURLToPath(bandFile)}`, `--maxzoom=${maxzoom}`,
], { stdio: ["ignore", "ignore", "inherit"] });

const mb = statSync(outFile).size / 1048576;
console.log(`${features.length} routes, pad ${padKm} km, zoom ${maxzoom}: ${mb.toFixed(1)} MB`);
if (mb > 25) console.log("over 25 MiB: too big for one file on the free host; lower the zoom or the pad");
