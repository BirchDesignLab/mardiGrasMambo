// Page and hash addresses, and the corrections link (the form lives on this page). Pure; no HTML.
import { pickable, regionChoice, regionPath, screenFor } from "./regions.mjs";

const ID = /^[a-z0-9-]+$/;
const NUM = /^-?\d+(\.\d+)?$/;
// A region's path: its state's slug and its own ("mississippi/coast"), or one slug where the data has no states.
const PATH = "[a-z][a-z0-9-]*(?:/[a-z][a-z0-9-]*)?";

function parseSpot(text) {
  const parts = text.split(",");
  if (parts.length !== 2 || !parts.every((p) => NUM.test(p))) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon };
}

function realDate(text) {
  const t = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === text;
}

function parseDay(date, pairText) {
  if (!realDate(date)) return { view: "list" };
  const out = { view: "day", date };
  const ids = pairText === undefined ? [] : pairText.split("+");
  if (ids.length === 2 && ids.every((id) => ID.test(id))) out.pair = ids;
  return out;
}

export const blockHash = () => "#/block";
export const displayHash = (path) => `#/display/${path}`;
const address = (config, path) => (config?.origin ?? "").replace(/\/+$/, "") + path;
export const printAddress = (config, path, key) => address(config, `/print/${path}/${key ? "#" + encodeURIComponent(key) : ""}`);
export const changesAddress = (config, path) => address(config, `/changes/${path}/`);
export const embedAddress = (config, path) => address(config, `/embed/${path}/weekend/`);

export function nearAddress(config, { lat, lon, from, to, walk = 10 }) {
  return address(config, `/near/#at=${lat.toFixed(4)},${lon.toFixed(4)}&from=${from}&to=${to}&walk=${walk}`);
}

export function parseNear(hash) {
  if (typeof hash !== "string" || !hash.startsWith("#at=")) return null;
  const params = new URLSearchParams(hash.slice(1));
  const spot = parseSpot(params.get("at"));
  let { from, to } = Object.fromEntries(params);
  const walk = params.get("walk") ?? "10";
  if ([...params].length !== (params.has("walk") ? 4 : 3) || !spot || !realDate(from) || !realDate(to) || !["5", "10", "15"].includes(walk)) return null;
  if (from > to) [from, to] = [to, from];
  const end = Date.parse(from) + 30 * 86400000;
  if (Date.parse(to) > end) to = new Date(end).toISOString().slice(0, 10);
  return { spot, from, to, walk: Number(walk) };
}

