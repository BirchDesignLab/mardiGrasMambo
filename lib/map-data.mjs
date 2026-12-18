// What the map draws for one route, worked out from its line. Pure: no map library here.
// Coordinates are [longitude, latitude].

import { distanceWords } from "./distance-words.mjs";
import { isLoop } from "./map-legend.mjs";
import { legSpans, R, METRES_PER_MILE } from "./along.mjs";
import { insideBoxedIn, sideOfRoute } from "./boxed-in.mjs";

const KM_PER_DEG = 111.32;
const rad = (d) => (d * Math.PI) / 180;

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

export function inBounds([[w, s], [e, n]], lon, lat) {
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

// The line and its end marks as one GeoJSON collection. A loop gets one mark, not two on top of
// each other. `kind` is "line", "start", "end" or "start-end"; marks carry the label to show.
export function routeMarks(feature) {
  const coords = feature.geometry.coordinates;
  const point = (kind, label, c) => ({ type: "Feature", properties: { kind, label }, geometry: { type: "Point", coordinates: c } });
  const features = [{ type: "Feature", properties: { kind: "line" }, geometry: { type: "LineString", coordinates: coords } }];
  if (isLoop(coords)) {
    features.push(point("start-end", "Start and end", coords[0]));
  } else {
    features.push(point("start", "Start", coords[0]), point("end", "End", coords.at(-1)));
  }
  return { type: "FeatureCollection", features };
}

// Map layers for the route, drawn over the base map. `source` is the id of the routeMarks source,
// `font` the style's font name. Arrows only where the direction is known.
export function routeLayers({ source, font, directionKnown, dark }) {
  const line = dark ? "#ffd23f" : "#6a1b9a";
  const halo = dark ? "#111111" : "#ffffff";
  const isKind = (...kinds) => ["in", ["get", "kind"], ["literal", kinds]];
  const layers = [
    { id: "route-casing", type: "line", source, filter: isKind("line"),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": halo, "line-width": 9 } },
    { id: "route-line", type: "line", source, filter: isKind("line"),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": line, "line-width": 5 } },
  ];
  if (directionKnown !== false) {
    layers.push({ id: "route-arrows", type: "symbol", source, filter: isKind("line"),
      layout: { "symbol-placement": "line", "symbol-spacing": 90, "text-field": ">", "text-font": [font], "text-size": 22,
        "text-keep-upright": false, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": line, "text-halo-color": halo, "text-halo-width": 3 } });
  }
  layers.push(
    { id: "route-start", type: "circle", source, filter: isKind("start", "start-end"),
      paint: { "circle-radius": 8, "circle-color": "#1a7f37", "circle-stroke-color": halo, "circle-stroke-width": 3 } },
    { id: "route-end", type: "circle", source, filter: isKind("end"),
      paint: { "circle-radius": 8, "circle-color": "#b00020", "circle-stroke-color": halo, "circle-stroke-width": 3 } },
    { id: "route-labels", type: "symbol", source, filter: isKind("start", "end", "start-end"),
      layout: { "text-field": ["get", "label"], "text-font": [font], "text-size": 14, "text-offset": [0, 1.2], "text-anchor": "top", "text-allow-overlap": true },
      paint: { "text-color": dark ? "#ffffff" : "#111111", "text-halo-color": halo, "text-halo-width": 2 } },
  );
  return layers;
}

// The boxed-in streets (lib/boxed-in-build.mjs), a wide translucent orange line drawn under the
// walk rings and the route. `source` holds the streets as a GeoJSON collection.
// Flat ends: a street that stops at the route ends on the route, not in a dot past it.
// The shortest-wait and most-time bands (first and last stretch, as `kind` "first" and "last"),
// wide and pale, under the route.
export function waitLayers({ source, dark }) {
  return [
    { id: "wait-bands", type: "line", source,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["match", ["get", "kind"], "first", dark ? "#69f0ae" : "#2e7d32", dark ? "#64b5f6" : "#1565c0"], "line-width": 18, "line-opacity": 0.5 } },
  ];
}

export function boxedInLayers({ source, dark }) {
  return [
    { id: "boxed-in-streets", type: "line", source,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": dark ? "#ff9f43" : "#e65100", "line-width": 12, "line-opacity": 0.5 } },
  ];
}

// The drawn closures (parkingInfo's closures.shapes) as one GeoJSON collection: stretches as
// lines, corners as points. Null when there is nothing to draw.
export function closureMarks(shapes) {
  const features = [];
  for (const s of Array.isArray(shapes) ? shapes : []) {
    for (const c of s.lines ?? []) features.push({ type: "Feature", properties: { kind: "stretch", id: s.id }, geometry: { type: "LineString", coordinates: c } });
    for (const c of s.points ?? []) features.push({ type: "Feature", properties: { kind: "corner", id: s.id }, geometry: { type: "Point", coordinates: c } });
  }
  return features.length === 0 ? null : { type: "FeatureCollection", features };
}

// Closed or narrowed streets the city posted: a red dashed line, and a small red circle with a
// ring for a corner. Drawn above the boxed-in streets and below the route.
export function closureLayers({ source, dark }) {
  const red = dark ? "#ff6b6b" : "#b00020";
  const ring = dark ? "#111111" : "#ffffff";
  return [
    { id: "closure-lines", type: "line", source, filter: ["==", ["get", "kind"], "stretch"],
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": red, "line-width": 4, "line-dasharray": [2, 1.5] } },
    { id: "closure-corners", type: "circle", source, filter: ["==", ["get", "kind"], "corner"],
      paint: { "circle-radius": 5, "circle-color": red, "circle-stroke-color": ring, "circle-stroke-width": 2 } },
  ];
}

// The parking lots (properties.lots) as points, each with its name. Null when there are none.
export function lotMarks(feature) {
  const list = feature.properties?.lots?.list;
  if (!Array.isArray(list) || list.length === 0) return null;
  return { type: "FeatureCollection", features: list.map((l) => ({
    type: "Feature", properties: { label: l.name || "", id: l.id }, geometry: { type: "Point", coordinates: l.at },
  })) };
}

// A small blue square with a white P (the image "lot-square", drawn by site/map.mjs in the page's
// ring blue, with a ring of the same blue in dark mode) and the name from zoom 15.
export function lotLayers({ source, font, dark }) {
  const blue = dark ? "#8ecbff" : "#0b5c8a";
  const halo = dark ? "#111111" : "#ffffff";
  return [
    { id: "lot-squares", type: "symbol", source,
      layout: { "icon-image": "lot-square", "icon-allow-overlap": true, "icon-ignore-placement": true } },
    { id: "lot-labels", type: "symbol", source, minzoom: 15, filter: ["!=", ["get", "label"], ""],
      layout: { "text-field": ["get", "label"], "text-font": [font], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": blue, "text-halo-color": halo, "text-halo-width": 2 } },
  ];
}

// The places to sit (properties.sitDown) as points: parks, squares and plazas with their names,
// benches without. Null when there are none.
export function sitDownMarks(feature) {
  const s = feature.properties?.sitDown;
  const point = (kind, label, at) => ({ type: "Feature", properties: { kind, label }, geometry: { type: "Point", coordinates: at } });
  const features = [
    ...(Array.isArray(s?.places) ? s.places : []).map((p) => point("place", p.name, p.at)),
    ...(Array.isArray(s?.benches) ? s.benches : []).map((b) => point("bench", "", b.at)),
  ];
  return features.length === 0 ? null : { type: "FeatureCollection", features };
}

// Small green dots for the places to sit, the named ones labeled. Drawn over the route.
export function sitDownLayers({ source, font, dark }) {
  const green = dark ? "#7ee2a8" : "#1a7f37";
  const halo = dark ? "#111111" : "#ffffff";
  return [
    { id: "sit-dots", type: "circle", source,
      paint: { "circle-radius": ["match", ["get", "kind"], "bench", 3, 5], "circle-color": green, "circle-stroke-color": halo, "circle-stroke-width": 2 } },
    { id: "sit-labels", type: "symbol", source, filter: ["==", ["get", "kind"], "place"],
      layout: { "text-field": ["get", "label"], "text-font": [font], "text-size": 12, "text-offset": [0, -1], "text-anchor": "bottom", "text-optional": true },
      paint: { "text-color": green, "text-halo-color": halo, "text-halo-width": 2 } },
  ];
}

// Walk rings (lib/walk-rings.mjs), drawn under the route: a thin dashed line per ring, and its
// label ("5 min walk (estimate)") repeated along it so the word is on the map itself.
export function ringLayers({ source, font, dark }) {
  const line = dark ? "#8ecbff" : "#0b5c8a";
  const halo = dark ? "#111111" : "#ffffff";
  return [
    { id: "ring-lines", type: "line", source,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": line, "line-width": 1.5, "line-dasharray": [3, 3] } },
    { id: "ring-labels", type: "symbol", source,
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": ["get", "label"], "text-font": [font], "text-size": 12,
        "text-keep-upright": true, "text-allow-overlap": false },
      paint: { "text-color": line, "text-halo-color": halo, "text-halo-width": 2 } },
  ];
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

// What to say about a position reading. Accuracy is the phone's own figure, in metres (said in feet).
export function positionNote({ inside, accuracy, where }) {
  if (!inside) return "You are outside this map. Your position is not shown.";
  const m = Math.round(accuracy);
  const base = Number.isFinite(m) && m > 0
    ? `Your position, as your phone reports it, good to ${distanceWords(m)}. It never leaves your phone.`
    : "Your position, as your phone reports it. It never leaves your phone.";
  return where ? `${base} ${where}` : base;
}

// The part of the line between fromMiles and toMiles along it, as a list of [lon, lat]. Miles are
// scaled to the line the same way the legs are, so a stretch matches the legs' words. Clamped to the ends.
export function sliceAlong(coords, legs, fromMiles, toMiles) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const lat0 = rad((coords[i][1] + coords[i - 1][1]) / 2);
    cum.push(cum[i - 1] + Math.hypot(rad(coords[i][0] - coords[i - 1][0]) * R * Math.cos(lat0), rad(coords[i][1] - coords[i - 1][1]) * R));
  }
  const run = cum.at(-1);
  const spans = legSpans(legs);
  const legTotal = spans.length ? spans.at(-1).to : 0;
  const metres = (m) => Math.min(run, Math.max(0, legTotal > 0 ? (m / legTotal) * run : m * METRES_PER_MILE));
  const at = (m) => {
    let i = cum.findIndex((c, k) => k > 0 && c >= m);
    if (i < 1) i = coords.length - 1;
    const len = cum[i] - cum[i - 1];
    const t = len === 0 ? 0 : (m - cum[i - 1]) / len;
    return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])];
  };
  const a = metres(Math.min(fromMiles, toMiles));
  const b = metres(Math.max(fromMiles, toMiles));
  return [at(a), ...coords.filter((_, k) => cum[k] > a && cum[k] < b), at(b)];
}

// The sentence for a position inside the map: on a boxed-in street, else how far and which way
// from the route. In feet and miles (lib/distance-words.mjs).
export function whereNote(streets, routeCoords, position) {
  if (insideBoxedIn(streets, routeCoords, position)) {
    return "You look to be on a boxed-in street: you cannot drive out until the route reopens. An estimate.";
  }
  const { metres, compass } = sideOfRoute(routeCoords, position);
  const rounded = Math.round(metres / 50) * 50;
  if (compass === "" || rounded === 0) return "You are on the route.";
  return `You are ${distanceWords(metres)} ${compass} of the route.`;
}
