// Checks the data model (S1 to S4, as readModel gives it). Reports problems; never throws on bad data.
import { isRolling, runs, slotDate } from "./occurrences.mjs";
import { daysBetween } from "./calendars/dates.mjs";
import { inSeason, LOOKAHEAD_DAYS, STALE_DAYS, STALE_FAIL_DAYS } from "./stale.mjs";
import { noticeEvents, PRIMARY_SOURCE_KINDS } from "./notices.mjs";
import { formatJson } from "./format-data.mjs";
import { lengthMiles } from "./route-line.mjs";
import { defHash } from "./street-data.mjs";
import { townOf } from "./drive-graph.mjs";
import { PLACE_OFFERS } from "./report.mjs";

// "krewe" and "business": something the krewe or the business sent in, approved by hand.
export const SOURCE_KINDS = ["organiser", "city", "transit", "tourism", "news", "krewe", "business"];
const TAGS = ["day", "night", "kids", "pets", "walking", "golf-carts", "jeeps"];
const ROUTE_STATUSES = ["map-seen", "image-reported", "text", "none"];
const EVIDENCE = ["confirmed", "reported"];
export const NOTICE_KINDS = ["closure", "bus", "tow", "rule", "help"];
export const NOTICE_TEXT_MAX = 240;
const REVIEW_STATES = ["unreviewed", "developer-reviewed"];

