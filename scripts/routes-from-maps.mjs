// Writes route definitions from a city's published route maps (vector PDFs), with no one placing a
// map by hand (lib/route-from-map.mjs): the map is put on the ground from its own street labels, the
// streets its route line runs along are read off in order, the start and finish are the corners
// nearest the map's START and FINISH marks, and the result is traced and checked against the map's
// line. With --write, the routes that pass go into data/route-defs.json and the parades listed on
// each map point at them (status map-seen; one ledger line each in data/ledger/<season>.jsonl). A route that fails is reported and stays as words.
// Then run `node scripts/trace-routes.mjs` for the lines, and the boxed-in, sit-down and lots scripts.
//
// The City of Mobile updates the same nine map files each year (one per route, A to I), so the
// file ids below carry over. Needs the region's street extract (scripts/build-street-extract.mjs).
//
// Usage:
//   node scripts/routes-from-maps.mjs              read the maps, report only
//   node scripts/routes-from-maps.mjs --cached     use the copies saved in .cache/maps/ last time
//   node scripts/routes-from-maps.mjs --only A,B
//   node scripts/routes-from-maps.mjs --write
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pdfText } from "../lib/pdf-text.mjs";
import { extractReader } from "../lib/region-files.mjs";
import { streetsNamed, applyAliases, namesWithAliases, bridgeGaps, joinCorners } from "../lib/osm-pbf.mjs";
import { routeStreetNames } from "../lib/street-data.mjs";
import { buildLine } from "../lib/route-line.mjs";
import { buildIndex, matchName } from "../lib/parsers/match.mjs";
import { addSource, appendIds, flat as flatModel, readModel, readPublisherTable, writeModel } from "../lib/data-files.mjs";
import { publisherOf } from "./migrations/2026-12-events-with-runs.lib.mjs";
import { appendLedger, ledgerLine } from "../lib/runs-edit.mjs";
import { feetWords } from "../lib/distance-words.mjs";
import * as M from "../lib/route-from-map.mjs";

const MAPS = {
  region: "al-mobile",
  town: "Mobile",
  owner: "City of Mobile",
  // The route colour on these maps, and the box (south, west, north, east) their streets sit in.
  colour: [0.3, 0, 0.45],
  bbox: [30.64, -88.13, 30.74, -88.0],
  // The page each map is published on: the address form the City's schedule page links to.
  page: (letter) => `https://open-government-cityofmobile.hub.arcgis.com/documents/cityofmobile::mardigras-route-${letter.toLowerCase()}/explore`,
  file: (id) => `https://www.arcgis.com/sharing/rest/content/items/${id}/data`,
  routes: {
    A: "3482a62f130040138c7d0cdc21e1607b",
    B: "124f95240da640e38439f1682bf21f22",
    C: "bb83c5525849406898e48a15182ef747",
    D: "a30125a0882c4e72a14609f3f766a303",
    E: "e1f05fce9a4b417cb8e8692c6f352604",
    F: "33b04ccc972a4db98a33b4cc74a29212",
    G: "c62292635da0426b8df80dd5cb86fe84",
    H: "31f62f9dd54641abac517a299d1d0934",
    I: "3f498871baf14712813cec3448537294",
  },
};
// The checks a route must pass.
const LABELS_ON_STREETS = 0.9; // share of the map's street labels that land on their street
const LINE_METRES = 60; // the traced line and the map's line each within this of the other
const CORNER_METRES = 120; // a START or FINISH mark this close to a corner
const BRIDGE_METRES = 30;

const root = new URL("../", import.meta.url);
const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const write = args.includes("--write");
const cached = args.includes("--cached");
const only = value("--only")?.toUpperCase().split(",");

const rootPath = fileURLToPath(root);
const model = readModel(rootPath);
const data = flatModel(model);
const aliases = JSON.parse(readFileSync(new URL("data/aliases.json", root), "utf8")).aliases;
const defsFile = new URL("data/route-defs.json", root);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));
const read = new Date().toISOString().slice(0, 10);
const slug = data.regions[MAPS.region].slug;

