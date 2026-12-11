// The legacy parade file (data/parades.json with data/site.json) to the events-with-runs model, and
// back. Pure: the command and lib/data-files.mjs do the reading and writing.
//
// A model: { edition, regions: { <id>: { region, events, notices, sources, submitted } },
//            publishers, organisers, ids }, each value as its file holds it, without `version`.
import { isDeepStrictEqual } from "node:util";

const FILE_KEYS = ["version", "regions", "sources", "parades", "notices", "kreweCards", "places"];
const REGION_KEYS = ["name", "shortName", "title", "slug", "counties", "bbox", "osm"];
const PARADE_KEYS = ["id", "name", "region", "city", "counties", "organiser", "tags", "slot", "usualTime", "follows", "route", "years"];
const YEAR_KEYS = ["date", "time", "status", "sources", "checked", "note", "slotException"];
const NOTICE_KEYS = ["id", "kind", "year", "parades", "cities", "time", "draw", "text", "sources", "checked"];
const SOURCE_KEYS = ["name", "kind", "url"];
const SITE_KEYS = ["name", "shortName", "tagline", "origin", "corrections", "live", "turnstileSiteKey", "timeZone"];
const EDITION_KEYS = ["name", "shortName", "tagline", "origin", "live", "corrections", "turnstileSiteKey", "timeZone"];
const EDITION_ADDS = { storagePrefix: "mambo-", calendars: ["carnival", "civil"], kinds: ["parade"] };

// Leaves out keys the source object did not have, so a missing field stays missing both ways.
const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
const pick = (obj, keys) => compact(Object.fromEntries(keys.map((k) => [k, obj[k]])));

// Renames keys where they stand: { old: [new, convert?] }.
const rename = (obj, names) => Object.fromEntries(Object.entries(obj).map(([k, v]) => {
  if (!Object.hasOwn(names, k)) return [k, v];
  const [to, convert] = names[k];
  return [to, convert && v !== undefined ? convert(v) : v];
}));

function known(obj, keys, what) {
  const extra = Object.keys(obj).filter((k) => !keys.includes(k));
  if (extra.length) throw new Error(`${what} has a field the migration does not know: ${extra.join(", ")}`);
}

function oneRegion(what, regions) {
  const list = [...new Set(regions)].sort();
  if (list.length > 1) throw new Error(`${what} spans two regions: ${list.join(", ")}`);
  if (list.length === 0) throw new Error(`${what} names no parade and no place`);
  return list[0];
}

export function organiserId(name) {
  const id = name.toLowerCase().replaceAll("&", "and").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!id) throw new Error(`organiser name "${name}" gives no id`);
  return id;
}

// The publisher runs the page's host; a source listed by id (an archived copy, a page on a shared
// host) belongs to the publisher that lists it.
export function publisherOf(sourceId, source, table) {
  const entries = Object.entries(table.publishers);
  for (const [id, p] of entries) if (p.sources?.includes(sourceId)) return id;
  let host;
  try { host = new URL(source.url).hostname; } catch { host = String(source.url); }
  for (const [id, p] of entries) if (p.hosts.includes(host)) return id;
  throw new Error(`unknown publisher for ${sourceId} (${host})`);
}

// Where each legacy item belongs. Throws on anything that has no one region.
function placer(legacy) {
  const paradeRegion = new Map();
  const placeRegions = new Map();
  for (const p of legacy.parades ?? []) {
    known(p, PARADE_KEYS, `parade ${p.id}`);
    if (!Object.hasOwn(legacy.regions ?? {}, p.region)) throw new Error(`parade ${p.id} is in an unknown region: ${p.region}`);
    paradeRegion.set(p.id, p.region);
    if (!placeRegions.has(p.city)) placeRegions.set(p.city, new Set());
    placeRegions.get(p.city).add(p.region);
  }
  const ofParades = (what, ids = []) => ids.map((id) => {
    if (!paradeRegion.has(id)) throw new Error(`${what} names an unknown parade: ${id}`);
    return paradeRegion.get(id);
  });
  const ofPlaces = (what, names = []) => names.flatMap((name) => {
    if (!placeRegions.has(name)) throw new Error(`${what} names a place no parade is in: ${name}`);
    return [...placeRegions.get(name)];
  });
  return {
    parade: (p) => p.region,
    notice: (n) => oneRegion(`notice ${n.id}`, [...ofParades(`notice ${n.id}`, n.parades), ...ofPlaces(`notice ${n.id}`, n.cities)]),
    card: (c) => oneRegion(`krewe card for ${c.parade} ${c.year}`, ofParades(`krewe card for ${c.parade} ${c.year}`, [c.parade])),
    business: (b) => oneRegion(`business ${b.id}`, ofParades(`business ${b.id}`, b.parades)),
  };
}

