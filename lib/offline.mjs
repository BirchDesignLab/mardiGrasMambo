// Offline helpers. Pure and browser-safe: the caller passes in what it read from the browser.
import { routeGroups } from "./occurrences.mjs";

// The packs one series needs besides the core, which is implied: its region, the maps of every route
// group it uses that the build has a pack for, and the map code with them. build.json lists maps per
// division, so a phone works this out from the series itself and the build's `packs`.
export function seriesNeeds(series, packs) {
  const maps = routeGroups(series).sort().map((g) => `map:${g}`).filter((id) => id in (packs ?? {}));
  return [`region:${series.region}`, ...maps, ...(maps.length ? ["mapcode"] : [])];
}

// Other browsers and in-app browsers on an iPhone name themselves in the user agent; only Safari
// itself can add a page to the Home Screen the way the hint describes.
const NOT_SAFARI = /\b(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|FBAN|FBAV|Instagram|Line)\b/;

// "ios" for Safari on an iPhone or iPad in a tab (not the home screen), otherwise null.
// A recent iPad calls itself a Macintosh, so it is told apart by having a touch screen:
// `touchPoints` is navigator.maxTouchPoints.
export function installHint({ userAgent, standalone, touchPoints = 0 }) {
  if (standalone) return null;
  const ua = userAgent ?? "";
  const iDevice = /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && touchPoints > 1);
  if (!iDevice || !/\bSafari\//.test(ua) || NOT_SAFARI.test(ua)) return null;
  return "ios";
}

// In-app browsers name themselves in the user agent; this list is unverified on current builds.
const IN_APP = /\b(FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview)|\bLine\//;
// Browsers that are none of the named ones (other engines wrapped, or the search app).
const OTHER_BROWSER = /\b(OPR|OPT|OPiOS|Opera|DuckDuckGo|GSA|YaBrowser|UCBrowser)\b/;