// The street data inside the box, by base name ("Royal Street" holds North and South Royal Street).
const [s, w, n, e] = MAPS.bbox;
const extract = extractReader(root)(MAPS.region);
const ways = extract.streets.filter((x) => x.geometry.some(([lon, lat]) => lat >= s && lat <= n && lon >= w && lon <= e));
const flat = M.frame([(w + e) / 2, (s + n) / 2]);
const index = M.streetIndex(ways, flat.toM);
const byBase = new Map();
for (const x of ways) {
  if (!x.name) continue;
  const b = M.baseName(x.name);
  if (!byBase.has(b)) byBase.set(b, { names: new Set(), nodes: new Map() });
  byBase.get(b).names.add(x.name);
  x.nodes.forEach((id, i) => byBase.get(b).nodes.set(id, x.geometry[i]));
}
const meets = (a, b) => {
  const [na, nb] = [byBase.get(a)?.nodes, byBase.get(b)?.nodes];
  if (!na || !nb) return false;
  for (const id of na.keys()) if (nb.has(id)) return true;
  return false;
};
// The corner on `street` nearest a point [lon, lat]: { cross, metres } or null.
const nearestCorner = (street, point) => {
  const own = byBase.get(street)?.nodes;
  if (!own) return null;
  let best = null;
  for (const [b, other] of byBase) {
    if (b === street) continue;
    for (const [id, at] of own) {
      if (!other.nodes.has(id)) continue;
      const d = Math.hypot(...flat.toM(at).map((v, i) => v - flat.toM(point)[i]));
      if (!best || d < best.metres) best = { cross: b, metres: d };
    }
  }
  return best;
};

const cacheDir = new URL(`.cache/maps/${MAPS.region}/`, root);
mkdirSync(cacheDir, { recursive: true });
const pdfOf = async (letter, id) => {
  const file = new URL(`route-${letter.toLowerCase()}.pdf`, cacheDir);
  if (cached && existsSync(file)) return new Uint8Array(readFileSync(file));
  const res = await fetch(MAPS.file(id));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  writeFileSync(file, bytes);
  return bytes;
};

