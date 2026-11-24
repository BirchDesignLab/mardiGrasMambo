// One-off, 11-23-26. Enters the first published closure, bus and tow notices (Task 7, Part B).
// Every line was read on the source page twice, by two separate readers; what was found and
// what was not is in the project's research notes (kept out of the repo). Nothing for the 2027 season is published yet,
// so these are 2026 and 2024 notices and show on the page marked with their season.
// Safe to run again: a source or notice whose id is already there is replaced, not doubled.
// Run: node scripts/data-fixes/2026-11-23-parking-notices.mjs
// Then: npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/parades.json", import.meta.url);
const data = JSON.parse(readFileSync(file, "utf8"));
const CHECKED = "2026-11-23";

const sources = {
  "cta-notice-2026": { name: "Coast Transit Authority 2026 Mardi Gras notice", kind: "transit", url: "https://coasttransit.com/?p=254791" },
  "biloxi-safety-2026": { name: "City of Biloxi 2026 safety and traffic page", kind: "city", url: "https://biloxi.ms.us/mardi-gras-safety-traffic-what-you-need-to-know/" },
  "os-city-2024": { name: "City of Ocean Springs 2024 night parade notice", kind: "city", url: "https://oceansprings-ms.gov/m/newsflash?cat=7" },
  "wxxv-os-night-2026": { name: "WXXV 2026 Ocean Springs night parade report", kind: "news", url: "https://www.wxxv25.com/?p=3002414" },
  "wxxv-gautier-2026": { name: "WXXV 2026 Gautier parade report", kind: "news", url: "https://www.wxxv25.com/?p=2998283" },
  "st-pauls-parking": { name: "St. Paul's Carnival Association parking page", kind: "organiser", url: "https://www.stpaulcarnival.com/parade-parking-tips" },
  "wxxv-st-pauls-2024": { name: "WXXV 2024 Pass Christian closures report", kind: "news", url: "https://www.wxxv25.com/?p=2106440" },
};

const n = (id, kind, year, parades, src, text, time) => ({
  id, kind, year, parades, ...(time === undefined ? {} : { time }), text, sources: [src], checked: CHECKED,
});

