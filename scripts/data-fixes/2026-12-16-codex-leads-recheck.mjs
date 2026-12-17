// One-off, 12-16-26: second Louisiana date pass (issues 292 and 18). Codex lookups gave leads only; every
// run below was read again on its own page before it was written. New dates come first; then rechecks of
// runs whose page still states the same 2027 date (this moves `checked` forward, which clears the stale
// guard). Left alone, no 2027 date on a page we could read: MCCA, New Roads clubs, Addis, Iowa Chicken Run.
// Usage: node scripts/data-fixes/2026-12-16-codex-leads-recheck.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const CHECKED = "2026-12-16";

const PUBLISHERS = {
  "krewe-of-denham-springs": { name: "Krewe of Denham Springs", url: "https://kreweofdenhamsprings.com" },
  "travel-avoyelles": { name: "Travel Avoyelles", url: "https://travelavoyelles.com" },
  "the-louisiana-record": { name: "The Louisiana Record", url: "https://thelouisianarecord.org" },
  "st-john-the-baptist-parish": { name: "St. John the Baptist Parish", url: "https://www.sjbparish.gov" },
  "krewe-of-joan-of-arc": { name: "Krewe of Joan of Arc", url: "https://joanofarcparade.org" },
  "funky-uptown-krewe": { name: "Funky Uptown Krewe", url: "https://www.funkyuptownkrewe.com" },
  "krewe-mosaique": { name: "Krewe Mosaique", url: "https://krewemosaique.com" },
  "krewe-of-chewbacchus": { name: "Intergalactic Krewe of Chewbacchus", url: "https://chewbacchus.org" },
  "krewe-boheme": { name: "Krewe Boheme", url: "https://www.kreweboheme.com" },
  "krewe-du-vieux": { name: "Krewe du Vieux", url: "https://www.kreweduvieux.org" },
};

const RUNS = [
  { series: "krewe-of-denham-springs", date: "2027-01-23",
    source: "denham-springs-2027|Krewe of Denham Springs, parade page (2027)|organiser|krewe-of-denham-springs|https://kreweofdenhamsprings.com/parade" },
  { series: "marksville-mardi-gras", date: "2027-01-31", time: "13:00",
    source: "travel-avoyelles-2027|Travel Avoyelles, events calendar (2027)|tourism|travel-avoyelles|https://travelavoyelles.com/events2/" },
  { series: "krewe-of-ascension-mambo", date: "2027-01-30",
    note: "The Gonzales council meeting record gives the permit request as 2 pm to 6 pm; the applicants asked there to start at 3 pm. No start time is written.",
    source: "louisiana-record-mambo-2027|The Louisiana Record, Gonzales council meeting of Oct 12, 2026 (Mambo parade permit)|news|the-louisiana-record|https://thelouisianarecord.org/gonzales/meetings/2026-10-12-council-shoots-down-veterans-boulevard-development-district-3-1-but-lift-station-46d36e3e-c32b-4446-a101-d1e8872b173c" },
  { series: "oak-park-elementary", date: "2027-02-05", time: "12:30",
    source: "visit-lake-charles-family-2027|Visit Lake Charles, family guide to Mardi Gras (2027)|tourism|visit-lake-charles|https://www.visitlakecharles.org/blog/post/family-friendly-guide-to-mardi-gras-in-lake-charles-louisiana/" },
  { series: "krewe-of-tohwahpahsah", date: "2027-02-06", time: "12:00",
    source: "sjb-council-minutes-2026-11-10|St. John the Baptist Parish Council minutes of Nov 10, 2026 (parade permit)|city|st-john-the-baptist-parish|https://www.sjbparish.gov/files/content/public/v/143/government/st-john-parish-council/council-meeting-minutes/11-10-2026.pdf" },
  { series: "krewe-of-joan-of-arc", date: "2027-01-06", time: "19:30",
    source: "joan-of-arc-2027|Krewe of Joan of Arc, parade route (2027)|organiser|krewe-of-joan-of-arc|https://joanofarcparade.org/who-we-are/parade-route/" },
  { series: "funky-uptown-krewe", date: "2027-01-06", time: "19:00",
    source: "funky-uptown-2027|Funky Uptown Krewe (2027)|organiser|funky-uptown-krewe|https://www.funkyuptownkrewe.com/" },
  { series: "krewe-mosaique", date: "2027-01-09", time: "18:00",
    source: "mosaique-2027|Krewe Mosaique (2027)|organiser|krewe-mosaique|https://krewemosaique.com/" },
  { series: "krewe-of-chewbacchus", date: "2027-01-16", time: "19:00",
    source: "chewbacchus-2027|Krewe of Chewbacchus, 2027 parade|organiser|krewe-of-chewbacchus|https://chewbacchus.org/parades/2027" },
  { series: "krewe-boheme", date: "2027-01-22",
    source: "boheme-2027|Krewe Boheme (2027)|organiser|krewe-boheme|https://www.kreweboheme.com/" },
  { series: "krewe-du-vieux", date: "2027-01-23", time: "18:30",
    source: "du-vieux-2027|Krewe du Vieux, parade page (2027)|organiser|krewe-du-vieux|https://www.kreweduvieux.org/parade.html" },
];

