// Looks street names up in the local extract, to find how the open data spells a street
// when a route fails to trace. No network.
// Run: node scripts/find-streets.mjs [--region <id>] "<text or regular expression>" [south,west,north,east]
//      (the region's extract, .cache/osm/streets-<id>.json; the Coast when none is given)
//      node scripts/find-streets.mjs --near <lon>,<lat> [radius in metres]
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { feetWords } from "../lib/distance-words.mjs";

const argv = process.argv.slice(2);
const at = argv.indexOf("--region");
const region = at >= 0 ? argv[at + 1] : "ms-coast";
const args = at >= 0 ? [...argv.slice(0, at), ...argv.slice(at + 2)] : argv;
const regions = flat(readModel(fileURLToPath(new URL("..", import.meta.url)))).regions;
if (!regions[region]) {
  console.error(`no region ${region}; the regions are ${Object.keys(regions).join(", ")}`);
  process.exit(1);
}
const extractFile = new URL(`../.cache/osm/streets-${region}.json`, import.meta.url);
if (!existsSync(extractFile)) {
  console.error(`no street extract for ${region}; run node scripts/build-street-extract.mjs ${region}`);
  process.exit(1);
}
const extract = JSON.parse(readFileSync(extractFile, "utf8"));

function metres([lon1, lat1], [lon2, lat2]) {
  const k = Math.PI / 180;
  const x = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k);
  const y = (lat2 - lat1) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
}

if (args[0] === "--meets") {
  // node scripts/find-streets.mjs --meets "<street name>" [south,west,north,east]
  const name = args[1].trim().toLowerCase();
  const box = args[2] ? args[2].split(",").map(Number) : extract.bbox;
  const [south, west, north, east] = box;
  const inBox = ([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east;
  const mine = extract.streets.filter((s) => s.name.trim().toLowerCase() === name && s.geometry.some(inBox));
  const at = new Map();
  for (const s of mine) s.nodes.forEach((n, i) => at.set(n, s.geometry[i]));
  const ends = mine.flatMap((s) => [s.geometry[0], s.geometry.at(-1)]);
  console.log(`${mine.length} segment(s); ends: ${ends.map((g) => `${g[0].toFixed(4)},${g[1].toFixed(4)}`).join("  ")}`);
  const met = new Map();
  for (const s of extract.streets) {
    if (s.name.trim().toLowerCase() === name) continue;
    for (const n of s.nodes) {
      if (at.has(n)) {
        const label = `${s.name || "(no name)"}${s.ref ? ` [${s.ref}]` : ""}`;
        if (!met.has(label)) met.set(label, at.get(n));
      }
    }
  }
  for (const [label, g] of [...met].sort((a, b) => a[1][0] - b[1][0])) console.log(`  ${g[0].toFixed(5)},${g[1].toFixed(5)}  ${label}`);
} else if (args[0] === "--near") {
  const point = args[1].split(",").map(Number);
  const radius = Number(args[2] ?? 150);
  const found = new Map();
  for (const s of extract.streets) {
    const d = Math.min(...s.geometry.map((g) => metres(point, g)));
    if (d <= radius) {
      const label = `${s.name || "(no name)"}${s.ref ? ` [${s.ref}]` : ""}`;
      found.set(label, Math.min(found.get(label) ?? Infinity, d));
    }
  }
  for (const [label, d] of [...found].sort((a, b) => a[1] - b[1])) console.log(`${feetWords(d)}  ${label}`);
} else {
  const pattern = new RegExp(args[0] ?? ".", "i");
  const box = args[1] ? args[1].split(",").map(Number) : extract.bbox;
  const [south, west, north, east] = box;
  const found = new Map();
  for (const s of extract.streets) {
    const label = `${s.name || "(no name)"}${s.ref ? ` [${s.ref}]` : ""}`;
    if (!pattern.test(label)) continue;
    const inside = s.geometry.filter(([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east);
    if (!inside.length) continue;
    const e = found.get(label) ?? { segments: 0, at: inside[0] };
    e.segments += 1;
    found.set(label, e);
  }
  for (const [label, e] of [...found].sort()) {
    console.log(`${label}  (${e.segments} segment${e.segments === 1 ? "" : "s"}, near ${e.at[0].toFixed(4)},${e.at[1].toFixed(4)})`);
  }
}
