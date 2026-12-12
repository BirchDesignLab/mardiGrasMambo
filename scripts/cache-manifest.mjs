// Lists .cache/ (path, bytes, SHA-256, where each file came from) as JSON, so the list can be kept
// with the backup of the files only this machine holds and show what to download again.
//
// Run: node scripts/cache-manifest.mjs [--dir <cache dir>] [--out <file>]
//   Without --out the JSON is printed. The one-line summary goes to stderr. Nothing is written
//   inside the repository unless --out names a place there.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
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
  ["map/band/**", "cut by scripts/build-map-extract.mjs from a Protomaps daily build (this copy is not in data/map-files.json, so its build is unknown)"],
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

// A linked folder counts as a folder: its files are on this machine too.
function walk(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    const folder = e.isDirectory() || (e.isSymbolicLink() && statSync(full).isDirectory());
    return folder ? walk(full, `${prefix}${e.name}/`) : [`${prefix}${e.name}`];
  });
}

// Read in pieces: the state files run to hundreds of megabytes.
function hashFile(path) {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(1 << 20);
    let n;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
    return { bytes: fstatSync(fd).size, sha256: hash.digest("hex") };
  } finally {
    closeSync(fd);
  }
}

export function manifest(dir, { known = KNOWN, bands = {} } = {}) {
  if (!existsSync(dir)) return [];
  return walk(dir).sort().map((path) => {
    const { bytes, sha256 } = hashFile(join(dir, path));
    const band = path.startsWith("map/band/") ? Object.values(bands).find((b) => `map/band/${b.file}` === path && b.sha256 === sha256) : null;
    const hit = known.find(([pattern]) => matches(pattern, path));
    const from = band?.protomapsBuild
      ? `cut by scripts/build-map-extract.mjs from Protomaps build ${band.protomapsBuild}`
      : hit ? (typeof hit[1] === "function" ? hit[1](path) : hit[1]) : null;
    return { path, bytes, sha256, from };
  });
}

export function summary(rows) {
  const total = rows.reduce((n, r) => n + r.bytes, 0);
  return `${rows.length} file${rows.length === 1 ? "" : "s"}, ${(total / 1048576).toFixed(1)} MB`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const fail = (message) => { console.error(message); process.exit(1); };
  const flag = (name) => {
    const i = argv.indexOf(name);
    if (i < 0) return null;
    if (!argv[i + 1] || argv[i + 1].startsWith("--")) fail(`${name} needs a value`);
    return argv[i + 1];
  };
  const dir = flag("--dir") ?? fileURLToPath(new URL("../.cache", import.meta.url));
  const out = flag("--out");
  if (!existsSync(dir)) fail(`cache folder not found: ${dir} (pass --dir)`);
  const bandsFile = new URL("../data/map-files.json", import.meta.url);
  const bands = existsSync(bandsFile) ? JSON.parse(readFileSync(bandsFile, "utf8")).bands : {};
  const rows = manifest(dir, { bands });
  const text = `${JSON.stringify({ files: rows }, null, 2)}\n`;
  if (out) writeFileSync(out, text); else process.stdout.write(text);
  console.error(summary(rows));
}
