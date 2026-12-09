// Reads the schedule sources, applies the agreement rules (lib/agree.mjs) and prints what they
// would change in data/parades.json: dates added or confirmed, moves, times, notes, and everything
// held back for a person. With --write it makes those changes, after the data checker passes on
// the result. Nothing is ever removed, and a name that matches no parade is only reported.
//
// Usage:
//   node scripts/agree-sources.mjs                         every source, report only
//   node scripts/agree-sources.mjs --source visit-mobile   one source
//   node scripts/agree-sources.mjs --source nola-council --url <this year's page>
//   node scripts/agree-sources.mjs --year 2027             the season, for lists that give no year
//   node scripts/agree-sources.mjs --from parsed.json      use a saved `parse-sources.mjs --json`
//   node scripts/agree-sources.mjs --seed                  first add the parades the data lacks
//                                                          (lib/seed.mjs, data/seed.json)
//   node scripts/agree-sources.mjs --write                 make the changes
import { readFileSync, writeFileSync } from "node:fs";
import { SOURCES } from "../lib/parsers/index.mjs";
import { checkAliases, matchCandidates } from "../lib/parsers/match.mjs";
import { seedParades } from "../lib/seed.mjs";
import { readSources } from "../lib/read-sources.mjs";
import { agree, agreeReport } from "../lib/agree.mjs";
import { checkData } from "../lib/check-data.mjs";
import { editData } from "../lib/data-edit.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const dataFile = new URL("../data/parades.json", import.meta.url);
const raw = readFileSync(dataFile, "utf8");
const crlf = raw.includes("\r\n");
const text = raw.replace(/\r\n/g, "\n");
let data = JSON.parse(text);
const aliases = JSON.parse(readFileSync(new URL("../data/aliases.json", import.meta.url), "utf8")).aliases;
const only = value("--source");
const urlArg = value("--url");
const yearArg = value("--year");
const from = value("--from");
if (yearArg !== undefined && !/^\d{4}$/.test(yearArg)) fail(`bad year: ${JSON.stringify(yearArg)} (use four digits, for example 2027)`);
if (urlArg && !only) fail("--url needs --source");
if (urlArg && !/^https:\/\//.test(urlArg)) fail("--url must start with https://");

let read;
let results;
if (from) {
  const saved = JSON.parse(readFileSync(from, "utf8"));
  read = saved.read;
  results = saved.sources.filter((s) => !only || s.id === only);
  // A saved file from before `projected` and `seed` existed: take them from the source list.
  for (const r of results) {
    const s = SOURCES.find((x) => x.id === r.id);
    r.projected = r.projected ?? !!s?.projected;
    r.seed = r.seed ?? s?.seed ?? null;
  }
} else {
  const sources = only ? SOURCES.filter((s) => s.id === only) : SOURCES;
  if (!sources.length) fail(`no source "${only}"; known: ${SOURCES.map((s) => s.id).join(", ")}`);
  read = new Date().toISOString().slice(0, 10);
  results = await readSources({ sources, data, aliases, today: read, url: urlArg ?? null, year: yearArg ? Number(yearArg) : null, log: (l) => console.error(l) });
}
for (const r of results) if (r.state !== "read") console.error(`${r.id}: ${r.state}: ${r.why}`);

const table = JSON.parse(readFileSync(new URL("../data/seed.json", import.meta.url), "utf8"));
let seeded = { added: [], held: [] };
if (flag("--seed")) {
  seeded = seedParades({ data, results, seed: table, aliases });
  data = seeded.data;
}
// An alias may name a parade seeding has just added, so the table is checked now.
const aliasProblems = checkAliases(aliases, data);
if (aliasProblems.length) fail(aliasProblems.join("\n"));

// Match every candidate again: a saved reading was matched against older data, and seeding adds
// parades.
for (const r of results) {
  if (r.state !== "read") continue;
  const fixed = r.candidates.map(({ match, ...c }) => ({ ...c, name: table.names?.[c.name] ?? c.name }));
  Object.assign(r, matchCandidates(fixed, data, aliases));
}

const outcome = agree({ data, results, read });
outcome.unmatched = outcome.unmatched.filter((u) => !(table.skip ?? []).includes(u.name));
console.log(`Agreement rules over ${results.filter((r) => r.state === "read").length} sources, read ${read}.\n`);
if (flag("--seed")) {
  console.log(`New parades (${seeded.added.length})`);
  for (const a of seeded.added) console.log(`  ${a.id}: ${a.name} (${a.source})`);
  if (seeded.held.length) console.log(`\nNot added, for a person (${seeded.held.length})`);
  for (const h of seeded.held) console.log(`  ${h.source}: ${h.name}: ${h.why}`);
  console.log("");
}
console.log(agreeReport(outcome));

const newParadeIds = seeded.added.map((a) => a.id);
if (!flag("--write")) {
  if (outcome.changes.length || newParadeIds.length) console.log("\nNothing written. Run again with --write to make these changes.");
  process.exit(0);
}
if (!outcome.changes.length && !newParadeIds.length) process.exit(0);

const problems = checkData(outcome.data);
if (problems.length) fail(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
const paradeIds = [...new Set(outcome.changes.map((c) => c.id))];
const out = editData(text, outcome.data, { paradeIds, sourceIds: outcome.addedSources, newParadeIds });
writeFileSync(dataFile, crlf ? out.replace(/\n/g, "\r\n") : out);
console.log(`\nWrote data/parades.json: ${newParadeIds.length} new parades, ${outcome.changes.length} changes to ${paradeIds.length} parades.`);
