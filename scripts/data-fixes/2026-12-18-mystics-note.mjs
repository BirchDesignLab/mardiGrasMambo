// 12-18-26: the Mystics of Pleasure 2027 run note said the Gulf Shores tourism page's heading gave
// Friday, February 5. That page now gives Saturday, February 6 (the Marshals at 5:30 p.m., the
// Mystics at 6 p.m.), matching the City of Orange Beach, so the note is reworded. Date, time and
// sources are unchanged. Run once: node scripts/data-fixes/2026-12-18-mystics-note.mjs
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/regions/al-mobile/events.json", import.meta.url);
const OLD = "The city gives Saturday, February 6; the tourism page's heading says Friday, February 5.";
const NEW = "The city and the tourism page both give Saturday, February 6; the tourism page has the Marshals at 5:30 p.m., then the Mystics at 6 p.m.";

const text = readFileSync(file, "utf8");
const data = JSON.parse(text);
const series = (data.events ?? data).find((e) => e.id === "mystics-of-pleasure");
const run = series?.seasons?.["2027"]?.runs?.find((r) => r.date === "2027-02-06");
if (!run) throw new Error("mystics-of-pleasure has no 2027-02-06 run");
if (run.note === NEW) {
  console.log("already reworded");
} else {
  if (run.note !== OLD) throw new Error(`unexpected note: ${run.note}`);
  writeFileSync(file, text.replace(JSON.stringify(OLD), JSON.stringify(NEW)));
  console.log("note reworded");
}
