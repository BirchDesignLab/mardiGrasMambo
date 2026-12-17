// Reads the schedule sources (lib/parsers/index.mjs), runs each one's parser, matches the names to
// series ids, and prints what it found: per source, the candidates, how many matched a parade,
// and the names that matched none (each a possible new parade, for a person to look at).
// Changes no data file; scripts/agree-sources.mjs applies the agreement rules.
//
// Usage:
//   node scripts/parse-sources.mjs                    every source, a short report
//   node scripts/parse-sources.mjs --source wlox      one source
//   node scripts/parse-sources.mjs --source nola-council --url <this year's page>
//   node scripts/parse-sources.mjs --year 2027        the season, for lists that give no year
//   node scripts/parse-sources.mjs --json             candidates, matches and routes as JSON
//   node scripts/parse-sources.mjs --list             the sources, without reading them
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { SOURCES } from "../lib/parsers/index.mjs";
import { checkAliases } from "../lib/parsers/match.mjs";
import { readSources } from "../lib/read-sources.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const data = flat(readModel(fileURLToPath(new URL("../", import.meta.url))));
const aliases = JSON.parse(readFileSync(new URL("../data/aliases.json", import.meta.url), "utf8")).aliases;
const aliasProblems = checkAliases(aliases, data);
if (aliasProblems.length) {
  for (const p of aliasProblems) console.error(p);
  process.exit(1);
}

const only = value("--source");
const urlArg = value("--url");
const yearArg = value("--year");
if (yearArg !== undefined && !/^\d{4}$/.test(yearArg)) {
  console.error(`bad year: ${JSON.stringify(yearArg)} (use four digits, for example 2027)`);
  process.exit(1);
}
if (urlArg && !only) {
  console.error("--url needs --source");
  process.exit(1);
}
if (urlArg && !/^https:\/\//.test(urlArg)) {
  console.error("--url must start with https://");
  process.exit(1);
}
const sources = only ? SOURCES.filter((s) => s.id === only) : SOURCES;
if (!sources.length) {
  console.error(`no source "${only}"; known: ${SOURCES.map((s) => s.id).join(", ")}`);
  process.exit(1);
}
if (flag("--list")) {
  for (const s of sources) {
    for (const page of s.pages?.(data) ?? [s.url]) console.log(`${s.id.padEnd(17)} ${s.kind.padEnd(8)} ${s.region.padEnd(10)} ${s.parse ? "" : "(not read) "}${page}`);
  }
  process.exit(0);
}

const today = new Date().toISOString().slice(0, 10);
const results = await readSources({ sources, data, aliases, today, url: urlArg ?? null, year: yearArg ? Number(yearArg) : null, log: (l) => console.error(l) });

if (flag("--json")) {
  process.stdout.write(JSON.stringify({ read: today, sources: results }, null, 1) + "\n");
} else {
  const out = [`Parsed sources, read ${today}. Nothing in data/ was changed.`, ""];
  for (const r of results) {
    out.push(`${r.id} (${r.kind}, ${r.region}): ${r.name}`);
    out.push(`  ${r.url}`);
    if (r.state !== "read") {
      out.push(`  ${r.state}: ${r.why}`, "");
      continue;
    }
    if (r.why) out.push(`  failed: ${r.why}`);
    const dated = r.candidates.filter((c) => c.date).length;
    const timed = r.candidates.filter((c) => c.time).length;
    out.push(`  ${r.candidates.length} candidates (${dated} with a date, ${timed} with a time), ${r.matched} matched a parade`);
    if (r.routes.length) out.push(`  ${r.routes.length} routes, ${r.routes.filter((x) => x.parsed).length} read into legs: ${r.routes.map((x) => x.route).join(", ")}`);
    const notes = r.candidates.filter((c) => c.note && /source says|not a real day|no year/.test(c.note));
    for (const c of notes) out.push(`  date problem: ${c.name}: ${c.note}`);
    for (const a of r.ambiguous) out.push(`  more than one parade fits "${a.name}": ${a.parades.join(", ")}`);
    if (r.unmatched.length) out.push(`  possible new parades (${r.unmatched.length}): ${r.unmatched.join("; ")}`);
    out.push("");
  }
  process.stdout.write(out.join("\n"));
}