// What the phone is, from what the page can read: { os, browser, inApp, installed }. A recent iPad
// calls itself a Macintosh, so it is told apart by a touch screen (`touchPoints` is
// navigator.maxTouchPoints). `standalone` is navigator.standalone, `displayStandalone` the
// display-mode media query: either says the page runs as an installed app.
export function platformOf({ userAgent, touchPoints = 0, standalone, displayStandalone } = {}) {
  const ua = userAgent ?? "";
  const os = /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && touchPoints > 1) ? "ios" : /\bAndroid\b/.test(ua) ? "android" : "other";
  const inApp = IN_APP.test(ua);
  let browser = "other";
  if (!inApp && !OTHER_BROWSER.test(ua)) {
    if (/\b(EdgA|EdgiOS|Edg)\//.test(ua)) browser = "edge";
    else if (/\bSamsungBrowser\//.test(ua)) browser = "samsung";
    else if (/\b(FxiOS|Firefox)\//.test(ua)) browser = "firefox";
    else if (/\b(CriOS|Chrome)\//.test(ua)) browser = "chrome";
    else if (/\bSafari\//.test(ua) && /\bVersion\//.test(ua)) browser = "safari";
  }
  return { os, browser, inApp, installed: standalone === true || displayStandalone === true };
}

// True when both versions are known and differ.
export function needsReload({ currentVersion, fetchedVersion }) {
  return Boolean(currentVersion) && Boolean(fetchedVersion) && currentVersion !== fetchedVersion;
}

// The save rules. Packs are named as in build.json: "region:<id>", "map:<group>", "mapcode".
// `via` is how the region was reached (lib/regions.mjs regionChoice); `saved` the pack ids this
// phone holds; `needs` is each series' pack ids by series id (seriesNeeds). A pick saves the region's data. A
// parade opened in the home region, or in any place this phone has saved, saves its map and the
// code that draws it, never the region (a removed region stays removed). A place reached by a
// link saves nothing until "Save for no signal" is tapped (linkSave).
export function packsToSave({ via, region, row = null, needs, saved = [] }) {
  const has = new Set(saved);
  const missing = (ids) => ids.filter((id) => !has.has(id));
  if (via === "pick") return missing([`region:${region}`]);
  if (!row) return [];
  if (via === "link" && !has.has(`region:${region}`)) return [];
  const need = needs?.[row.id] ?? [];
  return missing(need.filter((id) => id.startsWith("map:") || id === "mapcode"));
}

// "Save for no signal" on a place reached by a link: nothing is saved before the tap. One tap saves the region's
// guide, then the streets of the parade on show (`needs`, its series' packs; none on a list). `trouble` is how the
// last try for this screen ended: "full", "failed" or "unknown"; with none, nothing is said to have failed. The guide counts as saved only once the worker says so: it is in
// `saved`, or the worker has moved on to the streets. Returns what is left to ask for and the state to show.
export function linkSave({ region, needs = [], packs = {}, saved = [], saving = [], progress = null, canStore = true, trouble = null }) {
  const guide = `region:${region}`;
  const ids = [guide, ...needs.filter((id) => id.startsWith("map:") || id === "mapcode")];
  const left = ids.filter((id) => !saved.includes(id));
  const onStreets = saved.includes(guide) || (progress?.pack !== guide && left.includes(progress?.pack));
  const state = !left.length ? "saved"
    : left.some((id) => saving.includes(id)) ? (onStreets ? "streets" : "guide")
      : !canStore ? "cannot"
        : saved.includes(guide) ? (trouble ? "guide-only" : "guide-saved") : trouble ?? "offer";
  return { state, left, bytes: wireBytes(left, packs), map: ids.length > 1, full: trouble === "full" };
}

// About what a download costs: build.json lists files as they are on disk, and the server sends text compressed.
// Map files are compressed already. On the high side, so the button never promises less than it takes.
export const wireBytes = (ids, packs) => ids.flatMap((id) => packs[id]?.files ?? [])
  .reduce((n, [path, , size]) => n + size * (path.endsWith(".pmtiles") ? 1 : path.endsWith(".json") ? 0.25 : 0.32), 0);

// The feature packs ("feature:<flag>") this phone should hold: those of flags on for it whose
// modules the build left out of the core (the flag is off in the build). `packs` is build.json's.
export function featurePacks({ packs = {}, flags = {} }) {
  return Object.keys(packs).filter((id) => id.startsWith("feature:") && flags[id.slice("feature:".length)] === true).sort();
}

// Every pack a region needs with no signal: its list, the route maps of its parades and the map code.
// A division without maps still has its data pack, but no entry in build.json's needs.
export function regionPacks({ needs = {}, packs = {}, id }) {
  const pack = `region:${id}`;
  return packs[pack] ? [pack, ...(needs[id] ?? [])] : [];
}

// The bytes still to download for `packIds`: files of packs not saved yet, each path once, and
// none a saved pack already holds.
export function bytesToFetch(packIds, packs, saved = []) {
  const files = (id) => packs?.[id]?.files ?? [];
  const seen = new Set(saved.flatMap(files).map(([path]) => path));
  let bytes = 0;
  for (const id of packIds) {
    if (saved.includes(id)) continue;
    for (const [path, , size] of files(id)) {
      if (seen.has(path)) continue;
      seen.add(path);
      bytes += size;
    }
  }
  return bytes;
}

// "Fri, Jan 30": the day the list was built, where the parades are. Empty when unknown.
export function listDate(built, timeZone) {
  const d = new Date(built ?? "");
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(d);
}

// The map file for a series' route: { group, path } when its `needs` (seriesNeeds, by series id) list the pack of
// the group it draws, else null (the route stays in words). A build without packs has no map.
export function mapPackOf(build, row, needs = {}) {
  const id = `map:${row?.routeGroup}`;
  if (!row?.routeGroup || !(needs?.[row.id] ?? []).includes(id)) return null;
  const path = build.packs?.[id]?.files?.[0]?.[0];
  return path ? { group: row.routeGroup, path } : null;
}

// The map the Where I parked page can show. `build.mapBounds` is each map pack's cut, [west, south, east, north].
// The point is the saved car, else where the person is; with neither, `any` (the position cannot be found, so
// a tap is the only way to save the car) takes any map pack the phone holds, else no map.
// Only a pack saved on this phone (and the map code) counts: the page never fetches tiles at the curb.
// `prefer` (the person's own region's groups) goes first when there is no point, so a tap starts in their area.
// { state: "ready", group, path, bounds }, { state: "unsaved", group } (a pack holds the spot but the phone
// does not), or { state: "none" }, with `outside: true` when the build has maps but none holds the spot.
export function parkedMap({ build, saved = [], point = null, any = false, prefer = [] }) {
  if (!point && !any) return { state: "none" };
  const cuts = Object.entries(build?.mapBounds ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  const have = (group) => saved.includes(`map:${group}`) && saved.includes("mapcode");
  const pick = (group, bounds, state) => ({ state, group, bounds, path: build.packs?.[`map:${group}`]?.files?.[0]?.[0] ?? null });
  const holds = ([, [w, s, e, n]]) => point && point.lon >= w && point.lon <= e && point.lat >= s && point.lat <= n;
  const rank = (group) => (prefer.includes(group) ? 0 : 1);
  const pool = point ? cuts.filter(holds) : [...cuts].sort(([a], [b]) => rank(a) - rank(b));
  const mine = pool.find(([group]) => have(group));
  if (mine) return pick(mine[0], mine[1], "ready");
  if (point && pool.length) return pick(pool[0][0], pool[0][1], "unsaved");
  return point && cuts.length ? { state: "none", outside: true } : { state: "none" };
}

// "240 KB", "1.1 MB", "12 MB": decimal sizes, as the manifest counts them.
export function sizeText(bytes) {
  const n = Number(bytes) > 0 ? Number(bytes) : 0;
  if (n >= 1e6) {
    const mb = n / 1e6;
    return `${mb >= 9.95 ? Math.round(mb) : Number(mb.toFixed(1))} MB`;
  }
  const kb = n === 0 ? 0 : Math.max(1, Math.round(n / 1000));
  return kb >= 1000 ? "1 MB" : `${kb} KB`;
}

// One plain sentence for the reason the worker gives when a save fails.
export function saveFailLine(reason) {
  return {
    network: "Could not save: no signal. Try again with a signal.",
    hash: "Could not save: a file did not arrive whole. Try again.",
    quota: "Could not save: this phone is out of space.",
  }[reason] ?? "Could not save this. Reload the page and try again.";
}
