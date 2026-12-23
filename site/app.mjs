// Thin glue: fetch the data, pick a view, put it on the page. Logic lives in lib/.
import { paradeRows, notRolling, aboutCounts, factRows, nextParade, othersOnDay, filterRows, dayInfo, doubleHeader, defaultPair, cityList, tagList, routeInfo, parkingInfo, rulesInfo, postedByCity, kreweCardInfo, placesInfo, pageRow, signRow } from "./lib/view-model.mjs";
import * as occurrences from "./lib/occurrences.mjs";
import { blockHash, changesAddress, displayHash, embedAddress, routeDecision, printAddress, webcalUrl, parseHash, dayHash, resolveHash, pageUrl, spotUrl, signHash, townsHash, slug, takeover } from "./lib/links.mjs";
import { paradeIcs, icsFileName, canDownload } from "./lib/ics.mjs";
import { regionById, regionPath, pickable, guessRegion, suggestion, REGION_KEY } from "./lib/regions.mjs";
import { regionsView, listView, paradeView, dayView, todayView, pairBlock, aboutView, notFoundView, pageTitle, installHintView, updateBarView, linkRegionLine, saveLine, regionFailedView, previewNoteSafe, firstTimerView, cardView, signView, routeView, layersView, parkingView, streetsView, streetView, townsView, posterView, programView } from "./lib/views.mjs";
import { featurePacks, installHint, linkSave, needsReload, packsToSave, mapPackOf, parkedMap, regionPacks, saveFailLine, seriesNeeds, sizeText } from "./lib/offline.mjs";
import { readCard, bingoView, readSpot, parkedView, parkedLive } from "./lib/tools.mjs";
import { alongRoute, alongText, doorText } from "./lib/along.mjs";
import { decodeDrive, decodeEvents, decodeRoutes } from "./lib/route-code.mjs";
import { effectiveFlags, makeOn, readDeviceFlags } from "./lib/flags.mjs";
import { currentSeason } from "./lib/occurrences.mjs";
import { privacyLine } from "./lib/wire.mjs";
import { newestChecked, staleLine } from "./lib/stale.mjs";
import { planClock, shouldRerender } from "./lib/clock.mjs";
import { withStatus, planStatusPoll, statusWanted, statusSig, statusParts, statusIndex, shouldRedrawStatus } from "./lib/status.mjs";
import { fetchStatuses } from "./status.mjs";
import { isRefusal } from "./lib/location-help.mjs";
import { showLocationHelp, thisPlatform } from "./location-help.mjs";
import { fix, locate, onFix, askOnce } from "./locate.mjs";
import { fromWorld, routeSteps, streetIndex, traced } from "./lib/passes.mjs";
import * as chart from "./chart.mjs";
import * as guide from "./guide.mjs";
import * as meet from "./meet.mjs";
import * as live from "./live.mjs";
import { initOffline, packStatus, savePacks, removePacks, refreshEstimate, checkSaved, readyFor, readyForDay, checkForUpdate, switchNow, invitation, dismissInvite, installApp, quietInvite } from "./offline.mjs";

const app = document.getElementById("app");
const statusEl = document.getElementById("status");
const notices = document.getElementById("notices");
// `via` is how the region on show was reached (lib/regions.mjs); `visiting` a place reached by a
// link, shown for this visit only.
const state = { region: null, via: null, visiting: null, regions: [], drive: null, watch: [], data: null, routes: null, config: null, build: null, flags: {}, on: makeOn({}), season: "", today: "", rows: [], statuses: {}, filters: { city: null, tags: [], showPast: false } };
let current = null;
let shownSpot = null; // the spot in the address of the page on show
let renderCount = 0;
let offline = { saved: [] }; // what site/offline.mjs knows of the saved packs and the worker
let pickedSlug = null; // the place just tapped in the picker, until the next render reads it
let readyScope = null; // what the ready strip on show covers: { kind: "parade", row } or { kind: "day", rows }
let readyOpen = false; // whether the strip's detail is open, kept across redraws, closed on another screen
let readyKey = null; // the screen the strip's detail state belongs to

// The status line floats above the tab bar, so it is seen wherever the page is scrolled. It clears
// itself after a while; a newer message restarts the wait.
let sayTimer = 0;
const say = (text, ms = 8000) => {
  statusEl.textContent = text;
  clearTimeout(sayTimer);
  if (text) sayTimer = setTimeout(() => { statusEl.textContent = ""; }, ms);
};
const SLOW = "Getting the parades. The signal is slow.";
let readyViews = null; // the ready check's words (flag "offline-ui"), loaded only with its flag on
let report = null; // the visitor report form (flag "reports"), loaded only with its flag on

// The time of day where the parades are, in minutes after midnight.
function minutesNow(timeZone) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number);
  return h * 60 + m;
}

function todayIn(timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const getJson = async (p) => {
  const res = await fetch(p);
  if (!res.ok) throw new Error(p);
  return res.json();
};

// A region's events.json, with its usual fields put back. Any other file passes through.
const getEvents = (p) => getJson(p).then(decodeEvents);

// What every region shares: the list of regions, the edition, the build.
async function load() {
  let list;
  [list, state.config, state.build] = await Promise.all(["data/regions.json", "data/edition.json", "build.json"].map(getJson));
  // Flags: the build's, plus any this device turned on for itself. Page code asks state.on("<name>").
  let storage = null;
  try { storage = localStorage; } catch { /* storage blocked: the build's flags only */ }
  state.flags = effectiveFlags(state.build.flags ?? {}, readDeviceFlags(storage, state.config.storagePrefix));
  state.on = makeOn(state.flags);
  if (state.on("offline-ui")) readyViews = await import("./lib/ready-views.mjs").catch(() => null);
  state.regions = list.regions;
  state.states = list.states ?? [];
  state.today = todayIn(state.config.timeZone);
  getJson("facts.json").catch(() => null).then((facts) => {
    state.facts = facts;
    if (facts && app.querySelector("section.about") && parseHash(location.hash).view === "about") render();
  });
}

// One region's data: its series, routes, drive times and drawn closures (lib/region-split.mjs).
async function loadRegionForVisit(id, savedData) {
  if (!regionById(state.regions, id)) throw new Error("Unknown region");
  const dir = `data/r/${id}/`;
  // The last three are optional: without them there is no drive line, closures stay in words, no watcher's note
  // shows. All five are asked for at once, so a slow signal is waited on once.
  const optional = (name) => getJson(dir + name).catch(() => null);
  const [data, routes, drive, closures, watch] = await Promise.all([savedData ?? getEvents(dir + "events.json"), getJson(dir + "routes.json").then(decodeRoutes), ...["drive-times.json", "closures.json", "watch.json"].map(optional)]);
  return { region: id, data, routes, drive: decodeDrive(drive), closures, watch: Array.isArray(watch) ? watch : [] };
}

function useRegion(region) {
  Object.assign(state, region);
  state.season = currentSeason(state.data.events, state.today);
  state.rows = paradeRows(state.data, state.season, state.today);
  state.notRolling = notRolling(state.data, state.season);
  state.filters = { city: null, tags: [], showPast: false };
  listAt = null;
  state.statuses = {};
  armStatus();
}

// "Suggest my place": the position is asked for on the tap, worked out here against the regions' boxes, and
// only offered; Yes is a pick, No leaves everything as it was. Never on first open, never switching alone.
// An answer that comes after the person went on by hand is dropped.
let suggest = null;
let asks = 0;
function suggestPlace() {
  const ask = ++asks;
  const answer = (kind, text) => { if (ask === asks) { suggest = typeof kind === "string" ? { kind, text } : kind; redrawRegions(); } };
  if (!navigator.geolocation) return answer("failed", "Your phone did not give a position.");
  answer("asking", "Finding your position.");
  navigator.geolocation.getCurrentPosition(
    (pos) => answer(suggestion(guessRegion({ regions: state.regions, lat: pos.coords.latitude, lon: pos.coords.longitude }))),
    (err) => answer("failed", isRefusal(err) ? "Location is off. Choose a state, or turn on location in settings and try again." : "Your position could not be found."),
    { maximumAge: 300000, timeout: 20000 });
}

// The season the regions list is about, for screens shown before a region is picked.
const seasonOf = () => state.regions[0]?.first?.slice(0, 4) ?? state.season;

// The picker: every place, what this phone holds for it, and one tap to save it for no signal. `picker` is the state
// it shows and its address while it is on screen; a first visit shows it at an address that names nothing.
let picker = null;
// That address means the home list once a place is picked, so the entry is named before a link leaves it: Back
// then shows the states again.
function namePicker() {
  if (parseHash(picker.hash).view === "regions") return;
  readdress("#/regions");
  picker.hash = location.hash;
}
function regionsHtml() {
  return regionsView({ year: seasonOf(), regions: pickable(state.regions), states: state.states, state: picker?.state ?? null, current: state.region, config: state.config, saved: offline.saved, saving: offline.saving ?? [], progress: offline.progress ?? null, suggest, packs: state.build.packs ?? {}, needs: state.build.needs ?? {}, built: state.build.built, timeZone: state.config.timeZone });
}

// The picker follows what is saved, but never under a finger: a redraw between a press and its release
// would swallow the tap, so it waits for the release, and a redraw that changes nothing is skipped. Only the
// parts that changed are swapped, so someone typing in the search keeps the field, the keyboard and their place.
let pressing = false;
function redrawRegions() {
  if (picker?.hash !== location.hash) return; // gone, or a tap has already left it
  if (pressing) { pressing = "late"; return; }
  const html = regionsHtml();
  if (html === lastRegions) return;
  const parts = (text) => [...Object.assign(document.createElement("template"), { innerHTML: text }).content.firstElementChild.children];
  const [was, fresh, shown] = [parts(lastRegions), parts(html), [...app.querySelector(":scope > section")?.children ?? []]];
  lastRegions = html;
  if (was.length !== fresh.length || shown.length !== fresh.length) { app.innerHTML = html; return; }
  const at = document.activeElement;
  shown.forEach((el, i) => {
    if (was[i].outerHTML === fresh[i].outerHTML) return;
    const held = el.contains(at);
    el.replaceWith(fresh[i]);
    // The button just used may be gone (its region is being saved): the region's own link is next to it.
    if (held) (fresh[i].querySelector(`[data-action="${at.dataset.action}"]`) ?? fresh[i].querySelector("a, button"))?.focus({ preventScroll: true });
  });
  const find = app.querySelector("[data-find]");
  if (find?.value) find.dispatchEvent(new Event("input", { bubbles: true }));
}
let lastRegions = "";
document.addEventListener("pointerdown", () => { pressing = true; }, true);
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { const late = pressing === "late"; pressing = false; if (late) setTimeout(redrawRegions, 0); }, true);

