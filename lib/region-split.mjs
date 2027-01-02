// Splits the data into what each region's phone needs. Node side only (the build).
//
// `data` is the flat view of the model (lib/data-files.mjs flat). A phone saves only the region it
// picked, so the build writes, per region: its series, the notices that name them, the sources and
// organisers they cite, the route groups they use, the drive times between its towns, and its drawn
// closures. data/regions.json lists the regions. data/index.json locates a shared parade online.
import { seasonRows } from "./season.mjs";
import { formerIds } from "./ids-ledger.mjs";
import { noticeEvents } from "./notices.mjs";
import { allWrittenRuns, currentSeason, isRolling, routeGroups, runs } from "./occurrences.mjs";

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(obj ?? {}, k)).map((k) => [k, obj[k]]));

// The route groups a series uses: its own, and any season's, a season with no runs yet included.
export const groupsOf = routeGroups;

// The page reads an earlier season's runs only for a parade with no date yet, or a retired one. A series with a
// rolling run in `season` sends just what else its earlier seasons hold (a route, who it follows).
function withoutPastRuns(series, season) {
  if (series.retired || !runs(series, season).some((o) => !o.computed && isRolling(o))) return series;
  const seasons = Object.fromEntries(Object.entries(series.seasons).flatMap(([y, entry]) => {
    if (y >= season) return [[y, entry]];
    const { runs: past, ...rest } = entry;
    return Object.keys(rest).length > 0 ? [[y, rest]] : [];
  }));
  return { ...series, seasons };
}

// data/r/<region>/events.json. A notice that names places reaches the phone as the plain list of
// those places' series. With `day` (the build's), runs of seasons past by then that no page reads stay behind.
export function regionData(data, regionId, day) {
  const all = (data.events ?? []).filter((e) => e.region === regionId);
  const season = day && currentSeason(all, day);
  const events = day ? all.map((e) => withoutPastRuns(e, season)) : all;
  const ids = new Set(events.map((e) => e.id));
  const notices = (data.notices ?? []).filter((n) => n.region === regionId).map((n) => {
    const { places, ...rest } = n;
    return { ...rest, events: noticeEvents(n, events) };
  }).filter((n) => n.events.some((id) => ids.has(id)));
  const kreweCards = (data.kreweCards ?? []).filter((c) => ids.has(c.event));
  const openDuring = (data.openDuring ?? []).filter((o) => (o.events ?? []).some((id) => ids.has(id)));
  const cited = new Set();
  const cite = (list) => { for (const s of list ?? []) cited.add(s); };
  for (const e of events) {
    for (const { run } of allWrittenRuns(e)) cite(run.sources);
    cite(e.retired?.sources);
  }
  for (const x of [...notices, ...kreweCards, ...openDuring]) cite(x.sources);
  const out = {
    version: 1,
    region: data.regions?.[regionId] ?? null,
    events,
    notices,
    sources: pick(data.sources ?? {}, [...cited].sort()),
    organisers: pick(data.organisers ?? {}, [...new Set(events.map((e) => e.organiser).filter(Boolean))].sort()),
  };
  const former = Object.entries(formerIds(data)).filter(([, id]) => ids.has(id));
  if (former.length > 0) out.former = Object.fromEntries(former);
  if (kreweCards.length > 0) out.kreweCards = kreweCards;
  if (openDuring.length > 0) out.openDuring = openDuring;
  return out;
}

export function regionRoutes(routeFeatures, regionEvents) {
  const groups = new Set(regionEvents.flatMap(groupsOf));
  return pick(routeFeatures, Object.keys(routeFeatures).filter((g) => groups.has(g)));
}

// Drive times keep only the region's towns and the pairs between them.
export function regionDriveTimes(driveTimes, regionEvents) {
  if (!driveTimes) return undefined;
  const towns = new Set(regionEvents.map((e) => e.place));
  const keepTown = Object.keys(driveTimes.towns ?? {}).filter((t) => towns.has(t));
  if (keepTown.length === 0) return undefined;
  const pairs = Object.keys(driveTimes.pairs ?? {}).filter((k) => k.split("|").every((t) => towns.has(t)));
  return { ...driveTimes, towns: pick(driveTimes.towns, keepTown), pairs: pick(driveTimes.pairs, pairs) };
}

