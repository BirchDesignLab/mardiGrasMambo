// One-off, run 11-23-26: rewrites the route definitions to match how the open street data
// names things, now that tracing runs from the local extract. Adds the routes that were
// pending for want of a point. Readings are the session's, from the published 2026 maps;
// every route stays "unreviewed" until the developer has checked it.
// Run: node scripts/data-fixes/2026-11-23-route-defs-local.mjs
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("../../data/route-defs.json", import.meta.url);
const defs = JSON.parse(readFileSync(path, "utf8"));
const base = { year: 2026, review: "unreviewed" };
const R = defs.routes;

const biloxi = { town: "Biloxi", bbox: [30.38, -88.93, 30.42, -88.86] };
const howard = { "Howard Avenue": ["West Howard Avenue", "East Howard Avenue", "Vieux Marche Ml", "Vieux Marche Mill"] };
const mlk = "The open data names Dr. Martin Luther King Jr. Boulevard \"Washington Loop\".";

R["biloxi-main"] = {
  ...biloxi, ...base, directionKnown: true,
  aliases: { ...howard, "Washington Loop": ["East Washington Loop"] },
  start: { street: "Main Street", cross: "Esters Boulevard" },
  legs: [
    { along: "Main Street", to: "Beach Boulevard" },
    { along: "Beach Boulevard", to: "Lameuse Street" },
    { along: "Lameuse Street", to: "Washington Loop" },
    { along: "Washington Loop", to: "Reynoir Street" },
    { along: "Reynoir Street", to: "Howard Avenue" },
    { along: "Howard Avenue", to: "Porter Avenue" },
    { along: "Porter Avenue", to: "Beach Boulevard" },
  ],
  "read from": ["wlox-2026", "biloxi-2026", "cta-maps-2026"],
  note: `Shared by two parades; the city map says they follow the same route. ${mlk} Howard Avenue changes name along the way.`,
};

R["second-liners"] = {
  ...biloxi, ...base, directionKnown: false,
  aliases: { ...howard, "Washington Loop": ["East Washington Loop"] },
  start: { street: "Howard Avenue", cross: "Bellman Street" },
  legs: [
    { along: "Howard Avenue", to: "Reynoir Street" },
    { along: "Reynoir Street", to: "Washington Loop" },
    { along: "Washington Loop", to: "Howard Avenue" },
    { along: "Howard Avenue", to: "Bellman Street" },
  ],
  "read from": ["wlox-2026", "biloxi-2026"],
  note: `The city says it begins and ends on Bellman Street. Which way round is not shown. ${mlk}`,
};

R["biloxi-childrens"] = {
  ...biloxi, ...base, directionKnown: true,
  aliases: howard,
  start: { street: "Howard Avenue", cross: "Caillavet Street" },
  legs: [
    { along: "Howard Avenue", to: "Lameuse Street" },
    { along: "Lameuse Street", to: "Jackson Street" },
  ],
  "read from": ["biloxi-2026", "cta-maps-2026"],
  note: "Low confidence on the start corner. Ends at the Town Green.",
};

R["st-pauls"] = {
  town: "Pass Christian", bbox: [30.29, -89.28, 30.34, -89.19], ...base, directionKnown: false,
  aliases: {
    "Scenic Drive": ["East Scenic Drive", "West Scenic Drive", "West Beach Boulevard"],
    "2nd Street": ["East 2nd Street", "West 2nd Street"],
  },
  start: { street: "Davis Avenue", cross: "2nd Street" },
  legs: [
    { along: "Davis Avenue", to: "Scenic Drive" },
    { along: "Scenic Drive", to: "Henderson Avenue" },
    { along: "Henderson Avenue", to: "Saint Louis Street" },
    { along: "Saint Louis Street", to: "Church Avenue" },
    { along: "Church Avenue", to: "2nd Street" },
    { along: "2nd Street", to: "Davis Avenue" },
  ],
  "read from": ["wlox-2026"],
  note: "The map shows a jog between Henderson Avenue and 2nd Street without naming it; Saint Louis Street and Church Avenue are from the open data. Scenic Drive joins Beach Boulevard before Henderson Avenue.",
};

const bsl = { town: "Bay St. Louis", bbox: [30.28, -89.38, 30.34, -89.30] };
const necaise = { "Necaise Avenue": ["South Necaise Avenue", "North Necaise Avenue"] };
const beach = { "Beach Boulevard": ["South Beach Boulevard", "North Beach Boulevard"] };

R["real-people"] = {
  ...bsl, ...base, directionKnown: false,
  aliases: { ...necaise, ...beach },
  bridgeGapsMetres: 30,
  start: { street: "Necaise Avenue", cross: "Bookter Street" },
  legs: [
    { along: "Necaise Avenue", to: "Main Street" },
    { along: "Main Street", to: "Beach Boulevard" },
    { along: "Beach Boulevard", to: "Union Street" },
    { along: "Union Street", to: "Blaize Avenue" },
    { along: "Blaize Avenue", to: "Sycamore Street" },
    { along: "Sycamore Street", to: "Old Spanish Trail" },
    { along: "Old Spanish Trail", to: "Bookter Street" },
    { along: "Bookter Street", to: "Necaise Avenue" },
  ],
  "read from": ["wlox-2026"],
  note: "Necaise Avenue has a short break in the open data by Bookter Street; the tool bridges it.",
};

