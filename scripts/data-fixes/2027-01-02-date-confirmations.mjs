// 2027 dates read on 2027-01-02, for the parades that were only Reported or Expected.
// Each page was opened that day and gives the 2027 date. A page of the organizer, a city or a parish makes a
// date Confirmed; news and tourism make it Reported. A new date that is not the parade's usual day says so in
// its slotException. Also merges Joy of Life into the Krewe of Saint Jüdë: one krewe, renamed in 2026.
// Source names that repeated the krewe are shortened, which also keeps the New Orleans file in the offline budget.
// Not written: pages with no https address that works (Huntsville, Phunny Phorty Phellows), two ticket pages
// whose address the public record check refuses (Harambee, Oshun in Baton Rouge), and the Gulf Shores council
// packet, whose application pages are scans.
// Idempotent. Usage: node scripts/data-fixes/2027-01-02-date-confirmations.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { evidenceOf, newProblems } from "../../lib/data-entry.mjs";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { slotDate, writtenRuns } from "../../lib/occurrences.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";

const READ = "2027-01-02";
const SEASON = "2027";
const by = "data-fix";
const at = new Date().toISOString();
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const before = structuredClone(model);
const lines = [];

const PUBLISHERS = {
  "st-bernard-parish": ["St. Bernard Parish Government", "https://www.sbpg.net"],
  "knights-of-nemesis": ["Knights of Nemesis", "https://www.knightsofnemesis.org"],
  "city-of-slidell": ["City of Slidell", "https://myslidell.com"],
  "krewe-of-argus": ["Krewe of Argus", "https://www.kreweofargus.com"],
  "krewe-of-centurions": ["Krewe of Centurions", "https://kreweofcenturions.org"],
  "krewe-of-mona-lisa-and-moonpie": ["Krewe of Mona Lisa and MoonPie", "https://www.moonpieparade.com"],
  "krewe-of-madhatters": ["Magical Krewe of MadHatters", "https://madhattersparade.com"],
  "knights-of-sparta": ["Knights of Sparta", "https://knightsofsparta.com"],
  "krewe-of-morpheus": ["Krewe of Morpheus", "https://kreweofmorpheus.org"],
  "krewe-of-mid-city": ["Krewe of Mid-City", "https://www.krewemidcity.com"],
  "childrens-museum-of-st-tammany": ["Children's Museum of St. Tammany", "https://cmstkids.org"],
  "mardi-paws": ["Mystic Krewe of Mardi Paws", "https://mardipaws.com"],
  "mystic-krewe-of-music": ["Mystic Krewe of Music", "https://www.mkom.org"],
  "wwoz": ["WWOZ 90.7 FM", "https://www.wwoz.org"],
  "new-orleans-mom": ["New Orleans Mom", "https://neworleansmom.com"],
  "saddle-tramp-riders-club": ["Church Point Saddle Tramp Riders Club", "https://www.saddletrampridersclub.org"],
  "rayne-chamber": ["Rayne Chamber of Commerce", "https://www.raynechamber.net"],
  "eunice-vieux-mardi-gras": ["Le Vieux Mardi Gras de Cajuns de Eunice", "https://www.eunicelevieuxmardigrasrun.com"],
  "krewe-de-canines": ["Krewe de Canines", "https://www.krewedecanines.com"],
  "ktbs": ["KTBS 3", "https://www.ktbs.com"],
  "city-of-pineville": ["City of Pineville", "https://pineville.net"],
  "paws-of-northeast-louisiana": ["PAWS of Northeast Louisiana", "https://pawsnela.org"],
  "krewe-of-barkus-and-meoux": ["Krewe of Barkus and Meoux", "https://www.barkusandmeoux.com"],
  "krewe-mystique": ["Krewe Mystique de la Capitale", "https://krewemystique.com"],
  "city-of-gonzales": ["City of Gonzales", "https://gonzalesla.com"],
  "visit-false-river": ["Visit False River", "https://visitfalseriver.com"],
  "louisiana-life": ["Louisiana Life", "https://www.louisianalife.com"],
  "krewe-of-hercules": ["Krewe of Hercules", "https://kreweofhercules.org"],
  "krewe-of-chronos": ["Krewe of Chronos", "https://www.kreweofchronos.com"],
  "city-of-long-beach": ["City of Long Beach", "https://www.cityoflongbeachms.info"],
  "city-of-picayune": ["City of Picayune", "https://www.picayune.ms.us"],
  "city-of-gautier": ["City of Gautier", "https://www.gautier-ms.gov"],
  "city-of-pascagoula": ["City of Pascagoula", "https://www.cityofpascagoula.com"],
  "city-of-pass-christian": ["City of Pass Christian", "https://pass-christian.com"],
  "krewe-of-the-seahorse": ["Mystic Krewe of the Seahorse", "https://www.mkotsh.com"],
  "city-of-lake-charles": ["City of Lake Charles", "https://www.cityoflakecharles.com"],
  "kplc": ["KPLC 7", "https://www.kplctv.com"],
  "thrive-magazine": ["Thrive Magazine", "https://thriveswla.com"],
  "city-of-olive-branch": ["City of Olive Branch", "https://www.obms.us"],
  "city-of-cullman": ["City of Cullman", "https://www.cullmanal.gov"],
  "town-of-dauphin-island": ["Town of Dauphin Island", "https://www.townofdauphinisland.org"],
  "owa": ["OWA Parks & Resort", "https://visitowa.com"],
  "pirates-cove": ["Pirates Cove, Elberta", "https://piratescoveriffraff.com"],
  "wpmi": ["NBC 15", "https://mynbc15.com"],
};