export function regionClosures(closures, regionNotices) {
  if (!closures) return undefined;
  const ids = regionNotices.map((n) => n.id);
  return { ...closures, closures: pick(closures.closures, ids.filter((id) => Object.hasOwn(closures.closures ?? {}, id))) };
}

// Each region's box, [west, south, east, north], from its drawn routes padded by about 3.5 miles: the phone's
// "Suggest my place" checks a position against it. A region with no drawn route has none (regionsIndex
// falls back to its bbox).
export function regionBoxes(events, routeFeatures, pad = 0.05) {
  const boxes = {};
  for (const e of events) {
    for (const group of routeGroups(e)) {
      for (const [lon, lat] of routeFeatures[group]?.geometry?.coordinates ?? []) {
        const b = (boxes[e.region] ??= [lon, lat, lon, lat]);
        b[0] = Math.min(b[0], lon); b[1] = Math.min(b[1], lat); b[2] = Math.max(b[2], lon); b[3] = Math.max(b[3], lat);
      }
    }
  }
  return Object.fromEntries(Object.entries(boxes).map(([id, [w, s, e, n]]) => [id, [w - pad, s - pad, e + pad, n + pad].map((x) => Math.round(x * 1e3) / 1e3)]));
}

// data/index.json: the region of every series and the current series for each former id.
export function paradeIndex(data) {
  const index = Object.fromEntries((data.events ?? []).map((e) => [e.id, e.region]));
  return { index, former: formerIds(data) };
}

// data/regions.json: the picker counts and dates for the season shown.
export function regionsIndex(data, season, maps = [], boxes = {}) {
  const s = String(season);
  // Every region the data defines, and any a series names without a definition (test data).
  const defined = data.regions ?? {};
  const events = data.events ?? [];
  const ids = [...new Set([...Object.keys(defined), ...events.map((e) => e.region)])].filter(Boolean);
  const regions = ids.map((id) => {
    const r = defined[id] ?? { name: id };
    // Rolling runs only, as About counts: a cancelled or postponed run is not a parade to come.
    const rows = seasonRows({ events: events.filter((e) => e.region === id) }, s).filter(isRolling);
    const dates = rows.map((x) => x.date).sort();
    // The picker finds a region by its towns: the most parades first, then A to Z.
    const towns = new Map();
    for (const { city } of rows) if (city) towns.set(city, (towns.get(city) ?? 0) + 1);
    // No drawn route: the region's own box, [south, west, north, east] in region.json, as [west, south, east, north].
    const box = boxes[id] ?? (Array.isArray(r.bbox) ? [r.bbox[1], r.bbox[0], r.bbox[3], r.bbox[2]] : null);
    return {
      id, slug: r.slug ?? id, ...(r.state ? { state: r.state } : {}), path: r.path ?? r.slug ?? id, name: r.name, shortName: r.shortName ?? r.name, title: r.title ?? `Every parade in ${r.name}`,
      count: rows.length, first: dates[0] ?? null, last: dates.at(-1) ?? null, map: maps.includes(id),
      ...(towns.size ? { towns: [...towns].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t).join("|") } : {}),
      ...(box ? { box } : {}),
    };
  });
  // The states in page order, each with its regions in order and their parades together.
  const states = (Array.isArray(data.edition?.states) ? data.edition.states : []).map((st) => {
    const own = st.regions.map((id) => regions.find((r) => r.id === id)).filter(Boolean);
    const firsts = own.map((r) => r.first).filter(Boolean).sort();
    const lasts = own.map((r) => r.last).filter(Boolean).sort();
    return { id: st.id, slug: st.slug, name: st.name, regions: own.map((r) => r.id), count: own.reduce((n, r) => n + r.count, 0), first: firsts[0] ?? null, last: lasts.at(-1) ?? null };
  });
  return { season: s, states, regions };
}
