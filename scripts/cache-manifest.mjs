// Lists .cache/ (path, bytes, SHA-256, where each file came from) as JSON, so the list can be kept
// with the backup of the files only this machine holds and show what to download again.
//
// Run: node scripts/cache-manifest.mjs [--dir <cache dir>] [--out <file>]
//   Without --out the JSON is printed. The one-line summary goes to stderr. Nothing is written
//   inside the repository unless --out names a place there.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const GEOFABRIK = "download page https://download.geofabrik.de/north-america/us/ (see the top of scripts/build-street-extract.mjs)";
const npmOf = (path) => `npm package ${path.split("/")[2].replace(/\.tgz$/, "")}`;

// First match wins. `*` stays inside a folder, `**` crosses folders. A source is text, or a function of the path.
export const KNOWN = [
  ["osm/*.osm.pbf", GEOFABRIK],
  ["osm/streets-*.json", "cut by scripts/build-street-extract.mjs from the state file"],
  ["osm/addresses-*.json", "cut by scripts/routes-from-blocks.mjs from the state file"],
  ["maps/**", "the city's published route maps, saved by scripts/routes-from-maps.mjs"],
  ["map/band/**", "cut by scripts/build-map-extract.mjs from a Protomaps daily build (the build is not recorded in the file)"],
  ["map/npm/*", npmOf],
  ["map/npm/**", npmOf],
  ["map/vendor/**", "copied by scripts/fetch-map.mjs and scripts/build-map-assets.mjs from map/npm/"],
  ["map/fonts/*", "map glyphs from https://protomaps.github.io/basemaps-assets/ (scripts/fetch-map.mjs)"],
  ["map/tool/**", "go-pmtiles release from https://github.com/protomaps/go-pmtiles/releases"],
  ["map/compare/**", "scratch map comparisons made by hand; no script rebuilds them"],
  ["map/release-notes.md", "written by scripts/maps/release-maps.mjs"],
  ["fonts/*", "downloaded by scripts/fetch-fonts.mjs (see site/fonts/README.md)"],
];

function matches(pattern, path) {
  const re = pattern
    .split("**").map((part) => part.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*");
  return new RegExp(`^${re}$`).test(path);
}

function walk(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]);
}

export function manifest(dir, { known = KNOWN } = {}) {
  if (!existsSync(dir)) return [];
  return walk(dir).sort().map((path) => {
    const data = readFileSync(join(dir, path));
    const hit = known.find(([pattern]) => matches(pattern, path));
    const from = hit ? (typeof hit[1] === "function" ? hit[1](path) : hit[1]) : null;
    return { path, bytes: statSync(join(dir, path)).size, sha256: createHash("sha256").update(data).digest("hex"), from };
  });
}

export function summary(rows) {
  const total = rows.reduce((n, r) => n + r.bytes, 0);
  return `${rows.length} file${rows.length === 1 ? "" : "s"}, ${(total / 1048576).toFixed(1)} MB`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const flag = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
  const dir = flag("--dir") ?? fileURLToPath(new URL("../.cache", import.meta.url));
  const out = flag("--out");
  const rows = manifest(dir);
  const text = `${JSON.stringify({ files: rows }, null, 2)}\n`;
  if (out) writeFileSync(out, text); else process.stdout.write(text);
  console.error(summary(rows));
}
