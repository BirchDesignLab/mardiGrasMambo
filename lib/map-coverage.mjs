// Checks that each traced route's map box sits inside its region's map file. Pure.
import { MAP_PAD_KM, routeBox } from "./map-data.mjs";
import { regionOfLine } from "./region-files.mjs";

const GRID = 9;
const TOLERANCE = 1e-6;

// route group -> region, from the parades. A group seen in two regions throws (it would otherwise
// take whichever came last); the same group in one region many times is fine.
export function regionOfGroups(parades) {
  const out = {};
  for (const p of parades) {
    const group = p.route?.group;
    if (!group) continue;
    if (group in out && out[group] !== p.region) throw new Error(`route group ${group} is in two regions: ${out[group]} and ${p.region}`);
    out[group] = p.region;
  }
  return out;
}

// Select routes the same way the build assigns map bands: by the region of parades using each
// group. An unreferenced route has no parade region, so retain the line-middle fallback.
export function routesForRegion({ routeFeatures, regions, regionOfGroup, region }) {
  return Object.fromEntries(Object.entries(routeFeatures).filter(([group, feature]) =>
    (regionOfGroup[group] ?? regionOfLine(feature.geometry.coordinates, regions)) === region));
}

// The [west, south, east, north] boxes of a band file, as scripts/build-map-extract.mjs writes it.
export function bandBoxes(geojson) {
  const geoms = geojson.type === "FeatureCollection" ? geojson.features.map((f) => f.geometry) : [geojson.geometry ?? geojson];
  const boxes = [];
  for (const g of geoms) {
    const polygons = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    for (const [outer] of polygons) {
      const lons = outer.map((p) => p[0]);
      const lats = outer.map((p) => p[1]);
      boxes.push([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)]);
    }
  }
  return boxes;
}

const inside = (boxes, lon, lat) =>
  boxes.some(([w, s, e, n]) => lon >= w - TOLERANCE && lon <= e + TOLERANCE && lat >= s - TOLERANCE && lat <= n + TOLERANCE);

// Groups whose map box has a point (of a 9 by 9 grid, corners included) outside every band box of
// their region. A region with no band shows words only, so its groups are skipped.
export function routesOffMap({ routeFeatures, regionOfGroup, bandsByRegion }) {
  const off = [];
  for (const [group, feature] of Object.entries(routeFeatures)) {
    const region = regionOfGroup[group];
    const boxes = bandsByRegion[region];
    if (!boxes) continue;
    const [[w, s], [e, n]] = routeBox(feature.geometry.coordinates, MAP_PAD_KM);
    let outside = 0;
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        if (!inside(boxes, w + ((e - w) * i) / (GRID - 1), s + ((n - s) * j) / (GRID - 1))) outside++;
      }
    }
    if (outside > 0) off.push({ group, region, outside });
  }
  return off;
}
