// One-off, 12-10-26 (issue 118). What the City of Mobile, the City of New Orleans, the New Orleans
// RTA and JP Transit post for parade-goers, read on their own pages on 12-10-26. Only lines read
// on the page itself go in; each is summarised, not copied.
//
// None of these pages states a season. Each notice's `year` is the season the page's own dates
// fit, so the page shows it as an earlier season's until it is read again for 2027:
//   - Mobile's rules page: "February 16 and 17" (Lundi Gras and Fat Tuesday 2026), so 2026.
//   - NOLA Ready's safety page: a Sober Safe Spot "January 6 through February 17", so 2026.
//   - NOLA Ready's parking page: Endymion on "Saturday, Feb. 10" and Bourbon dates to Feb. 14, so 2024.
//   - NOLA Ready's route rules page: no dates; read as current, so 2026, the last season.
//   - RTA's guide and JP Transit's page are titled 2026.
// Not added: Jefferson Parish's own rules (its site refuses automated reads; nothing verified),
// Mobile's portable toilet map (not opened), the French Quarter and Bourbon closures (2024 dates).
//
// Mobile and New Orleans rules name the city (`cities`), so next season's new parades are covered
// with no edit. First aid on the Uptown route names the parades on the Uptown route groups.
// Run: node scripts/data-fixes/2026-12-10-new-region-notices.mjs
// Then: npm run check
import { readFileSync, writeFileSync } from "node:fs";
import { editData } from "../../lib/data-edit.mjs";

const file = new URL("../../data/parades.json", import.meta.url);
const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const CHECKED = "2026-12-10";

const sources = {
  "mobile-safety-2026": { name: "City of Mobile: Mardi Gras rules and safety", kind: "city", url: "https://www.cityofmobile.gov/mardi-gras-safety-tips/" },
  "mobile-info-2026": { name: "City of Mobile: Mardi Gras general information", kind: "city", url: "https://www.cityofmobile.gov/mardi-gras-general-information/" },
  "nola-route-rules-2026": { name: "NOLA Ready: along the route", kind: "city", url: "https://ready.nola.gov/mardi-gras/what-to-bring/" },
  "nola-safety-2026": { name: "NOLA Ready: safety and first aid", kind: "city", url: "https://ready.nola.gov/mardi-gras/safety-first-aid/" },
  "nola-parking-2024": { name: "NOLA Ready: Mardi Gras parking", kind: "city", url: "https://ready.nola.gov/mardi-gras/transportation/" },
  "rta-2026": { name: "New Orleans RTA: Mardi Gras guide 2026", kind: "transit", url: "https://www.norta.com/RTA/media/Special-Pages/Mard-Gras-26/Mardi-Gras-Guide-2026.pdf" },
  "jp-transit-2026": { name: "JP Transit: Mardi Gras 2026", kind: "transit", url: "https://jptransit.org/news/mardi-gras-2026/" },
};

const MOBILE = { cities: ["Mobile"] };
const NOLA = { cities: ["New Orleans"] };
const JEFFERSON = { cities: ["Metairie", "Kenner"] };
const UPTOWN = data.parades.filter((p) => /^nola-uptown-/.test(p.route?.group ?? "")).map((p) => p.id);
const ENDYMION = ["krewe-of-endymion"];

