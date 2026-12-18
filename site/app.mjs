// Thin glue: fetch the data, pick a view, put it on the page. Logic lives in lib/.
import { paradeRows, notRolling, aboutCounts, nextParade, othersOnDay, filterRows, dayInfo, doubleHeader, defaultPair, cityList, tagList, routeInfo, parkingInfo, rulesInfo, postedByCity, kreweCardInfo, placesInfo, pageRow, signRow } from "./lib/view-model.mjs";
import * as occurrences from "./lib/occurrences.mjs";
import { blockHash, changesAddress, displayHash, embedAddress, routeDecision, printAddress, webcalUrl, parseHash, dayHash, resolveHash, pageUrl, spotUrl, signHash, regionHash, takeover } from "./lib/links.mjs";
import { paradeIcs, icsFileName, canDownload } from "./lib/ics.mjs";
import { regionById, regionPath, pickable, guessRegion, suggestion, REGION_KEY } from "./lib/regions.mjs";
import { regionsView, listView, paradeView, dayView, todayView, pairBlock, aboutView, notFoundView, pageTitle, installHintView, updateBarView, linkRegionLine, regionFailedView, readyStripView, savedView, previewNoteSafe, firstTimerView, cardView, signView, MAP_FAILED } from "./lib/views.mjs";
import { featurePacks, installHint, needsReload, packsToSave, mapPackOf, parkedMap, regionPacks, savedList, saveFailLine, seriesNeeds } from "./lib/offline.mjs";
import { mapLegend, dropBoxedLegend, dropClosureLegend, dropLotsLegend } from "./lib/map-legend.mjs";
import { readCard, bingoView, readSpot, parkedView, STALE_FIX_MS, fixAgeLine } from "./lib/tools.mjs";
import { alongRoute, alongText, doorText } from "./lib/along.mjs";
import { decodeRoutes } from "./lib/route-code.mjs";
import { effectiveFlags, makeOn, readDeviceFlags } from "./lib/flags.mjs";
import { currentSeason } from "./lib/occurrences.mjs";
import { privacyLine } from "./lib/wire.mjs";
import { newestChecked, staleLine } from "./lib/stale.mjs";
import { planClock, shouldRerender } from "./lib/clock.mjs";
import { withStatus, planStatusPoll, statusWanted, statusSig, statusParts, statusIndex, shouldRedrawStatus } from "./lib/status.mjs";
import { fetchStatuses } from "./status.mjs";
import { isNoFix, isRefusal, isSlow } from "./lib/location-help.mjs";
import { showLocationHelp, thisPlatform } from "./location-help.mjs";
import * as live from "./live.mjs";
import * as report from "./report.mjs";
import { initOffline, packStatus, savePacks, removePacks, refreshEstimate, checkSaved, readyFor, readyForDay, checkForUpdate, switchNow, invitation, dismissInvite, installApp, quietInvite } from "./offline.mjs";

const app = document.getElementById("app");
const statusEl = document.getElementById("status");
const notices = document.getElementById("notices");
// `via` is how the region on show was reached (lib/regions.mjs); `visiting` a place reached by a
// link, shown for this visit only.
const state = { region: null, via: null, visiting: null, regions: [], drive: null, watch: [], data: null, routes: null, config: null, build: null, flags: {}, on: makeOn({}), season: "", today: "", rows: [], statuses: {}, filters: { city: null, tags: [], showPast: false } };
let current = null;
let shownParking = null; // the parking info of the parade page on show
let mapHandle = null; // the map on the page now, if any
let renderCount = 0;
let offline = { saved: [] }; // what site/offline.mjs knows of the saved packs and the worker
let pickedSlug = null; // the place just tapped in the picker, until the next render reads it
let readyScope = null; // what the ready strip on show covers: { kind: "parade", row } or { kind: "day", rows }
let readyOpen = false; // whether the strip's detail is open, kept across redraws, closed on another screen
let readyKey = null; // the screen the strip's detail state belongs to

// The status line floats above the tab bar, so it is seen wherever the page is scrolled. It clears
// itself after a while; a newer message restarts the wait.
let sayTimer = 0;
const say = (text) => {
  statusEl.textContent = text;
  clearTimeout(sayTimer);
  if (text) sayTimer = setTimeout(() => { statusEl.textContent = ""; }, 8000);
};
report.mount({ app, notices, state, say, render, addNotice });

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

