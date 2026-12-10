// Checks data/parades.json. Reports problems; never throws on bad data.
import { resolveSlot } from "./carnival.mjs";
import { lengthMiles } from "./route-line.mjs";
import { defHash } from "./street-data.mjs";
import { townOf } from "./drive-graph.mjs";
import { PLACE_OFFERS } from "./report.mjs";

// "krewe" and "business": something the krewe or the business sent in, approved by hand.
const SOURCE_KINDS = ["organiser", "city", "transit", "tourism", "news", "krewe", "business"];
const TAGS = ["day", "night", "kids", "pets", "walking", "golf-carts", "jeeps"];
const ROUTE_STATUSES = ["map-seen", "image-reported", "text", "none"];
const YEAR_STATUSES = ["confirmed", "reported"];
const PRIMARY_KINDS = ["organiser", "city", "transit"];
const NOTICE_KINDS = ["closure", "bus", "tow", "rule", "help"];
const NOTICE_TEXT_MAX = 240;
const REVIEW_STATES = ["unreviewed", "developer-reviewed"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;
// Own keys only: "__proto__" or "toString" must never count as a known region or source.
const own = (obj, key) => (isObj(obj) && typeof key === "string" && Object.hasOwn(obj, key) ? obj[key] : undefined);

function validIso(s) {
  const m = typeof s === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

function validTime(t) {
  return t === null || (typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
}

function strayText(value, where, out) {
  if (typeof value === "string") {
    if (value.includes("\u2014")) out.push({ where, problem: "contains an em dash" });
    if (value.includes("@")) out.push({ where, problem: "contains an @ sign" });
    if (/\d{10,}/.test(value)) out.push({ where, problem: "contains a run of ten or more digits" });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => strayText(v, `${where}[${i}]`, out));
  } else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      strayText(k, `${where}.${k} (key)`, out);
      strayText(v, `${where}.${k}`, out);
    }
  }
}

function checkYear(parade, where, year, entry, sources, out) {
  const w = `${where}.years.${year}`;
  const add = (problem) => out.push({ where: w, problem });
  if (!/^\d{4}$/.test(year)) add("year key is not four digits");
  if (!isObj(entry)) return add("entry is not an object");
  const dateOk = validIso(entry.date);
  if (!dateOk) add("date is not a valid ISO date");
  if (!validTime(entry.time)) add("time is not HH:MM or null");
  if (!YEAR_STATUSES.includes(entry.status)) add("status is not confirmed or reported");
  if (!validIso(entry.checked)) add("checked is not a valid ISO date");
  const ids = entry.sources;
  if (!Array.isArray(ids) || ids.length === 0) {
    add("needs at least one source");
  } else {
    for (const id of ids) {
      if (!isObj(own(sources, id))) add(`unknown source: ${id}`);
    }
    if (entry.status === "confirmed" && isObj(sources)) {
      const primary = ids.some((id) => PRIMARY_KINDS.includes(own(sources, id)?.kind));
      if (!primary) add("confirmed needs an organiser, city or transit source");
    }
  }
  // Only a written reason excuses a date that disagrees with the slot.
  const excused = typeof entry.slotException === "string" && entry.slotException.trim().length > 0;
  if (entry.slotException !== undefined && !excused) add("slotException must be a non-empty reason");
  if (dateOk && /^\d{4}$/.test(year) && !excused) {
    try {
      const expected = resolveSlot(parade.slot, Number(year));
      if (expected !== entry.date) add(`date ${entry.date} does not match slot (${expected})`);
    } catch {
      // the slot problem is reported by the slot rule
    }
  }
}

