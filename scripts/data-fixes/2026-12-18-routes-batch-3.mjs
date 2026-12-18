// One-off: #320 routes batch 3, read 12-18-26. Writes route definitions into data/route-defs.json, adds the sources they
// read, reserves the group ids, and links each parade to its group once the group has a traced line in data/routes/.
// Tracing is separate, one group at a time (node scripts/trace-routes.mjs <group>). Run this script, trace, run it again
// (it links), then node scripts/build-worker-data.mjs.
// Usage: node scripts/data-fixes/2026-12-18-routes-batch-3.mjs [--dry-run]
//
// Left out, and why, is in the handoff for this lane (private notes) and in the PR text.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-18";

const mg = (slug, name) => [`mgno-${slug}-route-2027`, { name: `MardiGrasNewOrleans.com: ${name} parade route`, kind: "tourism", url: `https://www.mardigrasneworleans.com/parades/${slug}`, publisher: "mardigrasneworleans-com" }];

// [region, id, source]
const newSources = [
  ...[
    ["krewe-of-eve", "Krewe of Eve"], ["krewe-of-bush", "Krewe of Bush"], ["krewe-of-folsom", "Krewe of Folsom"],
    ["krewe-of-pearl-river-lions-club", "Pearl River Lions"], ["krewe-of-nomtoc", "Krewe of NOMTOC"], ["krewe-boheme", "Krewe Boheme"],
    ["krewe-du-vieux", "Krewe du Vieux"], ["krewe-of-cork", "Krewe of Cork"], ["krewedelusion", "krewedelusion"],
    ["tit-rex", "'tit Rex"],
  ].map(([slug, name]) => ["la-nola", ...mg(slug, name)]),
  ["la-capital", "spanish-town-parade-map-2027", { name: "Krewe of Spanish Town, parade map (2027 page)", kind: "organiser", url: "https://drive.google.com/file/d/1k683bAekovDJ1E-uFN04y77iiXFHXjnO/view", publisher: "spanish-town-mardi-gras" }],
];

const NOTE_MGNO = "The parade's page on MardiGrasNewOrleans.com links a map (Google My Maps) with a written description and a drawn line; the streets are read from the description and the traced line was checked against the drawn one.";

const defs = {};
const links = []; // [series id, group, status, note]

// ---- St. Mary Parish (Cajun Coast 2027 page, opened 12-18-26) --------------------------------------------------------------
const CC = "Cajun Coast's 2027 parade list (the page names every street in order)";

Object.assign(defs, {
  "morgan-city-adonis": {
    town: "Morgan City", bbox: [29.68, -91.235, 29.725, -91.175], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "2nd Street", point: [-91.20978, 29.69847] },
    legs: [
      { along: "2nd Street", to: "Onstead Street" },
      { along: "Onstead Street", to: "6th Street" },
      { along: "6th Street", to: "Marguerite Street" },
      { along: "Marguerite Street", to: "9th Street" },
      { along: "9th Street", to: "Brashear Avenue" },
      { along: "Brashear Avenue", to: "Victor II Boulevard" },
      { along: "Victor II Boulevard", to: "Myrtle Street" },
    ],
    "read from": ["cajun-coast-2027"],
    note: `${CC}: begins on 2nd Street under the La. 182 bridge, to Onstead Street, down Sixth Street to Marguerite Street, Ninth Street (Hwy. 70), Brashear Avenue onto Victor II Boulevard, ending at the Morgan City Auditorium on Myrtle Street. The start is the point on 2nd Street where the La. 182 bridge crosses over it in the street data. The end is placed where Victor II Boulevard meets Myrtle Street, the nearest cross street to the auditorium.`,
  },
});
links.push(["krewe-of-adonis", "morgan-city-adonis", "text", "Cajun Coast's 2027 list. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."]);

