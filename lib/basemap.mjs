// An offline street map made from OpenStreetMap data around the traced routes (authoring time only).
// Pure functions: scripts/offline-basemap.mjs asks the map service and writes the layers.
// Coordinates are [longitude, latitude]. Map data: (c) OpenStreetMap contributors, Open Database License.

// The Overpass query for streets, tram lines, water and parks inside a [south, west, north, east] box.
export function basemapQuery(bbox) {
  const [s, w, n, e] = bbox.map((x) => x.toFixed(6));
  const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:90];(way["highway"]["highway"!~"^(footway|path|steps|track|corridor|pedestrian|bridleway|proposed|construction)$"]${b};way["railway"~"^(tram|light_rail)$"]${b};way["natural"="water"]${b};way["waterway"="riverbank"]${b};way["leisure"~"^(park|playground|pitch)$"]${b};);out geom tags;`;
}

const isClosed = (g) => g.length > 3 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;

// Which layer a way belongs to, or null.
export function basemapKind(t = {}) {
  if (t.natural === "water" || t.waterway === "riverbank") return "water";
  if (t.leisure) return "parks";
  if (t.railway) return "tram";
  if (t.highway) return "streets";
  return null;
}

// Four layers (streets, tram, water, parks) as GeoJSON collections, each way once.
export function basemapLayers(elements) {
  const out = { streets: [], tram: [], water: [], parks: [] };
  const seen = new Set();
  for (const el of elements) {
    if (el.type !== "way" || !el.geometry || seen.has(el.id)) continue;
    const kind = basemapKind(el.tags);
    if (!kind) continue;
    seen.add(el.id);
    const ring = el.geometry.map((p) => [p.lon, p.lat]);
    const area = kind === "water" || kind === "parks";
    if (area && !isClosed(el.geometry)) continue;
    const props = { osm: el.id, name: el.tags.name ?? null, kind: el.tags.highway ?? el.tags.railway ?? el.tags.leisure ?? "water" };
    out[kind].push({ type: "Feature", properties: props, geometry: area ? { type: "Polygon", coordinates: [ring] } : { type: "LineString", coordinates: ring } });
  }
  return Object.fromEntries(Object.entries(out).map(([k, f]) => [k, { type: "FeatureCollection", features: f }]));
}

// Several boxes that overlap are asked once each; this merges the answers' elements by way id.
export const mergeElements = (lists) => [...new Map(lists.flat().map((e) => [`${e.type}/${e.id}`, e])).values()];