// What every region shares: the list of regions, the edition, the build.
async function load() {
  let list;
  [list, state.config, state.build] = await Promise.all(["data/regions.json", "data/edition.json", "build.json"].map(getJson));
  // Flags: the build's, plus any this device turned on for itself. Page code asks state.on("<name>").
  let storage = null;
  try { storage = localStorage; } catch { /* storage blocked: the build's flags only */ }
  state.flags = effectiveFlags(state.build.flags ?? {}, readDeviceFlags(storage, state.config.storagePrefix));
  state.on = makeOn(state.flags);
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
  const [data, routes] = await Promise.all([savedData ?? getJson(dir + "events.json"), getJson(dir + "routes.json").then(decodeRoutes)]);
  // Drive times are optional: without the file the drive line is left out.
  const drive = await fetch(dir + "drive-times.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Drawn closures are optional too: without the file the closures stay in words.
  const closures = await fetch(dir + "closures.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // The source watcher's notes: without the file, no note shows.
  const watch = await fetch(dir + "watch.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  return { region: id, data, routes, drive, closures, watch: Array.isArray(watch) ? watch : [] };
}

function useRegion(region) {
  Object.assign(state, region);
  state.season = currentSeason(state.data.events, state.today);
  state.rows = paradeRows(state.data, state.season, state.today);
  state.notRolling = notRolling(state.data, state.season);
  state.filters = { city: null, tags: [], showPast: false };
  state.statuses = {};
  armStatus();
}

// "Suggest my place": the position is asked for on the tap, worked out here against the regions' boxes, and
// only offered; Yes is a pick, No leaves everything as it was. Never on first open, never switching alone.
let suggest = null;
function suggestPlace() {
  if (!navigator.geolocation) { suggest = { kind: "failed", text: "Your phone did not give a position." }; redrawRegions(); return; }
  suggest = { kind: "asking", text: "Finding your position." };
  redrawRegions();
  navigator.geolocation.getCurrentPosition((pos) => {
    suggest = suggestion(guessRegion({ regions: state.regions, lat: pos.coords.latitude, lon: pos.coords.longitude }));
    redrawRegions();
  }, (err) => {
    if (isRefusal(err)) { suggest = null; redrawRegions(); showLocationHelp(suggestPlace); } else { suggest = { kind: "failed", text: "Your position could not be found." }; redrawRegions(); }
  }, { maximumAge: 300000, timeout: 20000 });
}

// The picker: every place, what this phone holds for it, and one tap to save it for no signal.
function regionsHtml() {
  return regionsView({ regions: pickable(state.regions), states: state.states, state: parseHash(location.hash).state ?? null, current: state.region, config: state.config, saved: offline.saved, saving: offline.saving ?? [], progress: offline.progress ?? null, suggest, packs: state.build.packs ?? {}, needs: state.build.needs ?? {}, built: state.build.built, timeZone: state.config.timeZone });
}

// The picker follows what is saved, but never under a finger: a redraw between a press and its release
// would swallow the tap, so it waits for the release, and a redraw that changes nothing is skipped.
let pressing = false;
function redrawRegions() {
  if (parseHash(location.hash).view !== "regions") return;
  if (pressing) { pressing = "late"; return; }
  const html = regionsHtml();
  if (html === lastRegions) return;
  const was = document.activeElement?.dataset?.region;
  app.innerHTML = html;
  lastRegions = html;
  if (was) app.querySelector(`[data-region="${was}"]`)?.focus();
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

// A pick (in the picker, or "Keep it on this phone") makes the place home and saves its data.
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

// The ready check (flag offline-ui): one strip on a parade, a day and Today. Null when the flag is
// off or the build has no packs to check against.
function readyOf() {
  if (!readyScope || !state.on("offline-ui")) return null;
  const isParadeDay = state.rows.some((r) => r.date === state.today);
  if (readyScope.kind === "parade") return readyFor(needsOfSeries()[readyScope.row.id] ?? [], { isParadeDay });
  return readyForDay(readyScope.rows, needsOfSeries(), { isParadeDay });
}

function readyHtml() {
  const r = readyOf();
  return r ? readyStripView(r, { open: readyOpen, sources: readyScope.kind === "parade" ? readyScope.row.sourceLinks ?? [] : [], invite: { ...invitation(), name: state.config.shortName } }) : "";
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
  const list = savedList({ saved: offline.saved, packs: state.build.packs ?? {}, needs: needsOfSeries(), rows: [...state.rows, ...(state.notRolling ?? [])], regions: state.regions });
  return savedView(list, { persisted: offline.persisted, estimate: offline.estimate, built: state.build.built, timeZone: state.config.timeZone });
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
  const regionLine = state.via === "link" && region ? linkRegionLine({ region, home: regionById(pickable(state.regions), readSaved(REGION_KEY)) }) : "";
  return listView({ links: featureLinks(), regionLine, rows, all, cities: cityList(state.rows), tags: tagList(state.rows), filters: state.filters, year: state.season, config: state.config, filtersOpen, title: region?.title, otherRegions: pickable(state.regions).length > 1, notRolling: state.notRolling, stale: staleLine(newestChecked(state.data.events, state.season), state.today) });
}

// The tab for the screen on show is marked as the current page.
function markTab(view) {
  const tab = { list: "tab-list", today: "tab-today", parked: "tab-parked" }[view];
  document.querySelectorAll(".tabs a").forEach((a) => {
    if (a.classList.contains(tab)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

// The map is an extra: any failure leaves one sentence in its place and the route in words.
// Every sentence that speaks of the walk rings goes when the rings are not on the map.
const dropBoxedNotes = () => {
  app.querySelectorAll("[data-boxed-text]").forEach((el) => { el.textContent = el.dataset.noMap; }); // no streets marked on the map
  app.querySelectorAll("[data-map-legend]").forEach((el) => { el.textContent = dropBoxedLegend(el.textContent); });
  app.querySelectorAll("[data-boxed-key]").forEach((el) => el.remove());
};
const dropClosureNotes = () => {
  app.querySelectorAll("[data-closure-drawn]").forEach((el) => el.remove());
  app.querySelectorAll("[data-map-legend]").forEach((el) => { el.textContent = dropClosureLegend(el.textContent); });
};
const dropLotsNotes = () => app.querySelectorAll("[data-map-legend]").forEach((el) => { el.textContent = dropLotsLegend(el.textContent); });
const dropSitNotes = () => app.querySelectorAll("[data-sit-text]").forEach((el) => { el.textContent = el.dataset.noMap; });
const dropWaitNotes = () => app.querySelectorAll("[data-wait-map]").forEach((el) => el.remove());
const dropRingsNotes = () => app.querySelectorAll("[data-rings-note]").forEach((el) => el.remove());

function startMap(pack, feature, spot, turn, closures, sightings, parking, car) {
  const block = app.querySelector("[data-map-block]");
  const box = block?.querySelector("[data-map]");
  const note = block?.querySelector("[data-map-note]");
  if (!box) return;
  const failed = () => {
    if (turn !== renderCount || !block.isConnected) return;
    const p = document.createElement("p");
    p.className = "map-note";
    p.textContent = `${MAP_FAILED} `;
    if (!offline.saved.includes(`map:${pack.group}`)) {
      const more = document.createElement("a");
      more.href = "#/regions";
      more.textContent = "Save this region for the map";
      p.append(more);
    }
    block.replaceChildren(p);
    dropRingsNotes(); // no map, so no rings to explain
    dropBoxedNotes(); // no map to mark the streets on
    dropSitNotes(); // no dots to point at
    dropClosureNotes(); // no red lines to point at
    dropLotsNotes(); // no squares to point at
    dropWaitNotes(); // no bands to point at
  };
  sameVersionServed()
    .then((same) => {
      if (same) return import("./map.mjs");
      throw new Error("newer version");
    })
    .then((m) => m.showMap(box, { group: pack.group, mapPath: pack.path, feature, spot, car, onPin: pinFromParade, sightings, parking, noRings: dropRingsNotes, noBoxed: dropBoxedNotes, noSit: dropSitNotes, noLots: dropLotsNotes, noWait: dropWaitNotes, closures, noClosures: dropClosureNotes, say: (text) => { if (note.isConnected) note.textContent = text; } }))
    .then((handle) => {
      if (turn !== renderCount) return handle.destroy(); // the person moved on while it loaded
      mapHandle = handle;
      note.textContent = "";
      // Sightings and parking reports that came in while the map loaded go on it now, not at the next tick.
      if (current) {
        handle.setSightings?.(live.mapSightings(current, feature));
        handle.setParking?.(live.mapParking(current));
      }
    })
    .catch(failed);
}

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
  mapHandle?.destroy();
  mapHandle = null;
  stopParked();
  live.unmount();
  current = null;
  shownParking = null;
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
  heading.focus();
  if (route?.view !== "regions") window.scrollTo(0, 0);
}

function showRegionFailure() {
  leaveScreen(null);
  suggest = null;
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
  const resolved = await resolveHash(hash, { loaded: state.data, saved: savedRegions, read: getJson, online: navigator.onLine !== false });
  if (turn !== renderCount || location.hash !== hash) return;
  if (!resolved) return showRegionFailure();
  const { route: parsed, replaceWith, paradeRegion } = resolved;
  if (replaceWith) history.replaceState(null, "", replaceWith);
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
    try {
      const region = await loadRegionForVisit(wanted, wanted === paradeRegion ? resolved.savedData : null);
      if (turn !== renderCount || location.hash !== asked) return;
      useRegion(region);
    } catch {
      if (turn === renderCount && location.hash === asked) showRegionFailure();
      return;
    }
  }
  leaveScreen(route);
  if (displayed.view === "regions") {
    lastRegions = regionsHtml();
    showRegionBar(null);
    showScreen(lastRegions, displayed);
    return;
  }
  suggest = null;
  showRegionBar(displayed.region);
  let html;
  let row = null;
  let feature = null;
  let pack = null; // the map file of the parade on show
  const page = screens[route.view];
  let weatherRows;
  if (page) {
    html = "";
  } else if (route.view === "missing") {
    html = notFoundView();
  } else if (route.view === "about") {
    const counts = aboutCounts(state.rows);
    // The counts for every region, from the build's facts; this region's own rows when there are none.
    const byRegion = state.facts?.bySeason?.[state.season] ?? null;
    const sum = (k) => byRegion.reduce((n, r) => n + r[k], 0);
    const all = byRegion ? { total: sum("total"), confirmed: sum("confirmed"), expected: sum("expected") } : counts;
    const subscribe = state.on("subscribe") && state.region ? webcalUrl(state.config, state.region) : null;
    html = aboutView({ links: featureLinks(), config: state.config, build: state.build, counts: all, about: state.config.about ?? null, regionCounts: byRegion, subscribe, year: state.season, region: regionById(state.regions, state.region), regions: pickable(state.regions), states: state.states, offlineUi: state.on("offline-ui"), privacy: privacyLine({ botCheck: Boolean(state.config.turnstileSiteKey) }) });
  } else if (route.view === "saved") {
    html = savedHtml();
  } else if (route.view === "first-time") {
    html = firstTimerView({ posted: postedByCity(state.data, state.season), year: state.season });
  } else if (route.view === "bingo") {
    html = bingoView({ card: readCard(readSaved(BINGO_KEY)) });
  } else if (route.view === "parked") {
    html = parkedHtml();
  } else if (route.view === "today") {
    const day = dayInfo(shownRows(), state.today);
    if (day.count > 0) readyScope = { kind: "day", rows: [...day.timed, ...day.untimed] };
    weatherRows = [...day.timed, ...day.untimed];
    html = todayView({ block: featureLinks().block, day, nowMinutes: minutesNow(state.config.timeZone), next: nextParade(state.rows, 1), ready: readyHtml() });
  } else if (route.view === "day") {
    const day = dayInfo(state.rows, route.date);
    if (day.count > 0) readyScope = { kind: "day", rows: [...day.timed, ...day.untimed] };
    html = dayView({ day, config: state.config, pairBlock: dayPairBlock(day, route.pair), ready: readyHtml() });
  } else if (route.view === "parade") {
    // A series not rolling this season still has its page, which says why.
    const rows = shownRows();
    row = pageRow(rows, route.id) ?? state.notRolling.find((r) => r.id === route.id) ?? null;
    if (row) {
      current = row;
      feature = state.routes[row.routeGroup] ?? null;
      pack = feature ? mapOf(row) : null;
      const withMap = pack !== null;
      const parking = parkingInfo(state.data, row, state.season, state.closures);
      shownParking = parking;
      readyScope = { kind: "parade", row };
      const liveBlocks = live.mount({ row, feature, seen: route.seen, app, state, say, getMap: () => mapHandle, store: { read: readSaved, write: save }, parkedSpot: () => readSpot(readSaved(PARKED_KEY)) });
      weatherRows = row;
      html = paradeView({ weather: state.on("weather"), reports: state.on("reports"),
        row, routeInfo: routeInfo(row, feature, state.season, { hasMap: withMap, parking }), config: state.config, spot: route.spot,
        mapLegend: withMap ? mapLegend(feature, { closures: parking.closures != null }) : null,
        parking, rules: rulesInfo(state.data, row, state.season), hasRings: withMap,
        krewe: kreweCardInfo(state.data, row, state.season), places: placesInfo(state.data, row, state.season),
        dayOthers: othersOnDay(rows, row), sightings: liveBlocks.sightings, ready: readyHtml(),
        parkLive: liveBlocks.parkLive,
      });
    } else {
      html = notFoundView();
    }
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
    html = '<div id="admin-root"><h1>Admin</h1><p>Opening the admin screen...</p></div>';
  } else if (route.view === "fix" && state.on("reports")) {
    const opened = report.open(route);
    row = opened?.row ?? null;
    html = opened ? opened.html : notFoundView();
  } else {
    html = listHtml();
  }
  showScreen(html, route, row);
  // Saving starts before the map loads, so the worker fetches the map file once for both. A pack
  // already being saved is not asked for again when the screen is redrawn. It is the page's own
  // save, not the person's first one (no storage ask, no invite showing).
  if (row && route.view === "parade") savePacks(packsToSave({ via: state.via, region: state.region, row, needs: needsOfSeries(), saved: [...offline.saved, ...(offline.saving ?? [])] }), { explicit: false, reason: "parade" });
  if (page) openFeature(route.view, page, route, turn);
  if (weatherRows && state.on("weather")) openFeature("weather", () => import("./weather.mjs"), route, turn, weatherRows);
  if (pack) startMap(pack, feature, route.spot ?? null, turn, shownParking?.closures?.shapes ?? null, live.mapSightings(row, feature), live.mapParking(row), readSpot(readSaved(PARKED_KEY)));
  if (row && route.view === "parade") live.start();
  if (row && route.view === "fix" && state.on("reports")) report.mountCheck();
  if (route.view === "saved") { refreshEstimate(); checkSaved(); }
  if (route.view === "parked") syncParkedMap();
  if (route.view === "parked" && readSpot(readSaved(PARKED_KEY))) beginParked();
  if (route.view === "admin") {
    if (state.build.packs?.admin && !offline.saved.includes("admin") && !offline.saving.includes("admin")) savePacks(["admin"], { explicit: false });
    mountAdminScreen(turn);
  }
  statusDrawn = statusSig(state.statuses, Date.now());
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

// Where I parked: the position is watched only while this page is open, and never sent anywhere.
const parked = { here: null, problem: null, heading: null, watch: null, onTurn: null, drawn: 0, ask: false, timer: null, handle: null, mapEl: null, mapGroup: null, mapFailed: false, undo: null };
const LOC_OK_KEY = "mambo-location-ok";
const canCompass = () => typeof window.DeviceOrientationEvent === "function" && (navigator.maxTouchPoints ?? 0) > 0;
// A refusal and a phone with Location off get one help panel ("denied"); a timeout gets it too, with
// a "still looking" line ("slow").
const problemOf = (err) => (isRefusal(err) ? "denied" : isSlow(err) ? "slow" : "unavailable");
const toHere = (pos) => ({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, at: pos.timestamp || Date.now() });

function parkedHtml() {
  const spot = readSpot(readSaved(PARKED_KEY));
  const savedText = spot?.at ? `at ${new Date(spot.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "";
  const map = parked.mapFailed ? { state: "failed" } : parkedMapNow(spot);
  return parkedView({ spot, savedText, here: parked.here, problem: parked.problem, heading: parked.heading, canCompass: canCompass(), platform: thisPlatform(), ask: parked.ask, map, undo: parked.undo !== null, fixAge: parked.here?.at ? Date.now() - parked.here.at : 0 });
}

// The route-map groups of the person's own region (home, else the one on show): where a tap starts when no position is found.
function homeMapGroups() {
  const home = readSaved(REGION_KEY) ?? state.region;
  return regionPacks({ needs: state.build.needs, packs: state.build.packs, id: home }).filter((id) => id.startsWith("map:")).map((id) => id.slice(4));
}

// The saved map that holds the car (else the person, else any saved map); never fetched at the curb.
const parkedMapNow = (spot) => parkedMap({ build: state.build, saved: offline.saved, point: spot ?? parked.here, any: parked.problem !== null, prefer: homeMapGroups() });

function dropParkedMap() {
  parked.handle?.destroy();
  Object.assign(parked, { handle: null, mapEl: null, mapGroup: null });
}

// Puts the map on the page after a draw: the same map element goes back into the redrawn page, so a
// new fix moves the dots and does not rebuild the map.
function syncParkedMap() {
  const spot = readSpot(readSaved(PARKED_KEY));
  const map = parkedMapNow(spot);
  if (map.state !== "ready" || parked.mapGroup !== map.group) dropParkedMap();
  const slot = app.querySelector("[data-parked-map]");
  if (map.state !== "ready" || !slot) return;
  if (parked.mapGroup === map.group) {
    if (parked.mapEl !== slot) { slot.replaceWith(parked.mapEl); parked.handle?.resize(); }
    parked.handle?.update({ spot, here: parked.here });
    return;
  }
  parked.mapGroup = map.group;
  parked.mapEl = slot;
  const mounted = () => parked.mapEl === slot && parked.mapGroup === map.group;
  sameVersionServed()
    .then((same) => { if (same) return import("./map.mjs"); throw new Error("newer version"); })
    .then((m) => m.showParkedMap(slot, { group: map.group, mapPath: map.path, bounds: map.bounds, spot, here: parked.here, onPin: pinSpot }))
    .then((handle) => {
      if (!mounted()) return handle.destroy();
      parked.handle = handle;
      handle.update({ spot: readSpot(readSaved(PARKED_KEY)), here: parked.here });
      const note = app.querySelector("[data-map-note]");
      if (note) note.textContent = "";
    })
    .catch(() => { if (mounted()) { dropParkedMap(); parked.mapFailed = true; redrawParked(); } });
}

// "Pin my car here" on a parade map: the next tap saves the car there. Where I parked shows it.
function pinFromParade(lat, lon) {
  const button = app.querySelector("[data-action='map-pin']");
  button?.setAttribute("aria-pressed", "false");
  if (button) button.textContent = "Pin my car here";
  if (!save(PARKED_KEY, { lat, lon, at: new Date().toISOString() })) { say("This phone would not save the spot."); return; }
  mapHandle?.setCar?.({ lat, lon });
  say("Car pinned. Where I parked shows it.");
}

// A tap on the map drops or moves the car pin; "Put the pin back" undoes it.
function pinSpot(lat, lon) {
  const prev = readSaved(PARKED_KEY);
  if (!save(PARKED_KEY, { lat, lon, at: new Date().toISOString() })) { say("This phone would not save the spot."); return; }
  parked.undo = { prev };
  say("Car pin set where you tapped.");
  redrawParked();
  if (parked.watch === null && parked.problem === null) beginParked();
}

function redrawParked() {
  if (parseHash(location.hash).view !== "parked") return;
  const action = document.activeElement?.dataset?.action;
  app.innerHTML = parkedHtml();
  syncParkedMap();
  if (action) app.querySelector(`[data-action='${action}']`)?.focus();
}

// The first ask comes from a tap (with the reason beside it). A phone that already said yes, here
// or in an earlier visit, is not asked to tap again. Safari on iPhone may not answer the query.
async function beginParked() {
  let known = readSaved(LOC_OK_KEY) === true;
  if (!known) {
    try { known = (await navigator.permissions?.query({ name: "geolocation" }))?.state === "granted"; } catch { known = false; }
  }
  if (parseHash(location.hash).view !== "parked" || parked.watch !== null) return;
  if (known) startParked();
  else { parked.ask = true; redrawParked(); }
}

// Ask again (the Try again button, or coming back from settings) without a reload.
function retryParked() {
  if (parseHash(location.hash).view !== "parked") return;
  if (parked.watch !== null) navigator.geolocation?.clearWatch(parked.watch);
  parked.watch = null;
  parked.problem = null;
  parked.ask = false;
  if (readSpot(readSaved(PARKED_KEY))) startParked(); else parkHere();
  redrawParked();
}

function startParked() {
  if (parked.watch !== null) return;
  parked.ask = false;
  if (!navigator.geolocation) { parked.problem = "unavailable"; redrawParked(); return; }
  parked.watch = navigator.geolocation.watchPosition(
    (pos) => { parked.here = toHere(pos); parked.problem = null; save(LOC_OK_KEY, true); redrawParked(); },
    (err) => { parked.problem = problemOf(err); redrawParked(); },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
  );
  // The age of the position on show ticks by itself, in place, every 15 seconds.
  parked.timer ??= setInterval(tickFixAge, 15000);
}

function tickFixAge() {
  const el = app.querySelector("[data-fix-age]");
  if (!el || !parked.here?.at) return;
  const age = Date.now() - parked.here.at;
  el.textContent = fixAgeLine(age);
  el.className = age >= STALE_FIX_MS ? "warn" : "credit";
}

function stopParked() {
  dropParkedMap();
  clearInterval(parked.timer);
  if (parked.watch !== null) navigator.geolocation?.clearWatch(parked.watch);
  if (parked.onTurn) {
    window.removeEventListener("deviceorientationabsolute", parked.onTurn);
    window.removeEventListener("deviceorientation", parked.onTurn);
  }
  Object.assign(parked, { here: null, problem: null, heading: null, watch: null, onTurn: null, drawn: 0, ask: false, timer: null, mapFailed: false, undo: null });
}

function parkHere() {
  if (!navigator.geolocation) { parked.problem = "unavailable"; redrawParked(); return; }
  say("Finding your position.");
  navigator.geolocation.getCurrentPosition((pos) => {
    const here = toHere(pos);
    save(LOC_OK_KEY, true);
    if (!save(PARKED_KEY, { lat: here.lat, lon: here.lon, at: new Date().toISOString() })) { say("This phone would not save the spot."); return; }
    say("Spot saved.");
    parked.undo = null;
    parked.here = here;
    parked.problem = null;
    redrawParked();
    startParked();
  }, (err) => { say(""); parked.problem = problemOf(err); redrawParked(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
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
    redrawParked();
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

// Where you are along the route, from one position reading. It never leaves the phone.
function howFar(row) {
  const note = app.querySelector("[data-along-note]");
  const feature = state.routes[row.routeGroup];
  if (!note || !feature) return;
  if (!navigator.geolocation) { note.textContent = "This phone cannot give a position."; return; }
  note.textContent = "Finding your position.";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (!note.isConnected) return;
      const p = feature.properties;
      const at = alongRoute(feature.geometry.coordinates, p.legs, { lat: pos.coords.latitude, lon: pos.coords.longitude });
      note.textContent = `${alongText(at, p.legs, p.directionKnown)} From your phone's position, which never leaves your phone.`;
    },
    (err) => {
      if (!note.isConnected) return;
      if (isNoFix(err)) { note.textContent = ""; showLocationHelp(() => howFar(row), { slow: isSlow(err) }); } else note.textContent = "Your position could not be found.";
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  );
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

function shareSpot(row) {
  const refused = (err) => (isNoFix(err) ? showLocationHelp(() => shareSpot(row), { slow: isSlow(err) }) : say("Your phone did not give a position."));
  if (!navigator.geolocation) return refused();
  navigator.geolocation.getCurrentPosition(
    (pos) => share(shareAddress(spotUrl(state.config, row.id, pos.coords.latitude, pos.coords.longitude)), row.name),
    refused,
  );
}

// A window sign for where the phone is now: the position goes into this page's address only.
function makeSign(row) {
  const refused = (err) => (isNoFix(err) ? showLocationHelp(() => makeSign(row), { slow: isSlow(err) }) : say("Your phone did not give a position."));
  if (!navigator.geolocation) return refused();
  navigator.geolocation.getCurrentPosition(
    (pos) => { location.hash = signHash(row.id, pos.coords.latitude, pos.coords.longitude); },
    refused,
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  );
}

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
let barFor = null; // the waiting version the bar on show is for
// `what` is what changed (site/offline.mjs). Saving's progress rewrites the line in place; any
// other change redraws the strip or, on the saved screen, the list.
function offlineChanged(o, what) {
  if (o.waiting && o.waiting.version !== barFor) {
    barFor = o.waiting.version;
    notices.querySelector("[data-update-bar]")?.remove();
    addNotice(`<div data-update-bar>${updateBarView({ built: o.waiting.built, timeZone: state.config.timeZone })}</div>`);
  }
  if (what !== "verified") redrawRegions();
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
  if (shouldRerender({ before, after, view: parseHash(location.hash).view, busy: report.busy() })) render();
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
  if (shouldRedrawStatus({ before: statusDrawn, after: statusSig(state.statuses, now), view: parseHash(location.hash).view, busy: report.busy() })) {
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
  // A tap in the picker is a pick; the same address from anywhere else is a link.
  const pick = e.target.closest?.("a.region-pick");
  if (pick) { pickedSlug = parseHash(pick.getAttribute("href")).region ?? null; return; }
  const el = e.target.closest("[data-action]");
  if (el && el.dataset.action === "theme") {
    const next = isDark() ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    save(THEME_KEY, next);
    showTheme();
    if (mapHandle) render(); // the map redraws in the matching colours
    return;
  }
  if (el && el.dataset.action === "dismiss-hint") { el.closest(".notice")?.remove(); return; }
  if (el && el.dataset.action === "reload") { reloadWhenReady(); return; }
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
    savePacks((el.dataset.packs ?? "").split(" ").filter(Boolean), { reason }).then((reply) => { if (reply?.type !== "saved") say(saveFailLine(reply?.reason)); });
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
  if (el && el.dataset.action === "keep-region") { pickRegion(el.dataset.region); render(); return; }
  if (el && el.dataset.action === "send-queued") { report.sendQueued(); return; }
  if (el && el.dataset.action === "discard-queued") { report.discardQueued(); return; }
  if (el && el.dataset.action === "bingo-reset") { save(BINGO_KEY, null); render(); say("New card."); return; }
  if (el && el.dataset.action === "park-report") { live.parkReport(el.dataset.state); return; }
  if (el && el.dataset.action === "park-here") { parkHere(); return; }
  if (el && el.dataset.action === "map-pin") {
    const on = mapHandle?.togglePin?.();
    if (on === undefined) return;
    el.setAttribute("aria-pressed", String(on));
    el.textContent = on ? "Tap the map to drop the pin (cancel)" : "Pin my car here";
    say(on ? "Tap the map where your car is." : "Canceled.");
    return;
  }
  if (el && el.dataset.action === "suggest-region") { suggestPlace(); return; }
  if (el && el.dataset.action === "suggest-no") { suggest = null; redrawRegions(); return; }
  if (el && el.dataset.action === "suggest-yes") { pickedSlug = el.dataset.path; suggest = null; location.hash = regionHash(el.dataset.path); return; }
  if (el && el.dataset.action === "map-me") { if (!parked.handle?.centerMe()) say("Your position is not known yet."); return; }
  if (el && el.dataset.action === "map-car") { if (!parked.handle?.centerCar()) say("No car is saved yet."); return; }
  if (el && el.dataset.action === "park-undo") { save(PARKED_KEY, parked.undo?.prev ?? null); parked.undo = null; say("Car pin put back."); redrawParked(); return; }
  if (el && el.dataset.action === "locate-start") { startParked(); redrawParked(); return; }
  if (el && el.dataset.action === "locate-retry") { retryParked(); return; }
  if (el && el.dataset.action === "park-clear") { save(PARKED_KEY, null); stopParked(); render(); say("Spot forgotten."); return; }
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
  else if (action === "locate") mapHandle?.locate();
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
  report.submitFix(form);
});

document.addEventListener("visibilitychange", () => { if (state.config) { if (document.visibilityState === "visible") refreshClock(); else armClock(); } });

document.addEventListener("visibilitychange", armStatus);

// Back from the phone's settings: ask again by itself when the help panel is showing.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (parked.problem === "denied" || parked.problem === "slow")) retryParked(); });

window.addEventListener("hashchange", () => { say(""); if (state.config) render(); });

// Fall back to the module parser if the early script could not load.
if (location.pathname !== "/" || location.search) {
  const { replaceWith } = takeover(location.pathname, location.hash, location.search);
  if (replaceWith !== null) history.replaceState(null, "", replaceWith);
}

save("mambo-night", null); // night mode was removed; forget a setting saved before
showTheme();
// Following the phone: when its setting changes, the switch and the map follow too.
darkQuery?.addEventListener?.("change", () => {
  if (document.documentElement.hasAttribute("data-theme")) return;
  showTheme();
  if (mapHandle) render();
});

// One message whether the data could not be fetched or the first screen could not be drawn:
// either way there is no list to show.
load().then(() => {
  offline = initOffline({ config: state.config, build: state.build, onChange: offlineChanged, ui: state.on("offline-ui") });
  // A feature this phone turned on for itself is saved for no signal; a whole copy costs only a check.
  savePacks(featurePacks({ packs: state.build.packs, flags: state.flags }), { explicit: false });
  showPreviewNote(); showInstallHint(); report.showUnsent(); refreshClock();
  return render();
}).catch(() => {
  const p = document.createElement("p");
  p.textContent = "Could not load the parade list. Check your connection and reload.";
  app.replaceChildren(p);
});
