// Usage: node scripts/check-data.mjs [path-to-parades.json]
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { checkData } from "../lib/check-data.mjs";
import { buildWorkerData, workerDataProblems } from "../lib/worker-data.mjs";

const path = process.argv[2] ?? new URL("../data/parades.json", import.meta.url);
let data;
try {
  data = JSON.parse(readFileSync(path, "utf8"));
} catch (e) {
  console.log(`file: ${e.message}`);
  console.log("0 parades, 1 problems");
  process.exit(1);
}
// Route definitions and traced files are checked once the definitions file exists.
const defsUrl = new URL("../data/route-defs.json", import.meta.url);
let extra;
if (existsSync(defsUrl)) {
  try {
    const routeDefs = JSON.parse(readFileSync(defsUrl, "utf8"));
    const dir = new URL("../data/routes/", import.meta.url);
    const routeFiles = {};
    for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".geojson")) : []) {
      routeFiles[f.slice(0, -".geojson".length)] = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    }
    extra = { routeDefs, routeFiles };
  } catch (e) {
    console.log(`route data: ${e.message}`);
    console.log("0 parades, 1 problems");
    process.exit(1);
  }
}
// Drive times are checked once the file exists.
const driveUrl = new URL("../data/drive-times.json", import.meta.url);
if (existsSync(driveUrl)) {
  try {
    extra = { ...extra, driveTimes: JSON.parse(readFileSync(driveUrl, "utf8")) };
  } catch (e) {
    console.log(`drive times: ${e.message}`);
    console.log("0 parades, 1 problems");
    process.exit(1);
  }
}
// Traced closure shapes: a missing file counts as no entries, so a draw without one is flagged.
const closuresUrl = new URL("../data/closures.json", import.meta.url);
try {
  extra = { ...extra, closures: existsSync(closuresUrl) ? JSON.parse(readFileSync(closuresUrl, "utf8")) : { closures: {} } };
} catch (e) {
  console.log(`closures: ${e.message}`);
  console.log("0 parades, 1 problems");
  process.exit(1);
}
const problems = checkData(data, extra);
// The slice of the data the backend worker bundles must match the data.
if (extra?.routeFiles) {
  const site = JSON.parse(readFileSync(new URL("../data/site.json", import.meta.url), "utf8"));
  const haveUrl = new URL("../worker/src/parades.json", import.meta.url);
  const have = existsSync(haveUrl) ? readFileSync(haveUrl, "utf8") : "";
  problems.push(...workerDataProblems(buildWorkerData(data, extra.routeFiles, site), have));
}
for (const p of problems) console.log(`${p.where}: ${p.problem}`);
const count = Array.isArray(data?.parades) ? data.parades.length : 0;
console.log(`${count} parades, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
