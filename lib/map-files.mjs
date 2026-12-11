// The map manifest, data/map-files.json: each region's map file and the glyphs (release assets on
// the public repo), and the map library tarballs (npm), each by hash. Pure.
import { createHash } from "node:crypto";
import { groupsOf } from "./region-split.mjs";

export const BASE = "https://github.com/BirchDesignLab/mardiGrasMambo/releases/download/";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const sri = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`;

const HEX64 = /^[0-9a-f]{64}$/;
const SRI512 = /^sha512-[A-Za-z0-9+/]{86}==$/;
const ASSET = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // a flat release asset name
const TAG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REGION = /^[a-z0-9][a-z0-9-]*$/;
const PACKAGE = /^[a-z0-9][a-z0-9._-]*$/; // unscoped npm names only
const VERSION = /^\d+\.\d+\.\d+$/;
const BUILD = /^\d{8}$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite)
  && b[0] < b[2] && b[1] < b[3] && b[0] >= -180 && b[2] <= 180 && b[1] >= -90 && b[3] <= 90;

// Throws one error listing every problem; returns the manifest when it is well formed.
export function checkManifest(json) {
  const bad = [];
  if (!isObject(json)) throw new Error("map-files.json: expected an object");
  for (const k of Object.keys(json)) if (!["release", "base", "bands", "glyphs", "npm"].includes(k)) bad.push(`unknown key ${k}`);
  if (typeof json.release !== "string" || !TAG.test(json.release)) bad.push("release: a release tag such as maps-2026-12-10");
  if (json.base !== BASE) bad.push(`base: must be ${BASE}`);
  const assets = [];
  const file = (where, v) => {
    if (!isObject(v)) return bad.push(`${where}: expected an object`), false;
    if (!Number.isInteger(v.bytes) || v.bytes <= 0) bad.push(`${where}.bytes: a positive whole number`);
    if (typeof v.sha256 !== "string" || !HEX64.test(v.sha256)) bad.push(`${where}.sha256: 64 lowercase hex characters`);
    return true;
  };
  for (const part of ["bands", "glyphs", "npm"]) if (!isObject(json[part])) bad.push(`${part}: expected an object`);
  for (const [id, b] of Object.entries(isObject(json.bands) ? json.bands : {})) {
    const where = `bands.${id}`;
    if (!REGION.test(id)) bad.push(`${where}: bad region id`);
    if (!file(where, b)) continue;
    if (typeof b.file !== "string" || !ASSET.test(b.file)) bad.push(`${where}.file: a flat file name`);
    else assets.push(b.file);
    if (typeof b.protomapsBuild !== "string" || !BUILD.test(b.protomapsBuild)) bad.push(`${where}.protomapsBuild: a build name such as 20261208`);
    if (!Array.isArray(b.boxes) || b.boxes.length === 0 || !b.boxes.every(isBox)) bad.push(`${where}.boxes: a list of [west, south, east, north]`);
  }
  for (const [name, g] of Object.entries(isObject(json.glyphs) ? json.glyphs : {})) {
    const where = `glyphs.${name}`;
    if (!ASSET.test(name)) bad.push(`${where}: a flat file name`);
    else assets.push(name);
    file(where, g);
  }
  for (const [name, p] of Object.entries(isObject(json.npm) ? json.npm : {})) {
    const where = `npm.${name}`;
    if (!PACKAGE.test(name)) bad.push(`${where}: an unscoped npm package name`);
    if (!isObject(p)) { bad.push(`${where}: expected an object`); continue; }
    if (typeof p.version !== "string" || !VERSION.test(p.version)) bad.push(`${where}.version: an exact version such as 4.5.0`);
    if (typeof p.integrity !== "string" || !SRI512.test(p.integrity)) bad.push(`${where}.integrity: sha512- and base64`);
  }
  const seen = new Set();
  for (const a of assets) {
    if (seen.has(a)) bad.push(`release asset names must be unique: ${a}`);
    seen.add(a);
  }
  if (bad.length) throw new Error(`map-files.json: ${bad.join("; ")}`);
  return json;
}

export const releaseUrl = (manifest, file) => `${manifest.base}${encodeURIComponent(manifest.release)}/${encodeURIComponent(file)}`;

export function npmUrl(name, version) {
  if (!PACKAGE.test(name)) throw new Error(`npmUrl: unscoped package names only (${name})`);
  return `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
}

// Every file the manifest names: where it goes under the cache, where it comes from, and its hash.
export function manifestItems(manifest) {
  return [
    ...Object.values(manifest.bands).map((b) => ({ kind: "band", path: `band/${b.file}`, url: releaseUrl(manifest, b.file), algo: "sha256", want: b.sha256 })),
    ...Object.entries(manifest.glyphs).map(([name, g]) => ({ kind: "glyph", path: `fonts/${name}`, url: releaseUrl(manifest, name), algo: "sha256", want: g.sha256 })),
    ...Object.entries(manifest.npm).map(([name, p]) => ({ kind: "npm", path: `npm/${name}-${p.version}.tgz`, url: npmUrl(name, p.version), algo: "sri", want: p.integrity, unpackTo: `npm/${name}-${p.version}` })),
  ];
}

export const digest = (item, bytes) => (item.algo === "sri" ? sri(bytes) : sha256(bytes));

// `have` maps a cache path to the digest of the file there (in the item's algorithm); a path not
// in it is missing. Returns the items to download, each with `present`.
export function downloadPlan(manifest, have) {
  return manifestItems(manifest)
    .filter((i) => have[i.path] !== i.want)
    .map((i) => ({ ...i, present: have[i.path] !== undefined }));
}

// The regions with at least one traced route in any season, in region order. `data` is the flat
// view of the model (lib/data-files.mjs flat).
export function drawnRegions(data, routeGroups) {
  const groups = new Set(routeGroups);
  const drawn = new Set(data.events.filter((e) => groupsOf(e).some((g) => groups.has(g))).map((e) => e.region));
  return Object.keys(data.regions).filter((id) => drawn.has(id));
}

// The map file a region's build reads from .cache/map/band/.
export const bandFileName = (manifest, id) => manifest.bands[id]?.file ?? `region-${id}-z15.pmtiles`;

// Which map files a build uses. `present` maps a region to the SHA-256 of its local map file (absent
// when there is none). The route check's boxes always come from the manifest: a map file is used only
// when it matches the manifest, so those boxes describe it, and the check runs with no map here too.
export function mapPlan({ manifest, drawn, present }) {
  const use = [];
  const boxes = {};
  const errors = [];
  const notices = [];
  for (const id of drawn) {
    const entry = manifest.bands[id];
    const file = `.cache/map/band/${bandFileName(manifest, id)}`;
    if (!entry) {
      if (present[id] !== undefined) errors.push(`${file}: ${id} is not in data/map-files.json; add it: node scripts/maps/release-maps.mjs`);
      continue;
    }
    boxes[id] = entry.boxes;
    if (present[id] === undefined) notices.push(`no map file for ${id}: built without it (fetch it: node scripts/fetch-map.mjs)`);
    else if (present[id] !== entry.sha256) errors.push(`${file}: SHA-256 ${present[id]} differs from data/map-files.json (${entry.sha256}); cut again or fetch: node scripts/fetch-map.mjs`);
    else use.push(id);
  }
  return { use, boxes, errors, notices };
}
