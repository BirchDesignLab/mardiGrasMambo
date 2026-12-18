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

const QUIET_DAYS = 14;
const MOST_SHOWINGS = 3;
// iPhone and iPad browsers other than Safari add to the Home Screen the same way (facts L40, MDN);
// not tried on a device.
const IOS_CAN_ADD = new Set(["safari", "chrome", "edge", "firefox"]);

// Whether to invite installing now, and how: null, "ios", "android-prompt" or "android-menu".
// `saveCount` is how many things this phone has saved; `store` is { shown, last, done } (last is
// the time of the latest dismissal); `hasPrompt` is a held beforeinstallprompt event.
export function inviteFor({ platform, saveCount = 0, saving = false, store, now, hasPrompt = false }) {
  if (!platform || saveCount < 1 || saving || platform.installed || platform.inApp) return null;
  const shown = Number.isFinite(store?.shown) ? store.shown : 0;
  const last = Number.isFinite(store?.last) ? store.last : null;
  if (store?.done === true || shown >= MOST_SHOWINGS) return null;
  if (last !== null && now - last < QUIET_DAYS * 86400000) return null;
  if (platform.os === "ios") return IOS_CAN_ADD.has(platform.browser) ? "ios" : null;
  if (platform.os === "android") return hasPrompt ? "android-prompt" : "android-menu";
  return null;
}

// The invite store after `event`: "shown" (an invite was put in front of the person),
// "dismissed" (they said no), "installed" (done for good). The old store is not changed.
export function nextInviteStore(store, event, now) {
  const old = { shown: Number.isFinite(store?.shown) ? store.shown : 0, last: Number.isFinite(store?.last) ? store.last : null, done: store?.done === true };
  if (event === "shown") return { ...old, shown: old.shown + 1 };
  if (event === "dismissed") return { ...old, last: now };
  if (event === "installed") return { ...old, done: true };
  return old;
}

// Whether to ask the browser to keep this site's storage now: after the first save the person
// asked for (once), and on every launch from the home screen.
export const persistMoment = ({ explicitSave, standalone, asked }) => standalone === true || (explicitSave === true && asked !== true);

// True when both versions are known and differ.
export function needsReload({ currentVersion, fetchedVersion }) {
  return Boolean(currentVersion) && Boolean(fetchedVersion) && currentVersion !== fetchedVersion;
}

// The save rules. Packs are named as in build.json: "region:<id>", "map:<group>", "mapcode".
// `via` is how the region was reached (lib/regions.mjs regionChoice); `saved` the pack ids this
// phone holds; `needs` is each series' pack ids by series id (seriesNeeds). A pick saves the region's data. A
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

export const PARADE_DAY_NOTE = "Parades get moved: check the source when you get a signal.";
export const STORAGE_KEPT = "Kept: this phone will not clear it on its own.";
export const STORAGE_NOT_KEPT = "Not kept: the phone may clear it if space runs low.";

const CORE = "core";
const LINES = {
  cannot: "This browser will not keep a copy for no signal. Open this page in Safari or Chrome.",
  notSaved: "Not saved for no signal.",
  checking: "Checking what this phone has saved.",
  stale: "A newer parade list exists. Get a signal to update it.",
  atRisk: "Saved, but Safari clears saved pages after a week without a visit. Add this page to your Home Screen to keep it.",
};
const HOME_STEPS = "Tap Share, then Add to Home Screen. If you do not see it, tap Edit Actions.";

// The time of day a check was made, where the parades are: "5:42 pm". Empty when unknown.
function clockText(at, timeZone) {
  const d = new Date(at ?? NaN);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod").toLowerCase()}`;
}

// What the detail under the line says besides the parts.
function notesOf({ verified, timeZone = "UTC", persisted, isParadeDay }) {
  const notes = [];
  const when = clockText(verified?.at, timeZone);
  if (when) notes.push(`Checked on this phone at ${when}.`);
  if (persisted === true) notes.push(STORAGE_KEPT);
  else if (persisted === false) notes.push(STORAGE_NOT_KEPT);
  if (isParadeDay) notes.push(PARADE_DAY_NOTE);
  return notes;
}