const MC_BBOX = [29.68, -91.235, 29.725, -91.175];
const MC_START = { street: "2nd Street", point: [-91.20978, 29.69847] };
const MC_HEAD = [
  { along: "2nd Street", to: "Onstead Street" },
  { along: "Onstead Street", to: "6th Street" },
];
const MC_TAIL = [
  { along: "6th Street", to: "Marguerite Street" },
  { along: "Marguerite Street", to: "9th Street" },
  { along: "9th Street", to: "Clothilde Street" },
  { along: "Clothilde Street", to: "Victor II Boulevard" },
  { along: "Victor II Boulevard", to: "Myrtle Street" },
];
const MC_NOTE = "begins on 2nd Street under the La. 182 bridge, to Onstead Street, down Sixth Street to Marguerite Street, Ninth Street (Hwy. 70), Clothilde Street onto Victor II Boulevard, ending at the Morgan City Auditorium on Myrtle Street. The start is the point on 2nd Street where the La. 182 bridge crosses over it in the street data (the piece joined to Onstead Street; a second piece of 2nd Street, about half a mile southwest, also passes under La. 182 but does not join it). The end is placed where Victor II Boulevard meets Myrtle Street, the nearest cross street to the auditorium.";
Object.assign(defs, {
  "morgan-city-galatea": {
    town: "Morgan City", bbox: MC_BBOX, year: 2027, review: "unreviewed", directionKnown: true, start: MC_START,
    legs: [...MC_HEAD, ...MC_TAIL], "read from": ["cajun-coast-2027"],
    note: `${CC}, for the Krewe of Galatea and the Krewe of Hera: ${MC_NOTE} The Krewe of Nike and the Krewe of Hannibal follow the Galatea parade, per the same list.`,
  },
  "morgan-city-hephaestus": {
    town: "Morgan City", bbox: MC_BBOX, year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "6th Street", cross: "Sycamore Street" },
    legs: MC_TAIL, "read from": ["cajun-coast-2027"],
    note: `${CC}: begins at the corner of Sixth and Sycamore Streets and follows Sixth Street to Marguerite Street, Ninth Street (Hwy. 70), Clothilde Street onto Victor II Boulevard, ending at the Morgan City Auditorium on Myrtle Street. The end is placed where Victor II Boulevard meets Myrtle Street, the nearest cross street to the auditorium.`,
  },
});
links.push(
  ["krewe-of-galatea", "morgan-city-galatea", "text", "Cajun Coast's 2027 list. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."],
  ["krewe-of-hera", "morgan-city-galatea", "text", "Cajun Coast's 2027 list gives Hera the same streets as Galatea. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."],
  ["krewe-of-nike", "morgan-city-galatea", "text", "Cajun Coast's 2027 list says Nike follows the Galatea parade, so the route is Galatea's. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."],
  ["krewe-of-hannibal", "morgan-city-galatea", "text", "Cajun Coast's 2027 list says Hannibal follows the Nike parade, which follows Galatea, so the route is Galatea's. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."],
  ["krewe-of-hephaestus", "morgan-city-hephaestus", "text", "Cajun Coast's 2027 list. The end is placed at Myrtle Street, the nearest cross street to the Morgan City Auditorium."],
);

// ---- Northshore and New Orleans: the maps linked from MardiGrasNewOrleans.com (opened 12-18-26) ----------------------------
const NS = (slug) => `mgno-${slug}-route-2027`;
const kml = (what) => `Read from the map linked on the parade's page on MardiGrasNewOrleans.com (a Google My Maps map with a written description and a drawn line)${what ? `; ${what}` : ""}. The streets come from the description, and the traced line was checked against the drawn one.`;

