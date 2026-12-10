// Prints every New Orleans or Mobile area parade whose route is in words only, grouped by city,
// with its route note and sources. Used to pick which town routes to trace next.
// Usage: node scripts/research/2026-12-10-town-route-notes.mjs [city]
import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(new URL("../../data/parades.json", import.meta.url), "utf8"));
const only = process.argv[2] ?? null;
const byCity = new Map();
for (const p of d.parades) {
  if (p.region === "ms-coast" || p.route?.group) continue;
  if (only && p.city !== only) continue;
  if (!byCity.has(p.city)) byCity.set(p.city, []);
  byCity.get(p.city).push(p);
}
for (const [city, list] of byCity) {
  console.log(`\n== ${city} (${list.length})`);
  for (const p of list) console.log(`- ${p.id} [${p.route?.status}] ${p.route?.note ?? ""}`);
}