R.seahorse = {
  ...bsl, ...base, directionKnown: true,
  aliases: { ...necaise, ...beach, "2nd Street": ["North 2nd Street", "South 2nd Street"] },
  bridgeGapsMetres: 30,
  start: { street: "Bookter Street", cross: "Depot Way" },
  legs: [
    { along: "Bookter Street", to: "Necaise Avenue" },
    { along: "Necaise Avenue", to: "Main Street" },
    { along: "Main Street", to: "2nd Street" },
    { along: "2nd Street", to: "Ulman Avenue" },
    { along: "Ulman Avenue", to: "Beach Boulevard" },
    { along: "Beach Boulevard", to: "Court Street" },
    { along: "Court Street", to: "2nd Street" },
  ],
  "read from": ["wlox-2026", "gcw-seahorse-2026"],
  note: "The map has arrows. It starts at the depot and ends at the parking garage on Court Street; the line runs the length of Court Street.",
};

R.pawseidon = {
  ...bsl, ...base, directionKnown: false,
  start: { street: "Depot Way", cross: "Bookter Street" },
  legs: [
    { along: "Depot Way", to: "Blaize Avenue" },
    { along: "Blaize Avenue", to: "Bookter Street" },
    { along: "Bookter Street", to: "Depot Way" },
  ],
  "read from": ["wlox-2026"],
  note: "A short loop by the depot. The map marks the start and end near Keller Street; the line closes the loop along Bookter Street.",
};

R["long-beach"] = {
  town: "Long Beach", bbox: [30.33, -89.20, 30.38, -89.12], ...base, directionKnown: true,
  aliases: {
    "Cleveland Avenue": ["North Cleveland Avenue", "South Cleveland Avenue"],
    "Beach Boulevard": ["East Beach Boulevard", "West Beach Boulevard"],
    "1st Street": ["East 1st Street", "West 1st Street"],
    "Railroad Street": ["East Railroad Street", "West Railroad Street"],
  },
  bridgeGapsMetres: 30,
  start: { street: "Cleveland Avenue", cross: "Railroad Street" },
  legs: [
    { along: "Cleveland Avenue", to: "Beach Boulevard" },
    { along: "Beach Boulevard", to: "Jeff Davis Avenue" },
    { along: "Jeff Davis Avenue", to: "1st Street" },
  ],
  "read from": ["wlox-2026"],
  note: "The map starts a little north of Railroad Street, by the school, and ends on 1st Street just east of Jeff Davis Avenue. The line starts at Railroad Street and ends at the 1st Street corner.",
};

R["pine-island"] = {
  town: "Vancleave", bbox: [30.38, -88.75, 30.55, -88.60], ...base, directionKnown: true,
  start: { street: "Johns Bayou Road", point: [-88.6385, 30.4892] },
  legs: [
    { along: "Johns Bayou Road", to: "Paige Bayou Road" },
    { along: "Paige Bayou Road", to: "Rouses Marina Road" },
    { along: "Rouses Marina Road", point: [-88.6527, 30.4868] },
  ],
  "read from": ["wlox-2026"],
  note: "From the south end of Johns Bayou Road to the end of Rouses Marina Road. The map spells it Rouse Marina Road.",
};

R.nereids = {
  town: "Waveland", bbox: [30.27, -89.43, 30.33, -89.33], ...base, directionKnown: true,
  start: { street: "US 90", cross: "Washington Street" },
  legs: [{ along: "US 90", to: "Waveland Avenue" }],
  "read from": ["wlox-2026"],
  note: "West along US 90 from Washington Street, past Nicholson Avenue. The map does not name where it ends; Waveland Avenue is the nearest main corner to the end mark.",
};

R.diamondhead = {
  town: "Diamondhead", bbox: [30.35, -89.42, 30.42, -89.33], ...base, directionKnown: true,
  start: { street: "Diamondhead Drive East", cross: "Diamondhead Circle" },
  legs: [
    { along: "Diamondhead Drive East", to: "Golf Club Drive" },
    { along: "Golf Club Drive", to: "Country Club Circle" },
  ],
  "read from": ["wlox-2026", "diamondhead-city"],
  note: "Low confidence. City Hall to the country club. The map labels the first stretch Gex Drive, but in the open data the road from the circle by City Hall to Golf Club Drive is Diamondhead Drive East; the line follows that.",
};

R["north-bay"] = {
  town: "D'Iberville and St. Martin", bbox: [30.40, -88.93, 30.47, -88.80], ...base, directionKnown: true,
  start: { street: "Lemoyne Boulevard", point: [-88.861, 30.4435] },
  legs: [
    { along: "Lemoyne Boulevard", to: "Lamey Bridge Road" },
    { along: "Lamey Bridge Road", to: "Central Avenue" },
    { along: "Central Avenue", to: "Rodriguez Street" },
    { along: "Rodriguez Street", to: "Auto Mall Parkway" },
    { along: "Auto Mall Parkway", point: [-88.8995, 30.4422] },
  ],
  "read from": ["wlox-2026", "cta-maps-2026"],
  note: "The start on Lemoyne Boulevard is placed from the map's scale and is approximate. Ends at the north end of Auto Mall Parkway.",
};

R["second-street"] = {
  town: "Gulfport", bbox: [30.35, -89.12, 30.40, -89.03], ...base, directionKnown: true,
  start: { street: "15th Street", cross: "22nd Avenue" },
  legs: [
    { along: "15th Street", to: "20th Avenue" },
    { along: "20th Avenue", to: "2nd Street" },
    { along: "2nd Street", to: "Oak Avenue" },
  ],
  "read from": ["wlox-2026", "cta-maps-2026"],
  note: "The map does not name the east end; the line runs to the end of 2nd Street at Oak Avenue.",
};

// The open data has no street by this name, so the Gautier loop cannot be traced yet.
delete R.gautier;
defs.pending = {
  gautier: "William Paynes Boulevard is not named in the open street data; needs the developer or a fix to the open data.",
};

writeFileSync(path, `${JSON.stringify(defs, null, 2)}\n`);
console.log(`${Object.keys(R).length} routes defined, ${Object.keys(defs.pending).length} pending`);
