// One-off, 11-24-26. The developer looked at the routes fixed from earlier years' maps
// (2026-11-24-routes-prior-years.mjs) and said: "alright let's mark those reviewed".
// JCCA was already reviewed; its fix only recorded the direction.
// Run: node scripts/data-fixes/2026-11-24-mark-fixed-routes-reviewed.mjs
// Then: node scripts/trace-routes.mjs && npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/route-defs.json", import.meta.url);
const fixed = ["diamondhead", "second-liners", "biloxi-childrens", "st-pauls"];

const defs = JSON.parse(readFileSync(file, "utf8"));
for (const id of fixed) {
  if (!defs.routes[id]) throw new Error(`no such route: ${id}`);
  defs.routes[id].review = "developer-reviewed";
}
writeFileSync(file, JSON.stringify(defs, null, 2) + "\n");
console.log(`marked ${fixed.length} routes developer-reviewed`);
