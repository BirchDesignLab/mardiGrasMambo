// Builders for small models in shapes S1 to S4. Each returns a fresh object; `over` replaces fields,
// and a field set to undefined is dropped. Keys come out in the order the shapes give.
const SERIES_KEYS = ["id", "was", "kind", "shape", "calendar", "name", "region", "place", "counties", "organiser", "tags", "slot", "usualTime", "route", "follows", "retired", "seasons"];
const RUN_KEYS = ["date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note", "slotException"];
const NOTICE_KEYS = ["id", "kind", "region", "season", "events", "places", "time", "draw", "text", "sources", "checked"];
const SOURCE_KEYS = ["name", "kind", "url", "publisher"];
const REGION_KEYS = ["id", "slug", "state", "name", "shortName", "title", "counties", "bbox", "osm", "places", "steward"];

function ordered(keys, value) {
  const out = {};
  for (const k of [...keys, ...Object.keys(value).filter((k) => !keys.includes(k))]) {
    if (value[k] !== undefined) out[k] = structuredClone(value[k]);
  }
  return out;
}

// Fat Tuesday 2027 is Feb 9, so the default slot (three days before) is Sat, Feb 6.
export const run = (over = {}) => ordered(RUN_KEYS, {
  date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["org"], checked: "2026-11-23", ...over,
});

export const series = (over = {}) => ordered(SERIES_KEYS, {
  id: "p1", was: [], kind: "parade", shape: "route", calendar: "carnival", name: "Parade one", region: "r", place: "Town",
  counties: ["A"], organiser: null, tags: ["day"], slot: { type: "offset", days: -3 }, usualTime: "12:00",
  route: { status: "none", group: null, note: "" }, follows: null, retired: null, seasons: { 2027: { runs: [run()] } }, ...over,
});

export const notice = (over = {}) => ordered(NOTICE_KEYS, {
  id: "n1", kind: "closure", region: "r", season: "2027", events: ["p1"], time: "10:00", text: "The route closes.",
  sources: ["org"], checked: "2026-11-23", ...over,
});

export const source = (over = {}) => ordered(SOURCE_KEYS, {
  name: "Org", kind: "organiser", url: "https://example.org/", publisher: "example", ...over,
});

export const region = (over = {}) => ordered(REGION_KEYS, {
  id: "r", slug: "r", name: "Region", shortName: "the Region", title: "Every parade in Region", counties: ["A", "B"],
  bbox: [30.1, -89.75, 30.75, -88.35], osm: "mississippi-latest.osm.pbf", places: undefined, steward: null, ...over,
});

const STATE_NAMES = { la: ["louisiana", "Louisiana"], ms: ["mississippi", "Mississippi"], al: ["alabama", "Alabama"] };

export const edition = (over = {}) => ({
  name: "Mardi Gras Mambo", shortName: "Mambo", tagline: "Every parade on one page.", origin: "https://example.test",
  live: null, corrections: null, turnstileSiteKey: null, timeZone: "America/Chicago", storagePrefix: "mambo-",
  calendars: ["carnival", "civil"], kinds: ["parade"], ...over,
});

const defaultSources = () => ({
  org: source(),
  news: source({ name: "News", kind: "news", url: "https://example.com/" }),
});

const byKindThenId = (a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Adds one entry to the model's ledger of ids, keeping its order.
export function addId(m, entry) {
  m.ids.push(entry);
  m.ids.sort(byKindThenId);
  return m;
}

// Every id the model holds, appeared on one date: a ledger that resolves by construction.
export function idsOf(m, appeared = "2026-11-23") {
  const ids = [];
  const add = (kind, id) => { if (typeof id === "string" && !ids.some((e) => e.kind === kind && e.id === id)) ids.push({ kind, id, appeared }); };
  for (const [rid, r] of Object.entries(m.regions)) {
    add("region", rid);
    for (const sid of Object.keys(r.sources)) add("source", sid);
    for (const e of r.events) {
      add("series", e.id);
      add("group", e.route?.group);
      for (const s of Object.values(e.seasons ?? {})) add("group", s?.route?.group);
    }
    for (const n of r.notices) add("notice", n.id);
  }
  for (const id of Object.keys(m.publishers)) add("publisher", id);
  for (const id of Object.keys(m.organisers)) add("organiser", id);
  return ids.sort(byKindThenId);
}

// A model as readModel gives it. Events and notices go to the region they name; sources and
// submissions to the first region. A region's `places`, when not given, are the towns its series
// and notices use. `ids` defaults to a ledger holding every id.
export function model({
  events = [series()], notices = [], sources = defaultSources(), publishers = { example: { name: "Example", url: "https://example.org" } },
  organisers = { "krewe-one": { name: "Krewe One" } }, regions = [region()], edition: ed = edition(), ids, submitted = null,
} = {}) {
  const out = { edition: structuredClone(ed), regions: {}, publishers: structuredClone(publishers), organisers: structuredClone(organisers), ids: null, texts: {} };
  // States, unless the edition gives them: each region in the state its id starts with (la-, ms-, al-), else
  // Mississippi, in the edition's `regions` order when it gives one (that key is then dropped), else as given.
  const codeOf = (r) => r.state ?? (/^([a-z]{2})-/.exec(r.id)?.[1] ?? "ms").toUpperCase();
  if (!Object.hasOwn(out.edition, "states")) {
    const order = out.edition.regions ?? regions.map((r) => r.id);
    delete out.edition.regions;
    const states = [];
    for (const id of order) {
      const r = regions.find((x) => x.id === id);
      const code = (r ? codeOf(r) : "MS").toLowerCase();
      let s = states.find((x) => x.id === code);
      if (!s) states.push((s = { id: code, slug: STATE_NAMES[code]?.[0] ?? code, name: STATE_NAMES[code]?.[1] ?? code, regions: [] }));
      s.regions.push(id);
    }
    out.edition.states = states;
  }
  const list = [...regions].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const r of list) out.regions[r.id] = { region: ordered(REGION_KEYS, { ...structuredClone(r), state: codeOf(r) }), events: [], notices: [], sources: {}, submitted: null };
  const home = (id) => {
    if (!out.regions[id]) throw new Error(`the builder has no region ${id}`);
    return out.regions[id];
  };
  for (const e of events) home(e.region).events.push(structuredClone(e));
  for (const n of notices) home(n.region).notices.push(structuredClone(n));
  const first = out.regions[list[0].id];
  first.sources = structuredClone(sources);
  first.submitted = submitted && structuredClone(submitted);
  for (const r of Object.values(out.regions)) {
    if (r.region.places !== undefined) continue;
    const towns = new Set([...r.events.map((e) => e.place), ...r.notices.flatMap((n) => n.places ?? [])].filter((t) => typeof t === "string"));
    r.region = ordered(REGION_KEYS, { ...r.region, places: [...towns].sort() });
  }
  out.ids = ids === undefined ? idsOf(out) : structuredClone(ids);
  return out;
}
