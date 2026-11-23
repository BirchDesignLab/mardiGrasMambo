// One-off, 11-23-26. The developer signed off the traced routes "all but the weak six".
// Marks every route "developer-reviewed" except the six the handoff lists as weak,
// which stay "unreviewed" until the developer checks each one.
// Run: node scripts/data-fixes/2026-11-23-mark-routes-reviewed.mjs
// Then: node scripts/trace-routes.mjs && npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/route-defs.json", import.meta.url);
const weak = ["gemini", "diamondhead", "biloxi-childrens", "nereids", "north-bay", "st-pauls"];

const defs = JSON.parse(readFileSync(file, "utf8"));
for (const id of weak) if (!defs.routes[id]) throw new Error(`no such route: ${id}`);

let marked = 0;
for (const [id, def] of Object.entries(defs.routes)) {
  if (weak.includes(id)) continue;
  def.review = "developer-reviewed";
  marked++;
}
writeFileSync(file, JSON.stringify(defs, null, 2) + "\n");
console.log(`marked ${marked} reviewed; ${weak.length} stay unreviewed`);
