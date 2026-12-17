// One-off: five new divisions (inland Alabama and Mississippi), Pearl River County in the Coast, and 17 parades
// with their latest checked runs. Lane S1 of #323 (regions by state). Reviewers rechecked the pages on 12-17-26.
// Four pages (Huntsville, Cullman, Prattville, Meridian Dog Parade) refused a plain request on 12-17-26, so their
// facts come from the reviewers' reading and are flagged in the run notes.
// Usage: node scripts/data-fixes/2026-12-17-inland-al-ms.mjs [--dry-run]
// Then run node scripts/build-drive-times.mjs with the cached state files for the new towns.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { daysBetween } from "../../lib/calendars/dates.mjs";
import { addEvent, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { seasonOf, writtenRuns } from "../../lib/occurrences.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";
const mardiGras = { 2025: "2025-03-04", 2026: "2026-02-17", 2027: "2027-02-09" };

// New divisions. Boxes are south, west, north, east and touch none of the existing eight.
const newRegions = [
  {
    id: "al-north", slug: "north-alabama", name: "North Alabama", shortName: "North Alabama", title: "Every parade in North Alabama",
    counties: ["Cullman", "Etowah", "Madison", "Morgan"], bbox: [33.9, -87.2, 34.95, -85.8], osm: "alabama-latest.osm.pbf",
    places: ["Cullman", "Decatur", "Gadsden", "Huntsville"],
  },
  {
    id: "al-central", slug: "central", name: "Central Alabama", shortName: "Central Alabama", title: "Every parade in Central Alabama",
    counties: ["Autauga", "Elmore", "Jefferson", "Lee"], bbox: [32.3, -87, 33.6, -85.3], osm: "alabama-latest.osm.pbf",
    places: ["Auburn", "Hoover", "Millbrook", "Prattville", "Wetumpka"],
  },
  {
    id: "al-wiregrass", slug: "wiregrass", name: "The Wiregrass", shortName: "the Wiregrass", title: "Every parade in the Wiregrass",
    counties: ["Henry"], bbox: [31, -85.8, 31.7, -85], osm: "alabama-latest.osm.pbf",
    places: ["Headland"],
  },
  {
    id: "ms-pines", slug: "pine-belt", name: "Pine Belt and Meridian", shortName: "the Pine Belt", title: "Every parade in the Pine Belt and Meridian",
    counties: ["Forrest", "Jones", "Lauderdale"], bbox: [31.2, -89.6, 32.65, -88.4], osm: "mississippi-latest.osm.pbf",
    places: ["Hattiesburg", "Laurel", "Meridian"],
  },
  {
    id: "ms-north", slug: "north-mississippi", name: "North Mississippi", shortName: "North Mississippi", title: "Every parade in North Mississippi",
    counties: ["DeSoto"], bbox: [34.7, -90.2, 35.05, -89.4], osm: "mississippi-latest.osm.pbf",
    places: ["Olive Branch"],
  },
];

// Towns for seeding, by region (data/seed.json).
const seedTowns = {
  "al-north": { Huntsville: "Madison", Decatur: "Morgan", Cullman: "Cullman", Gadsden: "Etowah" },
  "al-central": { Hoover: "Jefferson", Prattville: "Autauga", Millbrook: "Elmore", Wetumpka: "Elmore", Auburn: "Lee" },
  "al-wiregrass": { Headland: "Henry" },
  "ms-coast": { Picayune: "Pearl River" },
  "ms-pines": { Hattiesburg: "Forrest", Laurel: "Jones", Meridian: "Lauderdale" },
  "ms-north": { "Olive Branch": "DeSoto" },
};

// Source kinds: organiser, city and transit pages make a run confirmed; tourism and news make it reported.
// A parade's own krewe or committee site is kind organiser. Listings and council summaries are news.
const parades = [
  // North Alabama
  {
    id: "huntsville-mardi-gras-grand-parade", name: "Mardi Gras Huntsville Grand Parade",
    region: "al-north", place: "Huntsville", county: "Madison",
    date: "2026-02-14", time: null, tags: ["day"],
    kind: "city", publisher: "city-of-huntsville", owner: "City of Huntsville",
    url: "https://www.huntsvilleal.gov/hpd-announces-downtown-traffic-adjustments-for-mardi-gras-parade/",
    note: "The organizer's 2027 page is not up yet.",
  },
  {
    id: "carnegie-carnival-parade", name: "Carnegie Carnival Parade",
    region: "al-north", place: "Decatur", county: "Morgan",
    date: "2027-02-06", time: "18:00", tags: ["night"],
    kind: "organiser", publisher: "carnegie-carnival", owner: "Carnegie Carnival",
    url: "https://carnegiecarnival.org/event/carnegie-carnival-parade-2027/",
  },
  {
    id: "cullman-mardi-gras-parade", name: "Mardi Gras Parade & Gumbo Cook-Off",
    region: "al-north", place: "Cullman", county: "Cullman",
    date: "2027-02-06", time: "13:00", tags: ["day"],
    kind: "tourism", publisher: "cullman-chamber", owner: "Cullman Area Chamber of Commerce",
    url: "https://business.cullmanchamber.org/events/details/2027-mardi-gras-parade-gumbo-cook-off-24082",
    note: "The chamber's embedded rules still show the 2026 date.",
  },
  {
    id: "gadsden-mardi-gras-parade", name: "Gadsden's Mardi Gras Parade",
    region: "al-north", place: "Gadsden", county: "Etowah",
    date: "2027-02-06", time: "16:00", tags: ["night"],
    kind: "tourism", publisher: "greater-gadsden", owner: "Greater Gadsden",
    url: "https://greatergadsden.com/events/mardi-gras-parade-in-downtown-gadsden/",
  },
  // Central Alabama
  {
    id: "krewe-de-bluff-lamour-rouler", name: "L’amour Rouler Mardi Gras Parade (Krewe de Bluff)",
    region: "al-central", place: "Hoover", county: "Jefferson",
    date: "2026-02-14", time: "11:00", tags: ["day"],
    kind: "organiser", publisher: "krewe-de-bluff", owner: "Krewe de Bluff",
    url: "https://www.krewedebluff.com/events",
    note: "Bluff Park neighborhood parade in Hoover. No 2027 date yet.",
  },
  {
    id: "prattville-mardi-gras-parade", name: "Prattville Mardi Gras Parade",
    region: "al-central", place: "Prattville", county: "Autauga",
    date: "2027-01-23", time: "12:00", tags: ["day"],
    kind: "city", publisher: "city-of-prattville", owner: "City of Prattville",
    url: "https://prattvilleal.gov/departments/special-events/mardi-gras-celebration/",
    note: "Route not yet posted.",
  },
  {
    id: "millbrook-revelers-mardi-gras-parade", name: "Millbrook Revelers Mardi Gras Parade",
    region: "al-central", place: "Millbrook", county: "Elmore",
    date: "2027-01-23", time: "12:00", tags: ["day"],
    kind: "organiser", publisher: "millbrook-revelers", owner: "Millbrook Revelers",
    url: "https://www.millbrookrevelers.org/mardi-gras-festival-parade/",
  },
  {
    id: "order-of-cimarron-mardi-gras-parade", name: "Order of Cimarrón Annual Mardi Gras Parade",
    region: "al-central", place: "Wetumpka", county: "Elmore",
    date: "2027-02-06", time: "13:00", tags: ["day"],
    kind: "organiser", publisher: "order-of-cimarron", owner: "Order of Cimarrón",
    url: "https://wetumpkamardigras.com/",
    note: "Time from the organizer's parade instructions page (1 p.m. sharp).",
  },
  {
    id: "krewe-de-tigris-mardi-gras-parade", name: "Krewe de Tigris Mardi Gras Parade",
    region: "al-central", place: "Auburn", county: "Lee",
    date: "2027-02-06", time: "12:00", tags: ["day"],
    kind: "organiser", publisher: "krewe-de-tigris", owner: "Krewe de Tigris",
    url: "https://www.krewedetigris.com/parade",
    note: "Also listed as Mardi Gras Parade & Krewe Krawl. A tourism listing says the start time is still to come.",
  },
  // Wiregrass
  {
    id: "la-petite-parade-headland", name: "La Petite Parade",
    region: "al-wiregrass", place: "Headland", county: "Henry",
    date: "2027-01-23", time: "10:00", tags: ["day"],
    kind: "news", publisher: "wtvy", owner: "WTVY",
    url: "https://www.wtvy.com/2026/12/10/headland-introducing-mini-mardi-gras-parade-2027/?outputType=amp",
    note: "New in 2027. Lines up and ends at Douglas Park; runs 10 a.m. to noon.",
  },
  // Mississippi Coast: Picayune
  {
    id: "krewe-of-pearl", name: "Krewe of Pearl Mardi Gras Parade",
    region: "ms-coast", place: "Picayune", county: "Pearl River",
    date: "2027-01-09", time: null, tags: ["day"],
    kind: "news", publisher: "mytown-boring-parts", owner: "MyTown (The Boring Parts)",
    url: "https://mytown.theboringparts.com/city/picayune.ms.us/",
    note: "Date from a summary of the city council agenda, not from the krewe or the city. Check before going.",
  },
  // Pine Belt and Meridian
  {
    id: "krewe-of-st-catherine", name: "Krewe of St. Catherine Roll and Stroll Parade",
    region: "ms-pines", place: "Hattiesburg", county: "Forrest",
    date: "2027-01-29", time: "18:30", tags: ["night"],
    kind: "organiser", publisher: "krewe-of-st-catherine", owner: "Krewe of St. Catherine",
    url: "https://kreweofstcatherine.com/",
    note: "Walking parade; block party at The Commons afterward.",
  },
  {
    id: "hattiesburg-caerus-mardi-gras-parade", name: "Hattiesburg Caerus Mardi Gras Parade",
    region: "ms-pines", place: "Hattiesburg", county: "Forrest",
    date: "2027-02-06", time: "14:00", tags: ["day"],
    kind: "news", publisher: "stayhappening", owner: "StayHappening",
    url: "https://stayhappening.com/e/15th-annual-hattiesburg-caerus-mardi-gras-parade-entry-E2IT01VJD13",
    note: "Date from an event listing that repeats the 2026 edition number. Check with the organizer.",
  },
  {
    id: "laurel-fop-mardi-gras-parade", name: "Laurel FOP Mardi Gras Parade",
    region: "ms-pines", place: "Laurel", county: "Jones",
    date: "2026-02-07", time: "18:30", tags: ["night"],
    kind: "city", publisher: "jones-county-sheriff", owner: "Jones County Sheriff’s Office",
    url: "https://www.jonesso.com/press-releases/fraternal-order-of-police-mardi-gras-parade",
    note: "Downtown Laurel. No 2027 date yet.",
  },
  {
    id: "meridian-dog-parade", name: "Meridian Dog Parade",
    region: "ms-pines", place: "Meridian", county: "Lauderdale",
    date: "2027-01-30", time: "13:00", tags: ["day"],
    kind: "tourism", publisher: "visit-meridian", owner: "Visit Meridian",
    url: "https://visitmeridian.com/event/meridian-mardi-gras-3/",
    note: "Pet parade, followed by the main parade.",
  },
  {
    id: "krewe-of-midas", name: "Krewe of Midas Parade",
    region: "ms-pines", place: "Meridian", county: "Lauderdale",
    date: "2026-02-07", time: "12:00", tags: ["day"],
    kind: "tourism", publisher: "mississippi-main-street", owner: "Mississippi Main Street Association",
    url: "https://www.msmainstreet.com/calendar/details/feb_7_meridian_mardi_gras",
    note: "Downtown Meridian, at City Hall. The January 30, 2027 listing does not name Midas.",
  },
  // North Mississippi
  {
    id: "olive-branch-mardi-gras-parade", name: "Olive Branch Mardi Gras Parade",
    region: "ms-north", place: "Olive Branch", county: "DeSoto",
    date: "2027-02-06", time: "13:00", tags: ["day"],
    kind: "news", publisher: "desoto-county-news", owner: "DeSoto County News",
    url: "https://desotocountynews.com/desoto-county-news/olive-branch-mardi-gras-battle-bands/",
    note: "Historic Old Towne Olive Branch.",
  },
];

const model = readModel(root);

// Divisions.
for (const def of newRegions) {
  if (model.regions[def.id]) throw new Error(`Region exists: ${def.id}`);
  const { id, slug, name, shortName, title, counties, bbox, osm, places } = def;
  model.regions[id] = {
    region: { id, slug, name, shortName, title, counties, bbox, osm, places, steward: null },
    events: [], notices: [], sources: {}, submitted: null,
  };
  appendIds(model, [{ kind: "region", id }], checked);
  if (!model.edition.regions.includes(id)) model.edition.regions.push(id);
}

const { events, sources } = flat(model);
const originOf = (url) => new URL(url).origin;
const pending = [];
for (const { id, name, region, place, county, tags, date, time, kind, publisher, owner, url, note } of parades) {
  const season = seasonOf(date);
  const area = model.regions[region].region;
  for (const [list, value] of [[area.counties, county], [area.places, place]]) {
    if (!list.includes(value)) {
      list.push(value);
      list.sort((a, b) => a.localeCompare(b));
    }
  }
  const series = events.find((event) => event.id === id);
  if (series) {
    if (series.name !== name || series.place !== place) throw new Error(`Series id taken: ${id}`);
    if (writtenRuns(series, season).some((run) => run.date === date)) continue;
  } else {
    if (!appendIds(model, [{ kind: "series", id }], checked).length) throw new Error(`Reserved id: ${id}`);
    addEvent(model, {
      id, was: [], kind: "parade", shape: "route", calendar: "carnival", name, region, place,
      counties: [county], organiser: null, tags,
      slot: { type: "offset", days: daysBetween(mardiGras[season], date) },
      usualTime: time, route: { status: "none", group: null, note: "No route published yet." },
      follows: null, retired: null, seasons: {},
    });
  }
  // A site already on file under another publisher id is reused.
  const known = Object.keys(model.publishers).find((key) => originOf(model.publishers[key].url) === originOf(url));
  const publisherId = known ?? publisher;
  if (!model.publishers[publisherId]) {
    model.publishers[publisherId] = { name: owner, url: originOf(url) };
    appendIds(model, [{ kind: "publisher", id: publisherId }], checked);
  }
  const args = ["--series", id, "--date", date, "--checked", checked];
  if (time) args.push("--time", time);
  if (note) args.push("--note", note);
  const existing = Object.keys(sources).find((key) => sources[key].url === url);
  if (existing) args.push("--source", existing);
  else args.push("--new-source", [`${id}-${season}`, `${owner}, ${name} (${season})`, kind, publisherId, url].join("|"));
  pending.push(args);
}

// Towns for seeding: text inserted at the end of "towns", so the file keeps its one-line entries.
const seedPath = `${root}data/seed.json`;
const seedLines = readFileSync(seedPath, "utf8").replaceAll("\r\n", "\n").split("\n");
const towns = JSON.parse(seedLines.join("\n")).towns;
const close = seedLines.findIndex((line) => line.startsWith('  "skip"')) - 2; // the line closing the last region
const block = Object.entries(seedTowns).filter(([region]) => !towns[region]).map(([region, list]) => {
  const rows = Object.entries(list).map(([town, county]) => `      ${JSON.stringify(town)}: { "city": ${JSON.stringify(town)}, "county": ${JSON.stringify(county)} }`);
  return `    ${JSON.stringify(region)}: {\n${rows.join(",\n")}\n    }`;
});
if (block.length) seedLines.splice(close, 1, `${seedLines[close]},`, block.join(",\n"));
const seedText = seedLines.join("\n");

// add-run needs the new series on disk. Preview its arguments without writing any files.
if (!dry) {
  writeModel(root, model);
  writeFileSync(seedPath, seedText);
}
for (const args of pending) {
  if (dry) console.log(args.join(" "));
  else execFileSync(process.execPath, ["scripts/add-run.mjs", ...args], { cwd: root, stdio: "inherit" });
}