// id: [region, name, kind, publisher, url]
const SOURCES = {
  "st-bernard-calendar-2027": ["la-nola", "St. Bernard Parish, calendar", "city", "st-bernard-parish", "https://www.sbpg.net/calendar.aspx"],
  "knights-of-nemesis-2027": ["la-nola", "Knights of Nemesis", "organiser", "knights-of-nemesis", "https://www.knightsofnemesis.org/"],
  "slidell-krewe-de-paws-2027": ["la-nola", "City of Slidell, Krewe de Paws", "city", "city-of-slidell", "https://myslidell.com/event/krewe-de-paws-3/"],
  "slidell-dionysus-2027": ["la-nola", "City of Slidell, Krewe of Dionysus", "city", "city-of-slidell", "https://myslidell.com/event/krewe-of-dionysus-4/"],
  "slidell-selene-2027": ["la-nola", "City of Slidell, Krewe of Selene", "city", "city-of-slidell", "https://myslidell.com/event/krewe-of-selene-4/"],
  "slidell-kidz-2027": ["la-nola", "City of Slidell, Krewe of Kidz", "city", "city-of-slidell", "https://myslidell.com/event/krewe-of-kidz-3/"],
  "bogue-falaya-king-2027": ["la-nola", "Carnival in Covington, King 2027", "organiser", "carnival-in-covington", "https://www.carnivalincovington.com/king-2027.html"],
  "argus-2027": ["la-nola", "Krewe of Argus", "organiser", "krewe-of-argus", "https://www.kreweofargus.com/"],
  "centurions-2027": ["la-nola", "Krewe of Centurions", "organiser", "krewe-of-centurions", "https://kreweofcenturions.org/"],
  "mandeville-agenda-2026-11-19": ["la-nola", "City of Mandeville, council agenda, Nov 19 2026", "city", "city-of-mandeville", "https://www.cityofmandeville.com/sites/default/files/fileattachments/city_council/meeting/5192/11-19-26_agenda.pdf"],
  "moonpie-2027": ["la-nola", "Krewe of Mona Lisa and MoonPie", "organiser", "krewe-of-mona-lisa-and-moonpie", "https://www.moonpieparade.com/"],
  "madhatters-2027": ["la-nola", "Magical Krewe of MadHatters", "organiser", "krewe-of-madhatters", "https://madhattersparade.com/"],
  "sparta-2027": ["la-nola", "Knights of Sparta, parade", "organiser", "knights-of-sparta", "https://knightsofsparta.com/event/parade/"],
  "morpheus-2027": ["la-nola", "Krewe of Morpheus, events", "organiser", "krewe-of-morpheus", "https://kreweofmorpheus.org/events/"],
  "mid-city-2027": ["la-nola", "Krewe of Mid-City", "organiser", "krewe-of-mid-city", "https://www.krewemidcity.com/"],
  "cmst-kids-krewe-2027": ["la-nola", "Children's Museum of St. Tammany, events", "organiser", "childrens-museum-of-st-tammany", "https://cmstkids.org/events/"],
  "mardi-paws-2027": ["la-nola", "Mystic Krewe of Mardi Paws", "organiser", "mardi-paws", "https://mardipaws.com/"],
  "mkom-2027": ["la-nola", "Mystic Krewe of Music", "organiser", "mystic-krewe-of-music", "https://www.mkom.org/"],
  "wwoz-2027": ["la-nola", "WWOZ, 2027 parade schedule", "news", "wwoz", "https://www.wwoz.org/blog/1430906"],
  "nom-metairie-2027": ["la-nola", "New Orleans Mom, 2027 Metairie parades", "news", "new-orleans-mom", "https://neworleansmom.com/mardi-gras-for-kids/metairie-mardi-gras-parade-schedule/"],
  "nom-northshore-2027": ["la-nola", "New Orleans Mom, 2027 Northshore parades", "news", "new-orleans-mom", "https://neworleansmom.com/mardi-gras-for-kids/northshore-mardi-gras-parade-schedule/"],
  "northshore-parades-2027": ["la-nola", "Visit The Northshore, 2027 parades", "tourism", "visit-the-northshore", "https://www.visitthenorthshore.com/mardi-gras/parades/"],
  "church-point-weekend-2027": ["la-acadiana", "Church Point Saddle Tramp Riders Club, 2027 weekend", "organiser", "saddle-tramp-riders-club", "https://www.saddletrampridersclub.org/schedule-of-events.html"],
  "rayne-rules-2027": ["la-acadiana", "Rayne Chamber, 2027 parade rules", "organiser", "rayne-chamber", "https://www.raynechamber.net/_files/ugd/1a0b40_4caeaf47a5d943da8eb62f7f50854fdf.pdf"],
  "eunice-vieux-mardi-gras-2027": ["la-acadiana", "Le Vieux Mardi Gras de Eunice", "organiser", "eunice-vieux-mardi-gras", "https://www.eunicelevieuxmardigrasrun.com/"],
  "chic-a-la-pie-2027": ["la-acadiana", "Vermilion Parish Tourism, Chic-A-La-Pie 2027", "tourism", "vermilion-tourism", "https://mostcajun.com/event/krewe-chic-a-la-pie-mardi-gras-parade-3/"],
  "krewe-de-canines-2027": ["la-capital", "Krewe de Canines", "organiser", "krewe-de-canines", "https://www.krewedecanines.com/"],
  "krewe-mystique-route-2027": ["la-capital", "Krewe Mystique, 2027 route poster", "organiser", "krewe-mystique", "https://krewemystique.com/wp-content/uploads/2026/12/Parade-Route-2027-Krewe-Mystique-de-La-Capitale.pdf"],
  "gonzales-agenda-2026-10-12": ["la-capital", "City of Gonzales, council agenda, Oct 12 2026", "city", "city-of-gonzales", "https://gonzalesla.com/wp-content/uploads/2026/10/2026-10-12-Public-Hearing-Regular-City-Council-Meeting.pdf"],
  "odysseus-2027": ["la-capital", "Bogalusa Daily News, Krewe of Odysseus", "news", "bogalusa-daily-news", "https://bogalusadailynews.com/2026/12/16/krewe-of-odysseus-makes-history-with-first-royal-couple/"],
  "vbr-guide-2027": ["la-capital", "Visit Baton Rouge, 2027 guide", "tourism", "visit-baton-rouge", "https://www.visitbatonrouge.com/blog/guide-to-mardi-gras-in-baton-rouge/"],
  "false-river-february-2027": ["la-capital", "Visit False River, February 2027", "tourism", "visit-false-river", "https://visitfalseriver.com/events/month/2027-02/"],
  "wafb-zachary-2027": ["la-capital", "WAFB, Zachary parade and police fee", "news", "wafb", "https://www.wafb.com/2026/12/16/will-2027-zachary-mardi-gras-parade-happen-police-organizers-odds-over-40k-fee/"],
  "ktbs-harambee-2027": ["la-north", "KTBS, Krewe of Harambee parade", "news", "ktbs", "https://www.ktbs.com/community/krewe-of-harambee-prepares-for-mlk-day-parade/article_c34c424f-2e3e-4084-996a-ba5cbe559f14.html"],
  "pineville-2027": ["la-north", "City of Pineville, Night of Lights", "city", "city-of-pineville", "https://pineville.net/events/mardi-gras-parade/"],
  "paws-nela-2027": ["la-north", "PAWS of Northeast Louisiana, pet parade", "organiser", "paws-of-northeast-louisiana", "https://pawsnela.org/eventsfull.php?id=6"],
  "barkus-meoux-2027": ["la-north", "Krewe of Barkus and Meoux, calendar", "organiser", "krewe-of-barkus-and-meoux", "https://www.barkusandmeoux.com/calendar/muajg8zcqwa11dt9zsr00c544vwur6"],
  "coushatta-2027": ["la-north", "Red River Parish Journal, Coushatta 2027", "news", "red-river-parish-journal", "https://redriverparishjournal.com/2026/12/28/let-the-good-times-roll-coushatta-announces-2027-mardi-gras-parade/"],
  "louisiana-life-january-2027": ["la-north", "Louisiana Life, January 2027 festivals", "news", "louisiana-life", "https://www.louisianalife.com/january-festivals-in-louisiana/"],
  "krewe-of-hercules-2027": ["la-bayou", "Krewe of Hercules", "organiser", "krewe-of-hercules", "https://kreweofhercules.org/"],
  "chronos-calendar-2027": ["la-bayou", "Krewe of Chronos, calendar", "organiser", "krewe-of-chronos", "https://www.kreweofchronos.com/calendar"],
  "long-beach-jeep-a-gras-2027": ["ms-coast", "City of Long Beach, Jeep A Gras", "city", "city-of-long-beach", "https://www.cityoflongbeachms.info/event-details/jeep-a-gras-parade-2"],
  "picayune-agenda-2026-06-16": ["ms-coast", "City of Picayune, council agenda, Jun 16 2026", "city", "city-of-picayune", "https://www.picayune.ms.us/AgendaCenter/ViewFile/Agenda/_06162026-212"],
  "ocean-springs-calendar-2027": ["ms-coast", "City of Ocean Springs, calendar, Jan 23 2027", "city", "city-of-ocean-springs", "https://oceansprings-ms.gov/calendar.aspx?view=list&year=2027&month=1&day=23&CID=24,14"],
  "ocean-springs-agenda-2026-11-17": ["ms-coast", "City of Ocean Springs, aldermen agenda, Nov 17 2026", "city", "city-of-ocean-springs", "https://oceanspringsms.api.civicclerk.com/v1/Meetings/GetMeetingFileStream(fileId=1754,plainText=false)"],
  "biloxi-childrens-form-2027": ["ms-coast", "City of Biloxi, children's parade form 2027", "city", "city-of-biloxi", "https://biloxi.ms.us/wp-content/uploads/2026/12/MardiGras-Parade-RegForm-2027_P2.pdf"],
  "gautier-agenda-2027-01-05": ["ms-coast", "City of Gautier, council agenda, Jan 5 2027", "city", "city-of-gautier", "https://gautierms.api.civicclerk.com/v1/Meetings/GetMeetingFileStream(fileId=4735,plainText=false)"],
  "neptune-home-2027": ["ms-coast", "Krewe of Neptune", "organiser", "krewe-of-neptune", "https://www.kreweofneptune.org/"],
  "pascagoula-calendar-2027": ["ms-coast", "City of Pascagoula, calendar, February 2027", "city", "city-of-pascagoula", "https://www.cityofpascagoula.com/Calendar.aspx?CID=23,22,14,24,28,27,31,30,29,26&year=2027&month=2&view=list"],
  "pass-christian-st-pauls-2027": ["ms-coast", "City of Pass Christian, St. Paul's parade", "city", "city-of-pass-christian", "https://pass-christian.com/event/st-pauls-carnival-associations-parade/"],
  "seahorse-2027": ["ms-coast", "Mystic Krewe of the Seahorse, Lundi Gras parade", "organiser", "krewe-of-the-seahorse", "https://www.mkotsh.com/lundi-gras-parade"],
  "wxxv-2027": ["ms-coast", "WXXV, 2027 parade list", "news", "wxxv", "https://www.wxxv25.com/list-mardi-gras-2027/"],
  "lake-charles-city-2027": ["la-southwest", "City of Lake Charles, park events", "city", "city-of-lake-charles", "https://www.cityoflakecharles.com/CivicAlerts.aspx?AID=97"],
  "kplc-2027": ["la-southwest", "KPLC, 2027 Lake Charles schedule", "news", "kplc", "https://www.kplctv.com/2026/12/26/city-lake-charles-2027-mardi-gras-schedule/"],
  "thrive-2027": ["la-southwest", "Thrive, 2027 Mardi Gras guide", "news", "thrive-magazine", "https://thriveswla.com/2027-mardi-gras-event-guide/"],
  "elton-run-2027": ["la-southwest", "Jeff Davis Parish tourism, Elton run", "tourism", "visit-jeff-davis", "https://jeffdavis.org/events/elton-mardi-gras-ceasers-run/"],
  "olive-branch-city-2027": ["ms-north", "City of Olive Branch, calendar", "city", "city-of-olive-branch", "https://www.obms.us/Calendar.aspx?EID=6642"],
  "cullman-agenda-2026-12-14": ["al-north", "City of Cullman, council agenda, Dec 14 2026", "city", "city-of-cullman", "https://www.cullmanal.gov/AgendaCenter/ViewFile/Agenda/_12142026-134?html=true"],
  "town-crier-2027-01": ["al-mobile", "Town of Dauphin Island, Town Crier, January 2027", "city", "town-of-dauphin-island", "https://www.townofdauphinisland.org/_files/ugd/222868_bcc2e1c32fb44856927ff89abb8a0e8a.pdf"],
  "fairhope-mystic-mutts-2027": ["al-mobile", "City of Fairhope, Mystic Mutts", "city", "city-of-fairhope", "https://www.fairhopeal.gov/Calendar.aspx?EID=1011"],
  "fairhope-ecor-rouge-2027": ["al-mobile", "City of Fairhope, Knights of Ecor Rouge", "city", "city-of-fairhope", "https://www.fairhopeal.gov/Calendar.aspx?EID=1012"],
  "fairhope-jubilee-2027": ["al-mobile", "City of Fairhope, Maids of Jubilee", "city", "city-of-fairhope", "https://www.fairhopeal.gov/Calendar.aspx?EID=1013"],
  "fairhope-magnolias-2027": ["al-mobile", "City of Fairhope, Mystic Magnolias", "city", "city-of-fairhope", "https://www.fairhopeal.gov/Calendar.aspx?EID=1014"],
  "loxley-cote-dazur-2027": ["al-mobile", "City of Loxley, Knights of Côte d'Azur", "city", "city-of-loxley", "https://cityofloxley.com/event/the-knights-of-cote-dazur-parade/"],
  "loxley-camelias-2027": ["al-mobile", "City of Loxley, Les Belles des Camélias", "city", "city-of-loxley", "https://cityofloxley.com/event/les-belles-des-camelias-parade-2/"],
  "pirates-cove-2027": ["al-mobile", "Pirates Cove, events", "organiser", "pirates-cove", "https://piratescoveriffraff.com/events/"],
  "owa-parade-2027": ["al-mobile", "OWA, Mardi Gras Parade", "organiser", "owa", "https://visitowa.com/event/mardi-gras-parade/"],
  "nbc15-2027": ["al-mobile", "NBC 15, 2027 Mobile area schedule", "news", "wpmi", "https://mynbc15.com/community/mardi-gras/2027-mobile-area-mardi-gras-parade-schedule"],
  "fox10-prichard-2027": ["al-mobile", "FOX10, Prichard parades undecided", "news", "wala", "https://www.fox10tv.com/2026/12/30/prichard-mardi-gras-parades-undecided-amid-police-shortage/"],
};