// The bar under the header names the region showing and opens the picker in one tap; it is shown on
// every screen that depends on a region, and only where there is another region to switch to.
function showRegionBar(id) {
  const bar = document.querySelector("[data-region-bar]");
  if (!bar) return;
  const region = id && pickable(state.regions).length > 1 ? regionById(state.regions, id) : null;
  bar.hidden = !region;
  if (!region) return;
  const name = document.createElement("strong");
  name.textContent = region.name;
  const change = document.createElement("span");
  change.className = "change";
  change.textContent = "Change";
  bar.replaceChildren("Showing ", name, " ", change);
  bar.setAttribute("aria-label", `Showing ${region.name}. Change region.`);
}

// A pick in the picker makes the place home and saves its data.
function pickRegion(id) {
  save(REGION_KEY, id);
  state.visiting = null;
  savePacks(packsToSave({ via: "pick", region: id, saved: offline.saved }));
}

// Home moves only on a pick; a place reached by a link stays for this visit and saves nothing.
function noteChoice({ id, via }) {
  if (via === "pick") pickRegion(id);
  state.visiting = via === "link" ? id : null;
  state.via = via;
}

// Each row carries its source watcher's notes, by occurrence key. Out of season nothing prunes the
// file, so a note for a day already past is dropped here.
const withWatch = (rows) => rows.map((r) => {
  const notes = state.watch.filter((n) => n.key === r.key && n.key.slice(n.key.lastIndexOf("@") + 1) >= state.today);
  return notes.length ? { ...r, watch: notes } : r;
});
// The rows as shown: with today's same-day statuses added (lib/status.mjs).
const shownRows = () => withWatch(withStatus(state.rows, state.statuses, Date.now()));

// A series' map is drawn only from its own pack in build.json; without one the route stays in words.
const mapOf = (row) => mapPackOf(state.build, row, needsOfSeries());

// What each series on this phone needs, series id to pack ids: build.json lists maps per division, so
// each is worked out from the series itself (kept while the data and the build are the same).
let needsMemo = { data: null, build: null, needs: {} };
function needsOfSeries() {
  if (needsMemo.data !== state.data || needsMemo.build !== state.build) {
    const packs = state.build?.packs ?? {};
    needsMemo = { data: state.data, build: state.build, needs: Object.fromEntries((state.data?.events ?? []).map((e) => [e.id, seriesNeeds(e, packs)])) };
  }
  return needsMemo.needs;
}

// "Save for no signal" on a place reached by a link. `saveRow` is the parade on show, null on a list.
let saveRow = null;
let saveEnd = null; // how the last try ended and for which screen, { on, trouble }
const saveOn = () => `${state.region} ${saveRow?.id}`;
function linkSaveNow() {
  return linkSave({ ...offline, region: state.region, packs: state.build.packs, needs: saveRow ? needsOfSeries()[saveRow.id] : [], trouble: saveEnd?.on === saveOn() ? saveEnd.trouble : null });
}

function saveHtml(row = null) {
  saveRow = row;
  const packs = state.build.packs ?? {};
  if (state.via !== "link" || !packs[`region:${state.region}`]) return "";
  const now = linkSaveNow();
  const { shortName, name } = regionById(state.regions, state.region);
  return saveLine({ ...now, size: sizeText(now.bytes), place: shortName ?? name });
}

// Rewritten in place: a screen reader hears the new state, and the focus stays on it. Progress only moves the bar.
function refreshSave() {
  const el = app.querySelector("[data-save-link]");
  if (!el) return;
  const p = offline.progress;
  el.style.setProperty("--done", p ? `${(100 * p.done) / p.total}%` : 0);
  const next = document.createElement("div");
  next.innerHTML = saveHtml(saveRow);
  const now = next.firstElementChild;
  if (!now || now.innerHTML === el.innerHTML) return;
  const held = el.contains(document.activeElement);
  el.dataset.state = now.dataset.state;
  el.innerHTML = now.innerHTML;
  if (held) el.firstElementChild.focus({ preventScroll: true });
}

function saveLink() {
  const on = saveOn();
  saveEnd = null;
  savePacks(linkSaveNow().left, { reason: saveRow ? "parade" : `region:${state.region}` }).then((reply) => {
    if (reply?.type !== "saved") saveEnd = { on, trouble: !reply ? "unknown" : reply.reason === "quota" ? "full" : "failed" };
    refreshSave();
  });
}

// The ready check (flag offline-ui): one strip on a parade, a day and Today. Null when the flag is
// off or the build has no packs to check against.
function readyOf() {
  if (!readyScope || !readyViews) return null;
  const isParadeDay = state.rows.some((r) => r.date === state.today);
  if (readyScope.kind === "parade") return readyFor(needsOfSeries()[readyScope.row.id] ?? [], { isParadeDay });
  return readyForDay(readyScope.rows, needsOfSeries(), { isParadeDay });
}

function readyHtml() {
  const r = readyOf();
  return r ? readyViews.readyStripView(r, { open: readyOpen, sources: readyScope.kind === "parade" ? readyScope.row.sourceLinks ?? [] : [], invite: { ...invitation(), name: state.config.shortName } }) : "";
}

