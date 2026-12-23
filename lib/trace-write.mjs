// What trace-routes does with a traced line: build the route's feature, carrying forward what is kept
// from the earlier file (lots, sit-down spots, boxed-in streets), keep an older season's line under
// history, write the file, and note a changed line in the ledger. Node only.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { carryBoxedIn } from "./boxed-in-build.mjs";
import { carryLots } from "./lots.mjs";
import { keepRouteVersion, routeChangeLedger } from "./route-history.mjs";
import { carrySitDown } from "./sit-down.mjs";
import { defHash } from "./street-data.mjs";

const round2 = (n) => Math.round(n * 100) / 100;

// Marks a layer as worked out for the line as it is defined now, found or not, so a route the script has not
// seen since it was traced fails the data check instead of quietly showing nothing. Build side: never on a phone.
export const markWorked = (properties, layer) => { properties.worked = { ...properties.worked, [layer]: properties.defHash }; };
const carryWorked = (before, properties) => (before?.worked && before.defHash === properties.defHash ? { ...properties, worked: before.worked } : properties);

// `line` is buildLine's answer ({ coordinates, lengthMiles, legs }); `earlier` is the old file's properties.
export function tracedFeature({ group, def, line, earlier }) {
  return {
    type: "Feature",
    properties: carryWorked(earlier, carryLots(earlier, carrySitDown(earlier, carryBoxedIn(earlier, {
      group,
      town: def.town,
      year: def.year,
      review: def.review,
      directionKnown: def.directionKnown,
      ...(def["checked by script"] ? { scriptChecked: def["checked by script"].read, ...(def["checked by script"].against === "map" ? { scriptCheckedAgainst: "map" } : {}) } : {}),
      lengthMiles: round2(line.lengthMiles),
      legs: line.legs.map((l) => ({ ...l, lengthMiles: round2(l.lengthMiles) })),
      defHash: defHash(def),
      attribution: "\u00a9 OpenStreetMap contributors",
    })))),
    geometry: { type: "LineString", coordinates: line.coordinates },
  };
}

// Writes <root>/data/routes/<group>.geojson. Returns { feature, kept, earlier }; `kept` is the history path or null.
export function writeTracedRoute({ root, group, def, line, now }) {
  const outFile = join(root, "data", "routes", `${group}.geojson`);
  let earlier;
  try {
    earlier = JSON.parse(readFileSync(outFile, "utf8")).properties;
  } catch {
    earlier = undefined;
  }
  const feature = tracedFeature({ group, def, line, earlier });
  const kept = keepRouteVersion(root, group, feature);
  writeFileSync(outFile, JSON.stringify(feature, null, 2) + "\n");
  if (kept) routeChangeLedger(root, group, earlier, feature.properties, def["read from"] ?? [], now);
  return { feature, kept, earlier };
}