// [id, date, time, sources, { note, slot }]. time: undefined keeps the run's own (none on a new run).
// note: a string replaces the run's note, null drops it, undefined keeps it.
const PRICHARD = "On December 30 Prichard had not decided whether its parades will roll, for lack of police. Check the source.";
const R = [
  // New Orleans area, the krewe's, city's or parish's own page
  ["knights-of-nemesis", "2027-01-30", "11:00", ["st-bernard-calendar-2027", "knights-of-nemesis-2027"], { note: "The krewe calls the date tentative." }],
  ["krewe-de-paws-olde-towne", "2027-01-30", "10:00", ["slidell-krewe-de-paws-2027"]],
  ["krewe-of-dionysus", "2027-01-31", "13:00", ["slidell-dionysus-2027"]],
  ["krewe-of-mona-lisa-and-moonpie", "2027-01-30", "19:00", ["moonpie-2027"]],
  ["krewe-of-selene", "2027-02-05", "18:30", ["slidell-selene-2027"]],
  ["mardi-gras-in-olde-towne", "2027-02-09", "10:00", ["slidell-kidz-2027"], { note: "The city calls it Krewe of Kidz." }],
  ["bogue-falaya-second-line", "2027-02-08", undefined, ["bogue-falaya-king-2027"]],
  ["krewe-of-argus", "2027-02-09", "11:00", ["argus-2027"]],
  ["krewe-of-centurions", "2027-02-08", "18:00", ["centurions-2027"]],
  ["mande-kings-day", "2027-01-09", "14:00", ["mandeville-agenda-2026-11-19"], { note: "The city's agenda has the parade at 2 pm and the festival at 3 pm. Country Roads gives 3 pm." }],
  ["magical-krewe-of-mad-hatters", "2027-01-30", "17:00", ["madhatters-2027"]],
  ["sparta-society", "2027-01-30", "17:30", ["sparta-2027"]],
  ["krewe-of-morpheus", "2027-02-05", undefined, ["morpheus-2027", "wwoz-2027"]],
  ["krewe-of-mid-city", "2027-02-07", undefined, ["mid-city-2027", "wwoz-2027"]],
  ["st-tammany-kids-krewe", "2027-02-08", "11:00", ["cmst-kids-krewe-2027"]],
  ["mystic-krewe-of-mardi-paws", "2027-02-14", "14:00", ["mardi-paws-2027"]],
  ["mystic-krewe-of-music", "2027-02-01", "18:00", ["mkom-2027", "nom-metairie-2027"]],
  // New Orleans area, lists by WWOZ and New Orleans Mom
  ["societe-des-champs-elysee", "2027-01-06", "19:30", ["wwoz-2027"]],
  ["phunny-phorty-phellows", "2027-01-06", "19:00", ["wwoz-2027"]],
  ["krewe-mosaique", "2027-01-09", "18:00", ["wwoz-2027"]],
  ["tit-rex", "2027-01-24", "16:30", ["wwoz-2027"]],
  ["krewe-of-choctaw", "2027-01-30", undefined, ["wwoz-2027"]],
  ["krewe-of-druids", "2027-02-03", "17:00", ["wwoz-2027"]],
  ["krewe-of-alla", "2027-02-03", undefined, ["wwoz-2027"]],
  ["knights-of-chaos", "2027-02-04", "16:30", ["wwoz-2027"]],
  ["knights-of-babylon", "2027-02-04", "17:30", ["wwoz-2027"]],
  ["krewe-of-bosom-buddies", "2027-02-05", "11:30", ["wwoz-2027"]],
  ["krewe-detat", "2027-02-05", undefined, ["wwoz-2027"], { note: "WWOZ has it after Hermes at 6 pm; The Advocate, first at 5:30 pm." }],
  ["krewe-of-iris", "2027-02-06", "11:00", ["wwoz-2027"]],
  ["krewe-of-thoth", "2027-02-07", "12:00", ["wwoz-2027"]],
  ["krewe-of-proteus", "2027-02-08", "17:15", ["wwoz-2027"]],
  ["krewe-of-zulu", "2027-02-09", "08:00", ["wwoz-2027"]],
  ["krewe-of-rex", "2027-02-09", "10:30", ["wwoz-2027"]],
  ["krewe-of-elks-orleans", "2027-02-09", undefined, ["wwoz-2027"]],
  ["krewe-of-crescent-city", "2027-02-09", undefined, ["wwoz-2027"]],
  ["krewe-of-little-rascals", "2027-01-24", "12:00", ["nom-metairie-2027"]],
  ["krewe-of-symphony", "2027-02-02", "18:30", ["nom-metairie-2027"]],
  ["krewe-of-rosethorne", "2027-02-06", "12:00", ["nom-metairie-2027"], { note: "Another list gives noon and 2 pm." }],
  ["krewe-of-atlas", "2027-02-08", undefined, ["nom-metairie-2027"]],
  ["krewe-of-elks-jeffersonians", "2027-02-09", undefined, ["nom-metairie-2027"]],
  ["pearl-river-lions", "2027-01-24", "13:00", ["nom-northshore-2027", "northshore-parades-2027"]],
  ["krewe-of-tchefuncte", "2027-01-30", "12:00", ["nom-northshore-2027", "northshore-parades-2027"]],
  ["krewe-of-push-mow", "2027-01-31", "14:00", ["nom-northshore-2027", "northshore-parades-2027"], { slot: "The 2027 Northshore list gives Sunday, January 31." }],
  ["krewe-of-bush", "2027-02-06", "09:00", ["nom-northshore-2027", "northshore-parades-2027"]],
  ["covington-lions-club", "2027-02-09", "10:00", ["nom-northshore-2027", "northshore-parades-2027"]],
  ["krewe-of-folsom", "2027-02-09", "14:00", ["nom-northshore-2027", "northshore-parades-2027"]],
  ["mystic-krewe-of-covington", "2027-02-09", "10:30", ["northshore-parades-2027"], { note: "Right behind the Covington Lions Club, at about 10:30 am." }],
  ["krewe-of-chahta", "2027-02-09", "13:00", ["northshore-parades-2027"]],
  // Bayou and River Parishes
  ["krewe-of-chronos", "2027-02-07", undefined, ["chronos-calendar-2027"]],
  ["krewe-of-hercules", "2027-01-29", "18:00", ["krewe-of-hercules-2027"]],
  ["krewe-of-titans-houma", "2027-01-31", "13:00", ["explore-houma-2027"]],
  ["krewe-of-kajuns", "2027-02-09", "13:30", ["explore-houma-2027"]],
  ["krewe-of-lul", "2027-02-06", "12:00", ["nom-metairie-2027"]],
  ["krewe-of-du-monde", "2027-02-07", "11:00", ["nom-metairie-2027"]],
  ["grand-isle-mardi-gras", "2027-02-08", "13:00", ["nom-metairie-2027"], { slot: "The 2027 list gives Monday, February 8." }],
  // Acadiana
  ["church-point-childrens-courir", "2027-02-06", "10:00", ["church-point-weekend-2027"], { note: "The run leaves at 10 am; the Main Street parade is at 1 pm." }],
  ["church-point-courir", "2027-02-07", "08:00", ["church-point-weekend-2027"], { note: "The run leaves at 8 am; the Main Street parade is at 1 pm." }],
  ["rayne-mardi-gras", "2027-01-31", "14:00", ["rayne-rules-2027"]],
  ["eunice-courir", "2027-02-09", undefined, ["eunice-vieux-mardi-gras-2027"]],
  ["krewe-chic-a-la-pie", "2027-02-08", "14:00", ["chic-a-la-pie-2027"], { slot: "The parish calendar gives Monday, February 8, 2027.", note: "The same site's standing page says Mardi Gras Day. Check the source." }],
  // Baton Rouge and the Florida Parishes
  ["krewe-de-canines", "2027-02-20", undefined, ["krewe-de-canines-2027"], { slot: "The krewe gives February 20, 2027, after Mardi Gras." }],
  ["krewe-mystique-de-la-capitale", "2027-01-30", "16:00", ["krewe-mystique-route-2027"], { note: "Visit Baton Rouge lists 2 pm; the krewe's poster says 4 pm." }],
  ["krewe-of-ascension-mambo", "2027-01-30", undefined, ["gonzales-agenda-2026-10-12"]],
  ["krewe-of-odysseus", "2027-01-29", "18:00", ["odysseus-2027"]],
  ["livonia-carnival-association", "2027-02-07", "13:00", ["vbr-guide-2027"]],
  ["new-roads-lions-club", "2027-02-09", undefined, ["vbr-guide-2027", "false-river-february-2027"]],
  ["zachary-mardi-gras", "2027-02-07", undefined, ["wafb-zachary-2027"], { note: "On December 16 police said they would recommend postponing it unless the organizers pay for security. Check the source." }],
  // North and Central Louisiana
  ["many-mardi-gras", "2027-01-09", "18:00", ["louisiana-life-january-2027"]],
  ["krewe-of-harambee", "2027-01-18", "13:00", ["ktbs-harambee-2027"]],
  ["coushatta-mardi-gras", "2027-01-24", "15:00", ["coushatta-2027"], { slot: "The town announced Sunday, January 24 for 2027." }],
  ["pineville-night-of-lights", "2027-01-29", "19:00", ["pineville-2027"]],
  ["krewe-of-paws", "2027-01-30", undefined, ["paws-nela-2027"]],
  ["krewe-of-barkus-and-meouxrewe", "2027-01-31", undefined, ["barkus-meoux-2027"], { note: "Gates open at noon. No parade time is given." }],
  // Southwest Louisiana
  ["welsh-mardi-gras", "2027-01-23", undefined, ["thrive-2027"]],
  ["lake-arthur-mardi-gras", "2027-01-30", "08:00", ["thrive-2027"]],
  ["lake-charles-kpc-chicken-run", "2027-01-30", "11:00", ["kplc-2027"], { note: null }],
  ["lake-charles-zydeco", "2027-01-31", "12:00", ["kplc-2027"]],
  ["oak-park-elementary", "2027-02-05", "12:30", ["thrive-2027"]],
  ["lake-charles-childrens-stroll", "2027-02-06", undefined, ["lake-charles-city-2027"]],
  ["lake-charles-krewe-of-barkus", "2027-02-06", "13:00", ["kplc-2027"]],
  ["krewe-of-omega-lake-charles", "2027-02-06", "14:00", ["kplc-2027"]],
  ["elton-courir", "2027-02-06", undefined, ["elton-run-2027"]],
  ["jennings-mardi-gras", "2027-02-06", undefined, ["thrive-2027"]],
  ["deridder-mardi-gras", "2027-02-06", "16:00", ["thrive-2027"]],
  ["iowa-chicken-run", "2027-02-09", "10:00", ["thrive-2027"]],
  // Mississippi
  ["jeep-a-gras", "2027-01-09", "18:00", ["long-beach-jeep-a-gras-2027"]],
  ["krewe-of-pearl", "2027-01-09", undefined, ["picayune-agenda-2026-06-16"], { note: "The city council agenda shows the request; the vote was not found." }],
  ["orange-grove-mardi-gras", "2027-01-16", "12:00", ["wxxv-2027"]],
  ["os-elks", "2027-01-23", "13:00", ["ocean-springs-calendar-2027", "ocean-springs-agenda-2026-11-17"]],
  ["krewe-unique", "2027-01-23", undefined, ["wxxv-2027"]],
  ["biloxi-childrens", "2027-01-23", "10:00", ["biloxi-childrens-form-2027"]],
  ["little-rascals", "2027-01-30", "10:30", ["wxxv-2027"]],
  ["pine-island", "2027-01-30", "13:30", ["wxxv-2027"]],
  ["gautier", "2027-01-30", "19:00", ["gautier-agenda-2027-01-05"]],
  ["neptune", "2027-02-06", undefined, ["neptune-home-2027"], { note: "The time is from WLOX's list." }],
  ["jcca", "2027-02-06", "12:00", ["pascagoula-calendar-2027"]],
  ["gemini", "2027-02-06", "14:00", ["wxxv-2027"]],
  ["st-pauls", "2027-02-07", undefined, ["pass-christian-st-pauls-2027"]],
  ["north-bay", "2027-02-07", "12:00", ["wxxv-2027"]],
  ["second-street", "2027-02-07", "13:00", ["wxxv-2027"]],
  ["seahorse", "2027-02-08", "17:30", ["seahorse-2027"]],
  ["real-people", "2027-02-09", "13:00", ["wxxv-2027"]],
  ["olive-branch-mardi-gras-parade", "2027-02-06", "13:00", ["olive-branch-city-2027"]],
  // Alabama
  ["prattville-mardi-gras-parade", "2027-01-23", "12:00", ["prattville-mardi-gras-parade-2027"]],
  ["cullman-mardi-gras-parade", "2027-02-06", "13:00", ["cullman-agenda-2026-12-14"], { note: null }],
  ["krewe-de-la-dauphine", "2027-01-09", "13:00", ["town-crier-2027-01"]],
  ["dauphin-island-peoples-parade", "2027-01-16", "13:00", ["town-crier-2027-01"]],
  ["salty-paws-pet-parade", "2027-01-23", "10:00", ["town-crier-2027-01"]],
  ["massacre-island-secret-society", "2027-01-24", "18:00", ["town-crier-2027-01"], { note: "Mobile Mask lists 6:30 pm; the town says 6 pm." }],
  ["mystic-mutts-of-revelry", "2027-01-30", "15:00", ["fairhope-mystic-mutts-2027"]],
  ["knights-of-ecor-rouge", "2027-01-30", "18:30", ["fairhope-ecor-rouge-2027"]],
  ["maids-of-jubilee", "2027-02-05", "18:30", ["fairhope-jubilee-2027"], { note: "Some lists give 6:45 pm; the city says 6:30 pm." }],
  ["order-of-mystic-magnolias", "2027-02-08", "18:30", ["fairhope-magnolias-2027"], { note: "Some lists give 6:45 pm; the city says 6:30 pm." }],
  ["knights-of-cote-dazur", "2027-02-06", "18:00", ["loxley-cote-dazur-2027"]],
  ["les-belles-des-camelias", "2027-02-07", "15:00", ["loxley-camelias-2027"]],
  ["royal-disorder-of-riff-raff", "2027-02-07", "15:00", ["pirates-cove-2027"]],
  ["krewe-of-goats", "2027-02-06", "12:00", ["nbc15-2027", "fox10-prichard-2027"], { note: PRICHARD }],
  ["prichard-carnival-association", "2027-02-06", "12:00", ["nbc15-2027", "fox10-prichard-2027"], { note: PRICHARD }],
  ["krewe-of-serendipity", "2027-01-16", "18:30", ["nbc15-2027"]],
  ["order-of-misfits", "2027-01-16", "18:30", ["nbc15-2027"]],
  ["order-of-raskalz", "2027-01-23", "12:00", ["nbc15-2027"]],
  ["order-of-the-rolling-river", "2027-01-23", "14:00", ["nbc15-2027"]],
  ["apollos-mystic-ladies", "2027-01-29", "18:45", ["nbc15-2027"]],
  ["shadow-barons", "2027-02-06", "18:45", ["nbc15-2027"]],
  ["krewe-of-sparta-saraland", "2027-02-06", "19:00", ["nbc15-2027"]],
  ["fort-morgan-parading-society", "2027-02-07", "13:00", ["nbc15-2027"]],
  ["loyal-order-of-the-firetruck", "2027-02-07", undefined, ["nbc15-2027"]],
  ["owa-parade", "2027-02-07", "18:00", ["owa-parade-2027", "nbc15-2027"], { note: "Mobile Mask and NBC 15 list 2 pm; OWA says 6 pm." }],
  ["societe-du-boeuf-gras", "2027-02-09", "09:00", ["nbc15-2027"]],
  ["krewe-of-saint-jude", "2027-02-06", "14:00", ["mobile-city-2027"], { note: "The city lists it under its old name, Joy of Life. Mobile Mask lists noon; the city says 2 pm." }],
];