// The strip is redrawn where it stands, keeping the focus on the same button.
function refreshReady() {
  const el = app.querySelector("[data-ready]");
  if (!el) return;
  const held = el.contains(document.activeElement) ? document.activeElement.dataset.action : null;
  const html = readyHtml();
  if (!html) { el.remove(); return; }
  el.outerHTML = html;
  if (held) app.querySelector(`[data-ready] [data-action='${held}']`)?.focus();
}

// Saving's progress changes only the line, so a screen reader is not read the whole strip again.
function refreshReadyLine() {
  const line = app.querySelector("[data-ready-line]");
  const r = line ? readyOf() : null;
  if (r) line.textContent = r.line;
}

// What this phone has saved, as the Saved on this phone screen shows it.
function savedHtml() {
  if (!readyViews) return regionFailedView();
  const list = readyViews.savedList({ saved: offline.saved, packs: state.build.packs ?? {}, needs: needsOfSeries(), rows: [...state.rows, ...(state.notRolling ?? [])], regions: state.regions });
  return readyViews.savedView(list, { persisted: offline.persisted, estimate: offline.estimate, built: state.build.built, timeZone: state.config.timeZone });
}

function drawSaved() {
  app.innerHTML = savedHtml();
  if (document.activeElement === document.body) app.querySelector("h1")?.focus();
}

// `filtersOpen`: keep the filter panel open while the person is choosing.
function listHtml(filtersOpen = false) {
  const all = shownRows();
  const rows = filterRows(all, state.filters);
  const region = regionById(state.regions, state.region);
  const regionLine = state.via === "link" && region ? linkRegionLine({ save: saveHtml(), region, home: regionById(pickable(state.regions), readSaved(REGION_KEY)) }) : "";
  return listView({ region, routes: state.routes, links: featureLinks(), regionLine, rows, all, cities: cityList(state.rows), tags: tagList(state.rows), filters: state.filters, year: state.season, config: state.config, filtersOpen, title: region?.title, otherRegions: pickable(state.regions).length > 1, notRolling: state.notRolling, stale: staleLine(newestChecked(state.data.events, state.season), state.today) });
}