// Same date and time still on the page the data already cites: only `checked` moves.
const RECHECKS = [
  ["conde-cavaliers", "2027-01-22", "mobile-city-2027"], ["bayport-parading-society", "2027-01-23", "mobile-city-2027"],
  ["mystic-dj-riders", "2027-01-23", "mobile-city-2027"], ["pharaohs", "2027-01-23", "mobile-city-2027"],
  ["conde-explorers", "2027-01-23", "mobile-city-2027"],
  ["carencro-mardi-gras", "2027-01-23", "carencro-2027"], ["lebeau-mardi-gras", "2027-01-16", "st-landry-2027"],
  ["krewe-of-sobek", "2027-01-16", "sobek-2027"], ["krewe-of-harambee", "2027-01-18", "visit-sb-2027"],
  ["minden-fasching", "2027-01-23", "minden-main-street-2027"], ["shoe-be-boozie", "2027-01-23", "shoebeboozie"],
  ["jeep-a-gras", "2027-01-09", "cmt-2027-season"], ["os-elks", "2027-01-23", "cmt-2027-season"],
  ["krewe-unique", "2027-01-23", "cmt-2027-season"],
  ["societe-des-champs-elysee", "2027-01-06", "neworleans-com-2027"], ["phunny-phorty-phellows", "2027-01-06", "neworleans-com-2027"],
  ["krewedelusion", "2027-01-23", "neworleans-com-2027"],
];

if (!dry) {
  const path = join(root, "data", "publishers.json");
  const file = JSON.parse(readFileSync(path, "utf8"));
  for (const [id, p] of Object.entries(PUBLISHERS)) if (!file.publishers[id]) file.publishers[id] = p;
  writeFileSync(path, JSON.stringify(file, null, 2) + "\n");
  const idsPath = join(root, "data", "ids.json");
  const ids = JSON.parse(readFileSync(idsPath, "utf8"));
  const kinds = [...new Set(ids.ids.map((e) => e.kind))];
  for (const id of Object.keys(PUBLISHERS)) {
    if (!ids.ids.some((e) => e.kind === "publisher" && e.id === id)) ids.ids.push({ kind: "publisher", id, appeared: CHECKED });
  }
  ids.ids.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.id.localeCompare(b.id));
  writeFileSync(idsPath, JSON.stringify(ids, null, 2) + "\n");
}

const run = (args) => {
  if (dry) args.push("--dry-run");
  console.log(execFileSync(process.execPath, ["scripts/add-run.mjs", ...args, "--checked", CHECKED], { cwd: root, encoding: "utf8" }).trim());
};
for (const r of RUNS) {
  const args = ["--series", r.series, "--date", r.date, "--source", r.source.split("|")[0], "--new-source", r.source];
  if (r.time) args.push("--time", r.time);
  if (r.note) args.push("--note", r.note);
  run(args);
}
for (const [series, date, source] of RECHECKS) run(["--series", series, "--date", date, "--source", source]);
