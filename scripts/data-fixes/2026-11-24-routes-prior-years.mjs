// One-off, 11-24-26. Earlier years' route maps checked against the weak routes (issue 14).
// The developer's reading: "most of these routes have been the same forever."
//
// - Diamondhead: the city's own route map (2022 file, still attached to its 2025 event page) has
//   arrows: south on Gex Drive from the circle, east on West Aloha, north on Kalani, then east on
//   Diamondhead Drive East to Golf Club Drive. The old trace went straight up Diamondhead Drive East.
// - Second Liners: the club's own map has arrows, the other way round from the old trace.
// - Biloxi Children's: the start is on Howard under the I-110 overpass (at Bohn Street), not at Caillavet.
// - JCCA and St. Paul's: the order already matched; a source now gives the direction.
//
// Changed lines go back to "unreviewed" for the developer to look at in the preview.
// Run: node scripts/data-fixes/2026-11-24-routes-prior-years.mjs
// Then: node scripts/trace-routes.mjs && node scripts/build-boxed-in.mjs && npm run check
import { readFileSync, writeFileSync } from "node:fs";

const defsFile = new URL("../../data/route-defs.json", import.meta.url);
const dataFile = new URL("../../data/parades.json", import.meta.url);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));
const data = JSON.parse(readFileSync(dataFile, "utf8"));

const SOURCES = {
  "diamondhead-route-map": {
    name: "City of Diamondhead parade route map (2022 file on the 2025 event page, archived copy)",
    kind: "city",
    url: "https://web.archive.org/web/2025/https://diamondhead.ms.gov/sites/default/files/fileattachments/events/page/40148/mardi_gras_parade_2-25-22.pdf",
  },
  "second-liners-site": { name: "Biloxi Second Liners parade page and route map", kind: "organiser", url: "https://www.biloxisecondliners.com/parade" },
  "st-pauls-route": { name: "St. Paul's Carnival Association parade route page", kind: "organiser", url: "https://www.stpaulcarnival.com/parade-route" },
  "wlox-2024": { name: "WLOX 2024 parade schedule list", kind: "news", url: "https://www.wlox.com/2023/12/29/list-2024-mardi-gras-parades-events-schedule/" },
  "cta-maps-2025": { name: "Coast Transit Authority 2025 parade maps", kind: "transit", url: "https://coasttransit.com/wp-content/uploads/2025/02/CTA_2025-MardiGrasRouteMaps.pdf" },
};
for (const [id, s] of Object.entries(SOURCES)) {
  if (data.sources[id] && JSON.stringify(data.sources[id]) !== JSON.stringify(s)) throw new Error(`source ${id} already exists and differs`);
  data.sources[id] = s;
}

const route = (id) => {
  if (!defs.routes[id]) throw new Error(`no such route: ${id}`);
  return defs.routes[id];
};
const addSources = (def, ...ids) => { def["read from"] = [...new Set([...def["read from"], ...ids])]; };

{
  const d = route("diamondhead");
  d.start = { street: "Gex Drive", cross: "Diamondhead Circle" };
  d.legs = [
    { along: "Gex Drive", to: "Aloha Circle" }, // Gex Drive, then West Aloha Drive (see aliases)
    { along: "Aloha Circle", to: "Kalani Drive" },
    { along: "Kalani Drive", to: "Diamondhead Drive East" },
    { along: "Diamondhead Drive East", to: "Golf Club Drive" },
    { along: "Golf Club Drive", to: "Country Club Circle" },
  ];
  // Gex Drive stops about 12 m short of West Aloha Drive in the open data, and gaps are bridged
  // only within one street name: so West Aloha is traced as part of Gex Drive.
  d.aliases = { "Gex Drive": ["West Aloha Drive"] };
  d.bridgeGapsMetres = 20;
  d.directionKnown = true;
  d.review = "unreviewed";
  addSources(d, "diamondhead-route-map");
  d.note = "The city's route map, with arrows: south on Gex Drive from the circle by City Hall, east on West Aloha Drive, north on Kalani Drive, east on Diamondhead Drive East, then Golf Club Drive to the country club. The open data calls the short link between West Aloha and Kalani Aloha Circle, and leaves a small gap where Gex meets West Aloha; the tool bridges it.";
}
{
  const d = route("second-liners");
  d.legs = [
    { along: "Howard Avenue", to: "Washington Loop" },
    { along: "Washington Loop", to: "Reynoir Street" },
    { along: "Reynoir Street", to: "Howard Avenue" },
    { along: "Howard Avenue", to: "Bellman Street" },
  ];
  d.directionKnown = true;
  d.review = "unreviewed";
  addSources(d, "second-liners-site");
  d.note = "The club's map, with arrows: a short way west on Howard Avenue, west along Dr. Martin Luther King Jr. Boulevard, south on Reynoir Street, then east on Howard Avenue back to the start. The open data names the boulevard \"Washington Loop\".";
}
{
  const d = route("biloxi-childrens");
  d.start = { street: "Howard Avenue", cross: "Bohn Street" };
  d.review = "unreviewed";
  addSources(d, "cta-maps-2025");
  d.note = "Starts on Howard Avenue under the I-110 overpass, by Bohn Street (transit authority 2025 map, city 2023 page). Ends at the Town Green.";
}
{
  const d = route("jcca");
  d.directionKnown = true;
  addSources(d, "wlox-2024");
  d.note = "WLOX 2024: east on Ingalls Avenue, north on Market Street, west on Jackson Avenue, south on Pascagoula Street.";
}
{
  const d = route("st-pauls");
  d.directionKnown = true;
  addSources(d, "st-pauls-route");
  d.note = "The krewe's route page: from Davis Avenue to Scenic Drive, west to Henderson Avenue, north to St. Louis Street, east to Church (the page says Church Street; the open data says Church Avenue), south to 2nd Street, east to Davis. Scenic Drive joins Beach Boulevard before Henderson Avenue.";
}

writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
writeFileSync(dataFile, JSON.stringify(data, null, 2) + "\n");
console.log("updated 5 routes and added", Object.keys(SOURCES).length, "sources");