const find = (id) => {
  for (const region of Object.values(model.regions)) {
    const i = region.events.findIndex((s) => s.id === id);
    if (i >= 0) return { list: region.events, i, series: region.events[i] };
  }
  throw new Error(`unknown series ${id}`);
};

for (const [id, [name, url]] of Object.entries(PUBLISHERS)) {
  if (model.publishers[id]) continue;
  model.publishers[id] = { name, url };
  appendIds(model, [{ kind: "publisher", id }], READ);
}
for (const [id, [region, name, kind, publisher, url]] of Object.entries(SOURCES)) {
  if (flat(model).sources[id]) continue;
  addSource(model, region, id, { name, kind, url, publisher });
  appendIds(model, [{ kind: "source", id }], READ);
}

// A source name that says the krewe twice says it once: "Krewe of Eve, Krewe of Eve (2027)".
for (const { sources } of Object.values(model.regions)) {
  for (const s of Object.values(sources)) s.name = s.name.replace(/^(.+), \1(?= \(|$)/, "$1");
}

// One krewe, two listings: the city still prints the old name. The newer id keeps the old one's address.
{
  const region = model.regions["al-mobile"];
  const old = region.events.findIndex((s) => s.id === "joy-of-life");
  if (old >= 0) {
    const jude = region.events.find((s) => s.id === "krewe-of-saint-jude");
    jude.was = [...jude.was, "joy-of-life"];
    jude.route = region.events[old].route;
    region.events.splice(old, 1);
    for (const n of region.notices) {
      if (n.events?.includes("joy-of-life")) n.events = [...new Set(n.events.map((e) => (e === "joy-of-life" ? "krewe-of-saint-jude" : e)))];
    }
  }
}

const known = flat(model).sources;
const count = { confirmed: 0, reported: 0, reread: 0 };
for (const [id, date, time, sources, { note, slot } = {}] of R) {
  const { list, i, series } = find(id);
  const runs = writtenRuns(series, SEASON);
  const [had] = runs;
  if (runs.length > 1 || (had && had.date !== date)) throw new Error(`${id}: the data already says ${runs.map((r) => r.date).join(", ")}, not ${date}`);
  if (had?.state) throw new Error(`${id} is ${had.state}`);
  const slotException = slot ?? had?.slotException;
  const usual = slotDate(series, Number(SEASON));
  if (!slotException && usual !== date) throw new Error(`${id}: ${date} is not its usual day (${usual}) and has no reason`);
  const confirmed = had?.evidence === "confirmed" || sources.some((s) => evidenceOf(known[s].kind) === "confirmed");
  const evidence = confirmed ? "confirmed" : "reported";
  const run = {
    ...had, date, time: time === undefined ? had?.time ?? null : time, evidence,
    sources: [...new Set([...(had?.sources ?? []), ...sources])], checked: READ,
    note: note === null ? undefined : note ?? had?.note, slotException,
  };
  count[had?.evidence === evidence ? "reread" : evidence]++;
  const out = putRun(series, SEASON, 0, run, { at, by });
  list[i] = out.series;
  lines.push(...out.lines);
}

const problems = newProblems(before, model, { lines: { [SEASON]: lines } });
if (problems.length) {
  console.error(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`${count.confirmed} newly confirmed, ${count.reported} newly reported, ${count.reread} with another source or a fresh check, ${lines.length} ledger lines${dry ? " (dry run)" : ""}`);
if (!dry) {
  writeModel(root, model);
  if (lines.length) appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
