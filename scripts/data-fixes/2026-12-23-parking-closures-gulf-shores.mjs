// Three 2027 facts read by hand at their sources on 2026-12-23:
//  1. City of Mobile route maps A to I. Each names its 2027 parades, repeats the gold and purple sign rule and marks
//     the impound lot. Together they name 45 parades, the same 45 our list takes from the city's schedule. The Krewe
//     of Saint Jude, the Senior Bowl parade and the Société du Boeuf Gras are on no city map, so they are left out.
//     The two-hour end and the towing come from the city's rules page, whose dates are still last season's, so its
//     Bayou and Scott street line and lot hours are not carried over. The source links map A; the others sit beside it.
//  2. Krewe of Highland: when the route's streets close on 2027-02-07.
//  3. City of Gulf Shores: its page now gives 2027-02-09 at 10 am, so the date is confirmed. The page also starts the
//     route at 15th Avenue, south of our traced start; the traced route keeps its 2026 year until that is reviewed.
// Idempotent. Usage: node scripts/data-fixes/2026-12-23-parking-closures-gulf-shores.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { addNotice } from "../../lib/data-entry.mjs";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { writtenRuns } from "../../lib/occurrences.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";

const READ = "2026-12-23", SEASON = "2027", CITY = "mobile-city-2027", MAPS = "mobile-route-maps-2027", SHORES = "gulf-shores-city-2027";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const lines = [];
const did = [];

const source = (region, id, s) => {
  if (flat(model).sources[id]) return;
  addSource(model, region, id, s);
  appendIds(model, [{ kind: "source", id }], READ);
  did.push(`source ${id}`);
};
const notice = (n) => {
  const region = model.regions[n.region];
  if (region.notices.some((x) => x.id === n.id)) return;
  const out = addNotice(region.notices, flat(model).sources, n, { ids: model.ids });
  region.notices = out.notices;
  appendIds(model, [{ kind: "notice", id: n.id }], READ);
  did.push(out.change);
};

source("al-mobile", MAPS, { name: "City of Mobile: Mardi Gras route maps A to I (2027)", kind: "city", url: "https://open-government-cityofmobile.hub.arcgis.com/documents/cityofmobile::mardigras-route-a/explore", publisher: "city-of-mobile" });
source("al-mobile", SHORES, { name: "City of Gulf Shores: Mardi Gras Parade (2027)", kind: "city", url: "https://gulfshoresal.gov/1427/Mardi-Gras-Parade", publisher: "city-of-gulf-shores" });

const events = model.regions["al-mobile"].events;
const listed = events.filter((s) => writtenRuns(s, SEASON).some((r) => r.sources.includes(CITY))).map((s) => s.id);
if (listed.length !== 45) throw new Error(`the maps name 45 parades, the data lists ${listed.length} from the city`);
notice({
  id: "mobile-tow-signs-2027", kind: "tow", region: "al-mobile", season: SEASON, events: listed, sources: [MAPS, "mobile-safety-2026"], checked: READ,
  text: "No parking where gold and purple signs are posted, from two hours before the parade until two hours after it. Cars parked there can be towed. The city's map marks the impound lot by I-10, west of S. Water St and south of Monroe St.",
});
notice({
  id: "highland-closure-2027", kind: "closure", region: "la-north", season: SEASON, events: ["krewe-of-highland"], time: "11:00", sources: ["highland-2027"], checked: READ,
  text: "The streets on the parade route close at 11 am. Fern Avenue closes earlier, at 6:30 am.",
});

const i = events.findIndex((s) => s.id === "gulf-shores-mardi-gras");
const [run] = writtenRuns(events[i], SEASON);
if (run.date !== "2027-02-09" || run.time !== "10:00") throw new Error(`Gulf Shores: the data says ${run.date} ${run.time}`);
if (!run.sources.includes(SHORES)) {
  const out = putRun(events[i], SEASON, 0, { ...run, evidence: "confirmed", sources: [SHORES, ...run.sources], checked: READ }, { at: new Date().toISOString(), by: "data-fix" });
  events[i] = out.series;
  lines.push(...out.lines);
}

console.log([...did, `${lines.length} ledger lines${dry ? " (dry run)" : ""}`].join("\n"));
if (!dry && (did.length || lines.length)) {
  writeModel(root, model);
  if (lines.length) appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
