// One-off: add missing Carnival parades and their latest checked runs.
// Reviewers opened every page below on 12-16-26. Use the date alone when the time is unclear.
// Usage: node scripts/data-fixes/2026-12-17-missing-parades.mjs [--dry-run]
// Then run node scripts/build-drive-times.mjs with the cached state files for the new towns.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { daysBetween } from "../../lib/calendars/dates.mjs";
import { addEvent, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { seasonOf, writtenRuns } from "../../lib/occurrences.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-16";
const mardiGras = { 2026: "2026-02-17", 2027: "2027-02-09" };
// The model requires a day or night tag. Use day by default when no time is given.
const parades = [
  {
    id: "krewe-of-rosethorne", name: "Krewe of Rosethorne parade",
    place: "Jean Lafitte", county: "Jefferson", date: "2027-02-06", time: null, tags: ["day"],
    kind: "news", publisher: "happeningnext", owner: "HappeningNext",
    url: "https://happeningnext.com/event/krewe-of-rosethorne-parade-eid3a0ed7um3x",
    note: "The listing gives conflicting start times of noon and 2 pm.",
  },
  {
    id: "krewe-of-kings", name: "Krewe of Kings parade",
    place: "Metairie", county: "Jefferson", date: "2026-02-16", time: null, tags: ["day"],
    kind: "news", publisher: "where-yat", owner: "Where Y'at New Orleans",
    url: "https://www.whereyat.com/mardi-gras-2026",
  },
  {
    id: "krewe-of-gheens", name: "Krewe of Gheens parade",
    place: "Gheens", county: "Lafourche", date: "2027-02-09", time: "11:00", tags: ["day"],
    kind: "tourism", publisher: "lafourche-tourism", owner: "Louisiana’s Cajun Bayou Tourism",
    url: "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/krewe-of-gheens",
  },
  {
    id: "krewe-of-omega-hammond", name: "Krewe of Omega parade",
    place: "Hammond", county: "Tangipahoa", date: "2027-01-29", time: "18:30", tags: ["night"],
    kind: "organiser", publisher: "omega-hammond", owner: "Krewe of Omega",
    url: "https://kreweofomega.org/calendar-of-events",
  },
  {
    id: "krewe-of-dville", name: "Krewe of D’Ville Mardi Gras Parade",
    place: "Donaldsonville", county: "Ascension", date: "2027-01-17", time: "14:00", tags: ["day"],
    kind: "city", publisher: "city-of-donaldsonville", owner: "City of Donaldsonville",
    url: "https://donaldsonville-la.gov/",
  },
  {
    id: "krewe-of-king-cake", name: "Krewe of King Cake Children’s Parade",
    place: "Thibodaux", county: "Lafourche", date: "2027-01-17", time: "10:30", tags: ["day", "kids"],
    kind: "organiser", publisher: "lafourche-education-foundation", owner: "Lafourche Education Foundation",
    // Percent-encode one digit of the ticket ID to keep long digit strings out of public data.
    url: "https://www.eventbrite.com/e/2027-louisiana-king-cake-festival-tickets-19938497%310156",
  },
  {
    id: "royal-krewe-of-royalty", name: "Royal Krewe of Royalty Parade",
    place: "Plaquemine", county: "Iberville", date: "2027-02-06", time: "13:00", tags: ["day"],
    kind: "organiser", publisher: "royal-krewe-royalty", owner: "Royal Krewe of Royalty",
    url: "https://www.royalkreweofroyalty.com/parade-entry-form",
  },
  {
    id: "maringouin-mardi-gras", name: "Maringouin Mardi Gras Parade",
    place: "Maringouin", county: "Iberville", date: "2026-02-14", time: null, tags: ["day"],
    kind: "city", publisher: "iberville-parish", owner: "Iberville Parish Government",
    url: "https://ibervilleparish.com/wp-content/uploads/Imagine-December-2025-low-res.pdf#page=10",
  },
  {
    id: "white-castle-mardi-gras", name: "Town of White Castle Mardi Gras Parade",
    place: "White Castle", county: "Iberville", date: "2026-02-17", time: null, tags: ["day"],
    kind: "news", publisher: "wafb", owner: "WAFB",
    url: "https://www.wafb.com/2026/02/18/white-castle-keeps-mardi-gras-spirit-alive-with-family-parade/",
  },
  {
    id: "bayou-mardi-gras-association", name: "Bayou Mardi Gras Association Parade",
    place: "New Iberia", county: "Iberia", date: "2027-01-16", time: "16:00", tags: ["day"],
    kind: "tourism", publisher: "iberia-tourism", owner: "Iberia Parish Convention & Visitors Bureau",
    url: "https://iberiatravel.com/events/bayou-mardi-gras-parade/",
    note: "The tourism calendar lists 2027. The krewe page still lists January 16, 2026.",
  },
  {
    id: "jeanerette-mardi-gras", name: "Jeanerette Mardi Gras parade",
    place: "Jeanerette", county: "Iberia", date: "2027-01-30", time: "13:00", tags: ["day"],
    kind: "tourism", publisher: "iberia-tourism", owner: "Iberia Parish Convention & Visitors Bureau",
    url: "https://iberiatravel.com/events/krewe-of-ezana-jeanerette-mardi-gras-parade/",
  },
  {
    id: "scott-mardi-gras", name: "Scott Mardi Gras Parade",
    place: "Scott", county: "Lafayette", date: "2027-01-30", time: "11:00", tags: ["day"],
    kind: "city", publisher: "city-of-scott", owner: "City of Scott",
    url: "https://www.cityofscott.org/2026-scott-mardi-gras-parade",
  },
  {
    id: "youngsville-mardi-gras", name: "Youngsville Mardi Gras Parade",
    place: "Youngsville", county: "Lafayette", date: "2027-02-06", time: "11:00", tags: ["day"],
    kind: "city", publisher: "city-of-youngsville", owner: "City of Youngsville",
    url: "https://www.youngsville.us/event/youngsville-mardi-gras-parade-7/",
  },
  {
    id: "st-martinville-newcomers", name: "St. Martinville Newcomers Club Mardi Gras Parade",
    place: "St. Martinville", county: "St. Martin", date: "2027-02-07", time: null, tags: ["day"],
    kind: "organiser", publisher: "newcomers-club", owner: "The Newcomers Club",
    url: "https://www.thenewcomersclub.com/parade-info",
  },
  {
    id: "vinton-mardi-gras", name: "Vinton Mardi Gras Festival & Chicken Run Parade",
    place: "Vinton", county: "Calcasieu", date: "2027-01-30", time: null, tags: ["day"],
    kind: "tourism", publisher: "visit-lake-charles", owner: "Visit Lake Charles",
    url: "https://www.visitlakecharles.org/blog/post/mardi-gras-parades-strolls-in-lake-charles-southwest-louisiana/",
  },
  {
    id: "stonebridge-mardi-gras", name: "Stonebridge community Mardi Gras Parade",
    place: "Sulphur", county: "Calcasieu", date: "2026-02-12", time: null, tags: ["day"],
    kind: "city", publisher: "city-of-sulphur", owner: "City of Sulphur",
    url: "https://www.sulphur.org/eGov/apps/document/center.egov?id=3680&view=item#page=1",
    note: "The release header says 2025, but the street restriction is for 2026.",
  },
  {
    id: "krewe-chic-a-la-pie", name: "Krewe Chic-a-La-Pie Mardi Gras Parade",
    place: "Kaplan", county: "Vermilion", date: "2026-02-17", time: null, tags: ["day"],
    kind: "tourism", publisher: "vermilion-tourism", owner: "Vermilion Parish Tourism",
    url: "https://mostcajun.com/event/touchets-jam-session-4/",
  },
  {
    id: "sunset-kidz-wagon", name: "Annual Sunset Kidz Mardi Gras Wagon Parade",
    place: "Sunset", county: "St. Landry", date: "2027-01-31", time: "12:00", tags: ["day", "kids"],
    kind: "tourism", publisher: "st-landry-tourism", owner: "St. Landry Parish Tourism",
    url: "https://cajuntravel.com/events/sunset-kidz-wagon-parade/",
  },
  {
    id: "springhill-main-street", name: "Springhill Main Street Mardi Gras Parade",
    place: "Springhill", county: "Webster", date: "2026-01-30", time: null, tags: ["day"],
    kind: "tourism", publisher: "webster-tourism", owner: "Visit Webster Parish",
    url: "https://www.visitwebster.net/events/mardi-gras-on-main/",
  },
  {
    id: "krewe-de-riviere", name: "Krewe de Rivière parade",
    place: "West Monroe and Monroe", county: "Ouachita", date: "2027-01-30", time: "15:00", tags: ["day"],
    kind: "tourism", publisher: "monroe-west-monroe-cvb", owner: "Discover Monroe-West Monroe",
    url: "https://www.monroe-westmonroe.org/events/krewe-de-riviere-6th-annual-mardi-gras-parade/",
  },
  {
    id: "krewe-of-the-9", name: "Krewe of the 9 parade",
    place: "Natchitoches", county: "Natchitoches", date: "2026-02-21", time: null, tags: ["day"],
    kind: "news", publisher: "red-river-parish-journal", owner: "Red River Parish Journal",
    url: "https://redriverparishjournal.com/2026/02/13/throw-me-something-mister-local-parade-dates-2-2-2-2/",
    note: "The parade was postponed to February 21.",
  },
  {
    id: "azalea-dles-femmes", name: "Azalea d’Les Femmes Inaugural Parade",
    place: "Loxley", county: "Baldwin", date: "2027-01-23", time: "18:30", tags: ["night"],
    kind: "city", publisher: "city-of-loxley", owner: "City of Loxley",
    url: "https://cityofloxley.com/event/azalea-dles-femmes-inaugural-parade/",
  },
  {
    id: "pleasure-island-revelers", name: "Pleasure Island Revelers Mardi Gras Parade",
    place: "Gulf Shores", county: "Baldwin", date: "2027-01-23", time: "18:00", tags: ["night"],
    kind: "news", publisher: "foley-news", owner: "Foley News",
    url: "https://foleynews.com/gulf-shores-expands-mardi-gras-celebration-with-new-weekend-parade/",
    note: "Council approval depends on insurance.",
  },
];

const model = readModel(root);
const { events, sources } = flat(model);
const pending = [];
for (const { id, name, place, county, tags, date, time, kind, publisher, owner, url, note } of parades) {
  const season = seasonOf(date);
  const region = Object.keys(model.regions).find((key) => model.regions[key].region.counties.includes(county));
  const area = model.regions[region].region;
  if (!area.places.includes(place)) {
    area.places.push(place);
    area.places.sort((a, b) => a.localeCompare(b));
  }
  // Include the Jean Lafitte town center in the road extract for drive times.
  if (region === "la-nola") area.bbox[0] = Math.min(area.bbox[0], 29.7);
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
  if (!model.publishers[publisher]) {
    model.publishers[publisher] = { name: owner, url: new URL(url).origin };
    appendIds(model, [{ kind: "publisher", id: publisher }], checked);
  }
  const args = ["--series", id, "--date", date, "--checked", checked];
  if (time) args.push("--time", time);
  if (note) args.push("--note", note);
  const existing = Object.keys(sources).find((key) => sources[key].url === url);
  if (existing) args.push("--source", existing);
  else args.push("--new-source", [`${id}-${season}`, `${owner}, ${name} (${season})`, kind, publisher, url].join("|"));
  pending.push(args);
}

// add-run needs the new series on disk. Preview its arguments without writing any files.
if (!dry) writeModel(root, model);
for (const args of pending) {
  if (dry) console.log(args.join(" "));
  else execFileSync(process.execPath, ["scripts/add-run.mjs", ...args], { cwd: root, stdio: "inherit" });
}
