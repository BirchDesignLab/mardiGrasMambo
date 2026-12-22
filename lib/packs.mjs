// Which pack each built file belongs to, and what each series needs saved. Pure: no files read.
import { createHash } from "node:crypto";
import { seriesNeeds } from "./offline.mjs";
import { isPublicOnly } from "./pages.mjs";

// A path no pack holds: the phone never saves it, or the worker handles it itself (build.json, sw.js).
export const UNCACHED = "uncached";

const MAP_PACK = /^map\/g\/([a-z0-9-]+)\.[0-9a-f]{8}\.pmtiles$/;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// A flagged feature's own modules. With its flag off in the build they are a "feature:<flag>" pack,
// saved only by a phone that turned the flag on for itself; with it on they are core.
export const FEATURE_PACKS = {
  "my-block": ["block.mjs", "lib/block.mjs"],
  "near-here": ["near.mjs", "lib/near.mjs"],
  display: ["display.mjs", "lib/display.mjs"],
  weather: ["weather.mjs", "lib/weather.mjs"],
  "offline-ui": ["lib/ready.mjs", "lib/ready-views.mjs"],
  reports: ["report.mjs", "lib/report-form.mjs"],
};
// Shared libs only the map code imports: the phone saves them with the map code, not the core.
// A core lib may not import one (the build stops, lib/build-site.mjs).
export const MAP_LIBS = ["walk-rings.mjs", "map-data.mjs"];
const MAP_LIB_PATHS = new Set(MAP_LIBS.map((n) => `lib/${n}`));

const FEATURE_OF = new Map(Object.entries(FEATURE_PACKS).flatMap(([flag, paths]) => paths.map((p) => [p, flag])));

// `flags` is the build's name -> boolean; without it every feature module counts as core.
export function packOf(path, flags = null) {
  const flag = flags && FEATURE_OF.get(path);
  if (flag && flags[flag] !== true) return `feature:${flag}`;
  if (path === "build.json" || path === "sw.js" || path === "_headers" || path === "data/index.json" || isPublicOnly(path)) return UNCACHED;
  if (/^(card|p|feed|embed)\//.test(path) || /^fonts\/OFL-[^/]+\.txt$/.test(path)) return UNCACHED;
  // The install icons are fetched by the phone's system when it installs the page, with a signal;
  // the page never needs them offline, so they stay out of the offline budget.
  if (path.startsWith("icons/")) return UNCACHED;
  const region = /^data\/r\/([a-z0-9-]+)\//.exec(path);
  if (region) return `region:${region[1]}`;
  if (path.startsWith("map/g/")) {
    const m = MAP_PACK.exec(path);
    if (!m) throw new Error(`${path} is under map/g/ but is not <group>.<8 hex>.pmtiles`);
    return `map:${m[1]}`;
  }
  if (path === "map.mjs" || MAP_LIB_PATHS.has(path) || path === "map/no-fflate.mjs" || path.startsWith("vendor/") || /^map\/layers-[^/]+\.json$/.test(path)) return "mapcode";
  if (path.startsWith("admin/")) return "admin";
  return "core";
}

export const mapPackName = (group, bytes) => `map/g/${group}.${sha256(bytes).slice(0, 8)}.pmtiles`;

// `files` is a Map of output path to text or bytes. Every path a pack holds is listed once as
// [path, first 32 hex of the SHA-256, bytes] (128 bits still tell versions apart and catch a damaged
// download); paths sort within a pack and packs by id.
export function planPacks(files, flags = null) {
  const packs = {};
  for (const path of [...files.keys()].sort()) {
    const id = packOf(path, flags);
    if (id === UNCACHED) continue;
    const body = files.get(path);
    (packs[id] ??= { files: [] }).files.push([path, sha256(body).slice(0, 32), typeof body === "string" ? Buffer.byteLength(body) : body.length]);
  }
  return { packs: Object.fromEntries(Object.keys(packs).sort().map((id) => [id, packs[id]])) };
}

// The map packs each division (region) needs, with the map code: { <region>: ["map:<group>", ..., "mapcode"] }.
// A division with no map is left out; its own data pack is implied by its id, and the core by everyone.
// `series` is the events. Each division's maps are those of its series' own seriesNeeds (lib/offline.mjs),
// the same list a phone works out for one series, so saving a division and saving a parade cannot drift.
export function needsFor({ series, packs }) {
  if (Object.keys(packs).some((id) => id.startsWith("map:")) && !("mapcode" in packs)) throw new Error("a map pack needs the mapcode pack, and the build has none");
  const maps = {};
  for (const s of series) {
    for (const id of seriesNeeds(s, packs)) if (id.startsWith("map:")) (maps[s.region] ??= new Set()).add(id);
  }
  const sorted = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return Object.fromEntries(Object.keys(maps).sort(sorted).map((region) => [region, [...maps[region]].sort(sorted).concat("mapcode")]));
}
