// Writes worker/src/parades.json: the small slice of the parade data the backend worker bundles
// (dates, time zone, the box around the regions). Run after data/parades.json or the routes change:
//   node scripts/build-worker-data.mjs
// `npm run check` reports the file when it is stale.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { buildWorkerData } from "../lib/worker-data.mjs";

const root = new URL("../", import.meta.url);
const parades = JSON.parse(readFileSync(new URL("data/parades.json", root), "utf8"));
const site = JSON.parse(readFileSync(new URL("data/site.json", root), "utf8"));
const routeFiles = {};
for (const f of readdirSync(new URL("data/routes/", root)).filter((n) => n.endsWith(".geojson"))) {
  routeFiles[f.slice(0, -".geojson".length)] = JSON.parse(readFileSync(new URL(`data/routes/${f}`, root), "utf8"));
}
writeFileSync(new URL("worker/src/parades.json", root), `${JSON.stringify(buildWorkerData(parades, routeFiles, site), null, 2)}\n`);
console.log("wrote worker/src/parades.json");