function partsOf(wanted, good) {
  const out = [{ label: "The page", ok: good(CORE) }];
  const region = wanted.filter((id) => id.startsWith("region:"));
  const maps = wanted.filter((id) => id.startsWith("map:"));
  if (region.length > 0) out.push({ label: "Parades and notices", ok: region.every(good) });
  if (maps.length > 0) out.push({ label: "Route map", ok: maps.every(good) });
  if (wanted.includes("mapcode")) out.push({ label: "Map drawing code", ok: good("mapcode") });
  return out;
}

// The bytes a save would fetch: every file of a pack not saved yet (a file a saved pack holds is
// not fetched again), and for a saved pack the check found wrong, only its missing or wrong files.
function saveBytes(ids, packs, saved, verified) {
  let bytes = bytesToFetch(ids.filter((id) => !saved.includes(id)), packs, saved);
  const counted = new Set();
  for (const id of ids.filter((x) => saved.includes(x))) {
    const a = verified?.packs?.[id];
    const wrong = new Set([...(a?.missing ?? []), ...(a?.bad ?? [])]);
    for (const [path, , size] of packs?.[id]?.files ?? []) {
      if (!wrong.has(path) || counted.has(path)) continue;
      counted.add(path);
      bytes += size;
    }
  }
  return bytes;
}

// One page's readiness for no signal, from what is known on this phone (S5; first match wins):
// Cannot save, Saving, Not saved, Checking (saved but not read back yet), Stale, At risk, Ready.
// `need` is the series' pack ids from seriesNeeds, without `core`, which every page needs.
// `verified` is the worker's last read of the cache for this version: { at, packs: { id: { ok } } }.
// `waiting` is a complete newer copy that waits to take over: then newer is not stale.
function assess({
  need = [], packs = {}, saved = [], saving = [], progress = null, verified = null, controlled = true, canStore = true, inApp = false,
  platform = null, standalone = false, persisted = null, newer = false, waiting = null, built, timeZone, isParadeDay = false,
}) {
  const wanted = [...new Set(need)].filter((id) => id !== CORE);
  const has = new Set(saved);
  const answer = (id) => verified?.packs?.[id] ?? null;
  const good = (id) => (id === CORE || has.has(id)) && answer(id)?.ok === true;
  const result = (state, line, action = null, toSave = []) => ({
    r: { state, line, action, parts: partsOf(wanted, good), notes: notesOf({ verified, timeZone, persisted, isParadeDay }) }, toSave,
  });
  if (!canStore || inApp) return result("cannot-save", LINES.cannot, { kind: "copy-link", label: "Copy link" });
  const filling = wanted.some((id) => saving.includes(id));
  if (filling) {
    const line = progress ? `Saving for no signal: ${progress.done} of ${progress.total} files, ${sizeText(progress.bytesLeft)} left.` : "Saving for no signal.";
    return result("saving", line);
  }
  // A page the worker does not control (a hard reload) saves nothing by itself: no Saving, no action.
  if (!controlled) return result("checking", LINES.checking);
  const unsaved = wanted.filter((id) => !has.has(id));
  const wrong = wanted.filter((id) => has.has(id) && answer(id) && !answer(id).ok);
  if (unsaved.length > 0 || wrong.length > 0 || (answer(CORE) && !answer(CORE).ok)) {
    const toSave = [...unsaved, ...wrong];
    const action = toSave.length > 0 ? { kind: "save", label: `Save for no signal (${sizeText(saveBytes(toSave, packs, saved, verified))})`, packs: toSave } : null;
    return result("not-saved", LINES.notSaved, action, toSave);
  }
  if ([CORE, ...wanted].some((id) => !answer(id))) return result("checking", LINES.checking);
  if (newer && !waiting) return result("stale", LINES.stale);
  if (platform?.os === "ios" && platform?.browser === "safari" && !standalone && persisted === false) {
    return result("at-risk", LINES.atRisk, { kind: "steps", label: "Add to Home Screen", text: HOME_STEPS });
  }
  const date = listDate(built, timeZone ?? "UTC");
  return result("ready", `Ready for no signal.${date ? ` List from ${date}.` : ""}`);
}

export const readiness = (input) => assess(input).r;

