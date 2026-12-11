// Writes worker/src/rules.json: the small slice of the data the backend worker bundles (time zone,
// the box around the routes, route lengths, former ids, and each series' slot and written runs).
// Run after the events or the routes change:
//   node scripts/build-worker-data.mjs
// `npm run check` reports the file when it is stale.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";

const root = new URL("../", import.meta.url);
const data = flat(readModel(fileURLToPath(root)));
const routeFiles = {};
for (const f of readdirSync(new URL("data/routes/", root)).filter((n) => n.endsWith(".geojson"))) {
  routeFiles[f.slice(0, -".geojson".length)] = JSON.parse(readFileSync(new URL(`data/routes/${f}`, root), "utf8"));
}
writeFileSync(new URL("worker/src/rules.json", root), `${JSON.stringify(buildWorkerRules(data, routeFiles), null, 2)}\n`);
console.log("wrote worker/src/rules.json");