function checkParade(p, i, data, ids, out) {
  const where = isObj(p) && isStr(p.id) ? p.id : `parades[${i}]`;
  const add = (problem, at = where) => out.push({ where: at, problem });
  if (!isObj(p)) return add("parade is not an object");

  if (!isStr(p.id) || !/^[a-z0-9-]+$/.test(p.id)) add("id must be lowercase letters, digits and hyphens");
  else if (ids.get(p.id) > 1) add("duplicate id");

  const region = own(data.regions, p.region);
  if (!isObj(region)) add(`unknown region: ${p.region}`);
  if (!Array.isArray(p.counties) || p.counties.length === 0) {
    add("counties must be a non-empty list");
  } else if (isObj(region) && Array.isArray(region.counties)) {
    for (const c of p.counties) {
      if (!region.counties.includes(c)) add(`county not in region: ${c}`);
    }
  }

  if (!Array.isArray(p.tags)) {
    add("tags must be a list");
  } else {
    for (const t of p.tags) if (!TAGS.includes(t)) add(`unknown tag: ${t}`);
    const dn = p.tags.filter((t) => t === "day" || t === "night").length;
    if (dn !== 1) add("needs exactly one of day or night");
  }

  try {
    resolveSlot(p.slot, 2027);
  } catch (e) {
    add(`slot does not resolve: ${e.message}`);
  }

  if (!validTime(p.usualTime)) add("usualTime is not HH:MM or null");

  if (p.follows !== null) {
    if (p.follows === p.id) add("follows itself");
    else if (!ids.has(p.follows)) add(`follows unknown parade: ${p.follows}`);
  }

  if (!isObj(p.route)) {
    add("route must be an object");
  } else {
    if (!ROUTE_STATUSES.includes(p.route.status)) add("route.status is not allowed");
    const none = p.route.status === "none";
    const noGroup = p.route.group === null;
    if (none !== noGroup) add("route.group must be null exactly when route.status is none");
    if (!noGroup && !isStr(p.route.group)) add("route.group must be a string or null");
  }

  if (!isObj(p.years)) {
    add("years must be an object");
  } else {
    for (const [year, entry] of Object.entries(p.years)) {
      checkYear(p, where, year, entry, data.sources, out);
    }
  }
}

const validBbox = (b) =>
  Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number" && Number.isFinite(n)) &&
  b[0] < b[2] && b[1] < b[3];

// Rules 14 to 16: the route definitions against the parade data.
function checkRouteDefs(data, routeDefs, out) {
  const routes = isObj(routeDefs?.routes) ? routeDefs.routes : {};
  const pending = isObj(routeDefs?.pending) ? routeDefs.pending : {};
  const used = new Set();
  for (const p of Array.isArray(data.parades) ? data.parades : []) {
    const g = isObj(p) && isObj(p.route) ? p.route.group : null;
    if (!isStr(g)) continue;
    used.add(g);
    if (p.route.status === "map-seen" && !Object.hasOwn(routes, g) && !Object.hasOwn(pending, g)) {
      out.push({ where: isStr(p.id) ? p.id : g, problem: `no route definition for group ${g}` });
    }
  }
  for (const [group, def] of Object.entries(routes)) {
    const add = (problem) => out.push({ where: `route-defs.${group}`, problem });
    if (!used.has(group)) add("group is not used by any parade");
    if (!isObj(def)) {
      add("definition is not an object");
      continue;
    }
    if (!validBbox(def.bbox)) add("bbox must be [south, west, north, east] with south < north and west < east");
    if (!isObj(def.start)) add("needs a start");
    if (!Array.isArray(def.legs) || def.legs.length === 0) add("needs at least one leg");
    if (!REVIEW_STATES.includes(def.review)) add("review is not allowed");
    const ids = def["read from"];
    if (!Array.isArray(ids)) {
      add("read from must be a list of source ids");
    } else {
      for (const id of ids) if (!isObj(own(data.sources, id))) add(`unknown source: ${id}`);
    }
  }
}

// The boxed-in streets on a traced route, when it has any.
function checkBoxedIn(area, add) {
  if (!isObj(area)) return add("boxedIn must be an object");
  if (!REVIEW_STATES.includes(area.review)) add("boxedIn review is not allowed");
  const isPoint = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]);
  const lines = area.streets;
  if (!Array.isArray(lines) || lines.length === 0 || !lines.every((l) => Array.isArray(l) && l.length >= 2 && l.every(isPoint))) {
    add("boxedIn streets must be a non-empty list of lines of at least 2 [lon, lat] points");
  }
  if (!(Number.isFinite(area.metres) && area.metres > 0)) add("boxedIn metres must be a positive number");
}

