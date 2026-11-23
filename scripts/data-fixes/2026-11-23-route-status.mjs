// One-off, run 11-23-26: route status after the session viewed the route images on the WLOX
// 2026 list (found with scripts/research/list-article-images.mjs). Eleven parades move to
// "map-seen". The pet parade in Biloxi had no route image after all, so it moves to "none".
// Run: node scripts/data-fixes/2026-11-23-route-status.mjs
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("../../data/parades.json", import.meta.url);
const data = JSON.parse(readFileSync(path, "utf8"));

const seen = [
  "gautier", "long-beach", "little-rascals", "pine-island", "nereids", "jcca",
  "diamondhead", "st-pauls", "seahorse", "real-people", "pawseidon",
];
let changed = 0;
for (const p of data.parades) {
  if (seen.includes(p.id) && p.route.status !== "map-seen") {
    p.route.status = "map-seen";
    changed += 1;
  }
  if (p.id === "barkloxi" && p.route.status !== "none") {
    p.route.status = "none";
    p.route.group = null;
    p.route.note = "No route published; listed as an event at Point Cadet.";
    changed += 1;
  }
}
writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
console.log(`changed ${changed} parade(s)`);