const matchIndex = buildIndex(data, aliases);
const passed = {};
const sources = {};
const links = new Map();
const report = [];
for (const [letter, id] of Object.entries(MAPS.routes)) {
  if (only && !only.includes(letter)) continue;
  const group = `${slug}-route-${letter.toLowerCase()}`;
  let page;
  try {
    page = pdfText(await pdfOf(letter, id), { strokes: true }).pages[0];
  } catch (err) {
    report.push(`${group}: map not read: ${err.message}`);
    continue;
  }
  // The schedule printed above the map, read in the order it is drawn (its columns overlap, so a
  // left-to-right reading mixes them), without the small map labels that share its baselines.
  const printed = [];
  let run = null;
  for (const it of page.items) {
    if (it.size < 6) continue;
    if (run && Math.abs(it.y - run.y) < 1 && it.x >= run.x - 0.5 && it.x - run.x < it.size * 3) {
      run.text += (it.x - run.x > it.size * 0.6 && !run.text.endsWith(" ") ? " " : "") + it.str;
      run.x = it.x;
    } else printed.push((run = { text: it.str, y: it.y, x: it.x }));
  }
  const lines = printed.map((l) => l.text.replace(/\s+/g, " ").trim());
  const season = Number(lines.join(" ").match(/\b(20\d\d) Parade Dates\b/)?.[1]) || null;
  if (!season) {
    report.push(`${group}: the map does not say which year's dates it carries`);
    continue;
  }
  const sourceId = `${slug}-route-${letter.toLowerCase()}-${season}`;
  sources[sourceId] = { name: `${MAPS.owner}, Mardi Gras Route ${letter} map (${season})`, kind: "city", url: MAPS.page(letter) };

  // The parades the map lists, by name.
  for (const cell of lines) {
    const m = /^(?:\d{1,2}(?::\d\d)?\s*(?:am|pm|noon)?)\s*\.{2,}\s*(.+)$/i.exec(cell);
    if (!m) continue;
    const hit = matchName(m[1], MAPS.region, matchIndex);
    for (const pid of hit.ids ?? (hit.id ? [hit.id] : [])) links.set(pid, { group, letter, name: m[1] });
    if (!hit.id && !hit.ids) report.push(`${group}: the map lists "${m[1]}", which matches no parade${hit.ambiguous ? ` (could be ${hit.ambiguous.join(", ")})` : ""}`);
  }

  // Put the map on the ground.
  const labels = M.labelsOf(page.items);
  const placed = M.placeMap(labels, index);
  if (placed.problem) {
    report.push(`${group}: map not placed: ${placed.problem}`);
    continue;
  }
  const on = M.labelsOnStreets(labels, index, placed.transform);
  if (on.share < LABELS_ON_STREETS) {
    report.push(`${group}: map placed badly: ${on.near} of ${on.of} street labels land on their street`);
    continue;
  }
  const legend = M.wordAt(labels, "Route");
  const pieces = M.routeStrokes(page.strokes, MAPS.colour, { away: legend ? [legend] : [] });
  const startMark = M.wordAt(labels, "START");
  const finishMark = M.wordAt(labels, "FINISH");
  if (!pieces.length || !startMark || !finishMark) {
    report.push(`${group}: no route line, START or FINISH found on the map`);
    continue;
  }
  const pageLine = M.chain(pieces, M.nearestEnd(pieces, startMark));
  const lineM = pageLine.map((p) => M.apply(placed.transform, p));
  const streets = M.streetsInOrder(M.streetsAlong(lineM, index), meets);
  if (streets.length < 2) {
    report.push(`${group}: the route line does not follow streets in the data`);
    continue;
  }
  const startAt = flat.toLonLat(lineM[0]);
  const finishAt = flat.toLonLat(lineM[lineM.length - 1]);
  const first = nearestCorner(streets[0].street, startAt);
  const lastStreet = streets[streets.length - 1].street;
  const last = nearestCorner(lastStreet, finishAt);
  if (!first || first.metres > CORNER_METRES || !last || last.metres > CORNER_METRES) {
    report.push(`${group}: START or FINISH is not near a corner`);
    continue;
  }
  // A loop drawn once: the line comes back to its first street and stops at the corner where its
  // first block turned, because that block is already drawn. The parade goes on to where it began.
  const closesLoop = streets.length > 2 && lastStreet === streets[0].street && last.cross === streets[1].street;
  const finishCross = closesLoop ? first.cross : last.cross;
  const used = new Set([...streets.map((x) => x.street), first.cross, last.cross]);
  const defAliases = {};
  for (const b of used) {
    const others = [...(byBase.get(b)?.names ?? [])].filter((nm) => nm !== b).sort();
    if (others.length) defAliases[b] = others;
  }
  const lons = lineM.map((p) => flat.toLonLat(p)[0]);
  const lats = lineM.map((p) => flat.toLonLat(p)[1]);
  const pad = 0.004;
  const round = (v) => Math.round(v * 1e4) / 1e4;
  const def = {
    town: MAPS.town,
    bbox: [round(Math.min(...lats) - pad), round(Math.min(...lons) - pad), round(Math.max(...lats) + pad), round(Math.max(...lons) + pad)],
    year: season,
    review: "unreviewed",
    directionKnown: true,
    ...(Object.keys(defAliases).length ? { aliases: defAliases } : {}),
    start: { street: streets[0].street, cross: first.cross },
    legs: streets.map((x, i) => ({ along: x.street, to: i < streets.length - 1 ? streets[i + 1].street : finishCross })),
    "read from": [sourceId],
    note: `Written by scripts/routes-from-maps.mjs from the ${MAPS.owner}'s Route ${letter} map: placed on the street data by its own street labels, the streets read off its route line, the start and finish at the corners nearest its START and FINISH marks.${closesLoop ? ` The map draws the loop once: its line stops at ${last.cross}, where the first block turned, so the finish is taken as the start corner.` : ""}`,
  };

  const trace = (d) => buildLine(d, joinCorners(bridgeGaps(applyAliases(streetsNamed(extract.streets, namesWithAliases(routeStreetNames(d), d.aliases), d.bbox), d.aliases), d.bridgeGapsMetres), d.joinCornersMetres));
  let line;
  try {
    line = trace(def);
  } catch (err) {
    try {
      line = trace({ ...def, bridgeGapsMetres: BRIDGE_METRES, joinCornersMetres: BRIDGE_METRES });
      def.bridgeGapsMetres = BRIDGE_METRES;
      def.joinCornersMetres = BRIDGE_METRES;
      def.note += ` Pieces of a street that do not touch in the open data, and streets that meet only through an unnamed piece (a roundabout), are joined across ${BRIDGE_METRES} m or less.`;
    } catch {
      report.push(`${group}: does not trace: ${err.message}`);
      continue;
    }
  }
  const cmp = M.compareLines([lineM], line.coordinates.map(flat.toM), { within: LINE_METRES });
  const words = `${streets.map((x) => x.street).join(" > ")}`;
  if (cmp.mapToTrace > LINE_METRES || cmp.traceToMap > LINE_METRES) {
    const where = cmp.far.map((f) => `${feetWords(f.metres)} up to ${feetWords(f.worst)} off near ${flat.toLonLat(f.from).map((v) => v.toFixed(5)).join(",")}`).join("; ");
    report.push(`${group}: fails: the map's line strays ${feetWords(cmp.mapToTrace)} from the trace, the trace ${feetWords(cmp.traceToMap)} from the map's line${where ? ` (${where})` : ""}. Read as: ${words}`);
    continue;
  }
  const detail = `${on.near} of ${on.of} street labels on their street once placed; traced line within ${feetWords(cmp.traceToMap)} of the map's route line and the map's line within ${feetWords(cmp.mapToTrace)} of it; ${line.lengthMiles.toFixed(2)} miles`;
  def["checked by script"] = { read, against: "map", detail };
  passed[group] = def;
  report.push(`${group}: passes, ${line.lengthMiles.toFixed(2)} miles. ${words}. Start ${first.cross} (${feetWords(first.metres)}), finish ${finishCross}${closesLoop ? " (back to the start)" : ` (${feetWords(last.metres)})`}. ${detail}`);
}