const notices = [
  // Biloxi, from the city's 2026 newsletter spread.
  n("biloxi-closure-second-liners-2026", "closure", 2026, ["second-liners"], "biloxi-2026",
    "Howard Ave at Bellman St closes earlier, at 9:00 am, for staging. The route stays closed until the parade ends.", "11:30"),
  n("biloxi-closure-neptune-2026", "closure", 2026, ["neptune"], "biloxi-2026",
    "Southbound I-110 is diverted to Division St from 6:30 pm until about 8:30 pm. Eastbound Beach Blvd is down to one lane from 6:30 pm between Porter Ave and Caillavet St.", "16:30"),
  n("biloxi-closure-gcca-2026", "closure", 2026, ["gcca"], "biloxi-2026",
    "Southbound I-110 is diverted to Division St from 2:00 pm. Eastbound Beach Blvd is down to one lane from 2:30 pm between Porter Ave and Lee St.", "12:00"),
  n("biloxi-tow-routes-2026", "tow", 2026, ["biloxi-childrens", "second-liners", "neptune", "gcca"], "biloxi-2026",
    "No street parking on parade routes. Park only in marked areas, not on the median or on sidewalks. Do not move or go around barricades."),
  n("biloxi-tow-tracks-2026", "tow", 2026, ["second-liners", "neptune", "gcca"], "biloxi-safety-2026",
    "Do not park close to the railroad tracks or in the city cemetery. The city says cars parked too close to the tracks have been towed in past years."),

  // Bus changes, from the transit authority's 2026 notice.
  n("cta-os-day-2026", "bus", 2026, ["os-elks", "krewe-unique"], "cta-notice-2026",
    "Route 7 runs an alternate route from 11:30 am to 5:30 pm."),
  n("cta-biloxi-childrens-2026", "bus", 2026, ["biloxi-childrens"], "cta-notice-2026",
    "Beachcomber, Casino Hopper, Route 7 and Route 34 run alternate routes from 8:00 am to noon."),
  n("cta-os-night-2026", "bus", 2026, ["os-night"], "cta-notice-2026",
    "Route 7 runs an alternate route from 4:30 pm. The notice gives no end time."),
  n("cta-gemini-2026", "bus", 2026, ["gemini"], "cta-notice-2026",
    "Buses use a temporary transfer point at 22nd St and 22nd Ave from 12:45 pm to 5:10 pm. A bus links it with the Gulfport transit center."),
  n("cta-neptune-2026", "bus", 2026, ["neptune"], "cta-notice-2026",
    "From 3:20 pm, Casino Hopper, Beachcomber and Routes 4, 7 and 34 run alternate routes, with a transfer point on Diaz Ave under the I-110 overpass. Casino Hopper skips two casino stops. The notice gives no end time."),
  n("cta-second-street-2026", "bus", 2026, ["second-street"], "cta-notice-2026",
    "Routes 34 and 37 run alternate routes from 11:24 am to 2:30 pm. The notice gives two dates for this parade: February 15 in its heading and March 2 in its text."),
  n("cta-north-bay-2026", "bus", 2026, ["north-bay"], "cta-notice-2026",
    "Route 4 runs an alternate route from 10:45 am to 3:45 pm, with no service to Auto Mall Pkwy, Rodriguez St, Lemoyne Blvd or Big Ridge Rd. One casino stop cannot be reached."),
  n("cta-gcca-2026", "bus", 2026, ["gcca"], "cta-notice-2026",
    "Buses run a Sunday schedule all day. From 10:00 am to 5:00 pm, Casino Hopper and Routes 4 and 34 run alternate routes, with a transfer point on Diaz Ave under the I-110 overpass."),

  // Ocean Springs night parade: a 2026 news report, and the city's own notice from 2024.
  n("os-closure-night-2026", "closure", 2026, ["os-night"], "wxxv-os-night-2026",
    "A news report crediting the city: roads and the route close about an hour before the 6:00 pm start. Side streets are barricaded until the parade is over. Front Beach is one-way westbound.", null),
  n("os-tow-night-2026", "tow", 2026, ["os-night"], "wxxv-os-night-2026",
    "A news report crediting the city: no parking along Government St, Washington Ave or Porter Ave, with signs up from the night before. Cars in the area may be towed."),
  n("os-closure-night-2024", "closure", 2024, ["os-night"], "os-city-2024",
    "For that year's 7:00 pm parade: barricades at intersections from 6:00 pm, and Front Beach Dr one-way westbound from 3:00 pm. Porter Ave, Washington Ave, Government St and the side streets on the route were closed.", null),
  n("os-tow-night-2024", "tow", 2024, ["os-night"], "os-city-2024",
    "No parking on the city right-of-way on Government St or Porter Ave. No-parking signs went up the evening before. Vehicles left in the route are towed."),

  // Gautier: a news report only.
  n("gautier-closure-2026", "closure", 2026, ["gautier"], "wxxv-gautier-2026",
    "A news report crediting the city: closures begin around 6:30, ahead of the 7:00 evening start, and last up to two hours. Named roads include Highway 90, Beasley Rd, Dolphin Dr and Gautier-Vancleave Rd. Detour by Old Spanish Trail.", null),

  // Pass Christian: the organiser's page states no year; a 2024 news list gives other times.
  n("st-pauls-closure-organiser", "closure", 2024, ["st-pauls"], "st-pauls-parking",
    "The organiser's page gives no year. Staging streets around Davis Ave, Second St and Fleitas Ave close at 9:00 am; streets from Davis Ave west to Henderson Ave close at 10:00 am. A 2024 news list gives other times.", null),
  n("st-pauls-tow-organiser", "tow", 2024, ["st-pauls"], "st-pauls-parking",
    "The organiser's page gives no year. No parking on the Highway 90 median. Cars in no-parking areas on the route may be towed. The page says the city offers parking at the harbor on parade day."),
  n("st-pauls-closure-news-2024", "closure", 2024, ["st-pauls"], "wxxv-st-pauls-2024",
    "For the 12:30 pm parade in 2024: staging streets from 8:00 am and the whole route from 10:30 am, with residents and business staff let in until 11:00 am. The organiser's undated page gives other times.", null),
  n("st-pauls-tow-news-2024", "tow", 2024, ["st-pauls"], "wxxv-st-pauls-2024",
    "No parking on the Highway 90 median; vehicles parked there are towed."),
];

for (const [id, s] of Object.entries(sources)) data.sources[id] = s;
const byId = new Map((data.notices ?? []).map((x) => [x.id, x]));
for (const x of notices) byId.set(x.id, x);
data.notices = [...byId.values()];

writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
console.log(`${Object.keys(sources).length} sources, ${notices.length} notices written; ${data.notices.length} notices in the file`);