// The tab for the screen on show is marked as the current page.
function markTab(view) {
  const tab = { list: "tab-list", towns: "tab-list", regions: "tab-list", streets: "tab-list", parade: "tab-list", route: "tab-list", layers: "tab-list", parking: "tab-list", today: "tab-today", meet: "tab-meet", parked: "tab-parked" }[view];
  document.querySelectorAll(".tabs a").forEach((a) => {
    if (a.classList.contains(tab)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

// What the maps ask of the page (site/chart.mjs): whose route a host shows, the points on it, the streets under it.
const closuresOf = (row) => parkingInfo(state.data, row, state.season, state.closures).closures?.shapes ?? [];
const stepsOf = (row) => routeSteps(row, state.routes?.[row.routeGroup], state.season);
const rowOf = (id) => pageRow(shownRows(), id) ?? state.notRolling?.find((r) => r.id === id) ?? null;

// The corner a sign names, while the route still has that stretch this season: { at, row } or null.
function cornerOf(sign, row) {
  const c = sign?.corner;
  if (!c || c.parade !== row?.id || c.season !== state.season) return null;
  const s = stepsOf(row)?.steps[c.n - 1];
  if (!s?.corner || s.street !== c.street || s.to !== c.to) return null;
  const end = traced(state.routes[row.routeGroup]).stretches[c.n - 1].at(-1);
  return end ? { at: fromWorld(end) } : null;
}

const maps = {
  cams: () => place().cams,
  say,
  about(id) {
    const row = id ? rowOf(id) : null;
    const feature = row && state.routes[row.routeGroup];
    return feature ? { row, feature, steps: stepsOf(row), shapes: closuresOf(row) } : null;
  },
  marks({ row, feature, kind }) {
    const out = [];
    const spot = readSpot(readSaved(PARKED_KEY));
    if (spot) out.push({ kind: "car", at: [spot.lon, spot.lat], words: "Car", go: "My car" });
    if (!row) return out;
    const corner = cornerOf(meet.getSign(), row);
    if (corner) out.push({ kind: "meet", at: corner.at, words: "Meet", go: "Meeting corner" });
    if (shownSpot) out.push({ kind: "spot", at: [shownSpot.lon, shownSpot.lat], words: "Shared spot", go: "Shared spot" });
    if (kind === "sight" && current) {
      for (const m of live.mapSightings(row, feature)) out.push({ kind: "sight", at: [m.lon, m.lat], words: m.text });
      for (const m of live.mapParking(row)) out.push({ kind: m.state === "full" ? "full" : "spaces", at: [m.lon, m.lat], words: "" });
    }
    return out;
  },
  car: () => readSpot(readSaved(PARKED_KEY)),
  pinCar, undoCar,
  area: () => regionById(state.regions, state.region ?? readSaved(REGION_KEY))?.box ?? null,
  hasStreets: (c) => Boolean(c.row && mapOf(c.row)),
  async base(c) {
    const pack = c.row ? mapOf(c.row) : parkedMapNow();
    return pack?.path && (await sameVersionServed()) ? { group: pack.group, path: pack.path, dark: isDark() } : null;
  },
  mapCode: () => import("./map.mjs"),
};

// The pair named in the address when both are on this day and differ, else the default pair.
function dayPairBlock(day, ids) {
  const all = [...day.timed, ...day.untimed];
  const named = ids ? ids.map((id) => all.find((r) => r.id === id)) : [];
  const chosen = named.length === 2 && named[0] && named[1] && named[0] !== named[1] ? named : defaultPair(day);
  if (!chosen) return "";
  return pairBlock({ day, pair: chosen.map((r) => r.id), result: doubleHeader(chosen[0], chosen[1], state.drive) });
}

// A device flag alone cannot create a page on the server.
const builtPage = (name) => state.on(name) && state.build.flags[name];

function featureLinks() {
  const here = regionById(state.regions, state.region);
  const path = here && regionPath(here);
  return {
    block: state.on("my-block") && blockHash(),
    display: path && state.on("display") && displayHash(path),
    print: path && builtPage("broadside") && printAddress(state.config, path),
    changes: path && builtPage("changes") && changesAddress(state.config, path),
    embed: path && builtPage("embed") && embedAddress(state.config, path),
    near: state.on("near-here") && "#/near",
    saved: state.on("offline-ui") && "#/saved",
  };
}

function featureContext(route) {
  const { region, data, routes, regions, config, season, today, closures } = state;
  return {
    app, route, region, data, routes, regions, config, season, today, occurrences, say, loadRegionForVisit,
    noticesFor: (series, year) => parkingInfo(data, series, year, closures),
    load: (key) => readSaved(config.storagePrefix + key),
    save: (key, value) => save(config.storagePrefix + key, value),
  };
}

const screens = {
  block: () => import("./block.mjs"),
  "near-make": () => import("./near.mjs"),
  near: () => import("./near.mjs"),
  display: () => import("./display.mjs"),
};

async function openFeature(flag, loadModule, route, turn, rows) {
  const hash = location.hash;
  try {
    const module = await loadModule();
    if (turn !== renderCount || location.hash !== hash) return;
    const ctx = featureContext(route);
    if (flag === "weather") await module.attach(ctx, rows);
    else await module.show(ctx);
  } catch {
    if (turn === renderCount && location.hash === hash && flag !== "weather") showRegionFailure();
  }
}

// Only the render that is about to replace the screen may stop its work.
function leaveScreen(next) {
  document.documentElement.classList.remove("display-mode");
  chart.unmount();
  stopParked();
  live.unmount();
  current = null;
  shownSpot = null;
  readyScope = null;
  // Keep the detail open only on a redraw of the same screen.
  const screen = next ? `${next.view}/${next.id ?? next.date ?? ""}` : null;
  if (screen !== readyKey) { readyKey = screen; readyOpen = false; quietInvite(); }
}

function showScreen(html, route, row = null) {
  app.innerHTML = html;
  markTab(route?.view);
  document.title = pageTitle(route, row, state.config, regionById(state.regions, state.region));
  const heading = app.querySelector("h1") ?? app;
  heading.setAttribute("tabindex", "-1");
  const back = place();
  const held = back.focus && app.querySelector(back.focus);
  if (route?.view === "list") guide.restore();
  (held || heading).focus({ preventScroll: true });
  chart.mount(app, maps);
  window.scrollTo(0, back.y);
}

// Each entry in the browser's history keeps its scroll, the control last used and the maps' cameras for this
// visit, so Back returns to the same row and the same view. history.state numbers the entries; it holds nothing else.
const places = new Map();
let entry = -1; // the page a visit starts on is 0: nothing of ours is before it
let listAt = null; // the list's address last shown
let listDate = null; // the day last picked on the list, for "Find my street"
function place() {
  if (!places.has(entry)) places.set(entry, { y: 0, focus: null, cams: {} });
  return places.get(entry);
}
function arrive() {
  if (Number.isInteger(history.state?.mambo)) entry = history.state.mambo;
  else {
    entry = Math.max(entry, ...places.keys(), -1) + 1;
    places.delete(entry);
    history.replaceState({ mambo: entry }, "");
  }
  place().at = location.hash;
}
const readdress = (hash) => { history.replaceState(history.state, "", hash); place().at = hash; };
// A selector for the control last used, that finds it again after a redraw.
function markOf(el) {
  const link = el?.closest?.("#app a[href], #app [data-action], #app summary");
  if (!link) return null;
  const href = link.getAttribute("href");
  if (href) return `a[href="${CSS.escape(href)}"]`;
  const { action, date } = link.dataset;
  return action ? `[data-action="${action}"]${date ? `[data-date="${date}"]` : ""}` : null;
}

function showRegionFailure() {
  leaveScreen(null);
  picker = null;
  asks++;
  showRegionBar(null);
  showScreen(regionFailedView(), null);
}

// A direct link can arrive before the worker's first status reply. Ask the controller
// before concluding there are no saved divisions, even when registration is offline.
async function savedRegions() {
  if (offline.controlled && !offline.saved.length) await packStatus();
  return state.regions.filter((r) => r.id !== state.region && offline.saved.includes(`region:${r.id}`)).map((r) => r.id);
}

async function render() {
  const turn = ++renderCount;
  const hash = location.hash;
  const resolved = await resolveHash(hash, { loaded: state.data, saved: savedRegions, read: getEvents, online: navigator.onLine !== false });
  if (turn !== renderCount || location.hash !== hash) return;
  if (!resolved) return showRegionFailure();
  const { route: parsed, replaceWith, paradeRegion } = resolved;
  if (replaceWith) readdress(replaceWith);
  const { route, choice, displayed } = routeDecision(parsed, state.on, {
    paradeRegion, regions: state.regions, home: readSaved(REGION_KEY), visiting: state.visiting, picked: pickedSlug,
  });
  // The region first: from the address, a parade's id, a place linked to this visit, home, or the
  // only one there is. Without one, the picker.
  pickedSlug = null;
  if (choice) noteChoice(choice);
  const wanted = choice?.id ?? null;
  if (wanted && wanted !== state.region) {
    const asked = location.hash;
    // A tap that needs the network says it was heard.
    const slow = setTimeout(() => say(SLOW, 60000), 700);
    try {
      const region = await loadRegionForVisit(wanted, wanted === paradeRegion ? resolved.savedData : null);
      if (turn !== renderCount || location.hash !== asked) return;
      useRegion(region);
    } catch {
      if (turn === renderCount && location.hash === asked) showRegionFailure();
      return;
    } finally {
      clearTimeout(slow);
      if (turn === renderCount && statusEl.textContent === SLOW) say("");
    }
  }
  leaveScreen(route);
  const next = displayed.view === "regions" ? { state: route.state ?? null, hash } : null;
  if (!next || !picker || next.state !== picker.state) { suggest = null; asks++; }
  picker = next;
  if (picker) {
    lastRegions = regionsHtml();
    showRegionBar(null);
    showScreen(lastRegions, displayed);
    return;
  }
  showRegionBar(["list", "towns", "route", "layers", "parking", "streets", "meet", "parade", "poster", "program"].includes(displayed.view) ? null : displayed.region);
  let html;
  let row = null;
  const page = screens[route.view];
  let weatherRows;
  if (page) {
    html = "";
  } else if (route.view === "missing") {
    html = notFoundView();
  } else if (route.view === "about") {
    const counts = aboutCounts(state.rows);
    // The counts for every region, from the build's facts; this region's own rows when there are none.
    const byRegion = factRows(state.facts, state.season || seasonOf(), state.regions);
    const sum = (k) => byRegion.reduce((n, r) => n + r[k], 0);
    const all = byRegion ? { total: sum("total"), confirmed: sum("confirmed"), expected: sum("expected") } : counts;
    const subscribe = state.on("subscribe") && state.region ? webcalUrl(state.config, state.region) : null;
    html = aboutView({ links: featureLinks(), config: state.config, build: state.build, counts: all, about: state.config.about ?? null, regionCounts: byRegion, subscribe, year: state.season || seasonOf(), region: regionById(state.regions, state.region), regions: pickable(state.regions), states: state.states, offlineUi: state.on("offline-ui"), privacy: privacyLine({ botCheck: Boolean(state.config.turnstileSiteKey) }) });
  } else if (route.view === "saved") {
    html = savedHtml();
  } else if (route.view === "first-time") {
    html = firstTimerView({ posted: state.data ? postedByCity(state.data, state.season) : [], year: state.season || seasonOf() });
  } else if (route.view === "bingo") {
    html = bingoView({ card: readCard(readSaved(BINGO_KEY)) });
  } else if (route.view === "parked") {
    html = parkedHtml();
  } else if (route.view === "today") {
    const day = dayInfo(shownRows(), state.today);
    if (day.count > 0) readyScope = { kind: "day", rows: [...day.timed, ...day.untimed] };
    weatherRows = [...day.timed, ...day.untimed];
    html = todayView({ region: regionById(state.regions, state.region), routes: state.routes, block: featureLinks().block, day, nowMinutes: minutesNow(state.config.timeZone), next: nextParade(state.rows, 1), ready: readyHtml() });
  } else if (route.view === "day") {
    const day = dayInfo(shownRows(), route.date);
    if (day.count > 0) readyScope = { kind: "day", rows: [...day.timed, ...day.untimed] };
    html = dayView({ day, config: state.config, pairBlock: dayPairBlock(day, route.pair), ready: readyHtml() });
  } else if (route.view === "program") {
    html = programView({ day: dayInfo(shownRows(), route.date), config: state.config });
  } else if (route.view === "poster") {
    row = rowOf(route.id);
    const feature = row && state.routes[row.routeGroup];
    html = row ? posterView({ row, feature, info: routeInfo(row, feature, state.season, { hasMap: Boolean(feature) }), config: state.config }) : notFoundView();
  } else if (["route", "layers", "parking"].includes(route.view)) {
    row = rowOf(route.id);
    const feature = row && state.routes[row.routeGroup];
    if (row && (feature || route.view === "parking")) html = placeScreen(route, row, feature);
    else html = row ? paradeHtml(row, route) : notFoundView();
  } else if (route.view === "streets") {
    const streets = streetIndex(shownRows().filter((r) => r.rolling && (!listDate || r.date === listDate) && (!state.filters.city || r.city === state.filters.city)), state.routes, state.season);
    const street = streets.find((s) => s.slug === route.street);
    html = street ? streetView({ street, matches: street.matches }) : streetsView({ region: regionById(state.regions, state.region), rows: state.rows, streets });
  } else if (route.view === "towns") {
    html = townsView({ region: regionById(state.regions, state.region), rows: state.rows, year: state.season });
  } else if (route.view === "meet") {
    row = route.id ? rowOf(route.id) : null;
    html = meet.view({ row, corner: row ? cornerAt(row, route.n) : null });
  } else if (route.view === "parade") {
    // A series not rolling this season still has its page, which says why.
    row = rowOf(route.id);
    html = row ? paradeHtml(row, route) : notFoundView();
    weatherRows = row;
  } else if (route.view === "sign") {
    row = signRow(state.rows, route.id);
    const f = row ? state.routes[row.routeGroup] : null;
    if (row && f) {
      const p = f.properties;
      const door = doorText(alongRoute(f.geometry.coordinates, p.legs, route.spot), p.legs, p.directionKnown);
      html = signView({ display: featureLinks().display, row, config: state.config, spot: route.spot, door });
    } else {
      html = notFoundView();
    }
  } else if (route.view === "card") {
    row = state.rows.find((r) => r.id === route.id) ?? null;
    html = row && state.routes[row.routeGroup] ? cardView({ row, config: state.config }) : notFoundView();
  } else if (route.view === "admin") {
    html = '<link rel="stylesheet" href="admin/admin.css"><div id="admin-root"><h1>Admin</h1><p>Opening the admin screen...</p></div>';
  } else if (route.view === "fix" && state.on("reports")) {
    const opened = report?.open(route);
    row = opened?.row ?? null;
    html = opened ? opened.html : report ? notFoundView() : "";
  } else {
    // A town's address, or "All in ...", sets the town once; after that the filter is the person's. The Parades tab keeps it.
    if (hash !== listAt && route.region) state.filters.city = cityList(state.rows).find((c) => slug(c) === route.town) ?? null;
    listAt = hash;
    html = listHtml();
  }
  showScreen(html, route, row);
  // Saving starts before the map loads, so the worker fetches the map file once for both. A pack
  // already being saved is not asked for again when the screen is redrawn. It is the page's own
  // save, not the person's first one (no storage ask, no invite showing).
  if (row && route.view === "parade") savePacks(packsToSave({ via: state.via, region: state.region, row, needs: needsOfSeries(), saved: [...offline.saved, ...(offline.saving ?? [])] }), { explicit: false, reason: "parade" });
  if (page) openFeature(route.view, page, route, turn);
  if (weatherRows && state.on("weather")) openFeature("weather", () => import("./weather.mjs"), route, turn, weatherRows);
  if (current) live.start();
  if (row && route.view === "fix") report?.mountCheck();
  if (route.view === "saved") { refreshEstimate(); checkSaved(); }
  if (route.view === "parked" && readSpot(readSaved(PARKED_KEY))) beginParked();
  if (route.view === "admin") {
    if (state.build.packs?.admin && !offline.saved.includes("admin") && !offline.saving.includes("admin")) savePacks(["admin"], { explicit: false });
    mountAdminScreen(turn);
  }
  statusDrawn = statusSig(state.statuses, Date.now());
}

// A parade's own page, with its live parts.
function paradeHtml(row, route) {
  current = row;
  shownSpot = route.spot ?? null;
  const feature = state.routes[row.routeGroup] ?? null;
  const parking = parkingInfo(state.data, row, state.season, state.closures);
  const hasMap = feature !== null;
  readyScope = { kind: "parade", row };
  const liveBlocks = live.mount({ row, feature, seen: route.seen, app, state, say, redrawMap: chart.refresh, store: { read: readSaved, write: save }, parkedSpot: () => readSpot(readSaved(PARKED_KEY)) });
  return paradeView({ weather: state.on("weather"), reports: state.on("reports"),
    row, routeInfo: routeInfo(row, feature, state.season, { hasMap, parking }), config: state.config, spot: route.spot,
    mapLegend: hasMap,
    parking, rules: rulesInfo(state.data, row, state.season), hasRings: hasMap,
    krewe: kreweCardInfo(state.data, row, state.season), places: placesInfo(state.data, row, state.season),
    dayOthers: othersOnDay(state.rows, row), sightings: liveBlocks.sightings, ready: saveHtml(row) || readyHtml(), parkLive: liveBlocks.parkLive,
  });
}

// Its route by street, its map with layers, and its parking: screens of their own.
function placeScreen(route, row, feature) {
  const parking = parkingInfo(state.data, row, state.season, state.closures);
  const info = routeInfo(row, feature, state.season, { hasMap: Boolean(feature), parking });
  const steps = feature && stepsOf(row);
  const sign = meet.getSign();
  if (route.view === "route") return routeView({ row, info, steps, n: route.n ?? 1, config: state.config, sign, corner: cornerOf(sign, row) && sign.corner.n, parking, save: saveHtml(row) });
  if (route.view === "layers") return layersView({ row, info, steps, legend: "", parking });
  current = row;
  const { parkLive } = live.mount({ row, feature, app, state, say, redrawMap: chart.refresh, store: { read: readSaved, write: save }, parkedSpot: () => readSpot(readSaved(PARKED_KEY)) });
  return parkingView({ row, info, steps, parking, rules: rulesInfo(state.data, row, state.season), parkLive, hasRings: Boolean(feature) });
}

// The corner at the end of one stretch, in the shape a sign keeps, only where the route can be trusted to name it.
function cornerAt(row, n) {
  const s = stepsOf(row)?.steps[n - 1];
  return s?.corner ? { parade: row.id, n, street: s.street, to: s.to, place: row.city, season: state.season } : null;
}

// The admin screen is its own module (admin/app.mjs), fetched only when #/admin is opened.
function mountAdminScreen(turn) {
  const root = document.getElementById("admin-root");
  import("./admin/app.mjs")
    .then((m) => { if (turn === renderCount) m.mountAdmin({ root, config: state.config, rows: state.rows, region: regionById(state.regions, state.region), today: state.today, build: state.build }); })
    .catch(() => { root.innerHTML = "<h1>Admin</h1><p>Could not open the admin screen. Reload with a signal once, and it is kept for next time.</p>"; });
}

// Small things kept on this phone: the bingo card and the parked spot.
const BINGO_KEY = "mambo-bingo";
const PARKED_KEY = "mambo-parked";
let bingoUndo = null; // the card "Start a new card" cleared, until the page is left
function readSaved(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; }
}
// Light or dark: the phone's setting until the visitor taps the switch in the header, then their
// choice, kept on this phone. theme.js applies a kept choice before the page is drawn.
const THEME_KEY = "mambo-theme";
const darkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
const isDark = () => {
  const chosen = document.documentElement.getAttribute("data-theme");
  return chosen ? chosen === "dark" : darkQuery?.matches === true;
};
function showTheme() {
  const dark = isDark();
  document.querySelector("[data-action='theme']")?.setAttribute("aria-pressed", dark ? "true" : "false");
  document.querySelector("meta[name='theme-color']")?.setAttribute("content", dark ? "#110d19" : "#faf7ec");
}

function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

function onBingo(form, changed) {
  const card = readCard(null);
  for (const box of form.querySelectorAll("input[name='throw']")) card[Number(box.value)] = box.checked;
  if (!save(BINGO_KEY, card)) say("This phone would not save the card; it lasts until the page closes.");
  app.innerHTML = bingoView({ card });
  app.querySelector(`input[name='throw'][value='${changed?.value}']`)?.focus();
}

// My car: one pin on this phone. Only a deliberate save or a confirmed pin moves it, and Undo puts back exactly
// what was there. The position comes from the maps' shared reading and is never sent anywhere.
const parked = { problem: null, heading: null, onTurn: null, drawn: 0, ask: false };
let carUndo = null; // { was }: what the last save replaced
const LOC_OK_KEY = "mambo-location-ok";
const canCompass = () => typeof window.DeviceOrientationEvent === "function" && (navigator.maxTouchPoints ?? 0) > 0;

function carState() {
  const spot = readSpot(readSaved(PARKED_KEY));
  const problem = parked.problem ?? (["denied", "slow", "unavailable"].includes(fix.state) ? fix.state : null);
  return { spot, here: fix.here, problem, heading: parked.heading, canCompass: canCompass(), platform: thisPlatform(), ask: parked.ask, fixAge: fix.here ? Date.now() - fix.here.at : 0 };
}

function parkedHtml() {
  const now = carState();
  const savedText = now.spot?.at ? `at ${new Date(now.spot.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "";
  return parkedView({ ...now, savedText, note: now.spot?.note ?? "", map: parkedMapNow(), undo: carUndo !== null });
}

// The route-map groups of the person's own region (home, else the one on show): where a pin starts when no position is found.
function homeMapGroups() {
  const home = readSaved(REGION_KEY) ?? state.region;
  return regionPacks({ needs: state.build.needs, packs: state.build.packs, id: home }).filter((id) => id.startsWith("map:")).map((id) => id.slice(4));
}

// The saved map that holds the car (else the person, else any saved map); never fetched at the curb.
function parkedMapNow() {
  const map = parkedMap({ build: state.build, saved: offline.saved, point: readSpot(readSaved(PARKED_KEY)) ?? fix.here, any: true, prefer: homeMapGroups() });
  return map.state === "ready" ? map : { state: map.state, outside: map.outside };
}

// Saves the pin, keeping what it replaced and the reminder that goes with it. False when the phone will not save.
function pinCar({ lat, lon }) {
  const was = readSaved(PARKED_KEY);
  if (!save(PARKED_KEY, { lat, lon, at: new Date().toISOString() })) { say("This phone would not save the spot."); return false; }
  carUndo = { was };
  carChanged();
  return true;
}
function undoCar() {
  if (!carUndo) return;
  save(PARKED_KEY, carUndo.was ?? null);
  carUndo = null;
  say("Car pin put back.");
  carChanged();
}
// The words about the car are redrawn round the map, which stays as it is.
function carChanged() {
  chart.refresh();
  if (parseHash(location.hash).view === "parked") drawParked();
}

function drawParked() {
  const next = document.createElement("div");
  next.innerHTML = parkedHtml();
  for (const part of app.querySelectorAll("[data-car]")) {
    const to = next.querySelector(`[data-car="${part.dataset.car}"]`);
    if (!to || part.contains(document.activeElement) && document.activeElement.matches("input")) continue;
    const held = part.contains(document.activeElement) ? document.activeElement.dataset.action : null;
    part.innerHTML = to.innerHTML;
    if (held) (part.querySelector(`[data-action="${held}"]`) ?? part.querySelector("button"))?.focus({ preventScroll: true });
  }
}
function drawParkedLive() {
  const el = app.querySelector('[data-car="live"]');
  if (!el) return;
  const html = parkedLive(carState());
  if (el.dataset.was !== html) { el.dataset.was = html; el.innerHTML = html; }
}

onFix(({ state: now }) => {
  if (parseHash(location.hash).view !== "parked") return;
  if (now === "ok") { parked.problem = null; parked.ask = false; save(LOC_OK_KEY, true); }
  drawParkedLive();
});

// The first ask comes from a tap (with the reason beside it). A phone that already said yes, here
// or in an earlier visit, is not asked to tap again. Safari on iPhone may not answer the query.
async function beginParked() {
  if (fix.state !== "off") return;
  let known = readSaved(LOC_OK_KEY) === true;
  if (!known) {
    try { known = (await navigator.permissions?.query({ name: "geolocation" }))?.state === "granted"; } catch { known = false; }
  }
  if (parseHash(location.hash).view !== "parked") return;
  if (known) locate(); else parked.ask = true;
  drawParkedLive();
}

// Ask again (the Try again button) without a reload.
function retryParked() {
  parked.problem = null;
  if (readSpot(readSaved(PARKED_KEY))) locate(); else parkHere();
  drawParkedLive();
}

function stopParked() {
  if (parked.onTurn) {
    window.removeEventListener("deviceorientationabsolute", parked.onTurn);
    window.removeEventListener("deviceorientation", parked.onTurn);
  }
  Object.assign(parked, { problem: null, heading: null, onTurn: null, drawn: 0, ask: false });
  carUndo = null;
}

function parkHere() {
  say("Finding your position.");
  askOnce().then((here) => {
    save(LOC_OK_KEY, true);
    parked.problem = null;
    if (pinCar(here)) {
      chart.frameCar();
      say("");
      // The page's own words say it was saved and when: they are read out and brought into view, with nothing over the map.
      const told = app.querySelector('[data-car="head"] p');
      told?.setAttribute("tabindex", "-1");
      told?.focus();
    }
    locate();
  }, (problem) => { say(""); parked.problem = problem; drawParked(); });
}

// The compass: an iPhone asks first and gives webkitCompassHeading; Android gives an absolute alpha.
async function startCompass() {
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function" && (await DeviceOrientationEvent.requestPermission()) !== "granted") {
      say("The compass was not allowed, so there is no arrow. The direction in words still works.");
      return;
    }
  } catch { say("The compass could not be started."); return; }
  if (parked.onTurn) return;
  parked.onTurn = (e) => {
    const heading = typeof e.webkitCompassHeading === "number" ? e.webkitCompassHeading : (e.absolute && typeof e.alpha === "number" ? 360 - e.alpha : null);
    if (heading === null) return;
    parked.heading = heading;
    // A few redraws a second: every reading would flicker.
    const now = Date.now();
    if (now - parked.drawn < 200) return;
    parked.drawn = now;
    drawParkedLive();
  };
  window.addEventListener("ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation", parked.onTurn);
}

// `changed` is the control the person used. Safari does not focus a clicked checkbox, so the
// focused element cannot be trusted to say which one it was.
function onFilter(form, changed) {
  const f = new FormData(form);
  state.filters = { city: f.get("city") || null, tags: f.getAll("tag"), showPast: f.get("past") === "1" };
  const name = changed?.name;
  const value = changed?.value;
  app.innerHTML = listHtml(true);
  const again = [...app.querySelectorAll(`[name="${name}"]`)].find((el) => el.value === value) ?? app.querySelector(`[name="${name}"]`);
  if (again) again.focus();
}

async function share(url, title) {
  if (navigator.share) {
    try { await navigator.share({ title, url }); } catch { /* the person closed the sheet */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    say("Link copied");
  } catch {
    say(url);
  }
}

async function copyCardCode() {
  const box = app.querySelector(".card-code");
  if (!box) return;
  try {
    await navigator.clipboard.writeText(box.value);
    say("Code copied");
  } catch {
    box.focus();
    box.select();
    say("Code selected: copy it from the box.");
  }
}

// One reading for one act. `then` gets it; a refusal shows how to turn Location on, with a way to ask again.
function withPosition(then, again, sorry = () => say("Your phone did not give a position.")) {
  askOnce({ fresh: false }).then(then, (problem) => {
    if (problem === "unavailable") sorry(); else { say(""); showLocationHelp(again, { slow: problem === "slow" }); }
  });
}

// Where you are along the route, from one position reading. It never leaves the phone.
function howFar(row) {
  const note = app.querySelector("[data-along-note]");
  const feature = state.routes[row.routeGroup];
  if (!note || !feature) return;
  note.textContent = "Finding your position.";
  withPosition((here) => {
    const p = feature.properties;
    note.textContent = `${alongText(alongRoute(feature.geometry.coordinates, p.legs, here), p.legs, p.directionKnown)} From your phone's position, which never leaves your phone.`;
  }, () => howFar(row), () => { note.textContent = "Your position could not be found."; });
}

function download(row) {
  const text = paradeIcs(row, state.config, { stamp: new Date().toISOString() });
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = icsFileName(row);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// An absolute address as is; the hash form (no origin set) resolved against this page.
const shareAddress = (u) => new URL(u, location.href).href;

const shareSpot = (row) => withPosition((h) => share(shareAddress(spotUrl(state.config, row.id, h.lat, h.lon)), row.name), () => shareSpot(row));

// A window sign for where the phone is now: the position goes into this page's address only.
const makeSign = (row) => withPosition((h) => { location.hash = signHash(row.id, h.lat, h.lon); }, () => makeSign(row));

const HINT_KEY = "mambo-hint-seen";

function addNotice(html) {
  notices.insertAdjacentHTML("beforeend", html);
}

// With offline-ui on, installing is invited after the first save instead (site/offline.mjs).
function showInstallHint() {
  if (state.on("offline-ui")) return;
  try {
    if (localStorage.getItem(HINT_KEY)) return;
  } catch { /* storage blocked: show the hint, it just may repeat */ }
  const kind = installHint({ userAgent: navigator.userAgent, standalone: navigator.standalone === true, touchPoints: navigator.maxTouchPoints ?? 0 });
  if (!kind) return;
  addNotice(installHintView(kind));
  try { localStorage.setItem(HINT_KEY, "1"); } catch { /* ignored */ }
}

function showPreviewNote() {
  const note = previewNoteSafe({ on: state.on, build: state.build });
  if (note) addNotice(note);
}

// The bar is offered only when a complete newer copy waits on this phone (site/offline.mjs).
let saveTrouble = null; // the words of a save that failed, taken back once the packs are here
let barFor = null; // the waiting version the bar on show is for
// `what` is what changed (site/offline.mjs). Saving's progress rewrites the line in place; any
// other change redraws the strip or, on the saved screen, the list.
function offlineChanged(o, what) {
  if (o.waiting && o.waiting.version !== barFor) {
    barFor = o.waiting.version;
    notices.querySelector("[data-update-bar]")?.remove();
    addNotice(`<div data-update-bar>${updateBarView({ built: o.waiting.built, timeZone: state.config.timeZone })}</div>`);
  }
  if (what === "saved" && saveTrouble && statusEl.textContent === saveTrouble) say("");
  if (what !== "verified") { redrawRegions(); refreshSave(); }
  if (!state.on("offline-ui")) return;
  if (what === "progress") refreshReadyLine();
  else if (parseHash(location.hash).view === "saved") { if (what !== "verified") drawSaved(); }
  else refreshReady();
}

// A page left open keeps up with the clock: on resume, every 15 minutes while it is in front, and
// at midnight where the parades are. When the day or the season has changed the rows are
// recomputed and the screen redrawn, unless a form or the admin screen is open. Each run also
// asks again whether a newer version is waiting.
let clockInterval = 0;
let clockMidnight = 0;

function armClock() {
  clearInterval(clockInterval);
  clearTimeout(clockMidnight);
  const plan = planClock({ timeZone: state.config.timeZone, now: Date.now(), visible: document.visibilityState === "visible" });
  clockInterval = plan.intervalMs ? setInterval(refreshClock, plan.intervalMs) : 0;
  // A second past midnight, so a timer that fires a hair early still finds the new day.
  clockMidnight = setTimeout(refreshClock, plan.midnightMs + 1000);
}

function refreshClock() {
  if (!state.config) return;
  checkForUpdate();
  const before = { today: state.today, season: state.season };
  state.today = todayIn(state.config.timeZone);
  if (state.today !== before.today && state.data) {
    state.season = currentSeason(state.data.events, state.today);
    state.rows = paradeRows(state.data, state.season, state.today);
    state.notRolling = notRolling(state.data, state.season);
    state.statuses = {};
    armStatus();
  }
  const after = { today: state.today, season: state.season };
  if (shouldRerender({ before, after, view: parseHash(location.hash).view, busy: report?.busy() === true })) render();
  armClock();
}

// Same-day statuses: asked for on open, on resume and every 10 minutes while the page
// is in front, on a timer of its own. Kept in memory only. A change in what a line says draws the
// list, Today or parade screen again (never over a form); a change of age alone is written in place.
let statusTimer = 0;
let statusDrawn = "";

const wantsStatus = () => statusWanted({ live: state.config?.live, rows: state.rows, today: state.today });

function armStatus() {
  clearInterval(statusTimer);
  statusTimer = 0;
  if (!state.config || !wantsStatus()) return;
  const plan = planStatusPoll({ visible: document.visibilityState === "visible" });
  if (plan.intervalMs) statusTimer = setInterval(pollStatuses, plan.intervalMs);
  if (plan.fetchNow) pollStatuses();
}

async function pollStatuses() {
  if (!wantsStatus() || document.visibilityState === "hidden" || navigator.onLine === false) return;
  const asked = { region: state.region, date: state.today };
  const got = await fetchStatuses({ live: state.config.live, ...asked });
  if (got.statuses === null || asked.region !== state.region || asked.date !== state.today) return;
  state.statuses = got.statuses;
  const now = Date.now();
  if (shouldRedrawStatus({ before: statusDrawn, after: statusSig(state.statuses, now), view: parseHash(location.hash).view, busy: report?.busy() === true })) {
    const y = window.scrollY;
    await render();
    window.scrollTo(0, y);
    return;
  }
  const index = statusIndex(state.statuses);
  app.querySelectorAll("[data-status-age]").forEach((el) => {
    const parts = statusParts(index[el.dataset.statusAge], now);
    if (parts) el.textContent = parts.age;
  });
}

// The map's code is loaded only when a parade is opened. If another tab has since moved this
// phone to a newer version, this page's own files are gone from the saved copy: loading the map
// now would run the newer version's code beside this page's. build.json, asked for the usual way,
// says which version would answer.
async function sameVersionServed() {
  try {
    const res = await fetch("build.json");
    if (!res.ok) return true;
    const served = await res.json();
    return !needsReload({ currentVersion: state.build?.version, fetchedVersion: served?.version });
  } catch { return true; } // no signal and no saved copy: the map fails on its own
}

// Switch now: the waiting copy takes over, then the page reloads under it (site/offline.mjs).
const reloadWhenReady = () => switchNow();

document.addEventListener("click", (e) => {
  if (picker && e.target.closest?.("#app a, [data-action=suggest-yes]")) namePicker();
  // A tap in the picker is a pick; the same address from anywhere else is a link.
  const pick = e.target.closest?.("a.region-pick");
  if (pick) { place().focus = markOf(pick); pickedSlug = parseHash(pick.getAttribute("href")).region ?? null; return; }
  const map = e.target.closest?.("[data-map]");
  if (map) { chart.click(map); return; }
  const el = e.target.closest("[data-action]");
  place().focus = markOf(e.target) ?? place().focus;
  if (parseHash(location.hash).view === "list") listDate = history.state?.guideDate || null;
  if (el && (guide.click(el, e) || meet.click(el, e))) return;
  // Back to the page before when it is one of ours; opened straight from a link, the page above it. A link that
  // names the states or the regions goes back only when that is the page before.
  if (el && el.dataset.action === "back") {
    const to = el.getAttribute("href");
    if (entry > 0 && (parseHash(to).view !== "regions" || places.get(entry - 1)?.at === to)) { e.preventDefault(); history.back(); }
    return;
  }
  // Another stretch of the same route: the same entry in the history, the same view of the map.
  if (el && el.dataset.action === "step") { e.preventDefault(); keep(); readdress(el.getAttribute("href")); render(); return; }
  if (el && el.dataset.action === "theme") {
    const next = isDark() ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    save(THEME_KEY, next);
    showTheme();
    if (app.querySelector("[data-map-host]")) render(); // the map redraws in the matching colours
    return;
  }
  if (el && el.dataset.action === "dismiss-hint") { el.closest(".notice")?.remove(); return; }
  if (el && el.dataset.action === "reload") { reloadWhenReady(); return; }
  // Asked again in place: with no signal a reload could lose the page itself.
  if (el && el.dataset.action === "retry") { el.disabled = true; (started ? render : start)(); return; }
  if (el && el.dataset.action === "dismiss-invite") { dismissInvite(); return; }
  if (el && el.dataset.action === "install-app") { installApp(); return; }
  if (el && el.dataset.action === "toggle-ready") {
    readyOpen = el.getAttribute("aria-expanded") !== "true";
    el.setAttribute("aria-expanded", String(readyOpen));
    document.getElementById("ready-detail")?.toggleAttribute("hidden", !readyOpen);
    return;
  }
  if (el && el.dataset.action === "save-packs") {
    const reason = el.dataset.region ? `region:${el.dataset.region}` : "parade";
    savePacks((el.dataset.packs ?? "").split(" ").filter(Boolean), { reason }).then((reply) => { if (reply?.type !== "saved") say(saveTrouble = saveFailLine(reply?.reason)); });
    return;
  }
  if (el && el.dataset.action === "remove-packs") {
    removePacks((el.dataset.packs ?? "").split(" ").filter(Boolean)).then((reply) => say(reply?.type === "removed" ? "Removed." : "Could not remove this. Try again."));
    return;
  }
  if (el && el.dataset.action === "copy-link") {
    const failed = () => say("Copy did not work: open the menu and choose Open in browser.");
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(location.href).then(() => say("Copied."), failed); else failed();
    return;
  }
  if (el && el.dataset.action === "save-link") { saveLink(); return; }
  if (el && el.dataset.action === "show-spot") {
    const star = app.querySelector('[data-map="mark"][data-kind="spot"]');
    star?.click();
    star?.closest(".chart")?.scrollIntoView({ block: "center" });
    star?.focus({ preventScroll: true });
    return;
  }
  if (el && el.dataset.action === "send-queued") { report?.sendQueued(); return; }
  if (el && el.dataset.action === "discard-queued") { report?.discardQueued(); return; }
  if (el && (el.dataset.action === "bingo-reset" || el.dataset.action === "bingo-undo")) {
    const undo = el.dataset.action === "bingo-undo";
    const was = undo ? bingoUndo : readCard(readSaved(BINGO_KEY));
    bingoUndo = undo ? null : was;
    save(BINGO_KEY, undo ? was : null);
    app.innerHTML = bingoView({ card: readCard(readSaved(BINGO_KEY)), undo: !undo && was.some(Boolean) });
    app.querySelector(undo ? "[data-action='bingo-reset']" : "[data-action='bingo-undo'],[data-action='bingo-reset']")?.focus();
    say(undo ? "Your card is back." : "New card.");
    return;
  }
  if (el && el.dataset.action === "park-report") { live.parkReport(el.dataset.state); return; }
  if (el && el.dataset.action === "park-here") { parkHere(); return; }
  if (el && el.dataset.action === "suggest-region") { suggestPlace(); return; }
  if (el && el.dataset.action === "suggest-no") { suggest = null; redrawRegions(); return; }
  if (el && el.dataset.action === "suggest-yes") { pickedSlug = el.dataset.path; suggest = null; location.hash = townsHash(el.dataset.path); return; }
  if (el && el.dataset.action === "park-undo") { undoCar(); return; }
  if (el && el.dataset.action === "locate-start") { parked.ask = false; locate(); drawParkedLive(); return; }
  if (el && el.dataset.action === "locate-retry") { retryParked(); return; }
  if (el && el.dataset.action === "park-clear") { const was = readSaved(PARKED_KEY); save(PARKED_KEY, null); carUndo = { was }; carChanged(); say("Spot forgotten."); return; }
  if (el && el.dataset.action === "compass") { startCompass(); return; }
  if (el && el.dataset.action === "copy-card") { copyCardCode(); return; }
  if (el && el.dataset.action === "print") { window.print(); return; }
  if (el && el.dataset.action === "clear-filters") {
    state.filters = { city: null, tags: [], showPast: false };
    app.innerHTML = listHtml();
    app.querySelector("h1")?.focus();
    return;
  }
  if (el && el.dataset.action === "jump") {
    const to = app.querySelector(`section.${el.dataset.to === "spot" ? "spot-tools" : el.dataset.to}`);
    const heading = to?.querySelector("h2") ?? to;
    heading?.scrollIntoView({ block: "start" });
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
    return;
  }
  if (!el || !current) return;
  e.preventDefault();
  say("");
  const action = el.dataset.action;
  if (action === "calendar") { if (canDownload(current)) download(current); }
  else if (action === "share") share(shareAddress(pageUrl(state.config, current.id)), current.name);
  else if (action === "share-spot") shareSpot(current);
  else if (action === "make-sign") makeSign(current);
  else if (action === "how-far") howFar(current);
  else if (action === "see-front" || action === "see-end") live.see(action.slice(4));
  else if (action === "send-sighting") live.send(el.dataset.kind);
});

document.addEventListener("change", (e) => {
  const form = e.target.closest("[data-form='filters']");
  if (form) onFilter(form, e.target);
  const card = e.target.closest?.("[data-form='bingo']");
  if (card) onBingo(card, e.target);
});

document.addEventListener("change", (e) => {
  const form = e.target.closest?.("[data-form='pair']");
  if (!form || parseHash(location.hash).view !== "day") return;
  const f = new FormData(form);
  location.hash = dayHash(parseHash(location.hash).date, [f.get("a"), f.get("b")]);
});

document.addEventListener("submit", (e) => {
  const form = e.target.closest?.("[data-form='fix']");
  if (!form) return;
  e.preventDefault();
  report?.submitFix(form);
});

document.addEventListener("visibilitychange", () => { if (state.config) { if (document.visibilityState === "visible") refreshClock(); else armClock(); } });

document.addEventListener("visibilitychange", armStatus);

// A reminder kept with the car: the level, the row, the color of the door. Kept as it is typed, so a phone
// that locks before the box is left has it.
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("[data-parked-note]")) return;
  const spot = readSaved(PARKED_KEY);
  if (spot) save(PARKED_KEY, { ...spot, note: e.target.value.trim().slice(0, 80) || undefined });
});

