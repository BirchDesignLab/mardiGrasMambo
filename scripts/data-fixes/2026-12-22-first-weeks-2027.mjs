// Season data read by hand on 2026-12-22, before the first parades of 2027:
//  1. Runs on list pages the season run cannot match (a page that names several parades' dates), reread
//     that day with the same date and time: only `checked` moves. A run whose date or time differs from
//     the one written here stops the script, so a date is never called checked without having been read.
//  2. 2027 dates and times newly published for parades already listed.
//  3. Parades missing from the list.
// Idempotent. After it: node scripts/build-drive-times.mjs for the two new towns.
// Usage: node scripts/data-fixes/2026-12-22-first-weeks-2027.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { daysBetween } from "../../lib/calendars/dates.mjs";
import { evidenceOf } from "../../lib/data-entry.mjs";
import { addEvent, addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { slotDate, writtenRuns } from "../../lib/occurrences.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";

const READ = "2026-12-22";
const SEASON = "2027";
const FAT_TUESDAY = "2027-02-09";
const by = "data-fix";
const at = new Date().toISOString();
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const lines = [];

const seriesOf = (id) => {
  for (const region of Object.values(model.regions)) {
    const i = region.events.findIndex((s) => s.id === id);
    if (i >= 0) return { list: region.events, i, series: region.events[i] };
  }
  throw new Error(`unknown series ${id}`);
};
const put = (id, index, run) => {
  const { list, i, series } = seriesOf(id);
  const out = putRun(series, SEASON, index, run, { at, by });
  list[i] = out.series;
  lines.push(...out.lines);
};

// ---- 1. Reread, same date and time. [date, time, ...ids]
const REREAD = [
  // Mobile Mask, 2027 parade schedule
  ["2027-01-09", "13:00", "krewe-de-la-dauphine"],
  ["2027-01-16", "13:00", "dauphin-island-peoples-parade"],
  ["2027-01-23", "18:00", "pleasure-island-revelers"],
  ["2027-01-24", "18:30", "massacre-island-secret-society"],
  ["2027-01-29", "18:45", "apollos-mystic-ladies"],
  ["2027-02-06", "12:00", "krewe-of-goats", "prichard-carnival-association"],
  ["2027-02-06", "18:45", "shadow-barons"],
  ["2027-02-06", "19:00", "krewe-of-sparta-saraland"],
  ["2027-02-07", "13:00", "fort-morgan-parading-society"],
  ["2027-02-07", "14:29", "loyal-order-of-the-firetruck"],
  ["2027-02-09", "10:00", "gulf-shores-mardi-gras"],
  // City of Donaldsonville's front page
  ["2027-01-17", "14:00", "krewe-of-dville"],
  // St. Landry Parish tourism calendar
  ["2027-01-16", "13:00", "lebeau-mardi-gras"],
  ["2027-01-29", "18:00", "lil-la-riviere"],
  ["2027-02-06", "07:00", "cankton-courir"],
  ["2027-02-06", "09:00", "eunice-lil-mardi-gras", "la-riviere-mardi-gras"],
  ["2027-02-09", "11:00", "opelousas-mardi-gras"],
  // Acadia Parish tourism
  ["2027-02-07", "08:00", "church-point-courir"],
  // Jeff Davis Parish calendar
  ["2027-01-23", null, "welsh-mardi-gras"],
  ["2027-02-06", null, "jennings-mardi-gras"],
  // Explore Houma, 2027 list
  ["2027-01-29", "18:00", "krewe-of-hercules"],
  ["2027-01-30", "18:30", "krewe-of-aquarius"],
  ["2027-01-30", "12:00", "krewe-of-tee-caillou"],
  ["2027-01-31", "12:30", "krewe-of-hyacinthians"],
  ["2027-01-31", null, "krewe-of-titans-houma"],
  ["2027-02-05", "18:00", "krewe-of-aphrodite"],
  ["2027-02-06", "18:30", "krewe-of-mardi-gras-houma"],
  ["2027-02-07", "12:30", "krewe-of-terreanians"],
  ["2027-02-07", "14:00", "krewe-of-montegut"],
  ["2027-02-08", "18:00", "krewe-of-cleopatra-houma"],
  ["2027-02-09", "13:00", "krewe-of-houmas"],
  ["2027-02-09", null, "krewe-of-kajuns"],
  ["2027-02-09", "16:30", "krewe-de-bonne-terre"],
  // The krewes' own pages, and Visit Shreveport-Bossier
  ["2027-01-09", "18:00", "krewe-mosaique"],
  ["2027-01-23", "19:00", "krewedelusion"],
  ["2027-01-30", null, "legion-of-mars"],
  ["2027-01-31", "14:00", "mid-city-gras"],
  ["2027-01-18", null, "krewe-of-harambee"],
  ["2027-01-31", null, "krewe-of-barkus-and-meouxrewe"],
];
let moved = 0;
for (const [date, time, ...ids] of REREAD) {
  for (const id of ids) {
    const runs = writtenRuns(seriesOf(id).series, SEASON);
    const run = runs[0];
    if (runs.length !== 1 || run.date !== date || run.time !== time) throw new Error(`${id}: the data says ${run?.date} ${run?.time}, the page read said ${date} ${time}`);
    if (run.checked >= READ) continue;
    put(id, 0, { ...run, checked: READ });
    moved++;
  }
}

// ---- Sources
const SOURCES = {
  "wlox-2027": { region: "ms-coast", name: "WLOX 2027 parade schedule list", kind: "news", publisher: "wlox", url: "https://www.wlox.com/2026/12/21/official-2027-south-mississippi-mardi-gras-parade-schedule/" },
  "wlox-orange-grove-2027": { region: "ms-coast", name: "WLOX, Orange Grove parade returns", kind: "news", publisher: "wlox", url: "https://www.wlox.com/2026/12/20/orange-grove-mardi-gras-parade-returns-after-10-years/" },
  "wlox-biloxi-childrens-2027": { region: "ms-coast", name: "WLOX, Mardi Gras museum's season events", kind: "news", publisher: "wlox", url: "https://www.wlox.com/2026/12/18/coastal-mississippi-mardi-gras-museum-hold-holly-jolly-open-house-ahead-carnival-season/" },
  "moss-point-main-street-2027": { region: "ms-coast", name: "Moss Point Main Street, Mardi Gras in the River City", kind: "organiser", publisher: "moss-point-main-street", url: "https://mosspointmainstreet.org/events/mardi-gras" },
  "fox10-2027": { region: "al-mobile", name: "FOX10 2027 Mobile and Baldwin parade schedule", kind: "news", publisher: "wala", url: "https://www.fox10tv.com/2026/12/17/mardi-gras-2027-parade-schedule-mobile-alabama-baldwin-county/" },
  "fox10-serendipity-2027": { region: "al-mobile", name: "FOX10, first Krewe de Serendipity parade", kind: "news", publisher: "wala", url: "https://www.fox10tv.com/2026/10/27/krewe-de-serendipity-hold-first-parade-jan-16-spanish-fort/" },
  "driftwood-park-2027": { region: "la-nola", name: "Driftwood Park, community events", kind: "organiser", publisher: "driftwood-park", url: "https://www.driftwoodpark.org/" },
  "fools-of-misrule-2027": { region: "la-nola", name: "St. John Fools of Misrule, calendar", kind: "organiser", publisher: "fools-of-misrule", url: "https://www.foolsofmisrule.org/" },
  "gretna-tourism-2027": { region: "la-nola", name: "City of Gretna, events", kind: "city", publisher: "city-of-gretna", url: "https://www.gretnala.com/departments/tourism/" },
  "mande-kings-day-2027": { region: "la-nola", name: "Country Roads, Mande Kings Day Parade", kind: "news", publisher: "country-roads", url: "https://countryroadsmagazine.com/events/mande-kings-day-parade_3/" },
};
const PUBLISHERS = {
  "driftwood-park": { name: "Driftwood Park Civic Association", url: "https://www.driftwoodpark.org" },
  "fools-of-misrule": { name: "St. John Fools of Misrule", url: "https://www.foolsofmisrule.org" },
  "country-roads": { name: "Country Roads", url: "https://countryroadsmagazine.com" },
  "moss-point-main-street": { name: "Moss Point Main Street", url: "https://mosspointmainstreet.org" },
  wala: { name: "FOX10 (WALA)", url: "https://www.fox10tv.com" },
};
for (const [id, p] of Object.entries(PUBLISHERS)) {
  if (model.publishers[id]) continue;
  model.publishers[id] = p;
  appendIds(model, [{ kind: "publisher", id }], READ);
}
for (const [id, { region, ...source }] of Object.entries(SOURCES)) {
  if (flat(model).sources[id]) continue;
  addSource(model, region, id, source);
  appendIds(model, [{ kind: "source", id }], READ);
}

// ---- 3 comes first, so section 2 can give every new parade its run.
const NEW = [
  { id: "orange-grove-mardi-gras", region: "ms-coast", name: "Orange Grove Mardi Gras parade", place: "Gulfport", county: "Harrison", tags: ["day"], date: "2027-01-16", time: "12:00",
    // In words only: the streets lie north of the Coast map's edge (lat 30.44 to 30.45), so a drawn line waits for a recut.
    route: { status: "none", group: null, note: "Starts on Community Road, goes north on Klein Road, turns onto Dedeaux Road and ends at Three Rivers Road." } },
  { id: "krewe-of-serendipity", region: "al-mobile", name: "Krewe of Serendipity parade", place: "Spanish Fort", county: "Baldwin", tags: ["night"], date: "2027-01-16", time: "18:30" },
  { id: "order-of-misfits", region: "al-mobile", name: "Order of Misfits parade", place: "Robertsdale", county: "Baldwin", tags: ["night"], date: "2027-01-16", time: "18:30" },
  { id: "salty-paws-pet-parade", region: "al-mobile", name: "Salty Paws Pet Parade", place: "Dauphin Island", county: "Mobile", tags: ["day", "pets"], date: "2027-01-23", time: "10:00" },
  { id: "knights-of-cote-dazur", region: "al-mobile", name: "Knights of Côte d'Azur parade", place: "Loxley", county: "Baldwin", tags: ["night"], date: "2027-02-06", time: "18:00" },
  { id: "les-belles-des-camelias", region: "al-mobile", name: "Les Belles des Camélias parade", place: "Loxley", county: "Baldwin", tags: ["day"], date: "2027-02-07", time: "15:00" },
];
for (const n of NEW) {
  if (flat(model).events.some((s) => s.id === n.id)) continue;
  const area = model.regions[n.region].region;
  if (!area.places.includes(n.place)) area.places = [...area.places, n.place].sort((a, b) => a.localeCompare(b));
  if (!appendIds(model, [{ kind: "series", id: n.id }], READ).length) throw new Error(`reserved id ${n.id}`);
  addEvent(model, {
    id: n.id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: n.name, region: n.region, place: n.place, counties: [n.county],
    organiser: null, tags: n.tags, slot: { type: "offset", days: daysBetween(FAT_TUESDAY, n.date) }, usualTime: n.time,
    route: n.route ?? { status: "none", group: null, note: "No route published yet." }, follows: null, retired: null, seasons: {},
  });
}

// ---- 2. Published dates and times. `note` replaces the run's note (null takes it away); `sources` are added.
const MASK = "mobile-mask-parade-schedule-routes-2027";
const RUNS = [
  { id: "moss-point-kings", date: "2027-01-30", time: "14:00", sources: ["moss-point-main-street-2027", "wlox-2027"], note: "Lineup at 10 am at the high school stadium. The 2027 route is not approved yet.",
    slotException: "The organizer's page gives January 30 for 2027, not the first Saturday of January." },
  { id: "jeep-a-gras", date: "2027-01-09", time: "18:00", sources: ["wlox-2027"], note: "Lineup at 4 pm." },
  { id: "krewe-of-pearl", date: "2027-01-09", time: "14:00", sources: ["wlox-2027"], note: null },
  { id: "orange-grove-mardi-gras", sources: ["wlox-2027", "wlox-orange-grove-2027"], note: "Back after about ten years." },
  { id: "biloxi-childrens", date: "2027-01-23", time: "10:00", sources: ["wlox-2027", "wlox-biloxi-childrens-2027"], note: "Sign-in from 9 am on Howard Avenue under the I-110 overpass.",
    slotException: "Two WLOX reports give January 23 for 2027, a week before its usual Saturday." },
  { id: "os-elks", date: "2027-01-23", time: null, sources: ["wlox-2027"] },
  { id: "krewe-unique", date: "2027-01-23", time: null, sources: ["wlox-2027"] },
  { id: "gautier", date: "2027-01-30", time: "19:00", sources: ["wlox-2027"] },
  { id: "little-rascals", date: "2027-01-30", time: "10:30", sources: ["wlox-2027"] },
  { id: "pine-island", date: "2027-01-30", time: "13:30", sources: ["wlox-2027"] },
  { id: "long-beach", date: "2027-01-30", time: "18:00", sources: ["wlox-2027"], note: "The date is on the organizer's page. The time is from WLOX's list." },
  { id: "os-night", date: "2027-02-05", time: "18:00", sources: ["wlox-2027"] },
  { id: "neptune", date: "2027-02-06", time: "17:30", sources: ["wlox-2027"], note: "The date is on the krewe's site. The time is from WLOX's list." },
  { id: "jcca", date: "2027-02-06", time: "12:00", sources: ["wlox-2027"] },
  { id: "diamondhead", date: "2027-02-06", time: "12:00", sources: ["wlox-2027"] },
  { id: "second-street", date: "2027-02-07", time: "13:00", sources: ["wlox-2027"] },
  { id: "north-bay", date: "2027-02-07", time: "12:00", sources: ["wlox-2027"], note: "In 2026 it rolled at 1:30 pm." },
  { id: "st-pauls", date: "2027-02-07", time: "12:00", sources: ["wlox-2027"] },
  { id: "seahorse", date: "2027-02-08", time: "17:30", sources: ["wlox-2027"] },
  { id: "gcca", date: "2027-02-09", time: "13:00", sources: ["wlox-2027"] },
  { id: "real-people", date: "2027-02-09", time: "13:00", sources: ["wlox-2027"] },
  { id: "fools-of-misrule", date: "2027-01-09", time: null, sources: ["fools-of-misrule-2027"] },
  { id: "mande-kings-day", date: "2027-01-09", time: null, sources: ["mande-kings-day-2027"] },
  { id: "krewe-of-kuties", date: "2027-01-16", time: null, sources: ["gretna-tourism-2027"] },
  { id: "krewe-of-driftwood", date: "2027-01-23", time: null, sources: ["driftwood-park-2027"],
    slotException: "The neighborhood's calendar gives January 23 for 2027." },
  { id: "krewe-of-serendipity", sources: ["fox10-serendipity-2027", "fox10-2027", MASK], note: "Its first parade." },
  { id: "order-of-misfits", sources: ["fox10-2027", MASK] },
  { id: "salty-paws-pet-parade", sources: ["fox10-2027"] },
  { id: "knights-of-cote-dazur", sources: ["fox10-2027", MASK] },
  { id: "les-belles-des-camelias", sources: ["fox10-2027", MASK] },
  { id: "mystic-mutts-of-revelry", date: "2027-01-30", time: "15:00", sources: ["fox10-2027"] },
  { id: "knights-of-ecor-rouge", date: "2027-01-30", time: "18:30", sources: ["fox10-2027", MASK] },
  { id: "maids-of-jubilee", date: "2027-02-05", time: "18:45", sources: ["fox10-2027"], note: "A news list gives 6:30 pm." },
  { id: "krewe-of-mullet-mates", date: "2027-02-06", time: "14:00", sources: ["fox10-2027", MASK] },
  { id: "foley-mardi-gras", date: "2027-02-06", time: "11:00", sources: ["fox10-2027", MASK] },
  { id: "order-of-mystic-magnolias", date: "2027-02-08", time: "18:45", sources: ["fox10-2027"], note: "A news list gives 6:30 pm." },
];
const known = flat(model).sources;
let written = 0;
for (const r of RUNS) {
  const { series } = seriesOf(r.id);
  const fresh = NEW.find((n) => n.id === r.id);
  const date = r.date ?? fresh.date;
  const time = r.time === undefined ? fresh.time : r.time;
  const runs = writtenRuns(series, SEASON);
  if (runs.length > 1 || (runs[0] && runs[0].date !== date)) throw new Error(`${r.id}: the data already says ${runs.map((x) => x.date).join(", ")}, not ${date}`);
  const had = runs[0];
  const note = r.note === null ? undefined : r.note ?? had?.note;
  if (had && had.checked >= READ && had.time === time && had.note === note && r.sources.every((s) => had.sources.includes(s))) continue;
  const slotException = r.slotException ?? had?.slotException;
  if (!slotException && slotDate(series, Number(SEASON)) !== date) throw new Error(`${r.id}: ${date} is not its usual day and has no reason`);
  const sources = [...new Set([...(had?.sources ?? []), ...r.sources])];
  put(r.id, 0, {
    ...had, date, time, sources, note, slotException, checked: had?.checked > READ ? had.checked : READ,
    evidence: had?.evidence === "confirmed" || r.sources.some((s) => evidenceOf(known[s].kind) === "confirmed") ? "confirmed" : "reported",
  });
  written++;
}

// The organizers announced on November 16 that PAWseidon moved a week; WLOX's list has the new day. The mirror of
// their post is not cited: https://www.voofla.com/US/Bay-St.-Louis/259064010617872/Krewe-of-PAWseidon
{
  const { series } = seriesOf("pawseidon");
  const [run] = writtenRuns(series, SEASON);
  if (run.state !== "moved") {
    put("pawseidon", 0, { ...run, date: "2027-02-21", time: "14:00", state: "moved", movedFrom: "2027-02-14", evidence: "reported", sources: ["wlox-2027"], checked: READ, note: "Festivities from 1 pm. The state tourism list still shows the old date." });
    written++;
  }
}

// The organizer's name for the Moss Point parade. The old one stays an alias (data/aliases.json).
seriesOf("moss-point-kings").series.name = "Mardi Gras in the River City parade";

console.log(`${moved} runs reread, ${written} runs written, ${lines.length} ledger lines${dry ? " (dry run)" : ""}`);
if (!dry) {
  writeModel(root, model);
  if (lines.length) appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
