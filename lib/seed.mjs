// Seeding: new series from the published schedules, so a region can be filled without typing.
// A dated candidate that matches no series becomes a series in the S3 template with its region,
// town, county, slot (from the date), usual time, the series it follows, and day or night. No run
// is written here: the agreement rules (lib/agree.mjs) add those afterwards from the same reading,
// with all their checks. A new town joins its region's `places`, and each new id the ids ledger.
// Only sources marked `seed` in lib/parsers/index.mjs seed, lowest number first, so the list with
// the cleanest names and places sets the series and the others match into it.
//
// data/seed.json is the hand-kept part: which place a source writes is in which town and county
// (a place not listed is held, never guessed), names to skip, separate parades, and spellings to fix.
// Pure: the model passed in is not touched.
import { fatTuesday } from "./calendars/carnival.mjs";
import { daysBetween } from "./calendars/dates.mjs";
import { addEvent, appendIds, flat } from "./data-files.mjs";
import { seasonOf } from "./occurrences.mjs";
import { buildIndex, matchName, nearNames, nearWhy, normaliseName } from "./parsers/match.mjs";
import { strengthOf } from "./agree.mjs";

// A parade that starts at 4 pm or later rolls mostly after dark in carnival season.
const NIGHT_FROM = "16:00";

// The slot a date implies: Twelfth Night parades keep January 6; the rest count from Fat Tuesday.
export function slotFor(date) {
  const [, m, d] = date.split("-").map(Number);
  if (m === 1 && d === 6) return { type: "date", month: 1, day: 6 };
  return { type: "offset", days: daysBetween(fatTuesday(seasonOf(date)), date) };
}

export function slugOf(name) {
  return String(name)
    .replace(/ə/g, "e")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’.]/g, "")
    .replace(/\bparade\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^the-/, "");
}

// The house style for a parade's title: "Order of Inca parade".
export function displayName(name) {
  const n = String(name).trim();
  if (/\bparade\b/i.test(n)) return n.replace(/\bparade\b/i, "parade");
  if (/\b(motorcade|marchers|pawrade)\b/i.test(n)) return n;
  return `${n} parade`;
}

const routeNote = (route) => (route ? `${/^[A-Z]$/.test(route) ? `Route ${route}` : `The ${route} route`} on the published schedule. Not drawn here yet.` : "No route published yet.");

export function seedParades({ model: input, results, seed, aliases = {}, read }) {
  const model = structuredClone(input);
  const added = [];
  const held = [];
  const events = () => flat(model).events;
  // An id the ledger once held is never given to another series.
  const ids = new Set([...events().map((p) => p.id), ...(model.ids ?? []).filter((e) => e.kind === "series").map((e) => e.id)]);
  const readings = results.filter((r) => r.state === "read");
  const seeders = readings.filter((r) => r.seed).sort((a, b) => a.seed - b.seed);
  const fixName = (n) => seed.names?.[n] ?? n;

  for (const r of seeders) {
    const towns = seed.towns?.[r.region] ?? {};
    const region = model.regions[r.region]?.region;
    // A schedule names each parade once, so its entries are matched only against the parades that
    // were in before it, and against each other by exact name. Matching against the ones it has
    // just added would take "Conde Explorers" for "Conde Cavaliers" by their shared word.
    const before = buildIndex(flat(model), aliases);
    const batch = new Set();
    for (const c of r.candidates ?? []) {
      if (!c.date) continue;
      const name = fixName(c.name);
      if ((seed.skip ?? []).includes(name)) continue;
      const key = normaliseName(name);
      if (batch.has(key)) continue;
      const m = matchName(name, r.region, before);
      if (m.id || m.ids) continue;
      if (m.ambiguous) {
        held.push({ source: r.id, name, why: `more than one parade fits: ${m.ambiguous.join(", ")}` });
        continue;
      }
      const near = seed.distinct?.includes(key) ? [] : nearNames(name, r.region, before);
      if (near.length) {
        held.push({ source: r.id, name, why: nearWhy(near, r.region, before) });
        continue;
      }
      const town = towns[c.place];
      if (!town) {
        held.push({ source: r.id, name, why: `the place "${c.place ?? ""}" is not in data/seed.json` });
        continue;
      }
      if (!region?.counties.includes(town.county)) {
        held.push({ source: r.id, name, why: `${town.county} is not in the region's counties` });
        continue;
      }
      let id = slugOf(name);
      if (ids.has(id)) id = `${id}-${region.slug}`;
      if (!id || ids.has(id)) {
        held.push({ source: r.id, name, why: `no free id (${id})` });
        continue;
      }
      addEvent(model, {
        id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: displayName(name), region: r.region,
        place: town.city, counties: [town.county], organiser: null, tags: [], slot: slotFor(c.date), usualTime: c.time ?? null,
        route: { status: "none", group: null, note: routeNote(null) }, follows: null, retired: null, seasons: {},
      });
      if (!region.places.includes(town.city)) region.places = [...region.places, town.city].sort();
      appendIds(model, [{ kind: "series", id }], read);
      ids.add(id);
      batch.add(key);
      added.push({ id, source: r.id, name });
    }
  }

  // What every source says about the new parades: the parade each follows, the usual time and the
  // route, each from the strongest source that gives one, the newest season first.
  const index = buildIndex(flat(model), aliases);
  const fresh = new Map(added.map((a) => [a.id, events().find((p) => p.id === a.id)]));
  const best = new Map();
  for (const r of readings) {
    const weight = strengthOf(r);
    for (const c of r.candidates ?? []) {
      if (!c.date) continue;
      const m = matchName(fixName(c.name), r.region, index);
      if (!m.id || !fresh.has(m.id)) continue;
      const rank = weight * 10000 + Number(seasonOf(c.date));
      const b = best.get(m.id) ?? { follows: [] };
      for (const field of ["time", "route"]) {
        if (c[field] && (!b[field] || b[field].rank < rank)) b[field] = { value: c[field], rank };
      }
      if (c.follows) b.follows.push({ value: c.follows, rank });
      best.set(m.id, b);
    }
  }
  for (const [id, p] of fresh) {
    const b = best.get(id) ?? {};
    if (b.time) p.usualTime = b.time.value;
    p.route.note = routeNote(b.route?.value);
    // The strongest source whose "follows" names exactly one other parade.
    for (const f of (b.follows ?? []).sort((x, y) => y.rank - x.rank)) {
      const m = matchName(fixName(f.value), p.region, index);
      if (m.id && m.id !== id) {
        p.follows = m.id;
        break;
      }
    }
  }

  // Day or night: from the usual time, or for a parade with none, from the one it follows.
  const byId = new Map(events().map((p) => [p.id, p]));
  const dayOrNight = (p, seen = new Set()) => {
    if (p.usualTime) return p.usualTime >= NIGHT_FROM ? "night" : "day";
    const leader = p.follows && byId.get(p.follows);
    if (leader && !seen.has(leader.id)) return leader.tags.find((t) => t === "day" || t === "night") ?? dayOrNight(leader, seen.add(p.id));
    return "day";
  };
  for (const p of fresh.values()) p.tags = [dayOrNight(p)];

  return { model, added, held };
}
