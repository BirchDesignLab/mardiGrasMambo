// Which region the page shows. Pure and browser-safe.
//
// `regions` is the list from data/regions.json: [{ id, slug, name, shortName, count, first, last, map }].
// `index` maps a parade id to its region id, so a link to any parade opens in the right region.

export const REGION_KEY = "mambo-region";

export const regionById = (regions, id) => regions.find((r) => r.id === id) ?? null;
export const regionBySlug = (regions, slug) => regions.find((r) => r.slug === slug) ?? null;

// The regions a person can pick: those with parades in them.
export const pickable = (regions) => regions.filter((r) => r.count > 0);

// The region for a route, in order: the route names one (#/r/<slug>), the route is a parade's page
// (its region), the person picked one before (`saved`), there is only one to pick. Otherwise null,
// and the page shows the picker. A saved or named region with no parades does not count.
export function chooseRegion({ route, index = {}, regions, saved = null }) {
  const live = pickable(regions);
  const has = (id) => live.some((r) => r.id === id);
  if (route?.region) {
    const r = regionBySlug(live, route.region);
    if (r) return r.id;
  }
  if (route?.id && Object.hasOwn(index, route.id) && has(index[route.id])) return index[route.id];
  if (saved && has(saved)) return saved;
  if (live.length === 1) return live[0].id;
  return null;
}

// "Jan 2 to Feb 14" style span for the picker, from ISO dates.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
export function regionSpan(r) {
  if (!r.first || !r.last) return "";
  return r.first === r.last ? md(r.first) : `${md(r.first)} to ${md(r.last)}`;
}
