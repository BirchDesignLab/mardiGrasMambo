// Reads the schedule sources (lib/parsers/index.mjs), runs each one's parser, matches the names to
// parade ids, and prints what it found: per source, the candidates, how many matched a parade,
// and the names that matched none (each a possible new parade, for a person to look at).
// Changes no data file; the agreement rules and the weekly pull request come later.
//
// Usage:
//   node scripts/parse-sources.mjs                    every source, a short report
//   node scripts/parse-sources.mjs --source wlox      one source
//   node scripts/parse-sources.mjs --source nola-council --url <this year's page>
//   node scripts/parse-sources.mjs --year 2027        the season, for lists that give no year
//   node scripts/parse-sources.mjs --json             candidates, matches and routes as JSON
//   node scripts/parse-sources.mjs --list             the sources, without reading them
import { readFileSync } from "node:fs";
import { SOURCES, runParser } from "../lib/parsers/index.mjs";
import { matchCandidates, checkAliases } from "../lib/parsers/match.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const data = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));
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
  for (const s of sources) console.log(`${s.id.padEnd(17)} ${s.kind.padEnd(8)} ${s.region.padEnd(10)} ${s.parse ? "" : "(not read) "}${s.url}`);
  process.exit(0);
}

const USER_AGENT = "MardiGrasMambo-parse-sources/1 (+https://github.com/BirchDesignLab/mardiGrasMambo)";
const TIMEOUT_MS = 30000;
const MAX_BYTES = 15 * 1024 * 1024;

async function fetchPage(url, format) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // A real language: the council's site answers 404 to fetch's default of "*".
    headers: { "user-agent": USER_AGENT, "accept-language": "en-US,en;q=0.8", accept: format === "pdf" ? "application/pdf,*/*;q=0.8" : "text/html,application/xhtml+xml,*/*;q=0.8" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("too large");
  if (format === "pdf") {
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a PDF");
    return new Uint8Array(bytes);
  }
  const text = bytes.toString("utf8");
  if (/<title>\s*(attention required|just a moment)/i.test(text)) throw new Error("refused by the site's bot protection");
  return text;
}

const today = new Date().toISOString().slice(0, 10);
const results = [];
for (const s of sources) {
  const url = urlArg ?? s.url;
  const entry = { id: s.id, name: s.name, kind: s.kind, region: s.region, url };
  if (!s.parse) {
    entry.state = "not read";
    entry.why = s.why;
    results.push(entry);
    continue;
  }
  try {
    const page = await fetchPage(url, s.format);
    const { candidates, routes } = runParser(s, page, { read: today, year: yearArg ? Number(yearArg) : null });
    const m = matchCandidates(candidates, data, aliases);
    Object.assign(entry, { state: "read", candidates: m.candidates, matched: m.matched, unmatched: m.unmatched, ambiguous: m.ambiguous, routes });
  } catch (e) {
    const c = e?.cause?.code;
    entry.state = "failed";
    entry.why = e?.name === "TimeoutError" ? "timed out" : c ? `network error (${c})` : e.message;
  }
  results.push(entry);
  console.error(`${s.id}: ${entry.state}`);
}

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
