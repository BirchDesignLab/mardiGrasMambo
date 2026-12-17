// Cuts a region's map source: a vector map file covering a band around every traced route. The build
// cuts each route group's map pack from it (lib/map-cut.mjs); the source itself is not shipped.
// Authoring time only; the page never runs this. First run 11-23-26, with the developer's yes
// for the downloads.
//
// Needs, once (all under .cache/map/, which is not committed):
//   1. The map-cutting tool: the go-pmtiles release for this machine from
//      https://github.com/protomaps/go-pmtiles/releases (1.31.2 was used), unzipped to .cache/map/tool/
//   2. A network connection: the tool reads only the tiles it needs from the daily world build.
//
// Usage: node scripts/build-map-extract.mjs <build> [maxzoom] [padKm] [--region <id>] [--box s,w,n,e]
//   <build> is a daily build name such as 20261123 (list: https://build-metadata.protomaps.dev/builds.json)
//   --region: one region's routes (data/regions/<id>); the Coast when none is given.
//   --box: cut this box as well, for a region with no traced routes yet.
// Writes .cache/map/band/region-<id>.geojson and .cache/map/band/region-<id>-z<maxzoom>.pmtiles and
// prints the size. Publish it with scripts/maps/release-maps.mjs.
// Measured 11-23-26, 17 routes, 1.5 km pad, boxes grown to fit upright and wide screens:
// 7.1 MB at zoom 15. (Tight boxes were 6.1 MB, but a long route could not be seen whole.)
// Map data: (c) OpenStreetMap contributors, through the Protomaps basemap build.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { routeBox, MAP_PAD_KM } from "../lib/map-data.mjs";
import { regionOfGroups, routesForRegion } from "../lib/map-coverage.mjs";
import { groupsOf } from "../lib/region-split.mjs";

const root = new URL("../", import.meta.url);
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const region = flag("--region") ?? "ms-coast";
const box = flag("--box")?.split(",").map(Number) ?? null;
const [build, maxzoom = "15", padKm = String(MAP_PAD_KM)] = argv;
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

const model = flat(readModel(fileURLToPath(root)));
const { regions } = model;
if (!regions[region]) { console.error(`no region ${region} in data/regions/`); process.exit(1); }
const routesDir = new URL("data/routes/", root);
const routeFeatures = Object.fromEntries(readdirSync(routesDir)
  .filter((f) => f.endsWith(".geojson"))
  .map((f) => {
    const feature = JSON.parse(readFileSync(new URL(f, routesDir), "utf8"));
    return [feature.properties.group, feature];
  }));
const regionOfGroup = regionOfGroups(model.events.flatMap((event) =>
  groupsOf(event).map((group) => ({ region: event.region, route: { group } }))));
const features = Object.values(routesForRegion({ routeFeatures, regions, regionOfGroup, region }));
if (features.length === 0 && !box) {
  console.error(`no traced routes in ${region}; give --box s,w,n,e to cut an area anyway`);
  process.exit(1);
}

const outDir = new URL(".cache/map/band/", root);
mkdirSync(outDir, { recursive: true });
const bandFile = new URL(`region-${region}.geojson`, outDir);
const band = bandFor(features, Number(padKm));
if (box) {
  const [s, w, n, e] = box;
  band.geometry.coordinates.push([[[w, s], [e, s], [e, n], [w, n], [w, s]]]);
}
writeFileSync(bandFile, JSON.stringify(band));

const tool = fileURLToPath(new URL(`.cache/map/tool/pmtiles${process.platform === "win32" ? ".exe" : ""}`, root));
const outFile = fileURLToPath(new URL(`region-${region}-z${maxzoom}.pmtiles`, outDir));
execFileSync(tool, [
  "extract", `https://build.protomaps.com/${build}.pmtiles`, outFile,
  `--region=${fileURLToPath(bandFile)}`, `--maxzoom=${maxzoom}`,
], { stdio: ["ignore", "ignore", "inherit"] });

const mb = statSync(outFile).size / 1048576;
console.log(`${region}: ${features.length} routes${box ? " and a box" : ""}, pad ${(padKm / 1.609344).toFixed(1)} miles, zoom ${maxzoom}: ${mb.toFixed(1)} MB`);
if (mb > 25) console.log("over 25 MiB: too big for one file on the free host; lower the zoom or the pad");