const notices = [
  // Mobile, from the rules and safety page (2026).
  { id: "mobile-tow-signs-2026", kind: "tow", year: 2026, ...MOBILE, text: "No parking where gold and purple Mardi Gras signs are posted, from two hours before each parade until two hours after it. Cars parked there can be towed.", sources: ["mobile-safety-2026"] },
  { id: "mobile-tow-bayou-scott-2026", kind: "tow", year: 2026, ...MOBILE, text: "No street parking on Bayou St or Scott St between Government St and Congress St for the rest of the season.", sources: ["mobile-safety-2026"] },
  { id: "mobile-tow-impound-2026", kind: "tow", year: 2026, ...MOBILE, text: "Towed cars go to a temporary police lot under the I-10 overpass on Water St near Canal St. It closes at 10 pm on parade days; cars still there move to the impound lot at 1251B Virginia St.", sources: ["mobile-safety-2026"] },
  { id: "mobile-rule-glass-2026", kind: "rule", year: 2026, ...MOBILE, text: "No glass containers. A city ordinance bans them.", sources: ["mobile-safety-2026"] },
  { id: "mobile-rule-silly-string-2026", kind: "rule", year: 2026, ...MOBILE, text: "Silly String, Snap & Pops and similar products are illegal. Having them can mean arrest.", sources: ["mobile-safety-2026"] },
  { id: "mobile-rule-pets-2026", kind: "rule", year: 2026, ...MOBILE, text: "No pets at the downtown parades, and no skateboards or motorized scooters.", sources: ["mobile-safety-2026"] },
  { id: "mobile-rule-barricades-2026", kind: "rule", year: 2026, ...MOBILE, text: "Stay behind the barricades, do not follow floats, and throw nothing toward the parade. Officers write tickets and make arrests.", sources: ["mobile-safety-2026"] },
  { id: "mobile-rule-carts-2026", kind: "rule", year: 2026, ...MOBILE, text: "Golf carts, ATVs, side-by-sides and other unregistered vehicles are not allowed on city streets. Only registered low-speed vehicles with a tag and insurance are.", sources: ["mobile-safety-2026"] },
  { id: "mobile-help-lost-child-2026", kind: "help", year: 2026, ...MOBILE, text: "A lost child should go to the nearest police officer. Children are taken to Central Precinct, 55 N. Water St, to wait for a parent. Put a card with your name and number in your child's pocket.", sources: ["mobile-safety-2026"] },
  { id: "mobile-help-police-2026", kind: "help", year: 2026, ...MOBILE, text: "For police help during a parade, go to the nearest intersection and find a uniformed officer.", sources: ["mobile-safety-2026"] },
  // Mobile, from the general information page (2026).
  { id: "mobile-help-snasy-2026", kind: "help", year: 2026, ...MOBILE, text: "SNASY runs a rest station with an accessible restroom in the southeast corner of Mardi Gras Park near Fort Conde, and free reserved parking for people with special needs who register ahead.", sources: ["mobile-info-2026"] },
  // New Orleans, from the route rules page (undated, read as 2026).
  { id: "nola-rule-setup-2026", kind: "rule", year: 2026, ...NOLA, text: "Set up no earlier than four hours before a parade. Chairs, ladders and coolers put out earlier, or blocking an intersection, may be removed by the City.", sources: ["nola-route-rules-2026"] },
  { id: "nola-rule-ladders-2026", kind: "rule", year: 2026, ...NOLA, text: "Ladders: no taller than 6 feet, free-standing, not fastened together, and at least 6 feet back from the curb. Ladders left out overnight are thrown away.", sources: ["nola-route-rules-2026"] },
  { id: "nola-rule-enclosures-2026", kind: "rule", year: 2026, ...NOLA, text: "No tents, canopies, ropes, spray paint or other barriers to claim space. No open flames, gas or diesel generators, scaffolding, platforms or upholstered furniture.", sources: ["nola-route-rules-2026"] },
  { id: "nola-rule-pets-2026", kind: "rule", year: 2026, ...NOLA, text: "No pets on the parade routes, except service animals.", sources: ["nola-route-rules-2026"] },
  // New Orleans, from the safety and first aid page (2026).
  { id: "nola-rule-throwbacks-2026", kind: "rule", year: 2026, ...NOLA, text: "Do not throw beads or anything else back at riders. The fine is $250 each time.", sources: ["nola-safety-2026"] },
  { id: "nola-help-lost-child-2026", kind: "help", year: 2026, ...NOLA, text: "If you cannot find your child, tell the nearest police or safety officer. NOPD runs lost-child stations along the route, open from an hour before the first float, with free ID bracelets.", sources: ["nola-safety-2026"] },
  { id: "nola-help-first-aid-uptown-2026", kind: "help", year: 2026, parades: UPTOWN, text: "First aid on the Uptown route: Louisiana Ave at St. Charles Ave, St. Andrew St at St. Charles Ave, the Circle at Howard Ave, and Canal St at St. Charles Ave. Open from an hour before the first float.", sources: ["nola-safety-2026"] },
  { id: "nola-help-first-aid-endymion-2026", kind: "help", year: 2026, parades: ENDYMION, text: "First aid for Endymion: N. Hennessey St at Orleans Ave, Norman C. Francis Pkwy at Canal St, S. Galvez St at Canal St, and the Circle at Howard Ave. Open from an hour before the first float.", sources: ["nola-safety-2026"] },
  // New Orleans, from the parking page (2024 dates).
  { id: "nola-tow-routes-2024", kind: "tow", year: 2024, ...NOLA, text: "No parking along any parade route from two hours before until two hours after the parade. Never park on the neutral ground or alongside its curbs.", sources: ["nola-parking-2024"] },
  { id: "nola-tow-large-vehicles-2024", kind: "tow", year: 2024, ...NOLA, text: "Box trucks, cargo vans, campers, RVs and trailers may not park on public streets within two blocks of a route from four hours before until four hours after a parade.", sources: ["nola-parking-2024"] },
  { id: "nola-tow-endymion-2024", kind: "tow", year: 2024, parades: ENDYMION, text: "On Endymion's day, no parking on Canal St from S. Carrollton Ave to Tchoupitoulas St, on Tchoupitoulas to Julia St, Julia St, or Convention Center Blvd, from 6 am until two hours after the parade.", sources: ["nola-parking-2024"] },
  // Buses and streetcars (2026).
  { id: "nola-bus-detours-2026", kind: "bus", year: 2026, ...NOLA, text: "St. Charles streetcar detours start four hours before Uptown parades; other streetcar and bus detours start two hours before. They last until the route is cleared. Mardi Gras day runs a weekend schedule.", sources: ["rta-2026"] },
  { id: "jefferson-bus-detours-2026", kind: "bus", year: 2026, ...JEFFERSON, text: "JP Transit bus detours start two hours before each parade and end once it has passed.", sources: ["jp-transit-2026"] },
];

for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
}
const have = new Set(data.notices.map((n) => n.id));
for (const n of notices) {
  if (have.has(n.id)) throw new Error(`notice ${n.id} already exists`);
  if (n.text.length > 240) throw new Error(`${n.id}: text is ${n.text.length} characters`);
  data.notices.push({ ...n, checked: CHECKED });
}
if (UPTOWN.length === 0) throw new Error("no parades on an Uptown route group");

writeFileSync(file, editData(text, data, { sourceIds: Object.keys(sources), newNoticeIds: notices.map((n) => n.id) }));
console.log(`added ${notices.length} notices and ${Object.keys(sources).length} sources; Uptown first aid covers ${UPTOWN.length} parades`);
