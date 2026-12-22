// The box of map a route gets, and the style of the streets under it. Pure: no map library here.
// Coordinates are [longitude, latitude].


const KM_PER_DEG = 111.32;

// A box around the line, padded by padKm on every side: [[west, south], [east, north]].
export function routeBounds(coords, padKm = 0) {
  let w = 180, e = -180, s = 90, n = -90;
  for (const [lon, lat] of coords) {
    w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  const dLat = padKm / KM_PER_DEG;
  const dLon = padKm / (KM_PER_DEG * Math.cos((((s + n) / 2) * Math.PI) / 180));
  return [[w - dLon, s - dLat], [e + dLon, n + dLat]];
}

// The box of map a route gets: the padded box, grown about its centre until it is at least
// TALL times as high as wide and at least WIDE times as wide as high. A map can never show
// more than this box, so without the growing a long east-west route could not be seen whole
// on an upright phone, nor a north-south one on a wide screen. The map file is cut to these
// same boxes (scripts/build-map-extract.mjs), so the map never shows a place it has no data for.
export const MAP_PAD_KM = 1.5;
const TALL = 1.25;
const WIDE = 1.6;

export function routeBox(coords, padKm = MAP_PAD_KM) {
  const [[w, s], [e, n]] = routeBounds(coords, padKm);
  const kmPerLon = KM_PER_DEG * Math.cos((((s + n) / 2) * Math.PI) / 180);
  const wide = (e - w) * kmPerLon;
  const high = (n - s) * KM_PER_DEG;
  const H = Math.max(high, wide * TALL);
  const W = Math.max(wide, high * WIDE);
  const cx = (w + e) / 2;
  const cy = (s + n) / 2;
  return [[cx - W / 2 / kmPerLon, cy - H / 2 / KM_PER_DEG], [cx + W / 2 / kmPerLon, cy + H / 2 / KM_PER_DEG]];
}

// The whole map style: the base layers over one vector source, plus where the font lives.
export function mapStyle({ baseLayers, glyphs, tilesUrl, attribution }) {
  return {
    version: 8,
    glyphs,
    sources: { basemap: { type: "vector", url: tilesUrl, attribution } },
    layers: baseLayers,
  };
}
