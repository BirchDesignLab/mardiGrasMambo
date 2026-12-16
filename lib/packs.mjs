// Which pack each built file belongs to, and what each series needs saved. Pure: no files read.
import { createHash } from "node:crypto";
import { isPublicOnly } from "./pages.mjs";

// A path no pack holds: the phone never saves it, or the worker handles it itself (build.json, sw.js).
export const UNCACHED = "uncached";

const MAP_PACK = /^map\/g\/([a-z0-9-]+)\.[0-9a-f]{8}\.pmtiles$/;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const featureModules = { block: "my-block", near: "near-here", weather: "weather", display: "display" };

export function packOf(path) {
  const module = /^(?:lib\/)?([a-z-]+)\.mjs$/.exec(path);
  if (module && Object.hasOwn(featureModules, module[1])) return "feature:" + featureModules[module[1]];
  if (path === "build.json" || path === "sw.js" || path === "_headers" || isPublicOnly(path)) return UNCACHED;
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
  if (path === "map.mjs" || path === "map/no-fflate.mjs" || path.startsWith("vendor/") || /^map\/layers-[^/]+\.json$/.test(path)) return "mapcode";
  if (path.startsWith("admin/")) return "admin";
  return "core";
}

export const mapPackName = (group, bytes) => `map/g/${group}.${sha256(bytes).slice(0, 8)}.pmtiles`;

// `files` is a Map of output path to text or bytes. Every path a pack holds is listed once as
// [path, sha256, bytes]; paths sort within a pack and packs by id.
export function planPacks(files) {
  const packs = {};
  for (const path of [...files.keys()].sort()) {
    const id = packOf(path);
    if (id === UNCACHED) continue;
    const body = files.get(path);
    (packs[id] ??= { files: [] }).files.push([path, sha256(body), typeof body === "string" ? Buffer.byteLength(body) : body.length]);
  }
  return { packs: Object.fromEntries(Object.keys(packs).sort().map((id) => [id, packs[id]])) };
}

// Packs each series needs besides the core, which is implied. `series` is [{ id, region }];
// `routeGroupOf(series)` gives every route group the series uses.
export function needsFor({ series, routeGroupOf, packs }) {
  if (Object.keys(packs).some((id) => id.startsWith("map:")) && !("mapcode" in packs)) throw new Error("a map pack needs the mapcode pack, and the build has none");
  const needs = {};
  for (const s of [...series].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const maps = [...new Set(routeGroupOf(s) ?? [])].sort().map((g) => `map:${g}`).filter((id) => id in packs);
    needs[s.id] = [`region:${s.region}`, ...maps, ...(maps.length ? ["mapcode"] : [])];
  }
  return needs;
}
