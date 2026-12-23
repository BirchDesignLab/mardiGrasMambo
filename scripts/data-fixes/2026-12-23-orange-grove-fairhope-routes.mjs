// Two routes that had to stay in words until the Coast and Mobile maps were recut (2026-12-23):
//  1. Orange Grove (Gulfport), from two WLOX reports.
//  2. Downtown Fairhope, one route for three krewes: the City of Fairhope's visitors guide draws it, and the
//     Fairhope Mardi Gras guide publishes the same loop for 2027.
// Idempotent. After it: node scripts/trace-routes.mjs orange-grove fairhope-downtown, then build-boxed-in.mjs.
// Usage: node scripts/data-fixes/2026-12-23-orange-grove-fairhope-routes.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { updateRules } from "../../lib/rules-file.mjs";

const READ = "2026-12-23";
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const CITY = "fairhope-visitors-guide";
const model0 = flat(model);
if (!model0.publishers?.["city-of-fairhope"] && !model.publishers["city-of-fairhope"]) {
  model.publishers["city-of-fairhope"] = { name: "City of Fairhope", url: "https://www.fairhopeal.gov" };
  appendIds(model, [{ kind: "publisher", id: "city-of-fairhope" }], READ);
}
if (!model0.sources[CITY]) {
  addSource(model, "al-mobile", CITY, { name: "City of Fairhope visitors guide, Mardi Gras parade route", kind: "city", publisher: "city-of-fairhope", url: "https://www.fairhopeal.gov/DocumentCenter/View/422/Fairhope-Albama-Visitors-Giude-PDF" });
  appendIds(model, [{ kind: "source", id: CITY }], READ);
}

const DEFS = {
  "orange-grove": {
    town: "Gulfport", bbox: [30.42, -89.13, 30.49, -89.05], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "Klein Road", cross: "Community Road" },
    legs: [{ along: "Klein Road", to: "Dedeaux Road" }, { along: "Dedeaux Road", to: "Three Rivers Road" }],
    "read from": ["wlox-2027", "wlox-orange-grove-2027"],
    note: "The reports start it on Community Road without saying where. The line starts at the corner of Community and Klein.",
  },
  "fairhope-downtown": {
    town: "Fairhope", bbox: [30.509, -87.911, 30.532, -87.896], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "Section Street", cross: "Oak Street" },
    legs: [["Section Street", "Fels Avenue"], ["Fels Avenue", "Church Street"], ["Church Street", "Fairhope Avenue"], ["Fairhope Avenue", "North Bancroft Street"],
      ["North Bancroft Street", "Magnolia Avenue"], ["Magnolia Avenue", "Church Street"], ["Church Street", "Fels Avenue"], ["Fels Avenue", "Section Street"], ["Section Street", "Oak Street"]]
      .map(([along, to]) => ({ along, to })),
    aliases: { "Section Street": ["North Section Street", "South Section Street"], "Church Street": ["North Church Street", "South Church Street"] },
    "read from": [CITY, "fairhope-mardi-gras-guide-2027"],
    note: "Floats start and end at the Civic Center. The line starts and ends at Oak and Section streets, next to it.",
  },
};
const file = fileURLToPath(new URL("../../data/route-defs.json", import.meta.url));
const defs = JSON.parse(readFileSync(file, "utf8"));
Object.assign(defs.routes, DEFS);
writeFileSync(file, JSON.stringify(defs, null, 2) + "\n");

appendIds(model, Object.keys(DEFS).map((id) => ({ kind: "group", id })), READ);
const series = (region, id) => model.regions[region].events.find((s) => s.id === id);
series("ms-coast", "orange-grove-mardi-gras").route = { status: "text", group: "orange-grove", note: "The line starts at Community and Klein. No source says exactly where the parade forms up on Community Road." };
for (const id of ["knights-of-ecor-rouge", "maids-of-jubilee", "order-of-mystic-magnolias"]) {
  const s = series("al-mobile", id);
  s.route = { status: "map-seen", group: "fairhope-downtown", note: "Floats start and finish at the Civic Center. The line starts and ends next to it, at Oak and Section." };
  delete s.seasons["2027"].route; // the words written while there was no line
}
writeModel(root, model);
updateRules(root, flat(model));
console.log("routes written");
