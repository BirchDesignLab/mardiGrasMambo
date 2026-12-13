// The map on a parade page. Thin glue over the map library; what gets drawn is decided in
// lib/map-data.mjs. Loaded only when a parade with a route line is opened.
import { routeBounds, routeBox, inBounds, routeMarks, routeLayers, ringLayers, boxedInLayers, closureMarks, closureLayers, lotMarks, lotLayers, sitDownMarks, sitDownLayers, waitLayers, mapStyle, positionNote } from "./lib/map-data.mjs";
import { waitStretches } from "./lib/view-model.mjs";
import { sliceAlong } from "./lib/along.mjs";
import { isNoFix, isSlow } from "./lib/location-help.mjs";
import { showLocationHelp } from "./location-help.mjs";
import { whereNote } from "./lib/boxed-in.mjs";
import { walkRings, RING_MINUTES } from "./lib/walk-rings.mjs";

const FONT = "noto";
const CREDIT = '<a href="https://www.openstreetmap.org/copyright" rel="noopener">&copy; OpenStreetMap contributors</a>';
const here = (path) => new URL(path, import.meta.url).href;

let shared = null; // the library and the style layers, loaded once per visit
const packs = new Map(); // route group -> its map file, added to the library once

async function loadShared() {
  const [maplibre, pmtiles] = await Promise.all([
    import("./vendor/maplibre/maplibre-gl.mjs"),
    import("./vendor/pmtiles/pmtiles.mjs"),
  ]);
  const protocol = new pmtiles.Protocol();
  maplibre.addProtocol("pmtiles", protocol.tile);
  if (!document.querySelector("link[data-map-css]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = here("vendor/maplibre/maplibre-gl.css");
    link.dataset.mapCss = "";
    document.head.appendChild(link);
  }
  const layers = {};
  return { maplibre, pmtiles, protocol, layers };
}

// Each route group has its own map file, the pack build.json names (map/g/<group>.<hash8>.pmtiles).
// The whole file is held in memory, so no part of it is asked for again and it reads the same with
// or without a signal.
async function loadPack(group, path) {
  if (packs.has(group)) return packs.get(group);
  const res = await fetch(here(path));
  if (!res.ok) throw new Error("no map file");
  const bytes = await res.arrayBuffer();
  const key = `pack-${group}`;
  shared.protocol.add(new shared.pmtiles.PMTiles({
    getKey: () => key,
    getBytes: async (offset, length) => ({ data: bytes.slice(offset, offset + length) }),
  }));
  packs.set(group, key);
  return key;
}

async function baseLayers(dark) {
  const key = dark ? "dark" : "light";
  if (!shared.layers[key]) {
    const res = await fetch(here(`map/layers-${key}.json`));
    if (!res.ok) throw new Error("no map style");
    shared.layers[key] = await res.json();
  }
  return shared.layers[key];
}

function dot(className, label) {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  return el;
}

// The lot icon: a blue square with a white P; in dark mode the same blue also rings it.
function lotImage(dark) {
  const size = 40;
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#0b5c8a";
  g.fillRect(3, 3, size - 6, size - 6);
  g.lineWidth = 3;
  g.strokeStyle = dark ? "#8ecbff" : "#ffffff";
  g.strokeRect(2, 2, size - 4, size - 4);
  g.fillStyle = "#ffffff";
  g.font = "bold 24px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("P", size / 2, size / 2 + 1);
  return g.getImageData(0, 0, size, size);
}

function carMark(label) {
  const el = dot("map-car", label);
  el.textContent = "Car";
  return el;
}

const MIN_RING_PX = 22;

// The accuracy ring as a point with its radius in screen pixels at each whole zoom, 11 to 18: the true
// radius (512-pixel tiles: 78,271.5 meters per pixel at zoom 0, times cos of the latitude, halved each zoom),
// but never under MIN_RING_PX. A style cannot take max() of a zoom curve, so the floor is in the stops; between
// whole zooms the layer doubles exactly, so the true part is exact.
const RING_ZOOMS = [11, 12, 13, 14, 15, 16, 17, 18];
function ringPoint(lon, lat, meters) {
  const px = (zoom) => (meters * 2 ** zoom) / (78271.517 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { type: "Feature", properties: Object.fromEntries(RING_ZOOMS.map((z) => [`r${z}`, Math.max(MIN_RING_PX, px(z))])), geometry: { type: "Point", coordinates: [lon, lat] } };
}

// The map on the Where I parked page: the pack that holds the car, the car, the person and a ring for
// how sure the phone is. bounds is the pack's cut [west, south, east, north]. onPin(lat, lon) is a tap.
// Resolves to { update, centerMe, centerCar, resize, destroy }. Nothing here asks for the position.
export async function showParkedMap(container, { group, mapPath, bounds, spot, here: first, onPin }) {
  shared ??= await loadShared().catch((e) => { shared = null; throw e; });
  const tiles = await loadPack(group, mapPath);
  const { maplibre } = shared;
  const chosen = document.documentElement.getAttribute("data-theme");
  const dark = chosen ? chosen === "dark" : window.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
  const box = [[bounds[0], bounds[1]], [bounds[2], bounds[3]]];
  const style = mapStyle({
    baseLayers: await baseLayers(dark),
    glyphs: `${here("vendor/fonts/")}{fontstack}/{range}.pbf`,
    tilesUrl: `pmtiles://${tiles}`,
    attribution: CREDIT,
  });
  const map = new maplibre.Map({
    container, style, bounds: box, maxBounds: box, minZoom: 11, maxZoom: 18,
    ...(spot && inBounds(box, spot.lon, spot.lat) ? { center: [spot.lon, spot.lat], zoom: 16, bounds: undefined } : {}),
    dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false },
  });
  map.touchZoomRotate?.disableRotation?.();
  map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
  await new Promise((resolve, reject) => {
    map.once("load", resolve);
    map.once("error", (e) => reject(e?.error ?? new Error("map error")));
  });
  // The accuracy ring is true to the phone's own figure (meters on the ground, so it grows as you zoom in),
  // but never smaller than MIN_RING_PX on screen, so a good fix still shows a ring.
  map.addSource("accuracy", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "accuracy", type: "circle", source: "accuracy",
    paint: {
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], ...RING_ZOOMS.flatMap((z) => [z, ["get", `r${z}`]])],
      "circle-color": "#1a73e8", "circle-opacity": 0.2, "circle-stroke-color": "#1a73e8", "circle-stroke-width": 2,
    },
  });
  container.dataset.ring = map.getLayer("accuracy") ? "on" : "";
  map.on("click", (e) => {
    if (e.originalEvent?.target?.closest?.(".maplibregl-marker")) return;
    onPin?.(e.lngLat.lat, e.lngLat.lng);
  });

  let car = null;
  let me = null;
  let fitted = false;
  const inside = (p) => p && inBounds(box, p.lon, p.lat);
  function update({ spot: s, here: h }) {
    if (inside(s)) {
      car ??= new maplibre.Marker({ element: carMark("Your car") }).setLngLat([s.lon, s.lat]).addTo(map);
      car.setLngLat([s.lon, s.lat]);
    } else { car?.remove(); car = null; }
    if (inside(h)) {
      me ??= new maplibre.Marker({ element: dot("map-dot map-dot-me", "Your position") }).setLngLat([h.lon, h.lat]).addTo(map);
      me.setLngLat([h.lon, h.lat]);
      map.getSource("accuracy")?.setData({ type: "FeatureCollection", features: Number.isFinite(h.accuracy) && h.accuracy > 0 ? [ringPoint(h.lon, h.lat, h.accuracy)] : [] });
    } else {
      me?.remove(); me = null;
      map.getSource("accuracy")?.setData({ type: "FeatureCollection", features: [] });
    }
    // Both in view on the first fix only (a rule, not an accident): after that the person is left to pan,
    // and "Center on me" and "Center on my car" bring either back.
    if (!fitted && car && me) {
      fitted = true;
      const b = new maplibre.LngLatBounds([s.lon, s.lat], [s.lon, s.lat]).extend([h.lon, h.lat]);
      map.fitBounds(b, { padding: { top: 48, right: 56, bottom: 48, left: 48 }, maxZoom: 17, duration: 0 });
    }
  }
  update({ spot, here: first });
  return {
    update,
    centerMe: () => { if (!me) return false; map.easeTo({ center: me.getLngLat(), zoom: Math.max(map.getZoom(), 16) }); return true; },
    centerCar: () => { if (!car) return false; map.easeTo({ center: car.getLngLat(), zoom: Math.max(map.getZoom(), 16) }); return true; },
    resize: () => map.resize(),
    destroy: () => map.remove(),
  };
}

