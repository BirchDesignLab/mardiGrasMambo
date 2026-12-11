// Checks that each traced route's map box sits inside its region's map file. Pure.
import { MAP_PAD_KM, routeBox } from "./map-data.mjs";

const GRID = 9;
const TOLERANCE = 1e-6;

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
