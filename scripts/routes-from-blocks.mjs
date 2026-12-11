// Writes route definitions from a source's block ranges (the New Orleans City Council's parade
// order), traces each one, checks the line against the named blocks (lib/route-checks.mjs) and,
// with --write, keeps the routes that pass: their definitions go into data/route-defs.json and the
// series the source puts on them point at them (one line each in data/ledger/<season>.jsonl). A route
// that fails is reported and stays as words.
// Then run `node scripts/trace-routes.mjs` for the lines, and the boxed-in, sit-down and lots scripts.
//
// Needs the region's street extract (scripts/build-street-extract.mjs) and its state file, from
// which the address points are cut once into .cache/osm/addresses-<region>.json.
//
// Usage:
//   node scripts/routes-from-blocks.mjs                     read the council page, report only
//   node scripts/routes-from-blocks.mjs --url <this year's page>
//   node scripts/routes-from-blocks.mjs --from parsed.json  a saved `parse-sources.mjs --json`
//   node scripts/routes-from-blocks.mjs --write
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SOURCES } from "../lib/parsers/index.mjs";
import { readSources } from "../lib/read-sources.mjs";
import { matchCandidates } from "../lib/parsers/match.mjs";
import { extractReader, stateFileUrl } from "../lib/region-files.mjs";
import { extractAddresses, streetsNamed, applyAliases, namesWithAliases, bridgeGaps, joinCorners } from "../lib/osm-pbf.mjs";
import { routeStreetNames } from "../lib/street-data.mjs";
import { buildLine } from "../lib/route-line.mjs";
import { defFromBlocks, streetKey } from "../lib/route-from-blocks.mjs";
import { checkTrace } from "../lib/route-checks.mjs";
import { slugOf } from "../lib/seed.mjs";
import { appendIds, flat, readModel, writeModel } from "../lib/data-files.mjs";
import { appendLedger, ledgerLine } from "../lib/runs-edit.mjs";

const SOURCE_ID = "nola-council";
const BRIDGE_METRES = 30;
const BRIDGE_STEPS = [BRIDGE_METRES, 45];
const root = new URL("../", import.meta.url);
const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const write = args.includes("--write");

const rootPath = fileURLToPath(root);
const model = readModel(rootPath);
const data = flat(model);
const aliases = JSON.parse(readFileSync(new URL("data/aliases.json", root), "utf8")).aliases;
const defsFile = new URL("data/route-defs.json", root);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));

let result;
let read;
if (value("--from")) {
  const saved = JSON.parse(readFileSync(value("--from"), "utf8"));
  read = saved.read;
  result = saved.sources.find((s) => s.id === SOURCE_ID);
} else {
  read = new Date().toISOString().slice(0, 10);
  [result] = await readSources({ sources: SOURCES.filter((s) => s.id === SOURCE_ID), data, aliases, today: read, url: value("--url") ?? null });
}
if (!result || result.state !== "read") {
  console.error(`${SOURCE_ID}: ${result?.state ?? "missing"} ${result?.why ?? ""}`);
  process.exit(1);
}
const region = result.region;
const slug = data.regions[region].slug;
// The data source the routes were read from: the one with the page's address.
const sourceId = Object.entries(data.sources).find(([, s]) => s.url === result.url)?.[0];
if (!sourceId) {
  console.error(`no source in the data has the address ${result.url}; run scripts/agree-sources.mjs --write first`);
  process.exit(1);
}
const season = data.sources[sourceId].name.match(/\((\d{4})\)/)?.[1] ?? read.slice(0, 4);

// Address points, cut from the state file once.
const addrFile = fileURLToPath(new URL(`.cache/osm/addresses-${region}.json`, root));
if (!existsSync(addrFile)) {
  console.error(`cutting address points for ${region} from ${data.regions[region].osm}...`);
  const addresses = extractAddresses(readFileSync(stateFileUrl(root, data.regions[region])), data.regions[region].bbox);
  writeFileSync(addrFile, JSON.stringify({ region, addresses }));
}
const byKey = new Map();
for (const a of JSON.parse(readFileSync(addrFile, "utf8")).addresses) {
  const k = streetKey(a.street);
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(a);
}
const addressesOn = (street) => byKey.get(streetKey(street)) ?? [];
const extract = extractReader(root)(region);
const ctx = { streets: extract.streets, addressesOn };