const LISTS = [["parades", "parade"], ["notices", "notice"], ["kreweCards", "card"], ["places", "business"]];

export function toModel(input, siteInput, { table, routeDefs = { routes: {} } }) {
  const legacy = structuredClone(input);
  const site = structuredClone(siteInput);
  known(legacy, FILE_KEYS, "the parade file");
  if (legacy.version !== 1) throw new Error(`the parade file is version ${legacy.version}, not 1`);
  known(site, SITE_KEYS, "site");
  const where = placer(legacy);
  const regionIds = Object.keys(legacy.regions).sort();
  for (const id of regionIds) known(legacy.regions[id], REGION_KEYS, `region ${id}`);

  const regions = Object.fromEntries(regionIds.map((id) => [id, { region: null, events: [], notices: [], sources: {}, submitted: null }]));
  const places = Object.fromEntries(regionIds.map((id) => [id, new Set()]));
  const cites = new Map();
  const cite = (ids, region) => {
    for (const id of ids ?? []) {
      if (!cites.has(id)) cites.set(id, new Set());
      cites.get(id).add(region);
    }
  };

  const organisers = new Map();
  for (const p of legacy.parades) {
    if (p.organiser == null) continue;
    const id = organiserId(p.organiser);
    if (organisers.has(id) && organisers.get(id) !== p.organiser) throw new Error(`organiser id ${id} has two names: "${organisers.get(id)}", "${p.organiser}"`);
    organisers.set(id, p.organiser);
  }

  for (const p of legacy.parades) {
    const seasons = p.years === undefined ? undefined : Object.fromEntries(Object.entries(p.years).map(([y, e]) => {
      known(e, YEAR_KEYS, `parade ${p.id} season ${y}`);
      cite(e.sources, p.region);
      const run = compact({ date: e.date, time: e.time, evidence: e.status, sources: e.sources, checked: e.checked, note: e.note, slotException: e.slotException });
      return [y, { runs: [run] }];
    }));
    regions[p.region].events.push(compact({
      id: p.id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: p.name, region: p.region, place: p.city,
      counties: p.counties, organiser: p.organiser == null ? p.organiser : organiserId(p.organiser), tags: p.tags, slot: p.slot,
      usualTime: p.usualTime, route: p.route, follows: p.follows, retired: null, seasons,
    }));
    if (p.city !== undefined) places[p.region].add(p.city);
  }

  for (const n of legacy.notices ?? []) {
    known(n, NOTICE_KEYS, `notice ${n.id}`);
    const region = where.notice(n);
    cite(n.sources, region);
    for (const c of n.cities ?? []) places[region].add(c);
    regions[region].notices.push(compact({
      id: n.id, kind: n.kind, region, season: n.year === undefined ? undefined : String(n.year), events: n.parades, places: n.cities,
      time: n.time, draw: n.draw, text: n.text, sources: n.sources, checked: n.checked,
    }));
  }

  const submitted = (region) => (regions[region].submitted ??= { kreweCards: [], openDuring: [] });
  for (const c of legacy.kreweCards ?? []) {
    const region = where.card(c);
    cite(c.sources, region);
    submitted(region).kreweCards.push(rename(c, { parade: ["event"], year: ["season", String] }));
  }
  for (const b of legacy.places ?? []) {
    const region = where.business(b);
    cite(b.sources, region);
    submitted(region).openDuring.push(rename(b, { parades: ["events"], year: ["season", String] }));
  }

  const groupRegions = new Map();
  for (const p of legacy.parades) {
    const g = p.route?.group;
    if (!g) continue;
    if (!groupRegions.has(g)) groupRegions.set(g, new Set());
    groupRegions.get(g).add(p.region);
  }
  for (const [group, def] of Object.entries(routeDefs.routes ?? {})) {
    for (const region of groupRegions.get(group) ?? []) cite(def["read from"], region);
  }

  for (const [id, s] of Object.entries(legacy.sources)) {
    known(s, SOURCE_KEYS, `source ${id}`);
    const list = [...(cites.get(id) ?? [])].sort();
    if (list.length === 0) throw new Error(`source ${id} is cited by no region`);
    if (list.length > 1) throw new Error(`source ${id} is cited from two regions: ${list.join(", ")}`);
    regions[list[0]].sources[id] = compact({ name: s.name, kind: s.kind, url: s.url, publisher: publisherOf(id, s, table) });
  }

  for (const id of regionIds) {
    const r = legacy.regions[id];
    regions[id].region = compact({
      id, slug: r.slug, name: r.name, shortName: r.shortName, title: r.title, counties: r.counties, bbox: r.bbox, osm: r.osm,
      places: [...places[id]].sort(), steward: null,
    });
  }

  const publishers = Object.fromEntries(Object.keys(table.publishers).sort().map((id) => {
    const { name, url } = table.publishers[id];
    return [id, { name, url }];
  }));
  return {
    edition: { ...pick(site, EDITION_KEYS), ...structuredClone(EDITION_ADDS), regions: Object.keys(legacy.regions) },
    regions,
    publishers,
    organisers: Object.fromEntries([...organisers.keys()].sort().map((id) => [id, { name: organisers.get(id) }])),
    ids: null,
  };
}

