// Compares the Mobile routes written from the City of Mobile's 2027 maps (data/route-defs.json,
// scripts/routes-from-maps.mjs) with the routes as the Mobile Carnival Museum writes them
// (routes A to F, no year given). A second reading, not a source: the page is not the City's.
// Prints, per route, whether the streets, start and finish agree, and where they do not.
//
// Run: node scripts/research/2026-12-10-mobile-routes-vs-museum.mjs [saved copy of the page]
import { readFileSync } from "node:fs";
import { streetKey } from "../../lib/route-from-blocks.mjs";

const PAGE = "https://mobilecarnivalmuseum.com/parade-routes-2/";
const root = new URL("../../", import.meta.url);
const defs = JSON.parse(readFileSync(new URL("data/route-defs.json", root), "utf8")).routes;

const html = process.argv[2] ? readFileSync(process.argv[2], "utf8") : await (await fetch(PAGE, { headers: { "user-agent": "Mozilla/5.0" } })).text();
const text = html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
  .replace(/<(br|p|div|li|h\d)[^>]*>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ")
  .replace(/&#8217;/g, "'");

// A street as the museum writes it ("St. Francis Street", "MLK", "Government") against the
// definition's streets: the one whose name starts with the same words.
const SHORT = { mlk: "doctor martin luther king junior avenue", "dr martin luther king jr ave": "doctor martin luther king junior avenue", "dr martin luther king jr avenue": "doctor martin luther king junior avenue", "civic center": "civic center drive", "civic center dr": "civic center drive" };
const keyOf = (s) => {
  const k = streetKey(s.replace(/\./g, "").replace(/\bsts?\b$/i, "").trim());
  return SHORT[k] ?? k;
};
const same = (museum, ours) => {
  const [a, b] = [keyOf(museum), streetKey(ours)];
  return b === a || b.startsWith(`${a} `);
};

const DIR = /(?:north|south|east|west)(?: on ([^,]+?))? to ([^,]+?)(?=,|\.|$| and | to disband| then)/gi;
for (const letter of "ABCDEF") {
  const para = new RegExp(`Route ${letter}\\s*\\n\\s*([^\\n]+)`)
    .exec(text)?.[1]
    ?.trim()
    // Full stops after short words are not the end of a step; "south to disband at X" ends at X.
    .replace(/\b(St|Dr|Jr|Ave|Rd)\./g, "$1")
    .replace(/to disband at (the )?/gi, "to ");
  const def = defs[`mobile-route-${letter.toLowerCase()}`];
  if (!para || !def) {
    console.log(`Route ${letter}: ${!para ? "not on the museum page" : "not written here"}`);
    continue;
  }
  // The museum's streets in order: each "<way> on X to Y" walks X; a bare "<way> to Y" keeps the street.
  const start = /Starts (?:on (.+?) at (.+?)|at (.+?) and (.+?))(?: streets)?(?:,| and proceeds| and goes| goes| proceeds)/i.exec(para);
  const walked = [];
  let last = start ? (start[1] ?? start[3]) : null;
  let end = null;
  for (const m of para.matchAll(DIR)) {
    const along = m[1] ?? last;
    if (along && (!walked.length || !same(walked[walked.length - 1], along) || keyOf(walked[walked.length - 1]) !== keyOf(along))) walked.push(along);
    last = m[2];
    end = m[2];
  }
  const ours = def.legs.map((l) => l.along);
  const differences = [];
  const n = Math.max(walked.length, ours.length);
  for (let i = 0; i < n; i++) {
    if (!walked[i] || !ours[i] || !same(walked[i], ours[i])) {
      differences.push(`from leg ${i + 1}: the museum has ${walked.slice(i).join(" > ") || "nothing more"}; the 2027 map has ${ours.slice(i).join(" > ") || "nothing more"}`);
      break;
    }
  }
  const startCross = start ? (start[2] ?? start[4]) : null;
  if (startCross && !same(startCross, def.start.cross) && !same(startCross, def.start.street)) differences.push(`start: the museum has ${start[1] ?? start[3]} at ${startCross}; the 2027 map has ${def.start.street} at ${def.start.cross}`);
  const ourEnd = def.legs[def.legs.length - 1].to;
  if (end && !same(end, ourEnd)) differences.push(`finish: the museum has ${end}; the 2027 map has ${ourEnd}`);
  console.log(`Route ${letter}: ${differences.length ? "differs" : "agrees"}`);
  for (const d of differences) console.log(`  ${d}`);
}
