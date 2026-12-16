// One-off, 12-16-26: the first Louisiana 2027 date pass (issue 292). Five lookups read the pages for the
// 99 Louisiana parades that were Expected or Reported; every change below was then opened again on its
// own page. Only organizer pages make a run confirmed. Left out on purpose: tourism pages offered as
// "confirmed" (Explore Houma, Visit Baton Rouge), dates from a site the project never uses, a Lafourche
// tourism calendar that lists no dates yet (its schedule is due Thu 12-17), an organizer page that only
// estimates DeRidder, and two pages that could not be read (Gonzales minutes, an Addis public notice).
// Usage: node scripts/data-fixes/2026-12-16-louisiana-date-pass.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const CHECKED = "2026-12-16";

const PUBLISHERS = {
  "krewe-des-canailles": { name: "Krewe des Canailles", url: "https://krewedecanailles.com" },
  "krewe-of-rio-lafayette": { name: "Krewe of Rio, Lafayette", url: "https://riolafayette.com" },
  "krewe-of-chemin-neuf": { name: "Krewe of Chemin Neuf", url: "https://www.kreweofcheminneuf.com" },
  "krewe-of-dionysos": { name: "Krewe of Dionysos", url: "https://kreweofdionysos.com" },
  "krewe-of-artemis": { name: "Krewe of Artemis", url: "https://kreweofartemis.net" },
  "krewe-of-shenandoah": { name: "Krewe of Shenandoah", url: "https://www.kreweofshenandoah.com" },
  "mardi-gras-southwest-louisiana": { name: "Mardi Gras of Southwest Louisiana", url: "https://www.mgswla.com" },
  "lafourche-gazette": { name: "Lafourche Gazette", url: "https://www.lafourchegazette.com" },
};

const RUNS = [
  { series: "krewe-des-canailles", date: "2027-01-29", time: "19:00",
    source: "canailles-2027|Krewe des Canailles, membership (2027 parade)|organiser|krewe-des-canailles|https://krewedecanailles.com/membership/" },
  { series: "krewe-of-rio", date: "2027-01-30", time: "18:30",
    source: "rio-lafayette-2027|Krewe of Rio, Parada (2027)|organiser|krewe-of-rio-lafayette|https://riolafayette.com/parada/" },
  { series: "krewe-of-chemin-neuf", date: "2027-02-05", time: "18:00",
    slotException: "The krewe's own page gives Fri Feb 5, 2027, two weeks after its usual slot.",
    source: "chemin-neuf-2027|Krewe of Chemin Neuf (2027 parade)|organiser|krewe-of-chemin-neuf|https://www.kreweofcheminneuf.com/" },
  { series: "krewe-of-dionysos", date: "2027-02-06", time: "18:00",
    source: "dionysos-2027|Krewe of Dionysos (2027 parade)|organiser|krewe-of-dionysos|https://kreweofdionysos.com/" },
  { series: "krewe-of-artemis", date: "2027-01-29", time: "19:00",
    source: "artemis-2027|Krewe of Artemis, parade day (2027)|organiser|krewe-of-artemis|https://kreweofartemis.net/event/parade-day/" },
  { series: "krewe-of-shenandoah", date: "2027-02-08", time: "18:30",
    source: "shenandoah-2027|Krewe of Shenandoah (2027 parade)|organiser|krewe-of-shenandoah|https://www.kreweofshenandoah.com/" },
  { series: "krewe-of-krewes", date: "2027-02-09", time: "15:00",
    source: "mgswla-krewe-of-krewes-2027|Mardi Gras of Southwest Louisiana, Krewe of Krewes parade (2027)|organiser|mardi-gras-southwest-louisiana|https://www.mgswla.com/krewe-of-krewes-parade" },
  { series: "lake-charles-merchants", date: "2027-02-05", time: "19:00",
    source: "mgswla-merchants-2027|Mardi Gras of Southwest Louisiana, Merchants parade (2027)|organiser|mardi-gras-southwest-louisiana|https://www.mgswla.com/merchant-s-parade" },
  { series: "lake-charles-lighted-boat", date: "2027-02-06", time: "19:00",
    source: "mgswla-lighted-boat-2027|Mardi Gras of Southwest Louisiana, Lighted Boat parade (2027)|organiser|mardi-gras-southwest-louisiana|https://www.mgswla.com/lighted-boat-parade" },
  { series: "krewe-of-apollo", date: "2027-02-06", state: "cancelled",
    note: "The Lockport Town Council voted against the 2027 parade.",
    source: "lafourche-gazette-apollo-2027|Lafourche Gazette, Lockport council votes against Krewe of Apollo's 2027 parade|news|lafourche-gazette|https://www.lafourchegazette.com/announcements/lockport-town-council-votes-3-2-against-krewe-of-apollo-s-2027-mardi-gras-parade/article_a4197814-2fd9-4e87-8dc3-c5d7e0e1ddd8.html" },
];

if (!dry) {
  const path = join(root, "data", "publishers.json");
  const file = JSON.parse(readFileSync(path, "utf8"));
  const list = file.publishers;
  for (const [id, p] of Object.entries(PUBLISHERS)) if (!list[id]) list[id] = p;
  writeFileSync(path, JSON.stringify(file, null, 2) + "\n");
  // Every publisher id goes in the append-only ledger, kept in its kind-then-id order.
  const idsPath = join(root, "data", "ids.json");
  const ids = JSON.parse(readFileSync(idsPath, "utf8"));
  const kinds = [...new Set(ids.ids.map((e) => e.kind))];
  for (const id of Object.keys(PUBLISHERS)) {
    if (!ids.ids.some((e) => e.kind === "publisher" && e.id === id)) ids.ids.push({ kind: "publisher", id, appeared: CHECKED });
  }
  ids.ids.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.id.localeCompare(b.id));
  writeFileSync(idsPath, JSON.stringify(ids, null, 2) + "\n");
}

for (const r of RUNS) {
  const id = r.source.split("|")[0];
  const args = ["scripts/add-run.mjs", "--series", r.series, "--date", r.date, "--source", id, "--new-source", r.source, "--checked", CHECKED];
  if (r.time) args.push("--time", r.time);
  if (r.state) args.push("--state", r.state);
  if (r.note) args.push("--note", r.note);
  if (r.slotException) args.push("--slot-exception", r.slotException);
  if (dry) args.push("--dry-run");
  console.log(execFileSync(process.execPath, args, { cwd: root, encoding: "utf8" }).trim());
}