export function parseHash(hash) {
  const list = { view: "list" };
  if (typeof hash !== "string") return list;
  if (hash === blockHash()) return { view: "block" };
  if (hash === "#/near") return { view: "near-make" };
  if (hash.startsWith("#/near/")) return { view: "near", ...parseNear("#" + hash.slice(7)) };
  const display = new RegExp(`^#/display/(${PATH})$`).exec(hash);
  if (display) return { view: "display", region: display[1] };
  if (hash === "#/about") return { view: "about" };
  if (hash === "#/regions") return { view: "regions" };
  const st = /^#\/s\/([a-z][a-z0-9-]*)$/.exec(hash);
  if (st) return { view: "regions", state: st[1] };
  const towns = new RegExp(`^#/r/(${PATH})/towns$`).exec(hash);
  if (towns) return { view: "towns", region: towns[1] };
  const r = new RegExp(`^#/r/(${PATH}?)(?:/in/([a-z0-9-]+))?$`).exec(hash);
  if (r) return { view: "list", region: r[1], ...(r[2] && { town: r[2] }) };
  const street = /^#\/streets(?:\/([a-z0-9-]+))?$/.exec(hash);
  if (street) return { view: "streets", ...(street[1] && { street: street[1] }) };
  // A sign on its own, or for the corner at the end of one stretch of a parade's route.
  const meet = /^#\/meet(?:\/([a-z0-9-]+)\/([1-9]\d?))?$/.exec(hash);
  if (meet) return meet[1] ? { view: "meet", id: meet[1], n: Number(meet[2]) } : { view: "meet" };
  if (hash === "#/bingo") return { view: "bingo" };
  if (hash === "#/first-time") return { view: "first-time" };
  if (hash === "#/parked") return { view: "parked" };
  if (hash === "#/today") return { view: "today" };
  if (hash === "#/saved") return { view: "saved" };
  // The key a QR code carries is read by the admin screen itself, from the address bar.
  if (/^#\/admin(?:\/key\/.*)?$/.test(hash)) return { view: "admin" };
  const program = /^#\/day\/(\d{4}-\d{2}-\d{2})\/print$/.exec(hash);
  if (program && realDate(program[1])) return { view: "program", date: program[1] };
  const d = /^#\/day\/(\d{4}-\d{2}-\d{2})(?:\/([^/]*))?$/.exec(hash);
  if (d) return parseDay(d[1], d[2]);
  const s = /^#\/p\/([^/]*)\/sign\/(.*)$/.exec(hash);
  if (s && ID.test(s[1])) {
    const spot = parseSpot(s[2]);
    return spot ? { view: "sign", id: s[1], spot } : { view: "parade", id: s[1] };
  }
  const w = /^#\/p\/([^/]*)\/seen(?:\/(.*))?$/.exec(hash);
  if (w && ID.test(w[1])) {
    const out = { view: "parade", id: w[1] };
    const q = /^(front|end)\/(\d+\.\d\d)\/(\d{1,9})$/.exec(w[2] ?? "");
    if (q) out.seen = { kind: q[1], miles: Number(q[2]), atMinutes: Number(q[3]) };
    return out;
  }
  const screen = /^#\/p\/([^/]*)\/(?:route(?:\/([1-9]\d?))?|(map|parking|poster))$/.exec(hash);
  if (screen && ID.test(screen[1])) return screen[3] ? { view: screen[3] === "map" ? "layers" : screen[3], id: screen[1] } : { view: "route", id: screen[1], ...(screen[2] && { n: Number(screen[2]) }) };
  const m = /^#\/p\/([^/]*)(?:\/(fix|card|krewe-card|add-place)|\/at\/(.*))?$/.exec(hash);
  if (!m || !ID.test(m[1])) return list;
  if (m[2] === "fix") return { view: "fix", id: m[1] };
  if (m[2] === "krewe-card") return { view: "fix", id: m[1], form: "krewe-card" };
  if (m[2] === "add-place") return { view: "fix", id: m[1], form: "open-place" };
  if (m[2] === "card") return { view: "card", id: m[1] };
  const out = { view: "parade", id: m[1] };
  if (m[3] !== undefined) {
    const spot = parseSpot(m[3]);
    if (spot) out.spot = spot;
  }
  return out;
}

const viewFlags = { saved: "offline-ui", block: "my-block", "near-make": "near-here", display: "display" };

export function routeDecision(parsed, on, context) {
  let route = parsed;
  const flag = viewFlags[parsed.view];
  if ((parsed.view === "list" && parsed.region === "near") || (parsed.view === "near" && (!parsed.spot || !on("near-here")))) {
    route = { view: "missing" };
  } else if ((flag && !on(flag)) ||
      (parsed.view === "display" && !pickable(context.regions).some((r) => regionPath(r) === parsed.region))) {
    route = { view: "list" };
  }
  if (route.view === "near" || route.view === "missing") {
    return { route, choice: null, displayed: { view: route.view, region: null } };
  }
  const choice = route.view === "regions" ? null : regionChoice({ ...context, route });
  return { route, choice, displayed: screenFor(route.view, choice?.id) };
}

// Look in the open division, then the saved divisions through the worker, then the online index.
// Null means the lookup could not finish. A successful index read with no match keeps the usual
// route so the page can handle an unknown parade as before.
export async function resolveHash(hash, { loaded, saved, read, online }) {
  const route = parseHash(hash);
  if (!route.id) return { route, replaceWith: null, paradeRegion: null };
  const resolve = ({ events, index, former = {} }) => {
    const id = Object.hasOwn(former, route.id) ? former[route.id] : route.id;
    const paradeRegion = events
      ? events.find((e) => e.id === id)?.region
      : Object.hasOwn(index, id) ? index[id] : null;
    const replaceWith = id === route.id ? null : paradeHash(id) + hash.slice(paradeHash(route.id).length);
    return { route: { ...route, id }, replaceWith, paradeRegion };
  };
  const here = loaded && resolve(loaded);
  if (here?.paradeRegion) return here;
  for (const region of await saved()) {
    try {
      const savedData = await read(`data/r/${region}/events.json`);
      const found = resolve(savedData);
      if (found.paradeRegion) return { ...found, savedData };
    } catch { /* A missing file need not hide a parade in another saved division. */ }
  }
  if (!online) return null;
  try { return resolve(await read("data/index.json")); } catch { return null; }
}

export function routeFromLocation(pathname, hash) {
  if (hash?.startsWith("#/")) return parseHash(hash);
  if (/^\/near\/?$/.test(pathname)) return { view: "near", ...parseNear(hash) };
  const page = /^\/p\/([^/]+)\/?$/.exec(pathname);
  if (page) {
    const base = paradeHash(page[1]);
    const detail = /^#(at|seen)=(.*)$/.exec(hash);
    return parseHash(detail ? `${base}/${detail[1]}/${detail[2]}` : base);
  }
  // One segment is a state's page, two a region's (/mississippi/coast/).
  const state = /^\/([^/]+)\/?$/.exec(pathname);
  if (state) return parseHash(stateHash(state[1]));
  const region = /^\/([^/]+\/[^/]+)\/?$/.exec(pathname);
  return region ? parseHash(regionHash(region[1])) : { view: "list" };
}

// The route for the address the app was opened at, and the address to show from then on (null: leave it).
// Off the root, or with a query string at the root (a #/ link would resolve against the bare path and reload),
// the address becomes "/" plus the hash form. A hash route already in the address is kept as written.
export function takeover(pathname, hash, search = "") {
  const route = routeFromLocation(pathname, hash);
  if (pathname === "/" && !search) return { route, replaceWith: null };
  const keep = pathname === "/" || hash?.startsWith("#/");
  return { route, replaceWith: "/" + (keep ? hash ?? "" : hashFor(route)) };
}

export function hashFor(route) {
  const { view, id, spot, seen } = route;
  if (view === "near-make") return "#/near";
  if (view === "near") return spot ? "#/near/" + nearAddress(null, { ...spot, ...route }).split("#")[1] : "#/near/";
  if (view === "display") return displayHash(route.region);
  if (view === "list") return route.region ? (route.town ? townHash(route.region, route.town) : regionHash(route.region)) : "#/";
  if (view === "regions" && route.state) return stateHash(route.state);
  if (view === "parade") {
    if (spot) return spotHash(id, spot.lat, spot.lon);
    if (seen) return seenHash(id, seen.kind, seen.miles, seen.atMinutes);
    return paradeHash(id);
  }
  if (view === "day") return dayHash(route.date, route.pair);
  if (view === "program") return programHash(route.date);
  if (view === "route") return routeHash(id, route.n);
  if (view === "layers") return layersHash(id);
  if (view === "parking") return parkingHash(id);
  if (view === "poster") return posterHash(id);
  if (view === "streets") return streetsHash(route.street);
  if (view === "meet") return meetHash(id, route.n);
  if (view === "towns") return townsHash(route.region);
  if (view === "fix") return fixHash(id, route.form);
  if (view === "card") return cardHash(id);
  if (view === "sign") return signHash(id, spot.lat, spot.lon);
  return `#/${view}`;
}

export const regionHash = (path) => `#/r/${path}`;
export const stateHash = (slug) => `#/s/${slug}`;

export const townsHash = (path) => `${regionHash(path)}/towns`;
export const townHash = (path, town) => `${regionHash(path)}/in/${town}`;
export const routeHash = (id, n) => `${paradeHash(id)}/route${n ? `/${n}` : ""}`;
export const layersHash = (id) => `${paradeHash(id)}/map`;
export const parkingHash = (id) => `${paradeHash(id)}/parking`;
export const posterHash = (id) => `${paradeHash(id)}/poster`;
export const programHash = (date) => `#/day/${date}/print`;
export const streetsHash = (street) => `#/streets${street ? `/${street}` : ""}`;
export const meetHash = (id, n) => `#/meet${id ? `/${id}/${n}` : ""}`;
export const slug = (name) => String(name).normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const savedHash = () => "#/saved";

export function paradeHash(id) {
  return `#/p/${id}`;
}

export function dayHash(date, pair) {
  return pair ? `#/day/${date}/${pair[0]}+${pair[1]}` : `#/day/${date}`;
}

export function cardHash(id) {
  return `${paradeHash(id)}/card`;
}

// The form for one parade: a report of a mistake, or (`form`) a krewe card or a business to add.
export function fixHash(id, form = "fix") {
  return `${paradeHash(id)}/${{ "krewe-card": "krewe-card", "open-place": "add-place" }[form] ?? "fix"}`;
}

const round4 = (n) => Number(n.toFixed(4));

const spotText = (lat, lon) => `${round4(lat)},${round4(lon)}`;

export function spotHash(id, lat, lon) {
  return `${paradeHash(id)}/at/${spotText(lat, lon)}`;
}

export function signHash(id, lat, lon) {
  return `${paradeHash(id)}/sign/${spotText(lat, lon)}`;
}

const seenText = (kind, miles, atMinutes) => `${kind}/${miles.toFixed(2)}/${atMinutes}`;

// A sighting passed on by text: which end of the parade, how far along, and when (minutes since 1970).
export function seenHash(id, kind, miles, atMinutes) {
  return `${paradeHash(id)}/seen/${seenText(kind, miles, atMinutes)}`;
}

export function absolute(config, relative) {
  if (!config?.origin) return relative;
  return `${config.origin.replace(/\/+$/, "")}/${relative}`;
}

export function pagePath(id) {
  return `p/${id}/`;
}

export function pageUrl(config, id) {
  return config?.origin ? absolute(config, pagePath(id)) : paradeHash(id);
}

export function spotUrl(config, id, lat, lon) {
  if (!config?.origin) return spotHash(id, lat, lon);
  return `${pageUrl(config, id)}#at=${spotText(lat, lon)}`;
}

export function seenUrl(config, id, kind, miles, atMinutes) {
  if (!config?.origin) return seenHash(id, kind, miles, atMinutes);
  return `${pageUrl(config, id)}#seen=${seenText(kind, miles, atMinutes)}`;
}

export function regionUrl(config, path) {
  return config?.origin ? absolute(config, `${path}/`) : regionHash(path);
}

export function stateUrl(config, slug) {
  return config?.origin ? absolute(config, `${slug}/`) : stateHash(slug);
}

export function feedUrl(config, path) {
  return absolute(config, `feed/v1/${path}`);
}

export function webcalUrl(config, regionId) {
  return feedUrl(config, `${regionId}/season.ics`).replace(/^https:/, "webcal:");
}

// The form's link, only when a backend is set to take it.
export const correctionsLink = (live, row) => (live ? fixHash(row.id) : null);
