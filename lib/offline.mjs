// Offline helpers. Pure and browser-safe: the caller passes in what it read from the browser.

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

// True when both versions are known and differ.
export function needsReload({ currentVersion, fetchedVersion }) {
  return Boolean(currentVersion) && Boolean(fetchedVersion) && currentVersion !== fetchedVersion;
}

// The save rules. Packs are named as in build.json: "region:<id>", "map:<group>", "mapcode".
// `via` is how the region was reached (lib/regions.mjs regionChoice); `saved` the pack ids this
// phone holds; `needs` is build.json's series id to pack ids. A pick saves the region's data. A
// parade opened in the home region, or in any place this phone has saved, saves its map and the
// code that draws it, never the region (a removed region stays removed). A place reached by a
// link saves nothing.
export function packsToSave({ via, region, row = null, needs, saved = [] }) {
  const has = new Set(saved);
  const missing = (ids) => ids.filter((id) => !has.has(id));
  if (via === "pick") return missing([`region:${region}`]);
  if (!row) return [];
  if (via === "link" && !has.has(`region:${region}`)) return [];
  const need = needs?.[row.id] ?? [];
  return missing(need.filter((id) => id.startsWith("map:") || id === "mapcode"));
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

// The map file for a series' route: { group, path } when its needs list the pack of the group it
// draws, else null (the route stays in words). A build without packs has no map.
export function mapPackOf(build, row) {
  const id = `map:${row?.routeGroup}`;
  if (!row?.routeGroup || !(build?.needs?.[row.id] ?? []).includes(id)) return null;
  const path = build.packs?.[id]?.files?.[0]?.[0];
  return path ? { group: row.routeGroup, path } : null;
}
