// Splits the one data file into what each region's phone needs. Node side only (the build).
//
// The repo keeps one data/parades.json (the data rule: one entry per parade in one file). A phone
// saves only the region it picked, so the build writes, per region: its parades, the notices that
// name them, the sources either cites, the route groups they use, the drive times between its
// towns, and its drawn closures. data/regions.json lists the regions and which region each parade
// is in, so a shared link to any parade still opens.
import { season, noticeParades } from "./season.mjs";

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(obj ?? {}, k)).map((k) => [k, obj[k]]));

export function regionData(data, regionId) {
  const parades = (data.parades ?? []).filter((p) => p.region === regionId);
  const ids = new Set(parades.map((p) => p.id));
  // A notice that names a city reaches the phone as the plain list of that city's parades.
  const notices = (data.notices ?? []).map((n) => {
    if (!Array.isArray(n.cities)) return n;
    const { cities, ...rest } = n;
    return { ...rest, parades: noticeParades(n, parades) };
  }).filter((n) => Array.isArray(n.parades) && n.parades.some((id) => ids.has(id)));
  const cited = new Set();
  for (const p of parades) for (const y of Object.values(p.years ?? {})) for (const s of y.sources ?? []) cited.add(s);
  for (const n of notices) for (const s of n.sources ?? []) cited.add(s);
  const out = {
    ...data,
    regions: pick(data.regions ?? {}, [regionId]),
    sources: pick(data.sources ?? {}, [...cited].sort()),
    parades,
    notices,
  };
  // Krewe cards and places are keyed by parade id where present.
  for (const key of ["kreweCards", "places"]) {
    if (data[key] && typeof data[key] === "object" && !Array.isArray(data[key])) out[key] = pick(data[key], Object.keys(data[key]).filter((id) => ids.has(id)));
    else if (Array.isArray(data[key])) out[key] = data[key].filter((x) => ids.has(x.parade ?? x.id));
  }
  return out;
}

export function regionRoutes(routeFeatures, regionParades) {
  const groups = new Set(regionParades.map((p) => p.route?.group).filter(Boolean));
  return pick(routeFeatures, Object.keys(routeFeatures).filter((g) => groups.has(g)));
}

// Drive times keep only the region's towns and the pairs between them.
export function regionDriveTimes(driveTimes, regionParades) {
  if (!driveTimes) return undefined;
  const towns = new Set(regionParades.map((p) => p.city));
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

// data/regions.json: every region (with its parade count and season span, for the picker) and the
// region of every parade. `year` is the season shown.
export function regionsIndex(data, year, maps = []) {
  // Every region the data defines, and any a parade names without a definition (test data).
  const defined = data.regions ?? {};
  const ids = [...new Set([...Object.keys(defined), ...(data.parades ?? []).map((p) => p.region)])].filter(Boolean);
  const regions = ids.map((id) => {
    const r = defined[id] ?? { name: id };
    const rows = season({ ...data, parades: data.parades.filter((p) => p.region === id) }, year);
    const dates = rows.map((x) => x.date).sort();
    return {
      id, slug: r.slug ?? id, name: r.name, shortName: r.shortName ?? r.name, title: r.title ?? `Every parade in ${r.name}`,
      count: rows.length, first: dates[0] ?? null, last: dates.at(-1) ?? null, map: maps.includes(id),
    };
  });
  const index = Object.fromEntries((data.parades ?? []).map((p) => [p.id, p.region]));
  return { year, regions, index };
}