Object.assign(defs, {
  "mandeville-eve": {
    town: "Mandeville", bbox: [30.36, -90.14, 30.41, -90.06], year: 2025, review: "unreviewed", directionKnown: true,
    aliases: { "Asbury Drive": ["Ashbury Drive"] },
    bridgeGapsMetres: 120,
    start: { street: "Asbury Drive", cross: "Highway 190" },
    legs: [
      { along: "Highway 190", to: "Highway 22" },
      { along: "Highway 22", to: "West Causeway Approach" },
      { along: "West Causeway Approach", to: "Monroe Street" },
      { along: "Monroe Street", to: "East Causeway Approach" },
      { along: "East Causeway Approach", to: "Highway 190" },
    ],
    "read from": [NS("krewe-of-eve")],
    note: `${kml("its title says 2025, and the page lists the parade for 2027")} From Ashbury Drive and Highway 190 (Emerald Road) west on 190, merging with Highway 22, southeast on the West Causeway Approach to North Causeway Boulevard, under North Causeway and back east on the East Causeway Approach to Highway 190. The trace joins the two approaches with Monroe Street, as the drawn line does. The open data spells the first street Asbury Drive.`,
  },
  "bush-recreation-center": {
    town: "Bush", bbox: [30.585, -89.92, 30.62, -89.87], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "Watts Thomas Road", point: [-89.8962443, 30.6012958] },
    legs: [
      { along: "Watts Thomas Road", to: "Cowart Road" },
      { along: "Cowart Road", to: "Sticker Road" },
      { along: "Sticker Road", to: "LA 41" },
      { along: "LA 41", to: "Watts Thomas Road" },
      { along: "Watts Thomas Road", point: [-89.8962443, 30.6012958] },
    ],
    "read from": [NS("krewe-of-bush")],
    note: `${kml("the map is undated and the page lists the parade for 2027")} South from the St. Tammany Recreation Center on Watts-Thomas Road, left on Cowart Road to Highway 41, left on 41 and left on Watts-Thomas Road back to the center. In the open data Cowart Road turns north as Sticker Road, which meets Highway 41 (LA 41, unnamed there). The center is placed from the map's own mark.`,
  },
  "folsom-magnolia-park": {
    town: "Folsom", bbox: [30.615, -90.2, 30.64, -90.18], year: 2027, review: "unreviewed", directionKnown: true,
    bridgeGapsMetres: 90,
    start: { street: "Olive Street", point: [-90.1895177, 30.6272992] },
    legs: [
      { along: "Olive Street", to: "Cleveland Street" },
      { along: "Cleveland Street", to: "Highway 25" },
      { along: "Highway 25", to: "Jackson Street" },
      { along: "Jackson Street", to: "Olive Street" },
      { along: "Olive Street", point: [-90.1895177, 30.6272992] },
    ],
    "read from": [NS("krewe-of-folsom")],
    note: `${kml("the map is undated and the page lists the parade for 2027")} From Magnolia Park (Olive and Garfield Streets) north on Olive Street, right on Cleveland Street, right on Orange Street (Highway 25) and right on Jackson Street back to the park. Olive and Garfield Streets do not meet in the open data, so the park is placed from the map's own mark. The drawn line on the map is a longer loop than the description (about 1.7 miles); the trace follows the description. Check which is right.`,
  },
  "pearl-river-lions": {
    town: "Pearl River", bbox: [30.355, -89.785, 30.39, -89.735], year: 2027, review: "unreviewed", directionKnown: true,
    aliases: { "Highway 41": ["Watts Road"] },
    start: { street: "Willis Alley", point: [-89.747094, 30.3762417] },
    legs: [
      { along: "Willis Alley", to: "Highway 3081" },
      { along: "Highway 3081", to: "Highway 41" },
      { along: "Highway 41", to: "Pine Street" },
    ],
    "read from": [NS("krewe-of-pearl-river-lions-club")],
    note: `${kml("the map is undated and the page lists the parade for 2027")} From the Pearl River Town Hall on Willis Alley east, right (south) on Highway 3081, right (west) on Highway 41 to Pine Street, where it ends. The open data names Highway 41 here Watts Road. The text on this page and the drawn line differ in detail; an older text for this parade gave a different start (Oak and Ash Streets) and end (Taylor Street). The trace follows the map's description.`,
  },
  "nomtoc-westbank": {
    town: "New Orleans", bbox: [29.915, -90.075, 29.96, -90.005], year: 2025, review: "unreviewed", directionKnown: true,
    joinCornersMetres: 80,
    bridgeGapsMetres: 60,
    start: { street: "Holiday Drive", cross: "Wall Boulevard" },
    legs: [
      { along: "Holiday Drive", to: "General Meyer Avenue" },
      { along: "General Meyer Avenue", to: "Newton Street" },
      { along: "Newton Street", to: "L. B. Landry Avenue" },
      { along: "L. B. Landry Avenue", to: "Mardi Gras Boulevard" },
      { along: "Mardi Gras Boulevard", to: "Nunez Street" },
      { along: "Nunez Street", to: "Socrates Street" },
      { along: "Socrates Street", to: "Teche Street" },
      { along: "Teche Street", to: "Newton Street" },
      { along: "Newton Street", to: "General Meyer Avenue" },
    ],
    "read from": [NS("krewe-of-nomtoc")],
    note: `${kml("its title says 2025, and the page lists the parade for 2027")} From Holiday Drive and Wall Boulevard north to General Meyer Avenue, west to L. B. Landry Avenue, south to Mardi Gras Boulevard, west to Nunez Street, north to Socrates Street, left to Teche Street, north to Newton Street and east to General Meyer Avenue and Shirley Drive. The drawn line shows that between General Meyer Avenue and L. B. Landry Avenue the parade runs west on Newton Street, where General Meyer Avenue ends at Behrman Avenue; the trace does the same.`,
  },
});
links.push(
  ["krewe-of-eve", "mandeville-eve", "map-seen", "The map linked from MardiGrasNewOrleans.com, titled 2025; the krewe's own site gives the 2027 date and no route."],
  ["krewe-of-bush", "bush-recreation-center", "map-seen", "The map linked from MardiGrasNewOrleans.com (undated)."],
  ["krewe-of-folsom", "folsom-magnolia-park", "map-seen", "The map linked from MardiGrasNewOrleans.com (undated)."],
  ["pearl-river-lions", "pearl-river-lions", "map-seen", "The map linked from MardiGrasNewOrleans.com (undated). An earlier text on this page gave a different start and end."],
  ["nomtoc", "nomtoc-westbank", "map-seen", "The map linked from MardiGrasNewOrleans.com, titled 2025; the krewe's own site gives the 2027 date and no route."],
);