// The parking lots near a route, when it has any.
function checkLots(area, add) {
  if (!isObj(area)) return add("lots must be an object");
  if (!REVIEW_STATES.includes(area.review)) add("lots review is not allowed");
  const isPoint = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]);
  const good = (l) => isObj(l) && isPoint(l.at) && Number.isFinite(l.metres) && l.metres > 0;
  if (!Array.isArray(area.list) || area.list.length === 0 || !area.list.every(good)) {
    add("lots list must be a non-empty list of lots with an [lon, lat] at and metres above 0");
  }
}

// Rule 17: each traced file against its definition.
function checkRouteFiles(routeDefs, routeFiles, out) {
  const routes = isObj(routeDefs?.routes) ? routeDefs.routes : {};
  for (const [group, file] of Object.entries(routeFiles)) {
    const add = (problem) => out.push({ where: `routes.${group}`, problem });
    const def = own(routes, group);
    if (!isObj(def)) add("no definition for this route file");
    else if (file?.properties?.defHash !== defHash(def)) add("stale, run trace-routes");
    const coords = file?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      add("line needs at least two points");
      continue;
    }
    const isPoint = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]);
    if (!coords.every(isPoint)) {
      add("every coordinate must be a [lon, lat] pair of numbers");
      continue;
    }
    if (isObj(def) && validBbox(def.bbox)) {
      const [s, w, n, e] = def.bbox;
      if (coords.some((c) => !Array.isArray(c) || !(c[0] >= w && c[0] <= e && c[1] >= s && c[1] <= n))) {
        add("a point lies outside the bbox");
      }
    }
    const miles = lengthMiles(coords);
    if (!(miles >= 0.1 && miles <= 10)) add(`length ${miles.toFixed(2)} miles is not between 0.1 and 10`);
    if (file.properties?.boxedIn !== undefined) checkBoxedIn(file.properties.boxedIn, add);
    if (file.properties?.lots !== undefined) checkLots(file.properties.lots, add);
  }
}

// Rules 18 to 22: published notices (closures, bus changes, tow rules).
function checkDraw(n, add, closures) {
  if (n.draw === undefined) return;
  if (n.kind !== "closure") return add("draw is allowed only on a closure");
  if (!Array.isArray(n.draw) || n.draw.length === 0) return add("draw must be a non-empty list");
  let shapesOk = true;
  n.draw.forEach((item, i) => {
    const stretch = isObj(item) && ["along", "from", "to"].every((k) => isStr(item[k])) && Object.keys(item).length === 3;
    const corner = isObj(item) && ["on", "at"].every((k) => isStr(item[k])) && Object.keys(item).length === 2;
    if (!stretch && !corner) {
      shapesOk = false;
      add(`draw[${i}] must be { along, from, to } or { on, at }, with non-empty names`);
    }
  });
  if (!shapesOk || closures === undefined) return;
  const entry = isObj(closures) && isObj(closures.closures) ? own(closures.closures, n.id) : undefined;
  if (!isObj(entry) || entry.defHash !== defHash(n.draw)) {
    add("draw has no up to date traced line; run node scripts/trace-closures.mjs");
  }
}