const passed = {};
const report = [];
for (const route of result.routes ?? []) {
  const group = `${slug}-${slugOf(route.route)}`;
  if (!route.parsed) {
    report.push(`${group}: not read into streets by the parser`);
    continue;
  }
  const opts = { town: "New Orleans", year: Number(season), readFrom: [sourceId] };
  let made = defFromBlocks(route, ctx, opts);
  // Two streets that come within a few metres but share no point in the open data (a corner
  // drawn through an unnamed link): try once with them joined, and say so.
  if (made.problem && /does not meet/.test(made.problem)) {
    const names = [...new Set(route.legs.map((l) => l.street))];
    const joined = defFromBlocks(route, { ...ctx, streets: joinCorners(streetsNamed(extract.streets, names, data.regions[region].bbox), BRIDGE_METRES) }, opts);
    if (!joined.problem) {
      made = joined;
      made.def.joinCornersMetres = BRIDGE_METRES;
      made.def.note += ` Streets that come within ${BRIDGE_METRES} m of each other without meeting in the open data are joined there.`;
    }
  }
  if (made.problem) {
    report.push(`${group}: not written: ${made.problem}`);
    continue;
  }
  const trace = (def) => buildLine(def, joinCorners(bridgeGaps(applyAliases(streetsNamed(extract.streets, namesWithAliases(routeStreetNames(def), def.aliases), def.bbox), def.aliases), def.bridgeGapsMetres), def.joinCornersMetres));
  let line;
  try {
    line = trace(made.def);
  } catch (e) {
    // A street drawn in pieces that do not quite touch: try a short bridge, then one across a
    // crossing street (a divided boulevard's carriageways stop either side of it), and say so.
    // The checks below still hold the line to the named blocks.
    let last = e;
    for (const metres of BRIDGE_STEPS) {
      try {
        line = trace({ ...made.def, bridgeGapsMetres: metres });
        made.def.bridgeGapsMetres = metres;
        made.def.note += ` Pieces of a street that do not touch in the open data are joined across ${metres} m or less.`;
        break;
      } catch (err) { last = err; }
    }
    if (!line) {
      report.push(`${group}: does not trace: ${last.message}`);
      continue;
    }
  }
  const check = checkTrace(line, made.legs, made.legTurns, ctx);
  if (!check.passed) {
    report.push(`${group}: fails the checks: ${check.problems.join("; ")}`);
    continue;
  }
  made.def["checked by script"] = { read, detail: check.detail };
  passed[group] = made.def;
  report.push(`${group}: passes, ${line.lengthMiles.toFixed(2)} miles (${check.detail})`);
}

// The parades the source puts on each route.
const matched = matchCandidates(result.candidates.map(({ match, ...c }) => c), data, aliases).candidates;
const links = new Map();
for (const c of matched) {
  if (!c.route || !c.match?.id) continue;
  const group = `${slug}-${slugOf(c.route)}`;
  links.set(c.match.id, passed[group] ? group : null);
}
const linked = [...links].filter(([, g]) => g);
console.log(`Routes from ${SOURCE_ID} (${season}), read ${read}:`);
for (const r of report) console.log(`  ${r}`);
console.log(`\n${linked.length} parades on routes that pass; ${[...links].length - linked.length} on routes that do not.`);
if (!write) {
  console.log("\nNothing written. Run again with --write.");
  process.exit(0);
}

const at = new Date().toISOString();
const byId = new Map(data.events.map((e) => [e.id, e]));
const lines = [];
for (const [id, group] of linked) {
  const series = byId.get(id);
  if (series.route.group === group && series.route.status === "text") continue;
  const from = series.route;
  series.route = { status: "text", group, note: "" };
  lines.push(ledgerLine({ at, kind: "series", id, field: "route", from, to: series.route, sources: [sourceId], by: "routes-from-blocks" }));
}
for (const [group, def] of Object.entries(passed)) defs.routes[group] = def;
writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
appendIds(model, Object.keys(passed).map((id) => ({ kind: "group", id })), read);
writeModel(rootPath, model);
appendLedger(rootPath, season, lines);
console.log(`\nWrote ${Object.keys(passed).length} routes to data/route-defs.json and pointed ${lines.length} parades at them.`);
console.log(`Next: node scripts/trace-routes.mjs ${Object.keys(passed).join(" ")}`);
