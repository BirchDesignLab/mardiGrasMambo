// One-off, 12-09-26: Mobile's parades were seeded from Visit Mobile's printed schedule. The City of
// Mobile's own schedule (its StoryMap, read by lib/parsers/mobile-city.mjs) now confirms them, and
// differs in places. scripts/agree-sources.mjs wrote the confirmed seasons; this sets what seeding
// took from Visit Mobile and the agreement rules do not touch:
//   - usualTime from the City's time (Krewe de Bienville 4:00 pm, not 5:00 pm, and so on);
//   - the route letter in each route note from the City (the Floral parades are on Route I);
//   - a note on the Krewe of Saint Jüdë's 2027 season: Visit Mobile lists it at 2:00 pm on
//     February 6, where the City's schedule lists Joy of Life instead. Nothing is removed.
// Reads the City's page live (or a saved `parse-sources.mjs --json` given as the first argument).
import { readFileSync, writeFileSync } from "node:fs";
import { SOURCES } from "../../lib/parsers/index.mjs";
import { readSources } from "../../lib/read-sources.mjs";
import { matchCandidates } from "../../lib/parsers/match.mjs";
import { editData } from "../../lib/data-edit.mjs";

const root = new URL("../../", import.meta.url);
const file = new URL("data/parades.json", root);
const raw = readFileSync(file, "utf8");
const crlf = raw.includes("\r\n");
const text = raw.replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const aliases = JSON.parse(readFileSync(new URL("data/aliases.json", root), "utf8")).aliases;

let result;
if (process.argv[2]) {
  result = JSON.parse(readFileSync(process.argv[2], "utf8")).sources.find((s) => s.id === "mobile-city");
} else {
  [result] = await readSources({ sources: SOURCES.filter((s) => s.id === "mobile-city"), data, aliases, today: new Date().toISOString().slice(0, 10) });
}
if (result?.state !== "read") throw new Error("the City of Mobile's page was not read");
const { candidates } = matchCandidates(result.candidates.map(({ match, ...c }) => c), data, aliases);

const next = structuredClone(data);
const changed = new Set();
for (const c of candidates) {
  const p = next.parades.find((x) => x.id === c.match?.id);
  if (!p || p.region !== "al-mobile") continue;
  const note = `Route ${c.route} on the City of Mobile's schedule. Not drawn here yet.`;
  if (c.time && p.usualTime !== c.time) {
    p.usualTime = c.time;
    changed.add(p.id);
  }
  if (c.route && p.route.status === "none" && p.route.note !== note) {
    p.route.note = note;
    changed.add(p.id);
  }
}
const jude = next.parades.find((p) => p.id === "krewe-of-saint-jude");
const judeNote = "The City of Mobile's schedule lists Joy of Life at this time instead.";
if (jude?.years[2027] && !(jude.years[2027].note ?? "").includes(judeNote)) {
  jude.years[2027].note = jude.years[2027].note ? `${jude.years[2027].note} ${judeNote}` : judeNote;
  changed.add(jude.id);
}

const out = editData(text, next, { wholeParadeIds: [...changed] });
writeFileSync(file, crlf ? out.replace(/\n/g, "\r\n") : out);
console.log(`updated ${changed.size} parades`);