function checkNotices(data, out, closures) {
  const list = data.notices;
  if (list === undefined) return;
  if (!Array.isArray(list)) return out.push({ where: "notices", problem: "must be a list" });
  const counts = new Map();
  for (const n of list) if (isObj(n) && typeof n.id === "string") counts.set(n.id, (counts.get(n.id) ?? 0) + 1);
  const byId = new Map(Array.isArray(data.parades) ? data.parades.filter((p) => isObj(p) && typeof p.id === "string").map((p) => [p.id, p]) : []);
  list.forEach((n, i) => {
    const where = isObj(n) && isStr(n.id) ? `notices.${n.id}` : `notices[${i}]`;
    const add = (problem) => out.push({ where, problem });
    if (!isObj(n)) return add("notice is not an object");
    if (!isStr(n.id) || !/^[a-z0-9-]+$/.test(n.id)) add("id must be lowercase letters, digits and hyphens");
    else if (counts.get(n.id) > 1) add("duplicate id");
    if (!NOTICE_KINDS.includes(n.kind)) add("kind is not closure, bus, tow, rule or help");
    if (!Number.isInteger(n.year) || n.year < 1000 || n.year > 9999) add("year must be a whole number of four digits");
    const known = [];
    const cities = new Set([...byId.values()].map((p) => p.city));
    if (n.cities !== undefined) {
      if (!Array.isArray(n.cities) || n.cities.length === 0) add("cities must be a non-empty list");
      else {
        const seenCity = new Set();
        for (const c of n.cities) {
          if (!cities.has(c)) add(`no parade is in the city: ${c}`);
          else for (const p of byId.values()) if (p.city === c && !(n.parades ?? []).includes(p.id)) known.push(p);
          if (seenCity.has(c)) add(`repeats city: ${c}`);
          seenCity.add(c);
        }
      }
    }
    if (n.parades === undefined && n.cities !== undefined) {
      // a notice for whole cities needs no parade list
    } else if (!Array.isArray(n.parades) || n.parades.length === 0) {
      add(n.cities === undefined ? "parades must be a non-empty list" : "parades must be a non-empty list when given");
    } else {
      const seen = new Set();
      for (const id of n.parades) {
        if (!byId.has(id)) add(`unknown parade: ${id}`);
        else known.push(byId.get(id));
        if (seen.has(id)) add(`repeats parade: ${id}`);
        seen.add(id);
      }
    }
    checkDraw(n, add, closures);
    if (!isStr(n.text) || n.text.length > NOTICE_TEXT_MAX) add(`text must be a non-empty string of at most ${NOTICE_TEXT_MAX} characters`);
    if (!Array.isArray(n.sources) || n.sources.length === 0) {
      add("needs at least one source");
    } else {
      for (const id of n.sources) if (!isObj(own(data.sources, id))) add(`unknown source: ${id}`);
    }
    if (!validIso(n.checked)) add("checked is not a valid ISO date");
    if (n.time !== undefined) {
      if (n.kind !== "closure") add("time is allowed only on a closure");
      else if (!validTime(n.time)) add("time is not HH:MM or null");
      else if (n.time !== null) {
        for (const p of known) {
          const entry = isObj(p.years) ? own(p.years, String(n.year)) : undefined;
          const start = isObj(entry) && validTime(entry.time) && entry.time !== null ? entry.time : p.usualTime;
          if (typeof start === "string" && validTime(start) && n.time > start) {
            add(`closure time ${n.time} is later than the parade start ${start} for ${p.id}`);
          }
        }
      }
    }
  });
}

// Krewe cards and places open during the parade: sent in by the krewe or the business, approved by
// hand, each for one season. `list` entries share id-less or id'd shapes; `what` names the list.
const CARD_TEXT = { theme: 80, signatureThrow: 80, join: 200 };
const PLACE_OFFER_IDS = PLACE_OFFERS.map((o) => o.id);

