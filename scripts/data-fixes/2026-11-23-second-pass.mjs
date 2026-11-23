// One-off, 11-23-26. What the second reading pass turned up, each read twice by separate readers:
// - Long Beach: the organiser's page gives Saturday, January 30, 2027 (no time).
// - Pascagoula: a 2026 news report, crediting the city, gives closure times.
// Safe to run again: entries are replaced by id, not doubled.
// Run: node scripts/data-fixes/2026-11-23-second-pass.mjs
// Then: npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/parades.json", import.meta.url);
const data = JSON.parse(readFileSync(file, "utf8"));
const CHECKED = "2026-11-23";

data.sources["calb-parade"] = { name: "Carnival Association of Long Beach parade page", kind: "organiser", url: "https://www.longbeachcarnival.com/parade" };

const longBeach = data.parades.find((p) => p.id === "long-beach");
if (!longBeach) throw new Error("no long-beach parade");
longBeach.years["2027"] = {
  date: "2027-01-30",
  time: null,
  status: "confirmed",
  sources: ["calb-parade"],
  checked: CHECKED,
  note: "The organiser's page is headed 2027 and gives this date, though one line still calls it the 2026 parade. No time is given.",
};

const notice = {
  id: "pascagoula-closure-jcca-2026",
  kind: "closure",
  year: 2026,
  parades: ["jcca"],
  time: "11:00",
  text: "A news report crediting the city: roads on the route close, with detours. The float staging area closes earlier, at 8:00 am. No streets are named.",
  sources: ["wxxv-jcca-2026"],
  checked: CHECKED,
};
data.notices = [...(data.notices ?? []).filter((n) => n.id !== notice.id), notice];

writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
console.log("long-beach 2027 set; 1 notice written; " + data.notices.length + " notices in the file");
