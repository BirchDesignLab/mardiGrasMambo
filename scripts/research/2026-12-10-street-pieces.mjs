// One-off, 12-10-26: why the Westbank (Algiers) route did not trace (Mardi Gras Boulevard, then
// Newton Street). Prints each piece of a street in the open data and the gaps between its pieces.
// Run: node scripts/research/2026-12-10-street-pieces.mjs "Newton Street" [region]
import { fileURLToPath } from "node:url";
import { extractReader } from "../../lib/region-files.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const name = process.argv[2] ?? "Mardi Gras Boulevard";
const { streets } = extractReader(root)(process.argv[3] ?? "la-nola");
const pieces = streets.filter((w) => w.name === name);
const m = ([a, b], [c, d]) => Math.hypot((a - c) * 96500, (b - d) * 111000);
console.log(`${pieces.length} pieces`);
for (const w of pieces) if (pieces.length < 30) console.log(w.id, w.nodes[0], w.nodes.at(-1), w.geometry[0].join(","), w.geometry.at(-1).join(","));
// Group pieces joined by shared end nodes, then the closest ends between groups.
const groups = [];
for (const w of pieces) {
  const ends = new Set(w.nodes);
  const hit = groups.filter((g) => [...g.nodes].some((n) => ends.has(n)));
  const merged = { nodes: new Set(ends), pts: [...w.geometry] };
  for (const g of hit) { g.nodes.forEach((n) => merged.nodes.add(n)); merged.pts.push(...g.pts); groups.splice(groups.indexOf(g), 1); }
  groups.push(merged);
}
console.log(`${groups.length} connected groups`);
for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
  let best = Infinity, at = null;
  for (const p of groups[i].pts) for (const q of groups[j].pts) { const d = m(p, q); if (d < best) { best = d; at = [p, q]; } }
  console.log(`group ${i} to ${j}: ${best.toFixed(0)} m at ${at[0].join(",")} / ${at[1].join(",")}`);
}
