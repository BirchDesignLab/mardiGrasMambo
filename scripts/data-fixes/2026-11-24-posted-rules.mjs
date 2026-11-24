// One-off, 11-24-26. What cities post for parade-goers (issues 60 and 23), read on the cities'
// own pages; and the Nereids 2027 date from the krewe's page, which the developer pointed to.
// Only lines checked on the page itself go in. Nothing found for a city means nothing is added.
// Run: node scripts/data-fixes/2026-11-24-posted-rules.mjs
// Then: npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/parades.json", import.meta.url);
const data = JSON.parse(readFileSync(file, "utf8"));
const CHECKED = "2026-11-24";

const sources = {
  "nereids-site": { name: "Krewe of Nereids parade page", kind: "organiser", url: "https://www.kreweofnereids.com/parade" },
};
for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id] && JSON.stringify(data.sources[id]) !== JSON.stringify(s)) throw new Error(`source ${id} differs`);
  data.sources[id] = s;
}
// The 2024 Ocean Springs notice, at its own address rather than the news list it sat in.
data.sources["os-city-2024"].url = "https://oceansprings-ms.gov/m/NewsFlash/Home/Detail/104";

const BILOXI = ["second-liners", "neptune", "gcca"]; // the parades the city's page names
const notices = [
  { id: "biloxi-rule-glass-2026", kind: "rule", year: 2026, parades: BILOXI, text: "No glass containers. Use plastic instead.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-rule-animals-2026", kind: "rule", year: 2026, parades: BILOXI, text: "Leave animals at home unless they are registered entrants in the parade.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-rule-barricades-2026", kind: "rule", year: 2026, parades: BILOXI, text: "It is against the law to cross police barricades, which line most of the route. Follow what officers tell you.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-rule-under-21-2026", kind: "rule", year: 2026, parades: BILOXI, text: "No one under 21 may drink alcohol.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-help-restrooms-2026", kind: "help", year: 2026, parades: BILOXI, text: "Portable restrooms are placed along the route; the city asks people to use them rather than the ones in businesses. It does not say where they are.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-help-medical-2026", kind: "help", year: 2026, parades: BILOXI, text: "Medical help is at places along the route. The city does not say where.", sources: ["biloxi-safety-2026"] },
  { id: "biloxi-help-lost-child-2026", kind: "help", year: 2026, parades: BILOXI, text: "If a child is lost, go to the nearest police officer.", sources: ["biloxi-safety-2026"] },
  { id: "os-rule-barricades-2024", kind: "rule", year: 2024, parades: ["os-night"], text: "Police said anyone who crosses the barricades will be stopped and held.", sources: ["os-city-2024"] },
];
const have = new Set(data.notices.map((n) => n.id));
for (const n of notices) {
  if (have.has(n.id)) throw new Error(`notice ${n.id} already exists`);
  data.notices.push({ ...n, checked: CHECKED });
}

const nereids = data.parades.find((p) => p.id === "nereids");
if (!nereids) throw new Error("no nereids parade");
nereids.years["2027"] = { date: "2027-01-31", time: null, status: "confirmed", sources: ["nereids-site"], checked: CHECKED };

writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
console.log(`added ${notices.length} notices, ${Object.keys(sources).length} source, and the Nereids 2027 date`);