export function toLegacy(input) {
  const model = structuredClone(input);
  const out = { version: 1, regions: {}, sources: {}, parades: [], notices: [] };
  const cards = [];
  const businesses = [];
  for (const id of Object.keys(model.regions).sort()) {
    const r = model.regions[id];
    out.regions[id] = pick(r.region, REGION_KEYS);
    for (const [sid, s] of Object.entries(r.sources)) out.sources[sid] = pick(s, SOURCE_KEYS);
    for (const e of r.events) {
      const years = e.seasons === undefined ? undefined : Object.fromEntries(Object.entries(e.seasons).map(([y, season]) => {
        if (season.runs.length !== 1) throw new Error(`series ${e.id} season ${y} has ${season.runs.length} runs; the legacy file holds one`);
        const run = season.runs[0];
        return [y, compact({ date: run.date, time: run.time, status: run.evidence, sources: run.sources, checked: run.checked, note: run.note, slotException: run.slotException })];
      }));
      out.parades.push(compact({
        id: e.id, name: e.name, region: e.region, city: e.place, counties: e.counties,
        organiser: e.organiser == null ? e.organiser : model.organisers[e.organiser]?.name, tags: e.tags, slot: e.slot,
        usualTime: e.usualTime, follows: e.follows, route: e.route, years,
      }));
    }
    for (const n of r.notices) {
      out.notices.push(compact({
        id: n.id, kind: n.kind, year: n.season === undefined ? undefined : Number(n.season), parades: n.events, cities: n.places,
        time: n.time, draw: n.draw, text: n.text, sources: n.sources, checked: n.checked,
      }));
    }
    for (const c of r.submitted?.kreweCards ?? []) cards.push(rename(c, { event: ["parade"], season: ["year", Number] }));
    for (const b of r.submitted?.openDuring ?? []) businesses.push(rename(b, { events: ["parades"], season: ["year", Number] }));
  }
  if (cards.length) out.kreweCards = cards;
  if (businesses.length) out.places = businesses;
  return out;
}

// The legacy file with its lists grouped by region (regions sorted by id), each region's items in
// file order: what toLegacy gives back, since the region files keep no order across regions.
export function byRegion(input) {
  const legacy = structuredClone(input);
  const where = placer(legacy);
  const ids = Object.keys(legacy.regions).sort();
  for (const [key, kind] of LISTS) {
    if (!Array.isArray(legacy[key])) continue;
    const regionOf = new Map(legacy[key].map((x) => [x, where[kind](x)]));
    legacy[key] = ids.flatMap((id) => legacy[key].filter((x) => regionOf.get(x) === id));
  }
  return legacy;
}

const show = (v) => (v === undefined ? "nothing" : JSON.stringify(v));
const isObj = (v) => v !== null && typeof v === "object";