function checkSubmitted(data, out) {
  const parades = new Set(Array.isArray(data.parades) ? data.parades.filter((p) => isObj(p) && typeof p.id === "string").map((p) => p.id) : []);
  const common = (e, add) => {
    if (!Number.isInteger(e.year) || e.year < 1000 || e.year > 9999) add("year must be a whole number of four digits");
    if (!Array.isArray(e.sources) || e.sources.length === 0) add("needs at least one source");
    else for (const id of e.sources) if (!isObj(own(data.sources, id))) add(`unknown source: ${id}`);
    if (!validIso(e.checked)) add("checked is not a valid ISO date");
  };
  if (data.kreweCards !== undefined) {
    if (!Array.isArray(data.kreweCards)) out.push({ where: "kreweCards", problem: "must be a list" });
    else {
      const seen = new Set();
      data.kreweCards.forEach((c, i) => {
        const where = isObj(c) && isStr(c.parade) ? `kreweCards.${c.parade}.${c.year}` : `kreweCards[${i}]`;
        const add = (problem) => out.push({ where, problem });
        if (!isObj(c)) return add("card is not an object");
        if (!parades.has(c.parade)) add(`unknown parade: ${c.parade}`);
        if (seen.has(`${c.parade}|${c.year}`)) add("a second card for the same parade and season");
        seen.add(`${c.parade}|${c.year}`);
        let lines = 0;
        for (const [k, max] of Object.entries(CARD_TEXT)) {
          if (c[k] === undefined) continue;
          if (!isStr(c[k]) || c[k].length > max) add(`${k} must be a non-empty string of at most ${max} characters`);
          else lines++;
        }
        if (c.floats !== undefined) {
          if (!Number.isInteger(c.floats) || c.floats < 1 || c.floats > 999) add("floats must be a whole number from 1 to 999");
          else lines++;
        }
        if (lines === 0) add("needs at least one of theme, signatureThrow, floats or join");
        common(c, add);
      });
    }
  }
  if (data.places !== undefined) {
    if (!Array.isArray(data.places)) out.push({ where: "places", problem: "must be a list" });
    else {
      const counts = new Map();
      for (const p of data.places) if (isObj(p) && typeof p.id === "string") counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
      data.places.forEach((p, i) => {
        const where = isObj(p) && isStr(p.id) ? `places.${p.id}` : `places[${i}]`;
        const add = (problem) => out.push({ where, problem });
        if (!isObj(p)) return add("place is not an object");
        if (!isStr(p.id) || !/^[a-z0-9-]+$/.test(p.id)) add("id must be lowercase letters, digits and hyphens");
        else if (counts.get(p.id) > 1) add("duplicate id");
        if (!isStr(p.name) || p.name.length > 80) add("name must be a non-empty string of at most 80 characters");
        if (!isStr(p.where) || p.where.length > 120) add("where must be a non-empty string of at most 120 characters");
        if (p.hours !== undefined && (!isStr(p.hours) || p.hours.length > 80)) add("hours must be a non-empty string of at most 80 characters");
        if (!Array.isArray(p.parades) || p.parades.length === 0) add("parades must be a non-empty list");
        else for (const id of p.parades) if (!parades.has(id)) add(`unknown parade: ${id}`);
        if (!Array.isArray(p.offers) || p.offers.length === 0) add("offers must be a non-empty list");
        else for (const o of p.offers) if (!PLACE_OFFER_IDS.includes(o)) add(`unknown offer: ${o}`);
        common(p, add);
      });
    }
  }
}

// Drive times: every pair of distinct cities in the same region has an entry, and every entry has
// positive numbers.
function checkDriveTimes(data, driveTimes, out) {
  const add = (where, problem) => out.push({ where, problem });
  if (!isObj(driveTimes) || !isObj(driveTimes.pairs)) return add("drive-times", "needs a pairs object");
  const positive = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
  for (const [key, e] of Object.entries(driveTimes.pairs)) {
    if (!isObj(e) || !positive(e.miles) || !positive(e.minutes)) add(`drive-times.pairs.${key}`, "miles and minutes must be positive numbers");
  }
  const parades = (Array.isArray(data.parades) ? data.parades : []).filter((p) => isObj(p) && isStr(p.city));
  for (const region of new Set(parades.map((p) => p.region))) {
    const towns = [...new Set(parades.filter((p) => p.region === region).map((p) => townOf(p.city)))].sort();
    for (let i = 0; i < towns.length; i++) {
      for (let j = i + 1; j < towns.length; j++) {
        const key = `${towns[i]}|${towns[j]}`;
        if (own(driveTimes.pairs, key) === undefined) add("drive-times.pairs", `missing pair ${key}`);
      }
    }
  }
}