// Draws the route in `container`. Resolves to { locate, destroy }, or throws if the map cannot be shown.
export async function showMap(container, { group, mapPath, feature, spot, car, onPin, sightings, parking, say, noRings, noBoxed, noSit, noLots, closures, noClosures, noWait }) {
  shared ??= await loadShared().catch((e) => { shared = null; throw e; });
  const tiles = await loadPack(group, mapPath);
  const { maplibre } = shared;
  // The page's own choice when the visitor made one with the header switch, else the phone's.
  const chosen = document.documentElement.getAttribute("data-theme");
  const dark = chosen ? chosen === "dark" : window.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
  const coords = feature.geometry.coordinates;
  const bounds = routeBox(coords); // the same box the map file is cut to
  const style = mapStyle({
    baseLayers: await baseLayers(dark),
    glyphs: `${here("vendor/fonts/")}{fontstack}/{range}.pbf`,
    tilesUrl: `pmtiles://${tiles}`,
    attribution: CREDIT,
  });
  const map = new maplibre.Map({
    container,
    style,
    bounds: routeBounds(coords, 0.15),
    // Room for the zoom buttons (top right) and the "Where am I?" button (bottom left).
    fitBoundsOptions: { padding: { top: 24, right: 56, bottom: 72, left: 24 } },
    maxBounds: bounds,
    // The pack is cut at zoom 11 to 14; past 14 its tiles are stretched.
    minZoom: 11,
    maxZoom: 18,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: { compact: false },
  });
  // The map sits below the fold. A map made off-screen can stall until something makes it
  // draw again, so it is told to measure and draw when it scrolls into view.
  const seen = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { map.resize(); map.triggerRepaint(); }
    })
    : null;
  seen?.observe(container);
  map.touchZoomRotate?.disableRotation?.();
  map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
  await new Promise((resolve, reject) => {
    map.once("load", resolve);
    map.once("error", (e) => reject(e?.error ?? new Error("map error")));
  });
  // The boxed-in streets go in first of all, so the rings and the route sit over them. An extra too.
  const boxed = feature.properties?.boxedIn?.streets;
  if (Array.isArray(boxed) && boxed.length > 0) {
    try {
      const lines = boxed.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: c } }));
      map.addSource("boxed", { type: "geojson", data: { type: "FeatureCollection", features: lines } });
      for (const layer of boxedInLayers({ source: "boxed", dark })) map.addLayer(layer);
    } catch { noBoxed?.(); } // the route is still drawn
  }
  // The walk rings are worked out here, when the map opens, and go in first so they sit under the route.
  // They are an extra: if they cannot be worked out, the route is still drawn.
  try {
    const rings = { type: "FeatureCollection", features: RING_MINUTES.map((minutes) => walkRings(coords, { minutes })) };
    map.addSource("rings", { type: "geojson", data: rings });
    for (const layer of ringLayers({ source: "rings", font: FONT, dark })) map.addLayer(layer);
  } catch { noRings?.(); }
  // Closed or narrowed streets the city posted, under the route. An extra: the words stay either way.
  const closed = closureMarks(closures);
  if (closed) {
    try {
      map.addSource("closed", { type: "geojson", data: closed });
      for (const layer of closureLayers({ source: "closed", dark })) map.addLayer(layer);
    } catch { noClosures?.(); }
  }
  // Parking lots from open map data, under the route. An extra: the list in words stays either way.
  const lots = lotMarks(feature);
  if (lots) {
    try {
      map.addImage("lot-square", lotImage(dark), { pixelRatio: 2 });
      map.addSource("lots", { type: "geojson", data: lots });
      for (const layer of lotLayers({ source: "lots", font: FONT, dark })) map.addLayer(layer);
    } catch { noLots?.(); }
  }
  // The shortest-wait and most-time bands, under the route. An extra: the words stay either way.
  const wait = waitStretches(feature);
  if (wait) {
    try {
      const band = (kind, [a, b]) => ({ type: "Feature", properties: { kind }, geometry: { type: "LineString", coordinates: sliceAlong(coords, feature.properties.legs, a, b) } });
      map.addSource("wait", { type: "geojson", data: { type: "FeatureCollection", features: [band("first", wait.first), band("last", wait.last)] } });
      for (const layer of waitLayers({ source: "wait", dark })) map.addLayer(layer);
    } catch { noWait?.(); }
  }
  map.addSource("route", { type: "geojson", data: routeMarks(feature) });
  for (const layer of routeLayers({ source: "route", font: FONT, directionKnown: feature.properties?.directionKnown, dark })) {
    map.addLayer(layer);
  }
  // The places to sit, over the route. An extra: the list in words stays either way.
  const sit = sitDownMarks(feature);
  if (sit) {
    try {
      map.addSource("sit", { type: "geojson", data: sit });
      for (const layer of sitDownLayers({ source: "sit", font: FONT, dark })) map.addLayer(layer);
    } catch { noSit?.(); }
  }
  if (spot && inBounds(bounds, spot.lon, spot.lat)) {
    new maplibre.Marker({ element: dot("map-dot map-dot-spot", "The spot someone shared with you") }).setLngLat([spot.lon, spot.lat]).addTo(map);
  }

  // The person's own saved car, when it falls inside this map.
  let carMarker = null;
  function setCar(c) {
    carMarker?.remove();
    carMarker = c && inBounds(bounds, c.lon, c.lat) ? new maplibre.Marker({ element: carMark("Your car") }).setLngLat([c.lon, c.lat]).addTo(map) : null;
  }
  setCar(car);
  // "Pin my car here": an explicit mode, so a plain tap never moves the car. One tap on the map ends it.
  let pinning = false;
  map.on("click", (e) => {
    if (!pinning || e.originalEvent?.target?.closest?.(".maplibregl-marker")) return;
    pinning = false;
    map.getCanvas().style.cursor = "";
    onPin?.(e.lngLat.lat, e.lngLat.lng);
  });
  const togglePin = (on = !pinning) => {
    pinning = on;
    map.getCanvas().style.cursor = on ? "crosshair" : "";
    return pinning;
  };

  // Sightings of the front and the end, small markers on the line with their age. Redrawn as they age.
  let sightMarks = [];
  function setSightings(list) {
    for (const m of sightMarks) m.remove();
    sightMarks = (Array.isArray(list) ? list : []).map((s) => {
      const el = dot("map-sight", s.label);
      el.textContent = s.text;
      return new maplibre.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map);
    });
  }
  setSightings(sightings);

  // Parking reports from other people: red for full, green for spaces, fainter as they age.
  let parkMarks = [];
  function setParking(list) {
    for (const m of parkMarks) m.remove();
    parkMarks = (Array.isArray(list) ? list : []).map((p) => {
      const el = dot(`map-park map-park-${p.state === "full" ? "full" : "spaces"}`, p.label);
      el.style.opacity = String(p.opacity);
      return new maplibre.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map);
    });
  }
  setParking(parking);

  let watch = null;
  let me = null;
  const stopWatching = () => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
  };
  // Asked for only when the person taps the button. The reading stays in this page.
  function locate() {
    if (!navigator.geolocation) return say("Your phone did not give a position.");
    if (watch !== null) return;
    say("Asking your phone for its position.");
    watch = navigator.geolocation.watchPosition((pos) => {
      const { longitude: lon, latitude: lat, accuracy } = pos.coords;
      const inside = inBounds(bounds, lon, lat);
      let where = "";
      if (inside) {
        try { where = whereNote(boxed, coords, [lon, lat]); } catch { where = ""; }
      }
      say(positionNote({ inside, accuracy, where }));
      if (!inside) {
        me?.remove();
        me = null;
        return;
      }
      me ??= new maplibre.Marker({ element: dot("map-dot map-dot-me", "Your position") }).setLngLat([lon, lat]).addTo(map);
      me.setLngLat([lon, lat]);
    }, (err) => {
      stopWatching();
      if (isNoFix(err)) { say(""); showLocationHelp(locate, { slow: isSlow(err) }); } else say("Your phone did not give a position.");
    }, { enableHighAccuracy: true, maximumAge: 10000 });
  }

  return {
    locate,
    togglePin,
    setCar,
    setSightings,
    setParking,
    destroy() {
      seen?.disconnect();
      stopWatching();
      map.remove();
    },
  };
}
