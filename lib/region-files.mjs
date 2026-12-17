// Which region a route or place is in, and where that region's street files live. Node side only
// (the authoring scripts). Each region (data/regions/<id>/region.json) has a box [south, west, north, east]
// and the name of the Geofabrik state file that holds it; the street extract made from it is
// .cache/osm/streets-<region>.json.
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { routeGroups } from "./occurrences.mjs";

// The repo root as a URL, whether given as a URL or as a folder path.
const base = (root) => (typeof root === "string" ? pathToFileURL(/[\/]$/.test(root) ? root : `${root}/`) : root);

const inside = ([lat, lon], [s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e;

// route group -> region of the first series that uses it (any season). A route takes its parade's region
// first: boxes overlap (la-nola and ms-coast both hold Picayune), so a box is only for a route no series claims.
export function groupRegions(events) {
  const out = {};
  for (const e of events ?? []) for (const g of routeGroups(e)) if (!Object.hasOwn(out, g) && e.region) out[g] = e.region;
  return out;
}

// The region whose box holds the point [lat, lon], or null. First match: boxes overlap, so prefer groupRegions.
export function regionAt(point, regions) {
  for (const [id, r] of Object.entries(regions ?? {})) if (Array.isArray(r.bbox) && inside(point, r.bbox)) return id;
  return null;
}

// A box [south, west, north, east] belongs to the region holding its middle.
export const regionOfBox = ([s, w, n, e], regions) => regionAt([(s + n) / 2, (w + e) / 2], regions);

// A traced route belongs to the region holding the middle of its line ([lon, lat] points).
export function regionOfLine(coords, regions) {
  if (!Array.isArray(coords) || coords.length === 0) return null;
  const [lon, lat] = coords[Math.floor(coords.length / 2)];
  return regionAt([lat, lon], regions);
}

export const extractUrl = (root, id) => new URL(`.cache/osm/streets-${id}.json`, base(root));
export const stateFileUrl = (root, region) => new URL(`.cache/osm/${region.osm}`, base(root));

// Street extracts, read once each, by region id. Null when a region's extract has not been made.
export function extractReader(root) {
  const seen = new Map();
  return (id) => {
    if (!seen.has(id)) {
      const url = extractUrl(root, id);
      seen.set(id, existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null);
    }
    return seen.get(id);
  };
}

// Reads the state file of each region that has traced routes, over those routes' extent plus a
// margin, and returns what `read(state, bbox)` gives for each region. `override` is a state file
// path given on the command line: used for every region (the old one-state-file way). `byGroup`
// (groupRegions) places a route by its parade first; its file name (<group>.geojson) is its group.
export function readPerRegion(root, routes, regions, marginKm, read, override = null, byGroup = {}) {
  const groups = new Map();
  for (const r of routes) {
    const group = r.group ?? r.file?.replace(/\.geojson$/, "");
    const id = (Object.hasOwn(byGroup, group) ? byGroup[group] : null) ?? regionOfLine(r.feature.geometry.coordinates, regions) ?? "unknown";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  const pad = (marginKm * 1000) / 111320;
  const out = [];
  for (const [id, list] of groups) {
    const region = regions[id];
    const file = override ?? (region?.osm ? stateFileUrl(root, region) : null);
    if (!file || !existsSync(file)) throw new Error(`state file for ${id} not found; see the top of scripts/build-street-extract.mjs`);
    const all = list.flatMap((r) => r.feature.geometry.coordinates);
    const bbox = [
      Math.min(...all.map((c) => c[1])) - pad,
      Math.min(...all.map((c) => c[0])) - pad * 1.2,
      Math.max(...all.map((c) => c[1])) + pad,
      Math.max(...all.map((c) => c[0])) + pad * 1.2,
    ];
    out.push(read(readFileSync(file), bbox, id));
  }
  return out;
}