const FQ = [29.93, -90.085, 29.98, -90.04];
Object.assign(defs, {
  "new-orleans-boheme": {
    town: "New Orleans", bbox: FQ, year: 2025, review: "unreviewed", directionKnown: true, bridgeGapsMetres: 60,
    start: { street: "Decatur Street", cross: "Mandeville Street" },
    legs: [
      { along: "Decatur Street", to: "Frenchmen Street" },
      { along: "Frenchmen Street", to: "Royal Street" },
      { along: "Royal Street", to: "Ursulines Avenue" },
      { along: "Ursulines Avenue", to: "North Rampart Street" },
      { along: "North Rampart Street", to: "Toulouse Street" },
      { along: "Toulouse Street", to: "Decatur Street" },
      { along: "Decatur Street", to: "Canal Street" },
      { along: "Canal Street", point: [-90.0654277, 29.9504383] },
    ],
    "read from": [NS("krewe-boheme")],
    note: `${kml("its title says 2025")} Lines up at Mandeville and Decatur Streets, down Decatur Street, right on Frenchmen Street, left on Royal Street for about eight blocks, right on Ursulines Avenue, left on North Rampart Street, left on Toulouse Street, right on Decatur Street, left on Canal Street, and disbands at 6 Canal Street (The Fillmore). The end is placed from the map's finish mark.`,
  },
  "new-orleans-krewe-du-vieux": {
    town: "New Orleans", bbox: FQ, year: 2025, review: "unreviewed", directionKnown: true,
    start: { street: "Marigny Street", cross: "Decatur Street" },
    legs: [
      { along: "Marigny Street", to: "Chartres Street" },
      { along: "Chartres Street", to: "Franklin Avenue" },
      { along: "Franklin Avenue", to: "Royal Street" },
      { along: "Royal Street", to: "Frenchmen Street" },
      { along: "Frenchmen Street", to: "Decatur Street" },
      { along: "Decatur Street", to: "Saint Philip Street" },
      { along: "Saint Philip Street", to: "Royal Street" },
      { along: "Royal Street", to: "Toulouse Street" },
      { along: "Toulouse Street", to: "Decatur Street" },
      { along: "Decatur Street", to: "North Peters Street" },
      { along: "North Peters Street", to: "Tchoupitoulas Street" },
      { along: "Tchoupitoulas Street", to: "Andrew Higgins Street" },
      { along: "Andrew Higgins Street", point: [-90.065784, 29.9418465] },
    ],
    "read from": [NS("krewe-du-vieux")],
    note: `${kml("its title says 2025; the krewe's own 2027 route picture shows no route line, so this is the earlier route")} Begins at Decatur and Marigny Streets, up Marigny Street to Chartres Street, Franklin Avenue, Royal Street, Frenchmen Street, Decatur Street through the French Quarter, Saint Philip Street, Royal Street, Toulouse Street, Decatur Street, North Peters Street and Tchoupitoulas Street, ending on Andrew Higgins Street in front of the Sugar Mill. The drawn line starts a few blocks before Decatur and Marigny Streets and comes back up Tchoupitoulas Street after the end; the trace follows the description. The end is placed from the map's finish mark.`,
  },
});
Object.assign(defs, {
  "new-orleans-cork": {
    town: "New Orleans", bbox: FQ, year: 2027, review: "unreviewed", directionKnown: true, bridgeGapsMetres: 40,
    start: { street: "Royal Street", point: [-90.065108, 29.957556] },
    legs: [
      { along: "Royal Street", to: "Bienville Street" },
      { along: "Bienville Street", to: "Bourbon Street" },
      { along: "Bourbon Street", to: "Saint Ann Street" },
      { along: "Saint Ann Street", to: "Chartres Street" },
      { along: "Chartres Street", to: "Saint Peter Street" },
      { along: "Saint Peter Street", to: "Royal Street" },
      { along: "Royal Street", to: "Conti Street" },
      { along: "Conti Street", point: [-90.067586, 29.956152] },
    ],
    "read from": [NS("krewe-of-cork")],
    note: `${kml("the map is undated and the page lists the parade for 2027")} Begins on Royal Street between Saint Peter and Toulouse Streets, southwest to Bienville Street, one block northwest to Bourbon Street, northeast to Saint Ann Street, southeast to Chartres Street, southwest to Saint Peter Street, northwest to Royal Street, southwest to Conti Street, and ends on Conti Street between Royal and Bourbon Streets. The start and end are placed from the map's marks.`,
  },
  "new-orleans-krewedelusion": {
    town: "New Orleans", bbox: FQ, year: 2025, review: "unreviewed", directionKnown: true,
    start: { street: "Franklin Avenue", cross: "Royal Street" },
    legs: [
      { along: "Royal Street", to: "Frenchmen Street" },
      { along: "Frenchmen Street", to: "Decatur Street" },
      { along: "Decatur Street", to: "Saint Philip Street" },
      { along: "Saint Philip Street", to: "Royal Street" },
      { along: "Royal Street", to: "Toulouse Street" },
      { along: "Toulouse Street", to: "Decatur Street" },
      { along: "Decatur Street", to: "North Peters Street" },
      { along: "North Peters Street", to: "Tchoupitoulas Street" },
      { along: "Tchoupitoulas Street", to: "South Diamond Street" },
      { along: "South Diamond Street", point: [-90.0658457, 29.9423152] },
    ],
    "read from": [NS("krewedelusion")],
    note: `${kml("its title says 2025")} Begins at Franklin Avenue and Royal Street, along Royal Street across Elysian Fields Avenue, left on Frenchmen Street, right on Decatur Street into the French Quarter, right on Saint Philip Street for two blocks, left on Royal Street, left on Toulouse Street, right on Decatur Street, onto North Peters Street and Tchoupitoulas Street, left on South Diamond Street for one block, ending at The Howlin' Wolf for the Bedlam Ball. The end is placed from the map's finish mark.`,
  },
  "new-orleans-tit-rex": {
    town: "New Orleans", bbox: FQ, year: 2027, review: "unreviewed", directionKnown: true, bridgeGapsMetres: 60,
    start: { street: "St Roch Avenue", point: [-90.052416, 29.969909] },
    legs: [
      { along: "St Roch Avenue", to: "Saint Claude Avenue" },
      { along: "Saint Claude Avenue", to: "Music Street" },
      { along: "Music Street", to: "Franklin Avenue" },
      { along: "Franklin Avenue", to: "Royal Street" },
      { along: "Royal Street", to: "Mandeville Street" },
      { along: "Mandeville Street", to: "Burgundy Street" },
      { along: "Burgundy Street", to: "Marigny Street" },
      { along: "Marigny Street", to: "Saint Claude Avenue" },
      { along: "Saint Claude Avenue", point: [-90.055897, 29.968798] },
    ],
    "read from": [NS("tit-rex")],
    note: `${kml("the map is undated and the page lists the parade for 2027")} Starts at the Saint Roch Tavern (1200 St Roch Avenue), down St Roch Avenue to Saint Claude Avenue, left, then left on Music Street, along Franklin Avenue, right on Royal Street, right on Mandeville Street, left on Burgundy Street, right on Marigny Street, left on Saint Claude Avenue and stops at the Allways Lounge. The start and end are placed from the map's marks.`,
  },
});
links.push(
  ["krewe-boheme", "new-orleans-boheme", "map-seen", "The map linked from MardiGrasNewOrleans.com, titled 2025. The end is placed from the map's finish mark."],
  ["krewe-du-vieux", "new-orleans-krewe-du-vieux", "map-seen", "The map linked from MardiGrasNewOrleans.com, titled 2025. The krewe's own 2027 route picture shows no route line."],
  ["krewe-of-cork", "new-orleans-cork", "map-seen", "The map linked from MardiGrasNewOrleans.com (undated)."],
  ["krewedelusion", "new-orleans-krewedelusion", "map-seen", "The map linked from MardiGrasNewOrleans.com, titled 2025."],
  ["tit-rex", "new-orleans-tit-rex", "map-seen", "The map linked from MardiGrasNewOrleans.com (undated)."],
);
// ---- Spanish Town: the organizer's parade map, linked from its 2027 page (opened 12-18-26) ----
Object.assign(defs, {
  "baton-rouge-spanish-town": {
    town: "Baton Rouge", bbox: [30.443, -91.196, 30.458, -91.17], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "Spanish Town Road", cross: "North 5th Street" },
    legs: [
      { along: "Spanish Town Road", to: "North 9th Street" },
      { along: "North 9th Street", to: "North Street" },
      { along: "North Street", to: "North 4th Street" },
      { along: "North 4th Street", to: "Main Street" },
      { along: "Main Street", to: "North 9th Street" },
      { along: "North 9th Street", to: "Laurel Street" },
      { along: "Laurel Street", to: "North 4th Street" },
      { along: "North 4th Street", to: "Florida Street" },
      { along: "Florida Street", to: "North 7th Street" },
      { along: "North 7th Street", to: "Convention Street" },
      { along: "Convention Street", to: "North River Road" },
      { along: "North River Road", point: [-91.19045, 30.452] },
    ],
    "read from": ["spanish-town-parade-map-2027"],
    note: "Read from the parade map the Krewe of Spanish Town links from its 2027 page (a schematic picture, drawn once): from START on Spanish Town Road east to 9th Street, south to North Street, west, south to Main Street, east to 9th Street, south to Laurel Street, west, south to Florida Street, east, south to Convention Street, west to River Road, then north on River Road to END. The map labels only 3rd and 9th Streets by number; the others are counted from them, at the same spacing as the numbered streets in the open data: the west turns are on 4th Street, the start is at 5th Street, and the Florida Street turn is at 7th Street. The end, partway along the block of River Road between North and Main Streets, is placed by eye, so check it.",
  },
});
links.push(["krewe-of-spanish-town", "baton-rouge-spanish-town", "map-seen", "The parade map linked from the krewe's 2027 page; the numbered streets other than 3rd and 9th are counted from the map's spacing."]);
// ---- Addis: the town's 2027 parade notice and map (opened 12-18-26) ----
Object.assign(defs, {
  "addis-first-street": {
    town: "Addis", bbox: [30.335, -91.285, 30.375, -91.245], year: 2027, review: "unreviewed", directionKnown: true,
    start: { street: "1st Street", point: [-91.26028, 30.36571] },
    legs: [{ along: "1st Street", point: [-91.2613, 30.3442] }],
    "read from": ["addis-firemans-2027"],
    note: "Read from the Town of Addis's 2027 parade notice and route map: the parade rolls at 1 pm and travels along First Street from north to south, about 1.5 miles; floats line up along 6th Street (the Highway 1 service road), starting at the north end near the RaceTrac. The map's route runs the length of First Street from the RaceTrac end at Highway 1 to its south end near Lawa Road; the end mark sits just south of the Lawa Road label, a little short of where First Street ends, and is placed by the map's scale (the open data names no Lawa Road), so the end is approximate.",
  },
});
links.push(["addis-firemans", "addis-first-street", "map-seen", "The Town of Addis's 2027 parade notice and map: north to south along First Street, about 1.5 miles."]);
// ---- write out -------------------------------------------------------------------------------------------------------------
const model = readModel(root);
const { events, sources } = flat(model);
for (const [region, id, source] of newSources) {
  if (sources[id]) continue;
  addSource(model, region, id, source);
  appendIds(model, [{ kind: "source", id }], checked);
}
appendIds(model, Object.keys(defs).map((id) => ({ kind: "group", id })), checked);

const defsPath = `${root}data/route-defs.json`;
const routeDefs = JSON.parse(readFileSync(defsPath, "utf8"));
for (const [id, def] of Object.entries(defs)) routeDefs.routes[id] = def;

for (const [id, group, status, note] of links) {
  const series = events.find((e) => e.id === id);
  if (!series) throw new Error(`no series ${id}`);
  if (!existsSync(`${root}data/routes/${group}.geojson`)) { console.log(`${id}: waits for a traced ${group}`); continue; }
  if (series.route.status !== "none") { console.log(`${id}: already ${series.route.status} ${series.route.group}`); continue; }
  series.route = { status, group, note };
  console.log(`${id}: ${group}`);
}
if (!dry) {
  writeModel(root, model);
  writeFileSync(defsPath, `${JSON.stringify(routeDefs, null, 2)}\n`);
}
