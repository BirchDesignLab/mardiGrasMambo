// Map packs: one map file per route group, cut from its region's map source. The plan and the checks are pure;
// cutPacks runs the cutting tool (go-pmtiles). Node side only.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { routeBox } from "./map-data.mjs";

// Zoom 11 to 14 on disk; the page draws past 14 by enlarging.
export const MAP_ZOOMS = { min: 11, max: 14 };

const TOLERANCE = 1e-6;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
// Rounded outward to 6 decimals (about 0.1 m), so the cut never holds less than the route's box.
const outward = ([[w, s], [e, n]]) => [Math.floor(w * 1e6) / 1e6, Math.floor(s * 1e6) / 1e6, Math.ceil(e * 1e6) / 1e6, Math.ceil(n * 1e6) / 1e6];

// `groups` maps a route group to its line's coordinates; `regionOfGroup` maps it to the region of the series that
// use it; `sources` maps a region to its map source, { file, sha256 }: only a region with one is cut. The key names
// the local copy of a cut: it moves with the source, the box, the zooms and the tool's version, and with nothing else.
// Returns { entries, skipped, sourced }: what to cut, what is left out and why, and the regions that have a source.
export function packPlan({ groups, regionOfGroup, sources, toolVersion = "" }) {
  const entries = [];
  const skipped = [];
  for (const group of Object.keys(groups).sort()) {
    const region = regionOfGroup[group] ?? null;
    if (region === null) skipped.push({ group, region, reason: "no series uses it" });
    else if (!sources[region]) skipped.push({ group, region, reason: `no map source for ${region}` });
    else {
      const box = outward(routeBox(groups[group]));
      const key = sha256([sources[region].sha256, box.map((n) => n.toFixed(6)).join(","), `${MAP_ZOOMS.min}-${MAP_ZOOMS.max}`, toolVersion].join("|"));
      entries.push({ group, region, box, source: sources[region], minzoom: MAP_ZOOMS.min, maxzoom: MAP_ZOOMS.max, key });
    }
  }
  return { entries, skipped, sourced: Object.keys(sources).sort() };
}

// The first 127 bytes of a PMTiles v3 file: the zoom range and the bounds, degrees as int32 times 1e7.
export function pmtilesHeader(bytes) {
  if (bytes.length < 127) throw new Error("not a PMTiles file: too short for a header");
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  if (b.toString("latin1", 0, 7) !== "PMTiles") throw new Error("not a PMTiles file: no PMTiles magic");
  if (b[7] !== 3) throw new Error(`PMTiles version ${b[7]}: only version 3 is read`);
  return { minzoom: b[100], maxzoom: b[101], bounds: [102, 106, 110, 114].map((at) => b.readInt32LE(at) / 1e7) };
}

// Groups whose cut does not hold their route's box, or is not at the planned zooms. `headers` maps a group to
// pmtilesHeader's result.
export function packsOffRoute({ plan, headers }) {
  const off = [];
  for (const { group, region, box, minzoom, maxzoom } of plan.entries) {
    const h = headers[group];
    const problems = [];
    if (!h) problems.push("no cut to check");
    else {
      if (h.minzoom !== minzoom || h.maxzoom !== maxzoom) problems.push(`its cut is zoom ${h.minzoom} to ${h.maxzoom}, not ${minzoom} to ${maxzoom}`);
      const [w, s, e, n] = h.bounds;
      if (w > box[0] + TOLERANCE || s > box[1] + TOLERANCE || e < box[2] - TOLERANCE || n < box[3] - TOLERANCE) {
        problems.push(`its cut does not hold its route: cut [${h.bounds.join(", ")}], route [${box.join(", ")}]`);
      }
    }
    if (problems.length) off.push({ group, region, problem: problems.join("; ") });
  }
  return off;
}

// `needsGroups` is one row per series and route group: { series, region, group }, for groups with a drawn route.
// A row in a region with a map source whose group has no pack is reported: the page would fall back to words
// without anyone having said so.
export function missingPacks({ needsGroups, plan }) {
  const packed = new Set(plan.entries.map((e) => e.group));
  return needsGroups
    .filter((r) => plan.sourced.includes(r.region) && !packed.has(r.group))
    .map((r) => ({ series: r.series, region: r.region, group: r.group, problem: "has no map pack" }));
}

// Where a planned cut is kept.
export const cutFile = (cacheDir, entry) => join(cacheDir, `${entry.group}-${entry.key}.pmtiles`);

// A hung tool must not hang the build or CI: ten minutes per group.
const defaultRun = (tool, args) => spawnSync(tool, args, { encoding: "utf8", timeout: 600000 });

// Cuts each planned group to <cacheDir>/<group>-<key>.pmtiles and returns { group: bytes }. A cut already there is
// reused (the key names everything it came from); a new cut is written under a temporary name and renamed only
// once whole. `tool` is only needed for a group not yet cut. `run(tool, args)` returns spawnSync's shape.
export function cutPacks({ plan, tool, cacheDir, run = defaultRun }) {
  const out = {};
  for (const entry of plan.entries) {
    const { group, box, source, minzoom, maxzoom } = entry;
    const file = cutFile(cacheDir, entry);
    if (!existsSync(file)) {
      if (!tool) throw new Error(`${group}: no tool to cut it with (fetch it: node scripts/fetch-map.mjs)`);
      mkdirSync(cacheDir, { recursive: true });
      const temp = `${file}.cut`;
      rmSync(temp, { force: true });
      const r = run(tool, ["extract", source.file, temp, `--bbox=${box.join(",")}`, `--minzoom=${minzoom}`, `--maxzoom=${maxzoom}`, "-q"]);
      try {
        if (r.error) throw new Error(r.error.message);
        if (r.status !== 0) throw new Error(`the tool exited ${r.status}: ${String(r.stderr ?? "").trim()}`);
        if (!existsSync(temp)) throw new Error("the tool wrote no file");
        renameSync(temp, file);
      } catch (e) {
        rmSync(temp, { force: true });
        throw new Error(`${group}: ${e.message}`);
      }
    }
    out[group] = readFileSync(file);
  }
  return out;
}
