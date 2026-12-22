// The ready check, the install invite and the list of what this phone has saved, worked out from what the page knows
// (flag "offline-ui"). Loaded only with the flag on, so with it off it is no part of the offline core. Pure.
import { bytesToFetch, listDate, sizeText } from "./offline.mjs";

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
  const noun = rows.some(row => row.event) ? "event" : "parade";
  const label = `Save my day (${[many(todo.length, noun, noun + "s"), ...(maps > 0 ? [many(maps, "map", "maps")] : []), size].join(", ")})`;
  return {
    ...lead, parts,
    line: savedCount > 0 ? `Ready for no signal: ${savedCount} of ${rows.length} ${noun}s.` : lead.line,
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
