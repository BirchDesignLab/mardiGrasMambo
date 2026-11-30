// One-off, 11-29-26. Gautier's route.status moves from "map-seen" to "text".
//
// The parade page and the route card now say what a traced line was drawn from, by route.status:
// only "map-seen" says "Traced from the <year> published map". Gautier was marked "map-seen" on
// 11-23 (scripts/data-fixes/2026-11-23-route-status.mjs) when the route image on the WLOX 2026 list
// was looked at, but it could not be traced then. The line traced on 11-24
// (scripts/data-fixes/2026-11-24-routes-no-map.mjs) was not drawn from that image: its sources are
// a WXXV 2026 report naming the closed streets and the 2024 schedule, the loop order comes from an
// undated listing, and it leaves out the two streets of the 2026 extended route. So the line on the
// page is from words, and "published map" would be untrue.
//
// When the line is redrawn from a published map, set the status back to "map-seen".
// Run: node scripts/data-fixes/2026-11-29-gautier-route-text.mjs && npm run check
import { readFileSync, writeFileSync } from "node:fs";

const dataFile = new URL("../../data/parades.json", import.meta.url);
const data = JSON.parse(readFileSync(dataFile, "utf8"));

const p = data.parades.find((x) => x.id === "gautier");
if (!p) throw new Error("no such parade: gautier");
if (p.route.group !== "gautier") throw new Error(`unexpected route group: ${p.route.group}`);
if (p.route.status === "text") {
  console.log("gautier already text");
} else {
  p.route.status = "text";
  writeFileSync(dataFile, JSON.stringify(data, null, 2) + "\n");
  console.log("gautier route.status set to text");
}
