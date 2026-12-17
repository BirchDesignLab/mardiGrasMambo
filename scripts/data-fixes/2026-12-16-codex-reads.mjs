// One-off, 12-16-26: Codex's first-read leads for every unconfirmed 2027 run (issues 292 and 18), each
// reopened on its own page before anything below was written. Codex gave leads only. Three groups:
//   UPGRADES: the page states the 2027 date (and the time where one is given), so the run takes it.
//             An organiser, city or transit page makes it confirmed; tourism or news, reported.
//   RECHECKS: the page the run already cites still states the same date, so only `checked` moves.
//   NOTES:    a source that disagrees with the data on the time, recorded in the run's note.
// Left alone (not reopened successfully or not a qualifying page): see the PR description.
// Usage: node scripts/data-fixes/2026-12-16-codex-reads.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const CHECKED = "2026-12-16";
const { flat, readModel } = await import(pathToFileURL(join(root, "lib", "data-files.mjs")).href);

// [series, date, time|null, kind, url, publisher id, publisher name, note?]
const UPGRADES = [
  // Krewe sites that state the 2027 date.
  ["krewe-of-titans", "2027-01-22", "18:30", "organiser", "https://kreweoftitans.com/parade-info/", "krewe-of-titans", "Mystic Krewe of Titans"],
  ["krewe-of-poseidon", "2027-01-23", "18:00", "organiser", "https://poseidon.clubexpress.com/content.aspx?club_id=98517&page_id=0", "krewe-of-poseidon", "Krewe of Poseidon"],
  ["krewe-of-antheia", "2027-01-24", null, "organiser", "https://kreweofantheia.com/parade/", "krewe-of-antheia", "Krewe of Antheia"],
  ["krewe-of-nefertiti", "2027-01-24", "13:00", "organiser", "https://www.kreweofnefertiti.org/krewe-of-nefertiti-member-applicati", "krewe-of-nefertiti", "Krewe of Nefertiti"],
  ["krewe-of-cork", "2027-01-29", "15:00", "organiser", "https://thekreweofcork.com/", "krewe-of-cork", "Krewe of Cork"],
  ["krewe-of-excalibur", "2027-01-29", "18:30", "organiser", "https://www.kreweofexcalibur.com/projects-6", "krewe-of-excalibur", "Krewe of Excalibur"],
  ["krewe-of-cleopatra", "2027-01-29", "18:00", "organiser", "https://kreweofcleopatra.org/", "krewe-of-cleopatra", "Krewe of Cleopatra"],
  ["krewe-of-eve", "2027-01-29", "19:00", "organiser", "https://kreweofeve.wixsite.com/my-site/parade", "krewe-of-eve", "Krewe of Eve"],
  ["krewe-of-pontchartrain", "2027-01-30", "11:30", "organiser", "https://www.kofp.com/parade/", "krewe-of-pontchartrain", "Krewe of Pontchartrain"],
  ["legion-of-mars", "2027-01-30", null, "organiser", "https://legionofmars.com/parade-news", "legion-of-mars", "Legion of Mars"],
  ["krewe-of-freret", "2027-01-30", null, "organiser", "https://kreweoffreret.org/", "krewe-of-freret", "Krewe of Freret"],
  ["krewe-of-bilge", "2027-01-30", "12:00", "organiser", "https://kreweofbilge.com/home", "krewe-of-bilge", "Krewe of Bilge"],
  ["krewe-of-olympia", "2027-01-30", "18:00", "organiser", "https://www.kreweofolympia.net/", "krewe-of-olympia", "Krewe of Olympia"],
  ["krewe-of-barkus", "2027-01-31", "13:00", "organiser", "https://kreweofbarkus.org/pages/2027-parade", "krewe-of-barkus", "Krewe of Barkus"],
  ["krewe-of-carrollton", "2027-01-31", null, "organiser", "https://kreweofcarrollton.org/", "krewe-of-carrollton", "Krewe of Carrollton"],
  ["krewe-of-isis", "2027-02-06", "18:00", "organiser", "https://www.kreweofisis.com/", "krewe-of-isis", "Krewe of Isis"],
  ["krewe-of-athena", "2027-02-07", "18:30", "organiser", "https://www.kreweofathena.org/about-3", "krewe-of-athena", "Krewe of Athena"],
  ["krewe-of-nandi", "2027-02-03", "18:00", "organiser", "https://www.kreweofnandi.org/paraderoute", "krewe-of-nandi", "Krewe of Nandi"],
  ["nomtoc", "2027-02-06", null, "organiser", "https://www.nomtoc.com/", "krewe-of-nomtoc", "Krewe of NOMTOC"],
  ["krewe-of-bogue-fayala", "2027-02-09", null, "organiser", "https://www.carnivalincovington.com/", "carnival-in-covington", "Carnival in Covington"],
  ["bogue-falaya-second-line", "2027-02-08", "16:00", "organiser", "https://www.carnivalincovington.com/lundi-gras.html", "carnival-in-covington", "Carnival in Covington",
    "The page says a second line starts at 4 pm on Lundi Gras, February 8, with no year printed beside it; the rest of the site is the 2027 season."],
  ["mid-city-gras", "2027-01-31", "14:00", "organiser", "https://www.midcitygras.org/event-calendar", "mid-city-gras", "Mid City Gras"],
  // The City of Fairhope's events schedule.
  ...[["mystic-mutts-of-revelry", "2027-01-30"], ["knights-of-ecor-rouge", "2027-01-30"], ["maids-of-jubilee", "2027-02-05"],
    ["krewe-of-mullet-mates", "2027-02-06"], ["order-of-mystic-magnolias", "2027-02-08"]].map(([s, d]) =>
    [s, d, null, "city", "https://www.fairhopeal.gov/DocumentCenter/View/795/Bid-27-004-ROW-Utilities-Tree-Trimming-Annual-Contract?bidId=#page=41", "city-of-fairhope", "City of Fairhope",
      "The City of Fairhope lists it on its Tentative 2027 Holiday/Special Events Schedule; no start time is given."]),
  // Tourism and news pages that state the 2027 date (reported).
  ["krewe-of-versailles", "2027-01-30", "12:00", "tourism", "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/krewe-of-versailles", "lafourche-tourism", "Lafourche Parish Tourism"],
  ["krewe-of-shaka", "2027-01-31", "12:30", "tourism", "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/krewe-of-shaka", "lafourche-tourism", "Lafourche Parish Tourism"],
  ["krewe-of-chronos", "2027-02-07", "14:00", "tourism", "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/krewe-of-chronos", "lafourche-tourism", "Lafourche Parish Tourism"],
  ["krewe-of-oshun-baton-rouge", "2027-01-30", "12:00", "tourism", "https://www.visitbatonrouge.com/events/krewe-of-oshun-parade-and-festival/", "visit-baton-rouge", "Visit Baton Rouge"],
  ["krewe-of-ascension-mambo", "2027-01-30", "15:00", "tourism", "https://visitlasweetspot.com/acf-event/krewe-of-ascension-mambo-mardi-gras-parade/", "ascension-parish-tourism", "Ascension Parish Tourism",
    "Ascension Parish tourism also lists it at 3 pm."],
  ["lake-charles-childrens-stroll", "2027-02-06", null, "tourism", "https://www.visitlakecharles.org/event/childrens-mardi-gras-stroll/46276/", "visit-lake-charles", "Visit Lake Charles"],
  ["krewe-of-omega-lake-charles", "2027-02-06", null, "tourism", "https://www.visitlakecharles.org/event/krewe-of-omega-parade/46273/", "visit-lake-charles", "Visit Lake Charles"],
  ["lake-charles-childrens-day", "2027-02-07", null, "tourism", "https://www.visitlakecharles.org/event/mardi-gras-childrens-day-parade-%28mgswla%29/46277/", "visit-lake-charles", "Visit Lake Charles"],
  ["lake-charles-zydeco", "2027-01-31", null, "tourism", "https://www.visitlakecharles.org/event/lake-charles-mardi-gras-parade-%26-zydeco-dance/49073/", "visit-lake-charles", "Visit Lake Charles"],
  // Mobile Mask's 2027 schedule (a news list).
  ["krewe-de-la-dauphine", "2027-01-09", "13:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["dauphin-island-peoples-parade", "2027-01-16", "13:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["massacre-island-secret-society", "2027-01-24", "18:30", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["krewe-of-goats", "2027-02-06", "12:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["prichard-carnival-association", "2027-02-06", "12:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["fort-morgan-parading-society", "2027-02-07", "13:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["apollos-mystic-ladies", "2027-01-29", "18:45", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["shadow-barons", "2027-02-06", "18:45", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["loyal-order-of-the-firetruck", "2027-02-07", "14:29", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
  ["gulf-shores-mardi-gras", "2027-02-09", "10:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask"],
];

// Same date still on the page the run already cites (or a page it should now cite): only `checked` moves.
// [series, date, url that was reopened]
const EXPLORE_HOUMA = "https://explorehouma.com/do/mardi-gras/";
const CAJUN_COAST = "https://cajuncoast.com/event/mardi-gras-2027/";
const BTN = "https://www.breakingtravelnews.com/news/article/coastal-mississippi-rolls-out-its-2027-mardi-gras-season-with-parades-krewe/";
const NOLA = "https://www.neworleans.com/events/holidays-seasonal/mardi-gras/mardi-gras-parade-schedule";
const LCB = "https://www.visitlakecharles.org/blog/post/mardi-gras-parades-strolls-in-lake-charles-southwest-louisiana/";
const ACADIA = "https://acadiaparishtourism.com/mardi-gras/";
const RECHECKS = [
  ...[["krewe-of-hercules", "2027-01-29"], ["krewe-of-tee-caillou", "2027-01-30"], ["krewe-of-aquarius", "2027-01-30"], ["krewe-of-hyacinthians", "2027-01-31"],
    ["krewe-of-titans-houma", "2027-01-31"], ["krewe-of-aphrodite", "2027-02-05"], ["krewe-of-mardi-gras-houma", "2027-02-06"], ["krewe-of-terreanians", "2027-02-07"],
    ["krewe-of-montegut", "2027-02-07"], ["krewe-of-cleopatra-houma", "2027-02-08"], ["krewe-of-houmas", "2027-02-09"], ["krewe-of-kajuns", "2027-02-09"],
    ["krewe-de-bonne-terre", "2027-02-09"]].map(([s, d]) => [s, d, EXPLORE_HOUMA]),
  ...[["krewe-of-adonis", "2027-02-05"], ["baldwin-mardi-gras", "2027-02-06"], ["krewe-of-dionysius", "2027-02-06"], ["krewe-of-galatea", "2027-02-07"],
    ["krewe-of-nike", "2027-02-07"], ["krewe-of-hannibal", "2027-02-07"], ["krewe-of-amani", "2027-02-08"], ["krewe-of-hera", "2027-02-08"],
    ["siracusaville", "2027-02-09"], ["franklin-mardi-gras", "2027-02-09"], ["krewe-of-hephaestus", "2027-02-09"]].map(([s, d]) => [s, d, CAJUN_COAST]),
  ["carnival-dacadie", "2027-02-09", ACADIA], ["rayne-mardi-gras", "2027-01-31", ACADIA], ["church-point-courir", "2027-02-07", ACADIA],
  ["church-point-childrens-courir", "2027-02-06", ACADIA],
  ["grand-marais-mardi-gras-iberia", "2027-02-07", "https://iberiatravel.com/events/grand-marais-mardi-gras-parade/"],
  ["motor-gras", "2027-02-09", LCB], ["jeeps-on-parade", "2027-02-09", LCB], ["second-line-stroll", "2027-02-09", LCB],
  ["krewe-of-harambee", "2027-01-18", "https://www.visitshreveportbossier.org/mardigras"],
  ["krewe-mystique-de-la-capitale", "2027-01-30", "https://www.visitbatonrouge.com/events/mardi-gras/"],
  ["jeep-a-gras", "2027-01-09", BTN], ["os-elks", "2027-01-23", BTN], ["krewe-unique", "2027-01-23", BTN], ["neptune", "2027-02-06", BTN],
  ["gemini", "2027-02-06", BTN], ["st-pauls", "2027-02-07", BTN], ["seahorse", "2027-02-08", BTN], ["real-people", "2027-02-09", BTN],
  ["pawseidon", "2027-02-14", "https://www.gulfcoastweekend.com/2026/02/23/krewe-pawseidon-parade-returns-bay-st-louis-third-year/"],
  ...[["krewe-of-muses", "2027-02-04"], ["krewe-of-bosom-buddies", "2027-02-05"], ["krewe-of-hermes", "2027-02-05"], ["krewe-detat", "2027-02-05"],
    ["krewe-of-morpheus", "2027-02-05"], ["krewe-of-iris", "2027-02-06"], ["krewe-of-tucks", "2027-02-06"], ["krewe-of-endymion", "2027-02-06"],
    ["krewe-of-okeanos", "2027-02-07"], ["krewe-of-mid-city", "2027-02-07"], ["krewe-of-thoth", "2027-02-07"], ["krewe-of-bacchus", "2027-02-07"],
    ["krewe-of-proteus", "2027-02-08"], ["krewe-of-orpheus", "2027-02-08"], ["tit-rex", "2027-01-24"]].map(([s, d]) => [s, d, NOLA]),
];

// A source that disagrees with the data; the data keeps its reading and the note says what else is published.
// [series, date, time, kind, url, publisher id, publisher name, note]
const DISAGREE = [
  ["krewe-of-saint-jude", "2027-02-06", null, "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask",
    "Mobile Mask lists the Krewe of Saint Jude at noon on February 6; the City of Mobile's schedule PDF lists 2 pm. Check the source on the day."],
];

// Mobile Mask puts the Krewe of Sparta (Saraland) on February 6 at 7 pm; the data held only the usual slot (January 30, noon).
const SPARTA = ["krewe-of-sparta-saraland", "2027-02-06", "19:00", "news", "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/", "mobile-mask", "Mobile Mask",
  "Mobile Mask lists it on February 6 at 7 pm, not on the usual January 30 slot."];

const norm = (u) => String(u).replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
const model = readModel(root);
const world = flat(model);
const find = (url) => Object.entries(world.sources).find(([, s]) => norm(s.url) === norm(url))?.[0];
const nameOf = (id) => world.events.find((e) => e.id === id)?.name ?? id;
const slug = (s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
const log = [];

const run = (args) => {
  if (dry) args.push("--dry-run");
  try {
    log.push(execFileSync(process.execPath, ["scripts/add-run.mjs", ...args, "--checked", CHECKED], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim());
  } catch (e) {
    log.push(`NOT WRITTEN ${args.slice(0, 4).join(" ")}: ${String(e.stderr || e.message).split("\n").slice(0, 3).join(" | ")}`);
  }
};

// Publishers first (data/publishers.json and data/ids.json, append-only).
{
  const path = join(root, "data", "publishers.json");
  const file = JSON.parse(readFileSync(path, "utf8"));
  const idsPath = join(root, "data", "ids.json");
  const ids = JSON.parse(readFileSync(idsPath, "utf8"));
  const kinds = [...new Set(ids.ids.map((e) => e.kind))];
  for (const r of [...UPGRADES, ...DISAGREE, SPARTA]) {
    const [url, pid, pname] = [r[4], r[5], r[6]];
    if (!file.publishers[pid]) file.publishers[pid] = { name: pname, url: new URL(url).origin };
    if (!ids.ids.some((e) => e.kind === "publisher" && e.id === pid)) ids.ids.push({ kind: "publisher", id: pid, appeared: CHECKED });
  }
  writeFileSync(path, JSON.stringify(file, null, 2) + "\n");
  ids.ids.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.id.localeCompare(b.id));
  writeFileSync(idsPath, JSON.stringify(ids, null, 2) + "\n");
}

const pageCount = {};
for (const r of [...UPGRADES, ...DISAGREE, SPARTA]) pageCount[norm(r[4])] = (pageCount[norm(r[4])] ?? 0) + 1;
const withSource = (series, kind, url, pid, pname) => {
  const have = find(url);
  if (have) return ["--source", have];
  const shared = pageCount[norm(url)] > 1;
  const tail = slug(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "page").slice(0, 28);
  const sid = (shared || kind !== "organiser" ? `${slug(pid)}-${tail}-2027` : `${slug(series)}-site-2027`).slice(0, 60);
  const label = shared ? `${pname}, 2027 schedule` : `${pname}, ${nameOf(series).replace(/ parade$/i, "")} (2027)`;
  return ["--source", sid, "--new-source", `${sid}|${label}|${kind}|${pid}|${url}`];
};

const OFF_SLOT = { "krewe-of-bilge": "The krewe's own page gives January 30, 2027 at noon, a week after the usual slot" };
const upgrade = ([series, date, time, kind, url, pid, pname, note], sparta = false) => {
  // One source per page: the first run to cite a shared page creates it, later runs reuse it.
  const args = ["--series", series, "--date", date, ...withSource(series, kind, url, pid, pname)];
  if (time) args.push("--time", time);
  if (note) args.push("--note", note);
  if (OFF_SLOT[series]) args.push("--slot-exception", OFF_SLOT[series]);
  if (sparta) args.push("--slot-exception", "Mobile Mask's 2027 schedule gives this day; the usual slot is a week earlier");
  run(args);
  if (!dry) { world.sources = flat(readModel(root)).sources; }
};
for (const u of UPGRADES) upgrade(u);
upgrade(SPARTA, true);
for (const d of DISAGREE) upgrade(d);
for (const [series, date, url] of RECHECKS) {
  const s = world.events.find((e) => e.id === series);
  const cited = (s?.seasons?.["2027"]?.runs ?? []).flatMap((r) => r.sources ?? []);
  const id = cited.find((c) => world.sources[c] && norm(world.sources[c].url) === norm(url)) ?? find(url);
  if (!id) { log.push(`NO CITED SOURCE for ${series}: ${url}`); continue; }
  run(["--series", series, "--date", date, "--source", id]);
}
console.log(log.join("\n"));