const STATE_ORDER = ["cannot-save", "saving", "not-saved", "checking", "stale", "at-risk", "ready"];
const SAVED_STATES = new Set(["stale", "at-risk", "ready"]);
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

// Readiness of a day's parades together (the day screen and Today). `needs` is each series' packs by series
// id to pack ids. The most pressing state of any parade leads; when some are saved and some not,
// the line counts the saved ones and Save my day saves the rest, each map and shared file once.
export function dayReadiness(rows, { needs = {}, ...input }) {
  if (!rows || rows.length === 0) return null;
  const each = rows.map((row) => assess({ ...input, need: needs?.[row.id] ?? [] }));
  const top = STATE_ORDER.find((s) => each.some((e) => e.r.state === s));
  const lead = each.find((e) => e.r.state === top).r;
  const labels = [...new Set(each.flatMap((e) => e.r.parts.map((p) => p.label)))];
  const parts = labels.map((label) => ({ label, ok: each.every((e) => e.r.parts.find((p) => p.label === label)?.ok !== false) }));
  if (top !== "not-saved") return { ...lead, parts };
  const todo = each.filter((e) => e.toSave.length > 0);
  const packIds = [...new Set(todo.flatMap((e) => e.toSave))];
  const savedCount = each.filter((e) => SAVED_STATES.has(e.r.state)).length;
  const maps = packIds.filter((id) => id.startsWith("map:")).length;
  const size = sizeText(saveBytes(packIds, input.packs, input.saved ?? [], input.verified));
  const label = `Save my day (${[many(todo.length, "parade", "parades"), ...(maps > 0 ? [many(maps, "map", "maps")] : []), size].join(", ")})`;
  return {
    ...lead, parts,
    line: savedCount > 0 ? `Ready for no signal: ${savedCount} of ${rows.length} parades.` : lead.line,
    action: packIds.length > 0 ? { kind: "save", label, packs: packIds } : null,
  };
}

// What the Saved on this phone screen lists: each place saved with its data, each map with the
// parades that use it, and the map drawing code, which goes with the last map and has no button.
// `regions` (data/regions.json) names places and counts their parades; `rows` names parades.
export function savedList({ saved = [], packs = {}, needs = {}, rows = [], regions = [] }) {
  const bytesOf = (id) => (packs[id]?.files ?? []).reduce((n, f) => n + f[2], 0);
  const known = saved.filter((id) => packs[id]);
  const byTitle = (a, b) => a.title.localeCompare(b.title);
  const places = known.filter((id) => id.startsWith("region:")).map((id) => {
    const region = regions.find((r) => `region:${r.id}` === id);
    // Only the loaded division has series in needs. No matches leave the count unknown.
    const count = region?.count ?? (Object.values(needs ?? {}).filter((ids) => ids.includes(id)).length || null);
    const bytes = bytesOf(id);
    const detail = count === null ? sizeText(bytes) : `${many(count, "parade", "parades")}, ${sizeText(bytes)}`;
    return { kind: "region", id, title: region?.name ?? id.slice("region:".length), detail, bytes, packs: [id] };
  }).sort(byTitle);
  const maps = known.filter((id) => id.startsWith("map:")).map((id) => {
    const names = [...new Set(rows.filter((r) => needs?.[r.id]?.includes(id)).map((r) => r.name))];
    return { kind: "map", id, title: `Route map: ${names.length > 0 ? names.join(", ") : id.slice("map:".length)}`, detail: sizeText(bytesOf(id)), bytes: bytesOf(id), packs: [id] };
  }).sort(byTitle);
  const code = known.includes("mapcode")
    ? [{ kind: "code", id: "mapcode", title: "Map drawing code", detail: `${sizeText(bytesOf("mapcode"))}, needed by every saved map`, bytes: bytesOf("mapcode"), packs: [] }]
    : [];
  return [...places, ...maps, ...code];
}

// One plain sentence for the reason the worker gives when a save fails.
export function saveFailLine(reason) {
  return {
    network: "Could not save: no signal. Try again with a signal.",
    hash: "Could not save: a file did not arrive whole. Try again.",
    quota: "Could not save: this phone is out of space.",
  }[reason] ?? "Could not save this. Reload the page and try again.";
}
