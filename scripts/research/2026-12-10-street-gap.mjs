// How close two named streets come in a region's extract, and the streets around that spot.
// Used when a route fails with "never meet". No network.
// Usage: node scripts/research/2026-12-10-street-gap.mjs <region> "<street A>" "<street B>" [s,w,n,e]
import { readFileSync } from "node:fs";
const [region, a, b, box] = process.argv.slice(2);
const bbox = box?.split(",").map(Number) ?? null;
const ex = JSON.parse(readFileSync(new URL(`../../.cache/osm/streets-${region}.json`, import.meta.url), "utf8"));
const inBox = ([x, y]) => !bbox || (y >= bbox[0] && y <= bbox[2] && x >= bbox[1] && x <= bbox[3]);
const pts = (name) => ex.streets.filter((s) => s.name === name).flatMap((s) => s.geometry).filter(inBox);
const m = (p, q) => Math.hypot((p[0] - q[0]) * 96000, (p[1] - q[1]) * 111000);
const A = pts(a), B = pts(b);
if (!A.length || !B.length) { console.log(`points: ${a} ${A.length}, ${b} ${B.length}`); process.exit(1); }
let best = [Infinity];
for (const p of A) for (const q of B) { const d = m(p, q); if (d < best[0]) best = [d, p, q]; }
const [d, p, q] = best;
console.log(`${a} to ${b}: ${d.toFixed(0)} m, at ${p.join(",")} / ${q.join(",")}`);
const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const near = new Map();
for (const s of ex.streets) for (const g of s.geometry) { const dd = m(g, mid); const k = `${s.name || "(no name)"} [${s.ref}]`; if (dd < 150 && !(near.get(k) < dd)) near.set(k, dd); }
for (const [k, dd] of [...near].sort((x, y) => x[1] - y[1]).slice(0, 8)) console.log(`  ${dd.toFixed(0)} m  ${k}`);