// The place being left keeps its scroll; the browser has not moved the page yet.
const keep = () => { place().y = window.scrollY; };
history.scrollRestoration = "manual";
window.addEventListener("hashchange", () => { keep(); arrive(); say(""); if (state.config) render(); });

// Fall back to the module parser if the early script could not load.
if (location.pathname !== "/" || location.search) {
  const { replaceWith } = takeover(location.pathname, location.hash, location.search);
  if (replaceWith !== null) readdress(replaceWith);
}
arrive();

save("mambo-night", null); // night mode was removed; forget a setting saved before
showTheme();
// Following the phone: when its setting changes, the switch and the map follow too.
darkQuery?.addEventListener?.("change", () => {
  if (document.documentElement.hasAttribute("data-theme")) return;
  showTheme();
  if (app.querySelector("[data-map-host]")) render();
});

// One message whether the data could not be fetched or the first screen could not be drawn:
// either way there is no list to show.
let started = false;
const start = () => load().then(() => {
  // The report form follows the first screen, never holds it up.
  if (state.on("reports")) import("./report.mjs").then((m) => {
    report = m;
    report.mount({ app, notices, state, say, render, addNotice });
    report.showUnsent();
    if (parseHash(location.hash).view === "fix") render();
  }, () => {});
  const tools = { app, state, say, render, read: readSaved, save, featureLinks };
  guide.mount(tools);
  meet.mount(tools);
  offline = initOffline({ config: state.config, build: state.build, onChange: offlineChanged, ui: readyViews });
  // A feature this phone turned on for itself is saved for no signal; a whole copy costs only a check.
  savePacks(featurePacks({ packs: state.build.packs, flags: state.flags }), { explicit: false });
  showPreviewNote(); showInstallHint(); refreshClock();
  started = true;
  return render();
}).catch(() => {
  app.innerHTML = '<p>Could not load the parade list. Check your connection.</p><div class="actions"><button type="button" class="primary" data-action="retry">Try again</button></div>';
});
start();