const EDITION_KEYS = ["name", "shortName", "tagline", "origin", "live", "corrections", "turnstileSiteKey", "timeZone", "storagePrefix", "calendars", "kinds", "states"];
// First path segments the site uses for itself: no state or region slug may take one.
export const RESERVED_SLUGS = ["p", "near", "print", "changes", "embed", "card", "feed", "map", "data", "admin", "og", "lib", "vendor", "fonts", "icons"];
const SLUG = /^[a-z][a-z0-9-]*$/;
const CALENDARS = ["carnival", "civil"];
const SERIES_KEYS = ["id", "was", "kind", "shape", "calendar", "name", "region", "place", "counties", "organiser", "tags", "slot", "usualTime", "route", "follows", "retired", "seasons"];
const RESERVED_SHAPES = ["area", "venues"];
const SEASON_KEYS = ["runs", "route", "follows"];
const RUN_KEYS = ["date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note", "slotException"];
const RUN_REQUIRED = ["date", "time", "evidence", "sources", "checked"];
const STATES = ["cancelled", "moved", "postponed", "not-held"];
const RETIRED_KEYS = ["since", "note", "sources", "checked"];
const NOTICE_KEYS = ["id", "kind", "region", "season", "events", "places", "time", "draw", "text", "sources", "checked"];
const NOTICE_REQUIRED = ["id", "kind", "region", "season", "text", "sources", "checked"];
const ID_KINDS = ["group", "notice", "organiser", "publisher", "region", "series", "source"];
const ID_KEYS = ["kind", "id", "appeared", "gone", "resolves"];
const GONE_KINDS = ["notice", "source"];
const LEDGER_KEYS = ["at", "kind", "id", "field", "from", "to", "sources", "by"];
const LEDGER_KINDS = ["series", "group", "notice"];
// A slot must place its series in every season the occurrences code may be asked about.
const FIRST_SEASON = 1990;
const LAST_SEASON = 2100;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;
const isId = (v) => typeof v === "string" && /^[a-z0-9-]+$/.test(v);
const isSeason = (v) => typeof v === "string" && /^\d{4}$/.test(v);
// Own keys only: "__proto__" or "toString" must never count as a known region or source.
const own = (obj, key) => (isObj(obj) && typeof key === "string" && Object.hasOwn(obj, key) ? obj[key] : undefined);
// Git may check a file out with CRLF line ends on Windows; texts are judged on LF.
const lf = (text) => text.replaceAll("\r\n", "\n");
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function validIso(s) {
  const m = typeof s === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

function validTime(t) {
  return t === null || (typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
}

const excusedBy = (reason) => typeof reason === "string" && reason.trim().length > 0;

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

// Unknown keys, missing required keys, and the written order the shapes give.
function checkKeys(obj, keys, required, add) {
  const have = Object.keys(obj);
  for (const k of have) if (!keys.includes(k)) add(`unknown key ${k}`);
  for (const k of required) if (!Object.hasOwn(obj, k)) add(`missing key ${k}`);
  const known = have.filter((k) => keys.includes(k));
  if (known.join(",") !== keys.filter((k) => known.includes(k)).join(",")) add(`keys out of order; the order is ${keys.join(", ")}`);
}

function checkSources(ids, sourceKnown, add, { primary = null } = {}) {
  if (!Array.isArray(ids) || ids.length === 0) return add("needs at least one source");
  for (const id of ids) if (!sourceKnown(id)) add(`unknown source: ${id}`);
  if (primary && !ids.some((id) => PRIMARY_SOURCE_KINDS.includes(primary(id)?.kind))) add("confirmed needs an organizer, city or transit source");
}

// A publisher marked projected lays dates out from usual days: its pages are never evidence of a date.
function checkNotProjected(ids, what, ctx, add) {
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    if (ctx.projectedSource(id)) add(`${what} cites ${id}, whose publisher lays dates out from usual days; its dates are never evidence`);
  }
}

// A site is its host with any leading www., so the bare domain and the www one count as one site.
function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function checkRoute(route, add) {
  if (!isObj(route)) return add("route must be an object");
  if (!ROUTE_STATUSES.includes(route.status)) add("route.status is not allowed");
  const none = route.status === "none";
  const noGroup = route.group === null;
  if (none !== noGroup) add("route.group must be null exactly when route.status is none");
  if (!noGroup && !isStr(route.group)) add("route.group must be a string or null");
}

function checkFollows(follows, selfId, seriesIds, add) {
  if (follows === null) return;
  if (follows === selfId) add("follows itself");
  else if (!seriesIds.has(follows)) add(`follows unknown series: ${follows}`);
}

function checkTags(tags, add) {
  if (!Array.isArray(tags)) return add("tags must be a list");
  for (const t of tags) if (!TAGS.includes(t)) add(`unknown tag: ${t}`);
  if (tags.filter((t) => t === "day" || t === "night").length !== 1) add("needs exactly one of day or night");
}

function checkCounties(counties, region, add) {
  if (!Array.isArray(counties) || counties.length === 0) return add("counties must be a non-empty list");
  if (isObj(region) && Array.isArray(region.counties)) {
    for (const c of counties) if (!region.counties.includes(c)) add(`county not in region: ${c}`);
  }
}

// ---- the model -----------------------------------------------------------------------------------

function checkEdition(edition, out, folders = []) {
  const add = (problem) => out.push({ where: "edition", problem });
  if (!isObj(edition)) return add("must be an object");
  for (const k of EDITION_KEYS) if (!Object.hasOwn(edition, k)) add(`missing key ${k}`);
  if (!(typeof edition.storagePrefix === "string" && /^[a-z][a-z0-9-]*-$/.test(edition.storagePrefix))) {
    add("storagePrefix must be lowercase letters, digits and dashes, ending in a dash");
  }
  if (!Array.isArray(edition.calendars) || edition.calendars.length === 0 || !edition.calendars.every((c) => CALENDARS.includes(c))) {
    add("calendars must be a list of carnival and civil");
  }
  if (!Array.isArray(edition.kinds) || edition.kinds.length === 0 || !edition.kinds.every(isStr)) add("kinds must be a non-empty list");
  if (Object.hasOwn(edition, "regions")) add("regions is replaced by states");
  // The states, in page order, and the regions in each in page order: every region folder in exactly one state.
  const states = edition.states;
  if (Object.hasOwn(edition, "states")) {
    if (!Array.isArray(states) || states.length === 0) add("states must be a non-empty list");
    else {
      const STATE_KEYS = ["id", "slug", "name", "regions"];
      for (const [i, s] of states.entries()) {
        if (!isObj(s)) { add(`states[${i}] must be an object`); continue; }
        for (const k of Object.keys(s)) if (!STATE_KEYS.includes(k)) add(`states[${i}] has an unknown key ${k}`);
        if (!(isStr(s.id) && /^[a-z]{2}$/.test(s.id))) add(`states[${i}].id must be two lowercase letters`);
        if (!(isStr(s.slug) && SLUG.test(s.slug))) add(`states[${i}].slug must be lowercase letters, digits and dashes`);
        else if (RESERVED_SLUGS.includes(s.slug)) add(`states[${i}].slug ${s.slug} is a path the site uses`);
        if (!isStr(s.name)) add(`states[${i}] needs a name`);
        if (!Array.isArray(s.regions) || s.regions.length === 0 || !s.regions.every(isStr)) add(`states[${i}].regions must be a non-empty list of region ids`);
        else for (const id of s.regions) if (!folders.includes(id)) add(`states[${i}] lists ${id}, which has no folder`);
      }
      const ok = states.filter(isObj);
      for (const k of ["id", "slug"]) {
        const vals = ok.map((s) => s[k]).filter(isStr);
        for (const v of new Set(vals)) if (vals.filter((x) => x === v).length > 1) add(`state ${k} ${v} is used twice`);
      }
      const listed = ok.flatMap((s) => (Array.isArray(s.regions) ? s.regions : []));
      for (const id of folders) {
        const n = listed.filter((x) => x === id).length;
        if (n !== 1) add(`region ${id} must be in exactly one state (it is in ${n})`);
      }
    }
  }
  // Old one-segment region addresses (/coast/) and the region each now redirects to.
  if (Object.hasOwn(edition, "oldPaths")) {
    const old = edition.oldPaths;
    if (!isObj(old)) add("oldPaths must be an object");
    else for (const [slug, id] of Object.entries(old)) {
      if (!SLUG.test(slug)) add(`oldPaths ${slug} must be lowercase letters, digits and dashes`);
      if (!folders.includes(id)) add(`oldPaths ${slug} names ${id}, which has no folder`);
      if (Array.isArray(states) && states.some((s) => isObj(s) && s.slug === slug)) add(`oldPaths ${slug} is a state's address`);
    }
  }
  if (Object.hasOwn(edition, "about")) checkAbout(edition.about, add);
}

// The About page's own words (data/edition.json "about"): maker and source are a link each, promise a line,
// tip a link or null until the tip service is set up. Every address is https.
const isHttps = (v) => typeof v === "string" && /^https:\/\/[^\s/]+\S*$/.test(v);
function checkAbout(about, add) {
  if (!isObj(about)) return add("about must be an object");
  if (!isStr(about.promise)) add("about.promise must be a non-empty line");
  for (const k of ["maker", "source", "tip"]) {
    if (!Object.hasOwn(about, k)) add(`about is missing ${k}`);
    else if (k === "tip" && about.tip === null) continue;
    else if (!isObj(about[k]) || !isStr(about[k].text) || !isHttps(about[k].url)) add(`about.${k} must be ${k === "tip" ? "null or " : ""}{ text, url } with text and an https address`);
  }
}

function checkRegion(folder, r, out) {
  const where = `regions.${folder}`;
  const add = (problem) => out.push({ where, problem });
  if (!isObj(r)) return add("not an object");
  if (r.id !== folder) add("id must equal the folder");
  if (!isStr(r.name)) add("needs a name");
  if (!Array.isArray(r.counties) || r.counties.length === 0 || !r.counties.every(isStr)) add("counties must be a non-empty list of names");
  // The page's address for the region (/<slug>), its short name in sentences, the box its street
  // data is cut from [south, west, north, east], and the state file that holds it.
  if (r.slug !== undefined && !(isStr(r.slug) && SLUG.test(r.slug))) add("slug must be lowercase letters, digits and dashes");
  else if (RESERVED_SLUGS.includes(r.slug)) add(`slug ${r.slug} is a path the site uses`);
  // The state, as its postal code; an id with a state prefix (ms-coast) must name the same one.
  if (r.state !== undefined) {
    if (!(isStr(r.state) && /^[A-Z]{2}$/.test(r.state))) add("state must be two capital letters");
    else if (/^[a-z]{2}-/.test(r.id ?? "") && r.id.slice(0, 2) !== r.state.toLowerCase()) add(`state ${r.state} does not match the id prefix`);
  }
  if (r.shortName !== undefined && !isStr(r.shortName)) add("shortName must be a string");
  if (r.title !== undefined && !isStr(r.title)) add("title must be a string");
  if (r.bbox !== undefined && !validBbox(r.bbox)) add("bbox must be [south, west, north, east]");
  if (r.osm !== undefined && !(isStr(r.osm) && /^[a-z0-9-]+\.osm\.pbf$/.test(r.osm))) add("osm must be a state file name ending .osm.pbf");
  if (!Array.isArray(r.places) || !r.places.every(isStr)) add("places must be a list of names");
  else {
    if (new Set(r.places).size !== r.places.length) add("places must be unique");
    if (r.places.some((p, i) => i > 0 && r.places[i - 1] > p)) add("places must be sorted");
  }
  if (!(r.steward === null || typeof r.steward === "string")) add("steward must be null or a string");
}

// With states: each region's `state` is the state that lists it, its slug is unique within that state, and no
// state slug is also a region slug (the old one-segment region addresses redirect to the nested ones). Without
// states (test data), slugs are unique across all regions.
function checkStates(edition, folders, files, out) {
  const add = (problem) => out.push({ where: "regions", problem });
  const states = isObj(edition) && Array.isArray(edition.states) ? edition.states.filter((s) => isObj(s) && Array.isArray(s.regions)) : [];
  const slugOf = (id) => files[id]?.region?.slug ?? id;
  const twice = (ids, where) => {
    const slugs = ids.map(slugOf);
    for (const s of new Set(slugs)) if (slugs.filter((x) => x === s).length > 1) add(`slug ${s} is used twice${where}`);
  };
  if (states.length === 0) return twice(folders, "");
  for (const s of states) {
    const ids = s.regions.filter((id) => folders.includes(id));
    twice(ids, ` in ${s.name ?? s.id}`);
    for (const id of ids) {
      const code = files[id]?.region?.state;
      if (code === undefined) out.push({ where: `regions.${id}`, problem: "needs a state" });
      else if (isStr(code) && isStr(s.id) && code.toLowerCase() !== s.id) out.push({ where: `regions.${id}`, problem: `state ${code} is not ${s.id.toUpperCase()}, the state that lists it` });
    }
  }
  const regionSlugs = new Set(folders.map(slugOf));
  for (const s of states) if (regionSlugs.has(s.slug)) add(`state slug ${s.slug} is also a region slug`);
}

function checkSlot(series, add) {
  if (!CALENDARS.includes(series.calendar)) return;
  for (let y = FIRST_SEASON; y <= LAST_SEASON; y++) {
    try {
      slotDate(series, String(y));
    } catch (e) {
      return add(`slot does not resolve in ${y}: ${e.message}`);
    }
  }
}

function checkRetired(retired, sourceKnown, add) {
  if (retired === null) return;
  if (!isObj(retired)) return add("retired must be null or an object");
  for (const k of Object.keys(retired)) if (!RETIRED_KEYS.includes(k)) add(`retired has an unknown key ${k}`);
  if (!isSeason(retired.since)) add("retired.since is not four digits");
  if (!isStr(retired.note)) add("retired.note must be a non-empty string");
  if (!Array.isArray(retired.sources) || retired.sources.length === 0) add("retired needs at least one source");
  else for (const id of retired.sources) if (!sourceKnown(id)) add(`unknown source: ${id}`);
  if (!validIso(retired.checked)) add("retired.checked is not a valid ISO date");
}

function checkRun(series, season, run, i, ctx, w) {
  const add = (problem) => ctx.out.push({ where: w, problem });
  if (!isObj(run)) return add("run is not an object");
  checkKeys(run, RUN_KEYS, RUN_REQUIRED, add);
  const { state } = run;
  if (state !== undefined && !STATES.includes(state)) add("state is not cancelled, moved, postponed or not-held");
  if (state === "postponed" || state === "not-held") {
    if (run.date !== null) add(`date must be null on a ${state} run`);
    if (run.time !== null) add(`time must be null on a ${state} run`);
  } else {
    if (!validIso(run.date)) add("date is not a valid ISO date");
    if (!validTime(run.time)) add("time is not HH:MM or null");
  }
  const moves = state === "moved" || state === "postponed";
  if (moves) {
    if (!validIso(run.movedFrom)) add("movedFrom is not a valid ISO date");
    else if (run.movedFrom === run.date) add("movedFrom must differ from date");
  } else if (run.movedFrom !== undefined) add("movedFrom is allowed only on a moved or postponed run");
  if (!EVIDENCE.includes(run.evidence)) add("evidence is not confirmed or reported");
  if (!validIso(run.checked)) add("checked is not a valid ISO date");
  checkSources(run.sources, ctx.sourceKnown, add, { primary: run.evidence === "confirmed" ? (id) => own(ctx.sources, id) : null });
  checkNotProjected(run.sources, "a run", ctx, add);

  if (ctx.today && series.kind === "parade" && isRolling({ state: state ?? "scheduled" })
      && validIso(run.date) && validIso(run.checked) && run.date >= ctx.today
      && daysBetween(ctx.today, run.date) <= LOOKAHEAD_DAYS && daysBetween(run.checked, ctx.today) > STALE_DAYS) {
    const links = Array.isArray(run.sources) ? run.sources.map((id) => `${id} ${own(ctx.sources, id)?.url ?? ""}`) : [];
    const message = `${series.name} on ${run.date} was last checked ${run.checked}. Recheck ${links.join(", ")}.`;
    if (inSeason(ctx.today) && daysBetween(run.checked, ctx.today) > STALE_FAIL_DAYS) add(message);
    else ctx.warn?.(message);
  }

  // Only a written reason excuses a day that disagrees with the slot, or a second run.
  const excused = excusedBy(run.slotException);
  if (run.slotException !== undefined && !excused) add("slotException must be a non-empty reason");
  if (i > 0 && !excused) add("a second run in a season needs a slotException");
  const field = moves ? "movedFrom" : state === "not-held" ? null : "date";
  if (field && validIso(run[field]) && isSeason(season) && !excused && CALENDARS.includes(series.calendar)) {
    try {
      const expected = slotDate(series, season);
      if (expected !== run[field]) add(`${field} ${run[field]} does not match slot (${expected})`);
    } catch {
      // the slot problem is reported by the slot rule
    }
  }
}

function checkSeasons(s, where, ctx) {
  const add = (problem) => ctx.out.push({ where, problem });
  if (!isObj(s.seasons)) return add("seasons must be an object");
  for (const [season, entry] of Object.entries(s.seasons)) {
    const w = `${where}.seasons.${season}`;
    const addSeason = (problem) => ctx.out.push({ where: w, problem });
    if (!isSeason(season)) addSeason("season is not four digits");
    if (!isObj(entry)) {
      addSeason("season is not an object");
      continue;
    }
    for (const k of Object.keys(entry)) if (!SEASON_KEYS.includes(k)) addSeason(`unknown key ${k}`);
    if (entry.route !== undefined) checkRoute(entry.route, addSeason);
    if (entry.follows !== undefined) checkFollows(entry.follows, s.id, ctx.seriesIds, addSeason);
    if (!Array.isArray(entry.runs)) {
      addSeason("runs must be a list");
      continue;
    }
    if (entry.runs.length === 0 && entry.route === undefined && entry.follows === undefined) {
      addSeason("runs is empty; only a season with its own route or follows may have no run");
    }
    if (entry.runs.length > 1 && entry.runs.some((r) => isObj(r) && r.state === "not-held")) {
      addSeason("a not-held run must be the only run of its season");
    }
    entry.runs.forEach((run, i) => checkRun(s, season, run, i, ctx, `${w}.runs[${i}]`));
    if (isObj(s.retired) && isSeason(s.retired.since) && isSeason(season) && season >= s.retired.since && entry.runs.length > 0) {
      add(`retired since ${s.retired.since} but has runs written in ${season}`);
    }
  }
}

function checkSeries(s, i, folder, ctx) {
  const where = isObj(s) && isStr(s.id) ? s.id : `regions.${folder}.events[${i}]`;
  const add = (problem) => ctx.out.push({ where, problem });
  if (!isObj(s)) return add("series is not an object");
  checkKeys(s, SERIES_KEYS, SERIES_KEYS, add);

  if (!isId(s.id)) add("id must be lowercase letters, digits and hyphens");
  else if (ctx.seriesCounts.get(s.id) > 1) add("duplicate id");
  if (s.region !== folder) add(`region must equal the folder: ${folder}`);
  if (!Array.isArray(s.was) || !s.was.every(isId)) add("was must be a list of ids");
  else {
    for (const old of s.was) {
      if (ctx.seriesIds.has(old)) add(`was names a present series: ${old}`);
      if (ctx.wasCounts.get(old) > 1) add(`was ${old} is also in another series`);
    }
  }
  if (!ctx.kinds.includes(s.kind)) add(`kind ${s.kind} is not in the edition's kinds`);
  if (RESERVED_SHAPES.includes(s.shape)) add(`shape ${s.shape} is not built yet`);
  else if (s.shape !== "route") add("shape must be route");
  if (!ctx.calendars.includes(s.calendar) || !CALENDARS.includes(s.calendar)) add(`calendar ${s.calendar} is not in the edition's calendars`);
  const region = ctx.regionOf(folder);
  const places = isObj(region) && Array.isArray(region.places) ? region.places : [];
  if (!places.includes(s.place)) add(`place is not in the region's places: ${s.place}`);
  if (s.organiser !== null && !isObj(own(ctx.organisers, s.organiser))) add(`unknown organiser: ${s.organiser}`);
  checkCounties(s.counties, region, add);
  checkTags(s.tags, add);
  checkSlot(s, add);
  if (!validTime(s.usualTime)) add("usualTime is not HH:MM or null");
  checkFollows(s.follows, s.id, ctx.seriesIds, add);
  checkRoute(s.route, add);
  checkRetired(s.retired, ctx.sourceKnown, add);
  checkSeasons(s, where, ctx);
}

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

function checkNotice(n, i, folder, regionEvents, ctx, closures) {
  const where = isObj(n) && isStr(n.id) ? `notices.${n.id}` : `notices[${folder}][${i}]`;
  const add = (problem) => ctx.out.push({ where, problem });
  if (!isObj(n)) return add("notice is not an object");
  checkKeys(n, NOTICE_KEYS, NOTICE_REQUIRED, add);
  if (!isId(n.id)) add("id must be lowercase letters, digits and hyphens");
  else if (ctx.noticeCounts.get(n.id) > 1) add("duplicate id");
  if (!NOTICE_KINDS.includes(n.kind)) add("kind is not closure, bus, tow, rule or help");
  if (!isSeason(n.season)) add("season must be four digits, as a string");
  if (n.region !== folder) add(`region must equal the folder: ${folder}`);
  const region = ctx.regionOf(folder);
  const places = isObj(region) && Array.isArray(region.places) ? region.places : [];
  if (n.places !== undefined) {
    if (!Array.isArray(n.places) || n.places.length === 0) add("places must be a non-empty list");
    else {
      const seen = new Set();
      for (const p of n.places) {
        if (!places.includes(p)) add(`place is not in the region's places: ${p}`);
        if (seen.has(p)) add(`repeats place: ${p}`);
        seen.add(p);
      }
    }
  }
  if (n.events === undefined && n.places !== undefined) {
    // a notice for whole places needs no list of series
  } else if (!Array.isArray(n.events) || n.events.length === 0) {
    add(n.places === undefined ? "events must be a non-empty list" : "events must be a non-empty list when given");
  } else {
    const seen = new Set();
    for (const id of n.events) {
      if (!ctx.seriesIds.has(id)) add(`unknown event: ${id}`);
      if (seen.has(id)) add(`repeats event: ${id}`);
      seen.add(id);
    }
  }
  checkDraw(n, add, closures);
  if (!isStr(n.text) || n.text.length > NOTICE_TEXT_MAX) add(`text must be a non-empty string of at most ${NOTICE_TEXT_MAX} characters`);
  checkSources(n.sources, ctx.sourceKnown, add);
  checkNotProjected(n.sources, "a notice", ctx, add);
  if (!validIso(n.checked)) add("checked is not a valid ISO date");
  if (n.time === undefined) return;
  if (n.kind !== "closure") return add("time is allowed only on a closure");
  if (!validTime(n.time)) return add("time is not HH:MM or null");
  if (n.time === null || !isSeason(n.season)) return;
  for (const id of noticeEvents(n, regionEvents)) {
    const s = ctx.seriesById.get(id);
    if (!s) continue;
    let occurrences = [];
    try {
      occurrences = runs(s, n.season);
    } catch {
      // a bad slot or season is reported by the series rules
    }
    const start = occurrences.filter((o) => o.state !== "not-held").map((o) => o.time ?? s.usualTime).find((t) => typeof t === "string" && validTime(t) && n.time > t);
    if (start) add(`closure time ${n.time} is later than the start ${start} for ${id}`);
  }
}

// Krewe cards and places open during the parade: sent in by the krewe or the business, approved by
// hand, each for one season.
const CARD_TEXT = { theme: 80, signatureThrow: 80, join: 200 };
const PLACE_OFFER_IDS = PLACE_OFFERS.map((o) => o.id);

function checkSubmitted(cards, businesses, ctx) {
  const common = (e, add) => {
    if (!isSeason(e.season)) add("season must be four digits, as a string");
    checkSources(e.sources, ctx.sourceKnown, add);
    if (!validIso(e.checked)) add("checked is not a valid ISO date");
  };
  const seen = new Set();
  cards.forEach((c, i) => {
    const where = isObj(c) && isStr(c.event) ? `kreweCards.${c.event}.${c.season}` : `kreweCards[${i}]`;
    const add = (problem) => ctx.out.push({ where, problem });
    if (!isObj(c)) return add("card is not an object");
    if (!ctx.seriesIds.has(c.event)) add(`unknown event: ${c.event}`);
    if (seen.has(`${c.event}|${c.season}`)) add("a second card for the same series and season");
    seen.add(`${c.event}|${c.season}`);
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
  const counts = new Map();
  for (const p of businesses) if (isObj(p) && typeof p.id === "string") counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
  businesses.forEach((p, i) => {
    const where = isObj(p) && isStr(p.id) ? `openDuring.${p.id}` : `openDuring[${i}]`;
    const add = (problem) => ctx.out.push({ where, problem });
    if (!isObj(p)) return add("business is not an object");
    if (!isId(p.id)) add("id must be lowercase letters, digits and hyphens");
    else if (counts.get(p.id) > 1) add("duplicate id");
    if (!isStr(p.name) || p.name.length > 80) add("name must be a non-empty string of at most 80 characters");
    if (!isStr(p.where) || p.where.length > 120) add("where must be a non-empty string of at most 120 characters");
    if (p.hours !== undefined && (!isStr(p.hours) || p.hours.length > 80)) add("hours must be a non-empty string of at most 80 characters");
    if (!Array.isArray(p.events) || p.events.length === 0) add("events must be a non-empty list");
    else for (const id of p.events) if (!ctx.seriesIds.has(id)) add(`unknown event: ${id}`);
    if (!Array.isArray(p.offers) || p.offers.length === 0) add("offers must be a non-empty list");
    else for (const o of p.offers) if (!PLACE_OFFER_IDS.includes(o)) add(`unknown offer: ${o}`);
    common(p, add);
  });
}

const byKindThenId = (a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// The ledger of ids: every id the data holds has an entry of its kind, and every entry resolves.
function checkIds(ids, present, wasIds, out) {
  const add = (problem, where = "ids") => out.push({ where, problem });
  if (ids === null || ids === undefined) return add("data/ids.json is missing");
  if (!Array.isArray(ids)) return add("must be a list");
  const listed = new Set();
  let sorted = true;
  ids.forEach((e, i) => {
    const where = `ids[${i}]`;
    const addAt = (problem) => add(problem, where);
    if (!isObj(e)) return addAt("entry is not an object");
    for (const k of Object.keys(e)) if (!ID_KEYS.includes(k)) addAt(`unknown key ${k}`);
    if (!ID_KINDS.includes(e.kind)) addAt(`kind is not one of ${ID_KINDS.join(", ")}`);
    if (!isStr(e.id)) addAt("id must be a non-empty string");
    if (!validIso(e.appeared)) addAt("appeared is not a valid ISO date");
    if (e.gone !== undefined) {
      if (!GONE_KINDS.includes(e.kind)) addAt("gone is allowed only for notice and source");
      else if (!validIso(e.gone)) addAt("gone is not a valid ISO date");
    }
    if (e.resolves !== undefined && !isStr(e.resolves)) addAt("resolves must be a non-empty string");
    const key = `${e.kind} ${e.id}`;
    if (listed.has(key)) addAt(`${key} is listed twice`);
    listed.add(key);
    if (i > 0 && isObj(ids[i - 1]) && byKindThenId(ids[i - 1], e) > 0) sorted = false;
    if (!ID_KINDS.includes(e.kind) || !isStr(e.id)) return;
    const here = present.get(e.kind);
    const resolves = here.has(e.id) || (e.kind === "series" && wasIds.has(e.id)) || (isStr(e.resolves) && here.has(e.resolves)) ||
      (e.gone !== undefined && GONE_KINDS.includes(e.kind));
    if (!resolves) addAt(`${key} does not resolve`);
  });
  if (!sorted) add("not sorted by kind, then id");
  for (const [kind, set] of present) for (const id of set) if (!listed.has(`${kind} ${id}`)) add(`${kind} ${id} has no entry`);
}

// The season ledger: one JSON object per line, append-only, in `at` order.
function checkSeasonLedger(name, text, ledgerIds, sourceKnown, out) {
  const file = `data/ledger/${name}.jsonl`;
  if (!isSeason(name)) out.push({ where: file, problem: "file name is not a four-digit season" });
  if (typeof text !== "string") return out.push({ where: file, problem: "is not text" });
  const body = lf(text);
  if (body !== "" && !body.endsWith("\n")) out.push({ where: file, problem: "does not end with a newline" });
  const lines = body === "" ? [] : body.split("\n");
  if (lines.at(-1) === "") lines.pop();
  let before = null;
  lines.forEach((raw, i) => {
    const where = `${file}:${i + 1}`;
    const add = (problem) => out.push({ where, problem });
    let l;
    try {
      l = JSON.parse(raw);
    } catch {
      l = undefined;
    }
    if (!isObj(l)) return add("is not one JSON object");
    if (Object.keys(l).join(",") !== LEDGER_KEYS.join(",")) add(`keys must be exactly ${LEDGER_KEYS.join(", ")}, in that order`);
    const at = typeof l.at === "string" && ISO_TIME.test(l.at) ? Date.parse(l.at) : NaN;
    if (Number.isNaN(at)) add("at is not an ISO time");
    else {
      if (before !== null && at < before) add("at is earlier than the line above");
      before = at;
    }
    if (!LEDGER_KINDS.includes(l.kind)) add("kind is not series, group or notice");
    else if (!ledgerIds.has(`${l.kind} ${l.id}`)) add(`${l.kind} ${l.id} has no entry in data/ids.json`);
    if (!isStr(l.field)) add("field must be a non-empty string");
    if (!isStr(l.by)) add("by must be a non-empty string");
    if (!Array.isArray(l.sources) || !l.sources.every((s) => typeof s === "string")) add("sources must be a list of source ids");
    else for (const s of l.sources) if (!sourceKnown(s)) add(`unknown source: ${s}`);
  });
}

const WATCH_KEYS = ["key", "source", "url", "changed", "words"];
const WATCH_WORDS = ["changed", "cancel"];

// data/watch.json, written by the source watcher: each note names a known series, a date and a known source.
function checkWatch(watch, seriesById, sourceKnown, out) {
  const add = (where, problem) => out.push({ where: `data/watch.json${where}`, problem });
  if (!isObj(watch)) return add("", "must be an object");
  if (Object.keys(watch).join(",") !== "version,generated,notes") add("", "keys must be exactly version, generated, notes, in that order");
  if (watch.version !== 1) add("", "version must be 1");
  if (watch.generated !== null && !(typeof watch.generated === "string" && ISO_TIME.test(watch.generated))) add("", "generated must be an ISO time or null");
  if (!Array.isArray(watch.notes)) return add("", "notes must be a list");
  watch.notes.forEach((n, i) => {
    const at = `.notes[${i}]`;
    if (!isObj(n)) return add(at, "not an object");
    if (Object.keys(n).join(",") !== WATCH_KEYS.join(",")) add(at, `keys must be exactly ${WATCH_KEYS.join(", ")}, in that order`);
    // A known series and a real date, not a held run: a run moved after its note must not fail a data change.
    const cut = typeof n.key === "string" ? n.key.lastIndexOf("@") : -1;
    if (cut <= 0 || !validIso(n.key.slice(cut + 1))) add(at, `key must be <series id>@YYYY-MM-DD: ${JSON.stringify(n.key)}`);
    else if (!seriesById.has(n.key.slice(0, cut))) add(at, `unknown series: ${n.key}`);
    if (!sourceKnown(n.source)) add(at, `unknown source: ${n.source}`);
    if (typeof n.url !== "string" || !n.url.startsWith("https://")) add(at, "url must start with https://");
    if (!validIso(n.changed)) add(at, "changed must be a date, YYYY-MM-DD");
    if (!WATCH_WORDS.includes(n.words)) add(at, `words must be ${WATCH_WORDS.join(" or ")}`);
  });
}

function checkLayout(texts, out) {
  for (const [path, text] of Object.entries(texts)) {
    let value;
    try {
      value = JSON.parse(lf(text));
    } catch (e) {
      out.push({ where: path, problem: `is not JSON: ${e.message}` });
      continue;
    }
    if (formatJson(value) !== lf(text)) out.push({ where: path, problem: "not in the canonical layout; run node scripts/format-data.mjs" });
  }
}

function checkHistory(history, groupIds, out) {
  for (const [name, file] of Object.entries(history)) {
    const add = (problem) => out.push({ where: `routes/history/${name}.geojson`, problem });
    const m = /^([a-z0-9-]+)\.(\d{4})$/.exec(name);
    if (!m) {
      add("name must be <group>.<season>");
      continue;
    }
    const [, group, season] = m;
    if (!groupIds.has(group)) add(`group ${group} has no entry in data/ids.json`);
    if (file?.properties?.year !== Number(season)) add(`properties.year must be ${season}`);
    checkLine(file?.geometry?.coordinates, add);
  }
}

export function checkData(model, opts = {}) {
  const { routeDefs, routeFiles, driveTimes, closures, history, seasonLedgers } = opts;
  if (!isObj(model)) return [{ where: "model", problem: "is not an object" }];
  const out = [];
  checkEdition(model.edition, out, isObj(model.regions) ? Object.keys(model.regions) : []);
  if (!isObj(model.publishers)) out.push({ where: "publishers", problem: "must be an object" });
  if (!isObj(model.organisers)) out.push({ where: "organisers", problem: "must be an object" });
  if (!isObj(model.regions)) {
    out.push({ where: "regions", problem: "must be an object" });
    return out;
  }

  // Each region folder's files, with junk replaced by empty lists so the rules below never throw.
  const folders = Object.keys(model.regions).sort();
  const files = {};
  for (const id of folders) {
    const r = model.regions[id];
    if (!isObj(r)) {
      out.push({ where: `regions.${id}`, problem: "not an object" });
      files[id] = { region: null, events: [], notices: [], sources: {}, submitted: null };
      continue;
    }
    const list = (v, name) => {
      if (Array.isArray(v)) return v;
      out.push({ where: `${name} (${id})`, problem: "must be a list" });
      return [];
    };
    if (!isObj(r.sources)) out.push({ where: `sources (${id})`, problem: "must be an object" });
    files[id] = {
      region: r.region, events: list(r.events, "events"), notices: list(r.notices, "notices"),
      sources: isObj(r.sources) ? r.sources : {}, submitted: r.submitted ?? null,
    };
  }

  for (const id of folders) if (isObj(model.regions[id])) checkRegion(id, files[id].region, out);
  checkStates(model.edition, folders, files, out);

  // Each projected publisher's site, by host; a source on that site must name it.
  const projectedSites = new Map();
  for (const [id, p] of Object.entries(isObj(model.publishers) ? model.publishers : {})) {
    const site = isObj(p) && p.projected === true ? siteOf(p.url) : null;
    if (site) projectedSites.set(site, id);
  }

  // Sources: one region each; flat for lookups.
  const sources = {};
  const sourceHome = new Map();
  for (const id of folders) {
    for (const [sid, s] of Object.entries(files[id].sources)) {
      const where = `sources.${sid}`;
      if (sourceHome.has(sid)) out.push({ where, problem: `is in two regions: ${sourceHome.get(sid)}, ${id}` });
      else sourceHome.set(sid, id);
      sources[sid] = s;
      if (!isObj(s)) {
        out.push({ where, problem: "not an object" });
        continue;
      }
      if (!isStr(s.name)) out.push({ where, problem: "needs a name" });
      if (!SOURCE_KINDS.includes(s.kind)) out.push({ where, problem: "kind is not allowed" });
      if (typeof s.url !== "string" || !s.url.startsWith("https://")) out.push({ where, problem: "url must start with https://" });
      if (!isObj(own(model.publishers, s.publisher))) out.push({ where, problem: `unknown publisher: ${s.publisher}` });
      const site = typeof s.url === "string" ? siteOf(s.url) : null;
      if (site && projectedSites.has(site) && s.publisher !== projectedSites.get(site)) out.push({ where, problem: `${sid} is on ${site} and must name that publisher` });
    }
  }
  const sourceKnown = (id) => isObj(own(sources, id));
  for (const [id, p] of Object.entries(isObj(model.publishers) ? model.publishers : {})) {
    const where = `publishers.${id}`;
    if (!isObj(p)) {
      out.push({ where, problem: "not an object" });
      continue;
    }
    if (!isStr(p.name)) out.push({ where, problem: "needs a name" });
    if (typeof p.url !== "string" || !p.url.startsWith("https://")) out.push({ where, problem: "url must start with https://" });
    if (p.projected !== undefined && p.projected !== true) out.push({ where, problem: "projected must be true when given" });
  }
  for (const [id, o] of Object.entries(isObj(model.organisers) ? model.organisers : {})) {
    if (!isObj(o) || !isStr(o.name)) out.push({ where: `organisers.${id}`, problem: "needs a name" });
  }

  const allSeries = folders.flatMap((id) => files[id].events.filter(isObj).map((s) => ({ s, folder: id })));
  const count = (keys) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  const ctx = {
    out, sources, sourceKnown,
    // Only the shipping check supplies a day. Data edits and historical checks stay reproducible.
    today: opts.today, warn: opts.warn,
    projectedSource: (id) => {
      const publisher = own(sources, id)?.publisher;
      return typeof publisher === "string" && isObj(own(model.publishers, publisher)) && own(model.publishers, publisher).projected === true;
    },
    organisers: model.organisers,
    kinds: Array.isArray(model.edition?.kinds) ? model.edition.kinds : [],
    calendars: Array.isArray(model.edition?.calendars) ? model.edition.calendars : [],
    regionOf: (id) => files[id]?.region,
    seriesIds: new Set(allSeries.map(({ s }) => s.id).filter((v) => typeof v === "string")),
    seriesById: new Map(allSeries.filter(({ s }) => typeof s.id === "string").map(({ s }) => [s.id, s])),
    seriesCounts: count(allSeries.map(({ s }) => s.id).filter((v) => typeof v === "string")),
    wasCounts: count(allSeries.flatMap(({ s }) => (Array.isArray(s.was) ? [...new Set(s.was)] : []))),
    noticeCounts: count(folders.flatMap((id) => files[id].notices.filter(isObj).map((n) => n.id)).filter((v) => typeof v === "string")),
  };

  for (const id of folders) files[id].events.forEach((s, i) => checkSeries(s, i, id, ctx));
  for (const id of folders) {
    const regionEvents = files[id].events.filter(isObj);
    files[id].notices.forEach((n, i) => checkNotice(n, i, id, regionEvents, ctx, closures));
  }

  const cards = [];
  const businesses = [];
  for (const id of folders) {
    const sub = files[id].submitted;
    if (sub === null) continue;
    if (!isObj(sub)) {
      out.push({ where: `submitted (${id})`, problem: "must be an object" });
      continue;
    }
    if (sub.kreweCards !== undefined && !Array.isArray(sub.kreweCards)) out.push({ where: "kreweCards", problem: "must be a list" });
    else cards.push(...(sub.kreweCards ?? []));
    if (sub.openDuring !== undefined && !Array.isArray(sub.openDuring)) out.push({ where: "openDuring", problem: "must be a list" });
    else businesses.push(...(sub.openDuring ?? []));
  }
  checkSubmitted(cards, businesses, ctx);

  // Stray text: series are reported under their id, everything else under its path.
  strayText(model.edition, "edition", out);
  for (const id of folders) {
    strayText(files[id].region, `regions.${id}`, out);
    strayText(files[id].sources, "sources", out);
    for (const s of files[id].events) if (isObj(s)) strayText(s, isStr(s.id) ? s.id : `regions.${id}.events`, out);
    for (const n of files[id].notices) if (isObj(n)) strayText(n, `notices.${n.id}`, out);
  }
  strayText(model.publishers, "publishers", out);
  strayText(model.organisers, "organisers", out);
  strayText(cards, "kreweCards", out);
  strayText(businesses, "openDuring", out);

  // Every id the data holds, by kind, for the ledger of ids.
  const present = new Map(ID_KINDS.map((k) => [k, new Set()]));
  const put = (kind, id) => { if (typeof id === "string" && id) present.get(kind).add(id); };
  for (const id of folders) {
    put("region", id);
    for (const sid of Object.keys(files[id].sources)) put("source", sid);
    for (const n of files[id].notices) if (isObj(n)) put("notice", n.id);
  }
  for (const { s } of allSeries) {
    put("series", s.id);
    put("group", s.route?.group);
    if (isObj(s.seasons)) for (const season of Object.values(s.seasons)) put("group", season?.route?.group);
  }
  for (const id of Object.keys(isObj(model.publishers) ? model.publishers : {})) put("publisher", id);
  for (const id of Object.keys(isObj(model.organisers) ? model.organisers : {})) put("organiser", id);
  const wasIds = new Set(allSeries.flatMap(({ s }) => (Array.isArray(s.was) ? s.was : [])));
  checkIds(model.ids, present, wasIds, out);
  const ledgerIds = new Set((Array.isArray(model.ids) ? model.ids : []).filter(isObj).map((e) => `${e.kind} ${e.id}`));

  for (const [name, text] of Object.entries(isObj(seasonLedgers) ? seasonLedgers : {})) checkSeasonLedger(name, text, ledgerIds, sourceKnown, out);
  if (opts.watch !== undefined) checkWatch(opts.watch, ctx.seriesById, sourceKnown, out);
  checkLayout(isObj(opts.texts) ? opts.texts : isObj(model.texts) ? model.texts : {}, out);
  if (isObj(history)) {
    const groups = new Set([...ledgerIds].filter((k) => k.startsWith("group ")).map((k) => k.slice("group ".length)));
    checkHistory(history, groups, out);
  }

  const uses = [];
  for (const { s } of allSeries) {
    const where = isStr(s.id) ? s.id : "events";
    uses.push({ where, route: s.route });
    if (isObj(s.seasons)) for (const season of Object.values(s.seasons)) if (isObj(season) && season.route !== undefined) uses.push({ where, route: season.route });
  }
  if (isObj(routeDefs)) {
    checkRouteDefs(uses, sourceKnown, routeDefs, out);
    if (isObj(routeFiles)) checkRouteFiles(routeDefs, routeFiles, out);
  }
  if (driveTimes !== undefined) checkDriveTimes(allSeries.map(({ s, folder }) => ({ region: folder, place: s.place })), driveTimes, out);
  return out;
}

// ---- the route, boxed-in, lot and drive-time files -------------------------------------------------------

const validBbox = (b) =>
  Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number" && Number.isFinite(n)) &&
  b[0] < b[2] && b[1] < b[3];

const isPoint = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]);

// A traced line: at least two [lon, lat] points, between 0.1 and 10 miles long. True when well formed.
function checkLine(coords, add) {
  if (!Array.isArray(coords) || coords.length < 2) {
    add("line needs at least two points");
    return false;
  }
  if (!coords.every(isPoint)) {
    add("every coordinate must be a [lon, lat] pair of numbers");
    return false;
  }
  const miles = lengthMiles(coords);
  if (!(miles >= 0.1 && miles <= 10)) add(`length ${miles.toFixed(2)} miles is not between 0.1 and 10`);
  return true;
}

// The route definitions against the routes the data uses: [{ where, route }].
function checkRouteDefs(uses, sourceKnown, routeDefs, out) {
  const routes = isObj(routeDefs?.routes) ? routeDefs.routes : {};
  const pending = isObj(routeDefs?.pending) ? routeDefs.pending : {};
  const used = new Set();
  for (const { where, route } of uses) {
    const g = isObj(route) ? route.group : null;
    if (!isStr(g)) continue;
    used.add(g);
    if (route.status === "map-seen" && !Object.hasOwn(routes, g) && !Object.hasOwn(pending, g)) {
      out.push({ where, problem: `no route definition for group ${g}` });
    }
  }
  for (const [group, def] of Object.entries(routes)) {
    const add = (problem) => out.push({ where: `route-defs.${group}`, problem });
    if (!used.has(group)) add("group is not used by any series");
    if (!isObj(def)) {
      add("definition is not an object");
      continue;
    }
    if (!validBbox(def.bbox)) add("bbox must be [south, west, north, east] with south < north and west < east");
    if (!isObj(def.start)) add("needs a start");
    if (!Array.isArray(def.legs) || def.legs.length === 0) add("needs at least one leg");
    if (!REVIEW_STATES.includes(def.review)) add("review is not allowed");
    const ids = def["read from"];
    if (!Array.isArray(ids)) add("read from must be a list of source ids");
    else for (const id of ids) if (!sourceKnown(id)) add(`unknown source: ${id}`);
  }
}

// The boxed-in streets on a traced route, when it has any.
function checkBoxedIn(area, add) {
  if (!isObj(area)) return add("boxedIn must be an object");
  if (!REVIEW_STATES.includes(area.review)) add("boxedIn review is not allowed");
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
  const good = (l) => isObj(l) && isPoint(l.at) && Number.isFinite(l.metres) && l.metres > 0;
  if (!Array.isArray(area.list) || area.list.length === 0 || !area.list.every(good)) {
    add("lots list must be a non-empty list of lots with an [lon, lat] at and metres above 0");
  }
}

// Each traced file against its definition.
function checkRouteFiles(routeDefs, routeFiles, out) {
  const routes = isObj(routeDefs?.routes) ? routeDefs.routes : {};
  for (const [group, file] of Object.entries(routeFiles)) {
    const add = (problem) => out.push({ where: `routes.${group}`, problem });
    const def = own(routes, group);
    if (!isObj(def)) add("no definition for this route file");
    else if (file?.properties?.defHash !== defHash(def)) add("stale, run trace-routes");
    const coords = file?.geometry?.coordinates;
    if (!checkLine(coords, add)) continue;
    if (isObj(def) && validBbox(def.bbox)) {
      const [s, w, n, e] = def.bbox;
      if (coords.some((c) => !(c[0] >= w && c[0] <= e && c[1] >= s && c[1] <= n))) add("a point lies outside the bbox");
    }
    const { worked, defHash: traced } = file.properties ?? {};
    for (const [layer, script] of [["boxedIn", "build-boxed-in"], ["lots", "build-lots"], ["sitDown", "build-sit-down"]]) {
      if (worked?.[layer] !== traced) add(`${layer} not worked out for this line, run ${script}`);
    }
    if (file.properties?.boxedIn !== undefined) checkBoxedIn(file.properties.boxedIn, add);
    if (file.properties?.lots !== undefined) checkLots(file.properties.lots, add);
  }
}

// Every pair of distinct towns in the same region has an entry, and every entry has positive
// numbers. `places`: [{ region, place }].
function checkDriveTimes(places, driveTimes, out) {
  const add = (where, problem) => out.push({ where, problem });
  if (!isObj(driveTimes) || !isObj(driveTimes.pairs)) return add("drive-times", "needs a pairs object");
  const positive = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
  for (const [key, e] of Object.entries(driveTimes.pairs)) {
    if (!isObj(e) || !positive(e.miles) || !positive(e.minutes)) add(`drive-times.pairs.${key}`, "miles and minutes must be positive numbers");
  }
  const named = places.filter((p) => isStr(p.place));
  for (const region of new Set(named.map((p) => p.region))) {
    const towns = [...new Set(named.filter((p) => p.region === region).map((p) => townOf(p.place)))].sort();
    for (let i = 0; i < towns.length; i++) {
      for (let j = i + 1; j < towns.length; j++) {
        const key = `${towns[i]}|${towns[j]}`;
        if (own(driveTimes.pairs, key) === undefined) add("drive-times.pairs", `missing pair ${key}`);
      }
    }
  }
}