export function checkData(data, { routeDefs, routeFiles, driveTimes, closures } = {}) {
  const out = [];
  if (!isObj(data)) return [{ where: "file", problem: "top level is not an object" }];
  if (data.version !== 1) out.push({ where: "version", problem: "must be 1" });
  if (!isObj(data.regions)) out.push({ where: "regions", problem: "must be an object" });
  if (!isObj(data.sources)) out.push({ where: "sources", problem: "must be an object" });
  if (!Array.isArray(data.parades)) out.push({ where: "parades", problem: "must be a list" });

  if (isObj(data.regions)) {
    for (const [id, r] of Object.entries(data.regions)) {
      const where = `regions.${id}`;
      if (!isObj(r)) {
        out.push({ where, problem: "not an object" });
        continue;
      }
      if (!isStr(r.name)) out.push({ where, problem: "needs a name" });
      if (!Array.isArray(r.counties) || r.counties.length === 0 || !r.counties.every(isStr)) {
        out.push({ where, problem: "counties must be a non-empty list of names" });
      }
      // The page's address for the region (/<slug>), its short name in sentences, the box its
      // street data is cut from [south, west, north, east], and the state file that holds it.
      if (r.slug !== undefined && !(isStr(r.slug) && /^[a-z][a-z0-9-]*$/.test(r.slug))) out.push({ where, problem: "slug must be lowercase letters, digits and dashes" });
      if (r.shortName !== undefined && !isStr(r.shortName)) out.push({ where, problem: "shortName must be a string" });
      if (r.title !== undefined && !isStr(r.title)) out.push({ where, problem: "title must be a string" });
      if (r.bbox !== undefined) {
        const b = r.bbox;
        const ok = Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[0] < b[2] && b[1] < b[3];
        if (!ok) out.push({ where, problem: "bbox must be [south, west, north, east]" });
      }
      if (r.osm !== undefined && !(isStr(r.osm) && /^[a-z0-9-]+\.osm\.pbf$/.test(r.osm))) out.push({ where, problem: "osm must be a state file name ending .osm.pbf" });
    }
  }

  if (isObj(data.regions)) {
    const slugs = Object.values(data.regions).map((r) => r?.slug).filter(Boolean);
    for (const s of new Set(slugs)) if (slugs.filter((x) => x === s).length > 1) out.push({ where: "regions", problem: `slug ${s} is used twice` });
  }

  if (isObj(data.sources)) {
    for (const [id, s] of Object.entries(data.sources)) {
      const where = `sources.${id}`;
      if (!isObj(s)) {
        out.push({ where, problem: "not an object" });
        continue;
      }
      if (!isStr(s.name)) out.push({ where, problem: "needs a name" });
      if (!SOURCE_KINDS.includes(s.kind)) out.push({ where, problem: "kind is not allowed" });
      if (typeof s.url !== "string" || !s.url.startsWith("https://")) {
        out.push({ where, problem: "url must start with https://" });
      }
    }
  }

  if (Array.isArray(data.parades)) {
    const ids = new Map();
    for (const p of data.parades) {
      if (isObj(p) && typeof p.id === "string") ids.set(p.id, (ids.get(p.id) ?? 0) + 1);
    }
    data.parades.forEach((p, i) => checkParade(p, i, data, ids, out));
  }

  checkNotices(data, out, closures);
  checkSubmitted(data, out);

  // Stray text: parades are reported under their id, everything else under its key.
  for (const [key, value] of Object.entries(data)) {
    if (key === "parades" && Array.isArray(value)) {
      value.forEach((p, i) => strayText(p, isObj(p) && isStr(p.id) ? p.id : `parades[${i}]`, out));
    } else {
      strayText(key, `${key} (key)`, out);
      strayText(value, key, out);
    }
  }
  if (isObj(routeDefs)) {
    checkRouteDefs(data, routeDefs, out);
    if (isObj(routeFiles)) checkRouteFiles(routeDefs, routeFiles, out);
  }
  if (driveTimes !== undefined) checkDriveTimes(data, driveTimes, out);
  return out;
}
