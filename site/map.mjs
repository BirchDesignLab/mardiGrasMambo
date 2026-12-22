// The street background: the map library drawing one saved map file under a drawn map (site/chart.mjs), which owns
// the route, the points, the fingers and the camera. One library map for the whole visit, moved from page to
// page, because a phone gives a page only a few. Loaded only when a map with streets comes into view.
import { mapStyle } from "./lib/map-data.mjs";
import { RING_MINUTES, walkRings } from "./lib/walk-rings.mjs";

const here = (path) => new URL(path, import.meta.url).href;
const packs = new Map(); // route group -> its map file, added to the library once
let shared = null; // the library and the style layers, loaded once per visit
let one = null; // { map, el, showing }: the only library map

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
  return { maplibre, pmtiles, protocol, layers: {} };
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

const settled = (map) => new Promise((resolve, reject) => {
  map.once("load", resolve);
  map.once("error", (e) => reject(e?.error ?? new Error("map error")));
});

// Draws the streets of one map file inside `slot`. Resolves to { look([lon, lat], zoom), resize }.
export async function streetsUnder(slot, { group, path, dark }) {
  shared ??= await loadShared().catch((e) => { shared = null; throw e; });
  const tiles = await loadPack(group, path);
  const style = mapStyle({ baseLayers: await baseLayers(dark), glyphs: `${here("vendor/fonts/")}{fontstack}/{range}.pbf`, tilesUrl: `pmtiles://${tiles}` });
  const showing = `${group} ${dark}`;
  if (!one) {
    const el = document.createElement("div");
    el.className = "chart-streets";
    slot.replaceChildren(el);
    // The credit is under the map in words (site/chart.mjs), where a small map does not hide it.
    const map = new shared.maplibre.Map({ container: el, style, interactive: false, attributionControl: false, minZoom: 8, maxZoom: 18, fadeDuration: 0 });
    one = { map, el, showing };
    try { await settled(map); } catch (e) { map.remove(); one = null; throw e; }
  } else {
    slot.replaceChildren(one.el);
    if (one.showing !== showing) { one.map.setStyle(style); one.showing = showing; }
    one.map.resize();
  }
  const { map } = one;
  return {
    look: (center, zoom) => map.jumpTo({ center, zoom }),
    resize: () => map.resize(),
  };
}

// The walking-distance lines round a route, worked out on the phone: [[lon, lat], ...][].
export const ringLines = (coords) => RING_MINUTES.flatMap((minutes) => walkRings(coords, { minutes }).geometry.coordinates);