const linked = [...links].filter(([, l]) => passed[l.group]);
const onNoMap = only ? [] : data.events.filter((p) => p.region === MAPS.region && !links.has(p.id)).map((p) => p.id);
console.log(`Routes from the ${MAPS.owner}'s maps, read ${read}:`);
for (const r of report) console.log(`  ${r}`);
console.log(`\n${linked.length} parades listed on maps that pass; ${links.size - linked.length} on maps that do not.`);
if (onNoMap.length) console.log(`On no map (their routes stay as they are): ${onNoMap.join(", ")}`);
// A parade on a different route letter than the schedule's note says is worth a look.
for (const [pid, l] of links) {
  const note = data.events.find((p) => p.id === pid)?.route?.note ?? "";
  const said = /Route ([A-I]) on/.exec(note)?.[1];
  if (said && said !== l.letter) console.log(`  ${pid}: the Route ${l.letter} map lists it; its note says Route ${said}`);
}
if (!write) {
  console.log("\nNothing written. Run again with --write.");
  process.exit(0);
}

// A new map source is published by whoever published the same page in an earlier season, else by
// the publisher the table of web addresses names (an unknown address stops the script).
const publisherFor = (sid, source) => Object.values(data.sources).find((s) => s.url === source.url)?.publisher ?? publisherOf(sid, source, readPublisherTable());
const newSources = [];
for (const def of Object.values(passed)) {
  const sid = def["read from"][0];
  if (data.sources[sid]) continue;
  const { name, kind, url } = sources[sid];
  addSource(model, MAPS.region, sid, { name, kind, url, publisher: publisherFor(sid, sources[sid]) });
  newSources.push(sid);
}
const at = new Date().toISOString();
const byId = new Map(data.events.map((e) => [e.id, e]));
const lines = new Map();
for (const [pid, l] of linked) {
  const series = byId.get(pid);
  if (series.route.group === l.group && series.route.status === "map-seen") continue;
  const from = series.route;
  series.route = { status: "map-seen", group: l.group, note: "" };
  const def = passed[l.group];
  if (!lines.has(def.year)) lines.set(def.year, []);
  lines.get(def.year).push(ledgerLine({ at, kind: "series", id: pid, field: "route", from, to: series.route, sources: def["read from"], by: "routes-from-maps" }));
}
for (const [group, def] of Object.entries(passed)) defs.routes[group] = def;
writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
appendIds(model, [...Object.keys(passed).map((id) => ({ kind: "group", id })), ...newSources.map((id) => ({ kind: "source", id }))], read);
writeModel(rootPath, model);
for (const [season, list] of lines) appendLedger(rootPath, String(season), list);
const pointed = [...lines.values()].reduce((n, list) => n + list.length, 0);
console.log(`\nWrote ${Object.keys(passed).length} routes to data/route-defs.json, ${newSources.length} sources, and pointed ${pointed} parades at them.`);
console.log(`Next: node scripts/trace-routes.mjs ${Object.keys(passed).join(" ")}`);
