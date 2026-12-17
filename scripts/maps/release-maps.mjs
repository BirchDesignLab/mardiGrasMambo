// After cutting a map: lists each region's map file, the glyphs and the map library tarballs, by
// hash, in data/map-files.json, and writes the release notes to .cache/map/release-notes.md. Without
// --upload it prints the gh command that would publish the release; with --upload it runs it, as
// the default gh account. Then open a pull request with the new data/map-files.json.
//
// Usage: node scripts/maps/release-maps.mjs [--tag maps-YYYY-MM-DD] --build <region>=<protomaps build>,... [--upload]
//   --tag    default maps-<today>; maps-<today>-2 and on for a second release the same day
//   --build  the Protomaps daily build each region's map was cut from, e.g. ms-coast=20261210
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BASE, checkManifest, drawnRegions, sha256 } from "../../lib/map-files.mjs";
import { flat, readModel } from "../../lib/data-files.mjs";
import { GLYPH_RANGES, MAP_LIBS, glyphFile } from "../../lib/map-vendor.mjs";
import { bandBoxes } from "../../lib/map-coverage.mjs";

const NOTES = ".cache/map/release-notes.md";
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Rounded outward to 6 decimals (about 0.1 m), so a box never shrinks.
const outward = ([w, s, e, n]) => [Math.floor(w * 1e6) / 1e6, Math.floor(s * 1e6) / 1e6, Math.ceil(e * 1e6) / 1e6, Math.ceil(n * 1e6) / 1e6];

export function parseBuilds(text) {
  const out = {};
  for (const part of String(text ?? "").split(",").filter(Boolean)) {
    const m = /^([a-z0-9][a-z0-9-]*)=(\d{8})$/.exec(part.trim());
    if (!m) throw new Error(`--build: expected <region>=<build>, e.g. ms-coast=20261210 (got ${part})`);
    out[m[1]] = m[2];
  }
  return out;
}

// Two spaces, but each region's boxes on one line.
const format = (manifest) => JSON.stringify(manifest, null, 2)
  .replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (_, nums) => `[${nums.split(/,\s+/).join(", ")}]`)
  .replace(/\[\s+(\[[^[\]]*\](?:,\s+\[[^[\]]*\])*)\s+\]/g, (_, boxes) => `[${boxes.split(/\],\s+\[/).join("], [")}]`) + "\n";

function releaseNotes(manifest, date) {
  const byBuild = {};
  for (const [id, b] of Object.entries(manifest.bands)) (byBuild[b.protomapsBuild] ??= []).push(id);
  const builds = Object.entries(byBuild);
  const through = builds.length === 1 ? `build ${builds[0][0]}` : `builds ${builds.map(([b, ids]) => `${b} (${ids.join(", ")})`).join(" and ")}`;
  const line = (name, f) => `- ${name}: ${f.bytes.toLocaleString("en-US")} bytes, SHA-256 ${f.sha256}`;
  return [
    `# Map files ${date}`,
    "",
    `Map data (c) OpenStreetMap contributors, Open Database License, through the Protomaps basemap ${through}. Glyphs: Noto Sans, SIL Open Font License 1.1.`,
    "",
    ...Object.values(manifest.bands).map((b) => line(b.file, b)),
    ...Object.entries(manifest.glyphs).map(([name, g]) => line(name, g)),
    "",
  ].join("\n");
}

const shellWord = (w) => (/^[\w./=:@-]+$/.test(w) ? w : `"${w}"`);

// `regions`: the regions with drawn routes. `fetch` reads the npm registry; `spawn(cmd, args, opts)`
// runs gh. Reads everything before writing anything.
export async function releaseMaps({ root, regions, tag, builds, upload = false, fetch, spawn, now = () => new Date(), log = console.log }) {
  tag ??= `maps-${isoDate(now())}`;
  const date = /^maps-(\d{4}-\d{2}-\d{2})(?:-\d+)?$/.exec(tag)?.[1] ?? isoDate(now());
  const cache = join(root, ".cache", "map");
  const read = (rel) => {
    const file = join(root, rel);
    if (!existsSync(file)) throw new Error(`${rel} is missing: cut it first (see site/map/README.md)`);
    return readFileSync(file);
  };
  const missing = regions.filter((id) => !builds[id]);
  if (missing.length) throw new Error(`no Protomaps build named for ${missing.join(", ")}: give --build ${missing.map((id) => `${id}=<build>`).join(",")}`);

  const bands = {};
  const files = [];
  for (const id of regions) {
    const file = `region-${id}-z15.pmtiles`;
    const rel = `.cache/map/band/${file}`;
    const bytes = read(rel);
    const boxes = bandBoxes(JSON.parse(read(`.cache/map/band/region-${id}.geojson`).toString("utf8"))).map(outward);
    bands[id] = { file, bytes: bytes.length, sha256: sha256(bytes), protomapsBuild: builds[id], boxes };
    files.push(rel);
  }
  const glyphs = {};
  for (const range of GLYPH_RANGES) {
    const rel = `.cache/map/fonts/${glyphFile(range)}`;
    const bytes = read(rel);
    glyphs[glyphFile(range)] = { bytes: bytes.length, sha256: sha256(bytes) };
    files.push(rel);
  }
  const npm = {};
  for (const [name, version] of Object.entries(MAP_LIBS)) {
    const url = `https://registry.npmjs.org/${name}/${version}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    npm[name] = { version, integrity: (await res.json())?.dist?.integrity };
  }
  // The cutting tool is pinned by hand, not made here: a new cut keeps the entry that is there.
  const tool = existsSync(join(root, "data", "map-files.json")) ? JSON.parse(readFileSync(join(root, "data", "map-files.json"), "utf8")).tool : undefined;
  const manifest = checkManifest({ release: tag, base: BASE, bands, glyphs, npm, ...(tool ? { tool } : {}) });
  const notes = releaseNotes(manifest, date);
  const command = ["gh", "release", "create", tag, ...files, "--title", `Map files ${date}`, "--notes-file", NOTES];

  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "data", "map-files.json"), format(manifest));
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(root, NOTES), notes);
  log(`wrote data/map-files.json (${regions.length} map files, ${GLYPH_RANGES.length} glyph files, ${Object.keys(npm).length} npm packages) and ${NOTES}`);
  if (!upload) {
    log(`not uploaded; to publish, run (or pass --upload):\n${command.map(shellWord).join(" ")}`);
  } else {
    const r = spawn(command[0], command.slice(1), { cwd: root, stdio: "inherit" });
    if (r.error || r.status !== 0) throw new Error(`gh release create failed${r.error ? `: ${r.error.message}` : ` (exit ${r.status})`}`);
    log(`published release ${tag}`);
  }
  return { manifest, notes, command };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const argv = process.argv.slice(2);
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : argv[i + 1];
  };
  try {
    const tag = arg("--tag");
    if (tag !== undefined && !/^maps-\d{4}-\d{2}-\d{2}(?:-\d+)?$/.test(tag)) throw new Error("--tag: expected maps-YYYY-MM-DD, or maps-YYYY-MM-DD-N for a later release the same day");
    const data = flat(readModel(root));
    const groups = readdirSync(join(root, "data", "routes")).filter((f) => f.endsWith(".geojson")).map((f) => f.replace(/\.geojson$/, ""));
    await releaseMaps({ root, regions: drawnRegions(data, groups), tag, builds: parseBuilds(arg("--build")), upload: argv.includes("--upload"), fetch, spawn: spawnSync });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
