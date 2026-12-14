import { distanceWords } from "./distance-words.mjs";

// Which region the page shows. Pure and browser-safe.
//
// `regions` is the list from data/regions.json: [{ id, slug, name, shortName, count, first, last, map }].
// `index` maps a parade id to its region id, so a link to any parade opens in the right region.

export const REGION_KEY = "mambo-region";

export const regionById = (regions, id) => regions.find((r) => r.id === id) ?? null;
export const regionBySlug = (regions, slug) => regions.find((r) => r.slug === slug) ?? null;

// The regions a person can pick: those with parades in them.
export const pickable = (regions) => regions.filter((r) => r.count > 0);

export function screenFor(view, region) {
  if (["bingo", "parked", "saved"].includes(view)) return { view, region: null };
  return region && view !== "regions" ? { view, region } : { view: "regions", region: null };
}

// The region for a route and how it was reached, { id, via }, in order: the route names one
// (#/r/<slug>), the route is a parade's page (its region), a place reached by a link earlier in
// this visit (`visiting`), the person's home, the only one there is. Otherwise null, and the page
// shows the picker. `via` is "pick" when the address came from a tap in the picker (`picked` is
// that slug), "home" for the home region, "link" for any other place, "only" for the only one.
// Only a pick moves home; a link shows its place for this visit and saves nothing. A region with
// no parades does not count.
export function regionChoice({ route, index = {}, regions, home = null, visiting = null, picked = null }) {
  const live = pickable(regions);
  const has = (id) => live.some((r) => r.id === id);
  const reached = (id) => ({ id, via: id === home ? "home" : "link" });
  if (route?.region) {
    const r = regionBySlug(live, route.region);
    if (r) return picked === r.slug ? { id: r.id, via: "pick" } : reached(r.id);
  }
  if (route?.id && Object.hasOwn(index, route.id) && has(index[route.id])) return reached(index[route.id]);
  if (visiting && has(visiting)) return reached(visiting);
  if (home && has(home)) return { id: home, via: "home" };
  if (live.length === 1) return { id: live[0].id, via: "only" };
  return null;
}

// Where a position falls among the regions: { region, inside, miles } for the region whose box holds it, else
// the nearest box within 40 miles, else null. Boxes are each region's `box` ([west, south, east, north]);
// a region without one is skipped. Pure; the position never leaves the phone.
export const NEAR_MILES = 40;

// What the picker says about a guess (null guess: nothing near). { kind: "offer", slug, text } or { kind: "none", text }.
export function suggestion(guess) {
  if (!guess) return { kind: "none", text: "No place this app covers looks near you. Pick one from the list." };
  const name = guess.region.name;
  const where = guess.inside ? `in ${name}` : `${distanceWords(guess.miles * 1609.344)} from ${name}`;
  return { kind: "offer", slug: guess.region.slug, name, text: `You look to be ${where}. Show ${name}?` };
}
export function guessRegion({ regions, lat, lon }) {
  const rad = (d) => (d * Math.PI) / 180;
  const miles = (a, b) => {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  let best = null;
  for (const r of pickable(regions)) {
    if (!Array.isArray(r.box)) continue;
    const [w, s, e, n] = r.box;
    const inside = lon >= w && lon <= e && lat >= s && lat <= n;
    const d = inside ? 0 : miles({ lat, lon }, { lat: Math.min(Math.max(lat, s), n), lon: Math.min(Math.max(lon, w), e) });
    if (!best || d < best.miles) best = { region: r, inside, miles: d };
  }
  return best && best.miles <= NEAR_MILES ? best : null;
}

// "Jan 2 to Feb 14" style span for the picker, from ISO dates.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
export function regionSpan(r) {
  if (!r.first || !r.last) return "";
  return r.first === r.last ? md(r.first) : `${md(r.first)} to ${md(r.last)}`;
}