function firstDifference(a, b, path) {
  if (isDeepStrictEqual(a, b)) return null;
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = Array.isArray(a)
      ? Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
      : [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const d = firstDifference(a[k], b[k], Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k);
      if (d) return d;
    }
  }
  return `${path}: ${show(a)} became ${show(b)}`;
}

// null when the model gives back the legacy file (grouped by region) and every site field; else
// the first difference, by path.
export function roundTripProblem(legacy, site, model) {
  let back;
  try { back = toLegacy(model); } catch (e) { return e.message; }
  return firstDifference(byRegion(legacy), back, "") ?? firstDifference(site, pick(model.edition, Object.keys(site)), "site");
}

export const byKindThenId = (a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const HISTORY_KINDS = {
  region: (d) => Object.keys(d.regions ?? {}),
  series: (d) => (d.parades ?? []).map((p) => p.id),
  group: (d) => (d.parades ?? []).map((p) => p.route?.group).filter((g) => typeof g === "string" && g),
  notice: (d) => (d.notices ?? []).map((n) => n.id),
  source: (d) => Object.keys(d.sources ?? {}),
};

// history: [{ date, data }] oldest first, data a legacy parade file. Each id of each kind gets the
// earliest date a file held it; one the newest file no longer holds is `gone` from the date of the
// first file after the last that held it. S4 allows `gone` only for notice and source: a group no
// longer there is left out (its id pushed onto `omitted`), and a gone series or region stops the run.
const GONE_KINDS = new Set(["notice", "source"]);
export function ledgerFrom(history, omitted = []) {
  const entries = new Map();
  const last = new Map();
  history.forEach(({ date, data }, i) => {
    for (const [kind, list] of Object.entries(HISTORY_KINDS)) {
      for (const id of list(data ?? {})) {
        const key = `${kind} ${id}`;
        const e = entries.get(key);
        if (!e) entries.set(key, { kind, id, appeared: date });
        else if (date < e.appeared) e.appeared = date;
        last.set(key, i);
      }
    }
  });
  for (const [key, e] of entries) {
    const i = last.get(key);
    if (i === history.length - 1) continue;
    if (GONE_KINDS.has(e.kind)) e.gone = history[i + 1].date;
    else if (e.kind === "group") {
      entries.delete(key);
      omitted.push(e.id);
    } else throw new Error(`${e.kind} ${e.id} is gone from ${history[i + 1].date}, and S4 allows gone only for notice and source`);
  }
  return [...entries.values()].sort(byKindThenId);
}

// The whole ledger for a model: ledgerFrom(history), plus publishers and organisers at the earliest
// date of a source or series naming them; anything else the model holds gets `date`. Groups
// ledgerFrom leaves out go onto `omitted`.
export function ledgerFor(model, history, date, omitted = []) {
  const entries = new Map(ledgerFrom(history, omitted).map((e) => [`${e.kind} ${e.id}`, e]));
  const appeared = (kind, id) => entries.get(`${kind} ${id}`)?.appeared ?? date;
  const earliest = new Map();
  const seen = (kind, id, d) => {
    const key = `${kind} ${id}`;
    if (!earliest.has(key) || d < earliest.get(key)) earliest.set(key, d);
  };
  const ids = [];
  for (const [regionId, r] of Object.entries(model.regions)) {
    ids.push(["region", regionId]);
    for (const [sid, s] of Object.entries(r.sources)) {
      ids.push(["source", sid]);
      seen("publisher", s.publisher, appeared("source", sid));
    }
    for (const e of r.events) {
      ids.push(["series", e.id]);
      if (e.organiser != null) seen("organiser", e.organiser, appeared("series", e.id));
      for (const g of [e.route?.group, ...Object.values(e.seasons ?? {}).map((s) => s.route?.group)]) if (g) ids.push(["group", g]);
    }
    for (const n of r.notices) ids.push(["notice", n.id]);
  }
  for (const id of Object.keys(model.publishers)) ids.push(["publisher", id]);
  for (const id of Object.keys(model.organisers)) ids.push(["organiser", id]);
  for (const [kind, id] of ids) {
    const key = `${kind} ${id}`;
    if (!entries.has(key)) entries.set(key, { kind, id, appeared: earliest.get(key) ?? date });
  }
  return [...entries.values()].sort(byKindThenId);
}
