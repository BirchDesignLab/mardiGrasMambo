// Thin glue: fetch the data, pick a view, put it on the page. Logic lives in lib/.
import { paradeRows, notRolling, aboutCounts, nextParade, othersOnDay, filterRows, dayInfo, doubleHeader, defaultPair, cityList, tagList, routeInfo, parkingInfo, rulesInfo, postedByCity, kreweCardInfo, placesInfo, pageRow, signRow } from "./lib/view-model.mjs";
import { parseHash, dayHash, paradeHash, spotHash, signHash, fixHash, seenHash, reportAddress } from "./lib/links.mjs";
import { validateReport, addToQueue, removeFromQueue, sendOutcome, sameReport, composeSubmission, SUBMIT_FIELDS } from "./lib/report.mjs";
import { paradeIcs, icsFileName, canDownload } from "./lib/ics.mjs";
import { regionChoice, regionById, pickable, REGION_KEY } from "./lib/regions.mjs";
import { regionsView, listView, paradeView, dayView, todayView, pairBlock, aboutView, notFoundView, pageTitle, installHintView, updateBarView, linkRegionLine, regionFailedView, readyStripView, savedView, previewNoteSafe, fixView, unsentBarView, firstTimerView, cardView, signView, sightingsView, sightingsList, parkingLive, parkingList, MAP_FAILED } from "./lib/views.mjs";
import { installHint, needsReload, packsToSave, mapPackOf, savedList, saveFailLine } from "./lib/offline.mjs";
import { mapLegend, dropBoxedLegend, dropClosureLegend, dropLotsLegend } from "./lib/map-data.mjs";
import { readCard, bingoView, readSpot, parkedView } from "./lib/tools.mjs";
import { alongRoute, alongText, doorText } from "./lib/along.mjs";
import { sightingText, sightingLabel, markerText, pointAlong, snapSighting, acceptLink, keepSighting, freshSightings, smsText, fetchCrowd, postCrowd, withoutYours, SIGHT_MAX_OFF } from "./lib/sightings.mjs";
import { fetchParking, reportParking, ageParking } from "./lib/parking-reports.mjs";
import { effectiveFlags, makeOn, readDeviceFlags } from "./lib/flags.mjs";
import { currentSeason } from "./lib/occurrences.mjs";
import { newestChecked, staleLine } from "./lib/stale.mjs";
import { planClock, shouldRerender } from "./lib/clock.mjs";
import { withStatus, planStatusPoll, statusWanted, statusSig, statusLine, shouldRedrawStatus, hidesSightings } from "./lib/status.mjs";
import { fetchStatuses } from "./status.mjs";
import { initOffline, savePacks, removePacks, refreshEstimate, checkSaved, readyFor, readyForDay, checkForUpdate, switchNow, invitation, dismissInvite, installApp, quietInvite } from "./offline.mjs";

const app = document.getElementById("app");
const statusEl = document.getElementById("status");
const notices = document.getElementById("notices");
// `via` is how the region on show was reached (lib/regions.mjs); `visiting` a place reached by a
// link, shown for this visit only.
const state = { region: null, via: null, visiting: null, regions: [], index: {}, drive: null, watch: [], data: null, routes: null, config: null, build: null, flags: {}, on: makeOn({}), season: "", today: "", rows: [], statuses: {}, filters: { city: null, tags: [], showPast: false } };
let current = null;
let shownParking = null; // the parking info of the parade page on show
let mapHandle = null; // the map on the page now, if any
let renderCount = 0;
let sightTimer = 0; // refreshes the ages on a parade page every 30 seconds
let crowdTimer = 0; // asks the backend for the crowd's sightings every 60 seconds, when there is one
let crowd = { parade: null, list: [], note: "" }; // what the backend last said: kept in memory only
let parkReports = { parade: null, list: [], note: "" }; // the parking reports the backend last gave: memory only
let fixUi = null; // the open form: its parade, what was typed, the sentences beside fields, the status line
let nextDraft = null; // a queued report to put back in the form when it opens
let checkWidget = null; // the bot check on the open form, if any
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
  state.index = list.index;
  state.today = todayIn(state.config.timeZone);
}

// One region's data: its series, routes, drive times and drawn closures (lib/region-split.mjs).
async function loadRegion(id) {
  const dir = `data/r/${id}/`;
  const [data, routes] = await Promise.all([getJson(dir + "events.json"), getJson(dir + "routes.json")]);
  // Drive times are optional: without the file the drive line is left out.
  const drive = await fetch(dir + "drive-times.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Drawn closures are optional too: without the file the closures stay in words.
  const closures = await fetch(dir + "closures.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // The source watcher's notes: without the file, no note shows.
  const watch = await fetch(dir + "watch.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  Object.assign(state, { region: id, data, routes, drive, closures, watch: Array.isArray(watch) ? watch : [] });
  state.season = currentSeason(state.data.events, state.today);
  state.rows = paradeRows(state.data, state.season, state.today);
  state.notRolling = notRolling(state.data, state.season);
  state.filters = { city: null, tags: [], showPast: false };
  state.statuses = {};
  armStatus();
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
// The rows as shown: with today's same-day statuses added when the flag is on (lib/status.mjs).
const shownRows = () => withWatch(state.on("status") ? withStatus(state.rows, state.statuses, Date.now()) : state.rows);

// A series' map is drawn only from its own pack in build.json; without one the route stays in words.
const mapOf = (row) => mapPackOf(state.build, row);

// The ready check (flag offline-ui): one strip on a parade, a day and Today. Null when the flag is
// off or the build has no packs to check against.
function readyOf() {
  if (!readyScope || !state.on("offline-ui")) return null;
  const isParadeDay = state.rows.some((r) => r.date === state.today);
  if (readyScope.kind === "parade") return readyFor(state.build.needs?.[readyScope.row.id] ?? [], { isParadeDay });
  return readyForDay(readyScope.rows, { isParadeDay });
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
  const list = savedList({ saved: offline.saved, packs: state.build.packs ?? {}, needs: state.build.needs ?? {}, rows: [...state.rows, ...(state.notRolling ?? [])], regions: state.regions });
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
  const regionLine = state.on("offline-ui") && state.via === "link" && region ? linkRegionLine({ region, home: regionById(pickable(state.regions), readSaved(REGION_KEY)) }) : "";
  return listView({ regionLine, rows, all, cities: cityList(state.rows), tags: tagList(state.rows), filters: state.filters, year: state.season, config: state.config, filtersOpen, title: region?.title, otherRegions: pickable(state.regions).length > 1, notRolling: state.notRolling, stale: staleLine(newestChecked(state.data.events, state.season), state.today) });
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

function startMap(pack, feature, spot, turn, closures, sightings, parking) {
  const block = app.querySelector("[data-map-block]");
  const box = block?.querySelector("[data-map]");
  const note = block?.querySelector("[data-map-note]");
  if (!box) return;
  const failed = () => {
    if (turn !== renderCount || !block.isConnected) return;
    const p = document.createElement("p");
    p.className = "map-note";
    p.textContent = MAP_FAILED;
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
    .then((m) => m.showMap(box, { group: pack.group, mapPath: pack.path, feature, spot, sightings, parking, noRings: dropRingsNotes, noBoxed: dropBoxedNotes, noSit: dropSitNotes, noLots: dropLotsNotes, noWait: dropWaitNotes, closures, noClosures: dropClosureNotes, say: (text) => { if (note.isConnected) note.textContent = text; } }))
    .then((handle) => {
      if (turn !== renderCount) return handle.destroy(); // the person moved on while it loaded
      mapHandle = handle;
      note.textContent = "";
      // Sightings and parking reports that came in while the map loaded go on it now, not at the next tick.
      if (current) {
        handle.setSightings?.(mapSightings(current, feature));
        handle.setParking?.(mapParking(current));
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

function render() {
  // The saved screen is behind the flag: without it the address shows the list, as before.
  const parsed = parseHash(location.hash);
  const route = parsed.view === "saved" && !state.on("offline-ui") ? { view: "list" } : parsed;
  // Another screen starts with the detail closed and no invite line (the detail keeps the invite).
  const screen = `${route.view}/${route.id ?? route.date ?? ""}`;
  if (screen !== readyKey) { readyKey = screen; readyOpen = false; quietInvite(); }
  // The region first: from the address, a parade's id, a place linked to this visit, home, or the
  // only one there is. Without one, the picker. A different region's data is loaded, then this runs again.
  const picked = pickedSlug;
  pickedSlug = null;
  const choice = route.view === "regions" ? null : regionChoice({ route, index: state.index, regions: state.regions, home: readSaved(REGION_KEY), visiting: state.visiting, picked });
  if (choice) noteChoice(choice);
  const wanted = choice?.id ?? null;
  if (wanted && wanted !== state.region) {
    const asked = location.hash;
    loadRegion(wanted).then(() => { if (location.hash === asked) render(); }).catch(() => {
      app.innerHTML = regionFailedView();
    });
    return;
  }
  // Throw bingo and where I parked need no region; everything else does.
  const regionFree = route.view === "bingo" || route.view === "parked" || route.view === "saved";
  if ((!wanted && !regionFree) || route.view === "regions") {
    renderCount++;
    mapHandle?.destroy();
    mapHandle = null;
    current = null;
    readyScope = null;
    app.innerHTML = regionsView({ regions: pickable(state.regions), current: state.region, config: state.config, saved: state.on("offline-ui") ? offline.saved : [] });
    markTab(null);
    document.title = state.config.name;
    const h = app.querySelector("h1") ?? app;
    h.setAttribute("tabindex", "-1");
    h.focus();
    return;
  }
  const turn = ++renderCount;
  mapHandle?.destroy();
  mapHandle = null;
  stopParked();
  clearInterval(sightTimer);
  clearInterval(crowdTimer);
  sightTimer = 0;
  crowdTimer = 0; // the visibility check reads it as "polling now"
  current = null;
  shownParking = null;
  let html;
  let row = null;
  let feature = null;
  let pack = null; // the map file of the parade on show
  readyScope = null;
  let sightingsHtml = "";
  if (route.view === "about") {
    const counts = aboutCounts(state.rows);
    html = aboutView({ config: state.config, build: state.build, counts, year: state.season, region: regionById(state.regions, state.region), regions: pickable(state.regions), offlineUi: state.on("offline-ui") });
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
    html = todayView({ day, nowMinutes: minutesNow(state.config.timeZone), next: nextParade(state.rows, 1), ready: readyHtml() });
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
      sightingsHtml = feature ? sightingsBlock(row, feature, route.seen) : "";
      html = paradeView({
        row, routeInfo: routeInfo(row, feature, state.season, { hasMap: withMap, parking }), config: state.config, spot: route.spot,
        mapLegend: withMap ? mapLegend(feature, { closures: parking.closures != null }) : null,
        parking, rules: rulesInfo(state.data, row, state.season), hasRings: withMap,
        krewe: kreweCardInfo(state.data, row, state.season), places: placesInfo(state.data, row, state.season),
        dayOthers: othersOnDay(rows, row), sightings: sightingsHtml, ready: readyHtml(),
        parkLive: feature && crowdOn(row) ? parkingLive({ canReport: true, spots: parkFor(row).list, note: parkFor(row).note }) : "",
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
      html = signView({ row, config: state.config, spot: route.spot, door });
    } else {
      html = notFoundView();
    }
  } else if (route.view === "card") {
    row = state.rows.find((r) => r.id === route.id) ?? null;
    html = row && state.routes[row.routeGroup] ? cardView({ row, config: state.config }) : notFoundView();
  } else if (route.view === "admin") {
    html = '<div id="admin-root"><h1>Admin</h1><p>Opening the admin screen...</p></div>';
  } else if (route.view === "fix") {
    row = reportAddress(state.config) ? state.rows.find((r) => r.id === route.id) ?? state.notRolling.find((r) => r.id === route.id) ?? null : null;
    if (row) {
      fixUi = { row, form: route.form ?? "fix", draft: nextDraft ?? {}, errors: {}, status: null, busy: false, checkFailed: false };
      html = fixHtml();
    } else {
      html = notFoundView();
    }
    nextDraft = null;
  } else {
    html = listHtml();
  }
  app.innerHTML = html;
  markTab(route.view);
  document.title = pageTitle(route, row, state.config);
  const heading = app.querySelector("h1") ?? app;
  heading.setAttribute("tabindex", "-1");
  heading.focus();
  window.scrollTo(0, 0);
  // Saving starts before the map loads, so the worker fetches the map file once for both. A pack
  // already being saved is not asked for again when the screen is redrawn. It is the page's own
  // save, not the person's first one (no storage ask, no invite showing).
  if (row && route.view === "parade") savePacks(packsToSave({ via: state.via, region: state.region, row, needs: state.build.needs, saved: [...offline.saved, ...(offline.saving ?? [])] }), { explicit: false });
  if (pack) startMap(pack, feature, route.spot ?? null, turn, shownParking?.closures?.shapes ?? null, mapSightings(row, feature), mapParking(row));
  if (row && route.view === "parade" && feature) {
    sightTimer = setInterval(() => { refreshSightings(); refreshParking(); }, 30000);
    if (crowdOn(row)) { crowdTimer = setInterval(() => pollCrowd(row), 60000); pollCrowd(row); }
  }
  if (row && route.view === "fix") mountCheck();
  if (route.view === "saved") { refreshEstimate(); checkSaved(); }
  if (route.view === "parked" && readSpot(readSaved(PARKED_KEY))) startParked();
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
    .then((m) => { if (turn === renderCount) m.mountAdmin({ root, config: state.config, rows: state.rows, region: regionById(state.regions, state.region), today: state.today }); })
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
const parked = { here: null, problem: null, heading: null, watch: null, onTurn: null, drawn: 0 };
const canCompass = () => typeof window.DeviceOrientationEvent === "function" && (navigator.maxTouchPoints ?? 0) > 0;
const problemOf = (err) => (err?.code === 1 ? "denied" : "unavailable");
const toHere = (pos) => ({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy });

function parkedHtml() {
  const spot = readSpot(readSaved(PARKED_KEY));
  const savedText = spot?.at ? `at ${new Date(spot.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "";
  return parkedView({ spot, savedText, here: parked.here, problem: parked.problem, heading: parked.heading, canCompass: canCompass() });
}

function redrawParked() {
  if (parseHash(location.hash).view !== "parked") return;
  const action = document.activeElement?.dataset?.action;
  app.innerHTML = parkedHtml();
  if (action) app.querySelector(`[data-action='${action}']`)?.focus();
}

function startParked() {
  if (parked.watch !== null) return;
  if (!navigator.geolocation) { parked.problem = "unavailable"; redrawParked(); return; }
  parked.watch = navigator.geolocation.watchPosition(
    (pos) => { parked.here = toHere(pos); parked.problem = null; redrawParked(); },
    (err) => { parked.problem = problemOf(err); redrawParked(); },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
  );
}

function stopParked() {
  if (parked.watch !== null) navigator.geolocation?.clearWatch(parked.watch);
  if (parked.onTurn) {
    window.removeEventListener("deviceorientationabsolute", parked.onTurn);
    window.removeEventListener("deviceorientation", parked.onTurn);
  }
  Object.assign(parked, { here: null, problem: null, heading: null, watch: null, onTurn: null, drawn: 0 });
}

function parkHere() {
  if (!navigator.geolocation) { parked.problem = "unavailable"; redrawParked(); return; }
  say("Finding your position.");
  navigator.geolocation.getCurrentPosition((pos) => {
    const here = toHere(pos);
    if (!save(PARKED_KEY, { lat: here.lat, lon: here.lon, at: new Date().toISOString() })) { say("This phone would not save the spot."); return; }
    say("Spot saved.");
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


// Something wrong? The form, the unsent queue (one key in localStorage) and the optional bot check.
const QUEUE_KEY = "mambo-unsent";
const CHECK_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
const SEND_LIMIT_MS = 10000;

function readQueue() {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(list) ? list.map(validateReport).filter((v) => v.ok).map((v) => v.report) : [];
  } catch { return []; }
}

function writeQueue(list) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

function queueReport(report) {
  const list = readQueue();
  if (list.some((r) => sameReport(r, report))) return true;
  return writeQueue(addToQueue(list, report));
}

function dropQueued(report) {
  const list = readQueue();
  const i = list.findIndex((r) => sameReport(r, report));
  if (i >= 0) writeQueue(removeFromQueue(list, i));
}

function showUnsent() {
  notices.querySelector("[data-unsent]")?.remove();
  const count = readQueue().length;
  if (count > 0 && reportAddress(state.config)) addNotice(`<div data-unsent>${unsentBarView(count)}</div>`);
}

// "sent", "busy", "refused", "check" or "saved" (no signal, a timeout or a 5xx).
async function postReport(r) {
  const body = JSON.stringify({ parade: r.parade, kind: r.kind, text: r.text, source: r.source, trap: r.trapped ? "1" : "", token: r.token });
  // A plain timer, not AbortSignal.timeout: older phones do not have it.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), SEND_LIMIT_MS);
  try {
    const res = await fetch(reportAddress(state.config), {
      method: "POST", headers: { "content-type": "application/json" }, body, signal: stop.signal,
    });
    let error = "";
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      try { error = (await res.json()).error; } catch { /* no body: a plain refusal */ }
    }
    return sendOutcome({ status: res.status, error });
  } catch { return sendOutcome({ status: 0 }); } finally { clearTimeout(timer); }
}

function fixHtml() {
  return fixView({ row: fixUi.row, config: state.config, draft: fixUi.draft, errors: fixUi.errors, status: fixUi.status, form: fixUi.form });
}

function redrawFix() {
  app.innerHTML = fixHtml();
  mountCheck();
  const note = app.querySelector("[role='alert']") ?? app.querySelector("[role='status']");
  note?.setAttribute("tabindex", "-1");
  note?.focus();
}

// The bot check script is loaded only here, only when a site key is set.
let checkScript = null;
function loadCheck() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  checkScript ??= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = CHECK_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? ok(window.turnstile) : no(new Error("check")));
    s.onerror = () => { checkScript = null; no(new Error("check")); };
    document.head.appendChild(s);
  });
  return checkScript;
}

function mountCheck() {
  checkWidget = null;
  const box = app.querySelector("[data-turnstile]");
  const key = state.config.turnstileSiteKey;
  if (!box || !key || fixUi.checkFailed) return;
  loadCheck()
    .then((t) => { if (box.isConnected) checkWidget = t.render(box, { sitekey: key, action: "report" }); })
    .catch(() => {
      if (!box.isConnected) return;
      fixUi.checkFailed = true;
      fixUi.status = "check";
      redrawFix();
    });
}

async function submitFix(form) {
  if (!fixUi || fixUi.busy) return;
  const f = new FormData(form);
  let draft;
  let send;
  let fieldErrors = {};
  if (fixUi.form === "fix") {
    draft = { kind: f.get("kind"), text: f.get("text"), source: f.get("source") };
    send = draft;
  } else { // a krewe card or a business: the fields become the report's text
    draft = { source: f.get("source"), offers: f.getAll("offers") };
    for (const fl of SUBMIT_FIELDS[fixUi.form]) draft[fl.name] = f.get(fl.name) ?? "";
    const composed = composeSubmission(fixUi.form, draft, draft.offers);
    fieldErrors = composed.errors;
    send = { kind: fixUi.form, text: composed.text, source: draft.source };
  }
  const token = checkWidget !== null ? window.turnstile?.getResponse(checkWidget) : undefined;
  const checked = validateReport({ parade: fixUi.row.id, ...send, trap: f.get("website"), token: token || undefined });
  const errors = { ...checked.errors, ...fieldErrors };
  if (Object.keys(fieldErrors).length > 0) delete errors.text; // the fields say what is missing
  const ok = Object.keys(errors).length === 0;
  const report = checked.report;
  fixUi.draft = draft;
  fixUi.errors = errors;
  fixUi.status = null;
  if (!ok) return redrawFix();
  if (state.config.turnstileSiteKey && !report.token) { fixUi.status = "check"; return redrawFix(); }
  const mine = fixUi;
  mine.busy = true;
  form.querySelector("button[type='submit']").disabled = true;
  const result = await postReport(report);
  mine.busy = false;
  mine.status = result;
  if (result === "sent") { mine.draft = {}; dropQueued(report); }
  else if ((result === "busy" || result === "saved") && !queueReport(report)) mine.status = "unsaved";
  showUnsent();
  if (fixUi !== mine || !form.isConnected) return; // the person moved on while it sent
  redrawFix(); // a fresh bot check each time: a token is single use
}

let sendingQueued = false; // a second tap while reports are going must not send them twice
async function sendQueued() {
  if (sendingQueued) return;
  const list = readQueue();
  if (list.length === 0) return showUnsent();
  if (state.config.turnstileSiteKey) { // the check has to run, so the person sends it from the form
    const first = list[0];
    nextDraft = { kind: first.kind, text: first.text, source: first.source };
    const target = fixHash(first.parade);
    if (location.hash === target) render(); else location.hash = target;
    return;
  }
  sendingQueued = true;
  try {
    for (const r of list) {
      const result = await postReport(r);
      if (result === "sent" || result === "refused") dropQueued(r);
      else break;
    }
  } finally { sendingQueued = false; }
  say(readQueue().length === 0 ? "Your saved reports were sent." : "Some reports could not be sent. They are still saved on this phone.");
  showUnsent();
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
    (err) => { if (note.isConnected) note.textContent = err?.code === 1 ? "Location is turned off for this page." : "Your position could not be found."; },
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

function shareSpot(row) {
  const refused = () => say("Your phone did not give a position.");
  if (!navigator.geolocation) return refused();
  navigator.geolocation.getCurrentPosition(
    (pos) => share(new URL(spotHash(row.id, pos.coords.latitude, pos.coords.longitude), location.href).href, row.name),
    refused,
  );
}

// A window sign for where the phone is now: the position goes into this page's address only.
function makeSign(row) {
  const refused = () => say("Your phone did not give a position.");
  if (!navigator.geolocation) return refused();
  navigator.geolocation.getCurrentPosition(
    (pos) => { location.hash = signHash(row.id, pos.coords.latitude, pos.coords.longitude); },
    refused,
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  );
}

// Sightings: what people saw of the front and the end, kept on this phone only (one key, a list per
// parade). A reading and its age, never an arrival time.
const SIGHT_KEY = "mambo-sightings";

function readSightings(id) {
  const all = readSaved(SIGHT_KEY);
  return freshSightings(all && typeof all === "object" ? all[id] : null, Date.now());
}

function keepSightingFor(id, s) {
  const all = readSaved(SIGHT_KEY);
  const next = { ...(all && typeof all === "object" && !Array.isArray(all) ? all : {}) };
  for (const k of Object.keys(next)) if (readSightings(k).length === 0) delete next[k];
  next[id] = keepSighting(next[id], s, Date.now());
  return save(SIGHT_KEY, next);
}

const routeOf = (feature) => ({ legs: feature.properties.legs, totalMiles: feature.properties.legs.reduce((n, l) => n + (Number(l.lengthMiles) || 0), 0) });

const parkFor = (row) => (parkReports.parade === row.id ? { list: ageParking(parkReports.list, Date.now()), note: parkReports.note } : { list: [], note: "" });
const mapParking = (row) => (crowdOn(row) ? parkFor(row).list.map((p) => ({ lon: p.lon, lat: p.lat, state: p.state, opacity: p.opacity, label: p.text })) : []);

// The saved parking spot, when it lies on this route: { miles }.
function parkedOn(feature) {
  const spot = readSpot(readSaved(PARKED_KEY));
  if (!spot) return null;
  const at = alongRoute(feature.geometry.coordinates, feature.properties.legs, { lat: spot.lat, lon: spot.lon });
  return at.offMetres <= SIGHT_MAX_OFF ? { miles: at.miles } : null;
}

// The crowd's sightings for this parade (never kept on the phone), and the words for a failed ask.
const crowdFor = (row) => (crowd.parade === row.id ? crowd : { list: [], note: "" });
// Sightings only on the day of a run that rolls: never on a cancelled or postponed one.
const canSee = (row) => row.rolling === true && row.date === state.today && !hidesSightings(row);
// The backend is asked only when one is set, on the parade's date.
const crowdOn = (row) => Boolean(state.config.live) && canSee(row);

function sightingItems(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  const spot = parkedOn(feature);
  return freshSightings([...readSightings(row.id), ...withoutYours(crowdFor(row).list, readSightings(row.id))], now).map((s) => ({ kind: s.kind, send: s.from === "you", label: s.from === "crowd" ? "" : sightingLabel(s), text: sightingText(s, route, now, spot, feature.properties.directionKnown) }));
}

function sightingsBlock(row, feature, seen) {
  let note = "";
  if (seen) {
    const got = acceptLink(row.id, seen, Date.now(), routeOf(feature).totalMiles);
    if (got.old) note = "That text link is more than 6 hours old, so it is not shown or kept.";
    else if (got.sighting) keepSightingFor(row.id, got.sighting);
  }
  return sightingsView({ items: sightingItems(row, feature), canSee: canSee(row), note, crowdNote: crowdFor(row).note, shared: crowdOn(row) });
}

function mapSightings(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  return freshSightings([...readSightings(row.id), ...withoutYours(crowdFor(row).list, readSightings(row.id))], now).map((s) => {
    const [lon, lat] = pointAlong(feature.geometry.coordinates, feature.properties.legs, s.miles);
    return { lon, lat, kind: s.kind, text: markerText(s, now), label: sightingText(s, route, now, null) };
  });
}

function refreshSightings() {
  const list = app.querySelector("[data-sightings-list]");
  if (!current || !list) return;
  const feature = state.routes[current.routeGroup];
  if (!feature) return;
  list.innerHTML = sightingsList({ items: sightingItems(current, feature), canSee: canSee(current), crowdNote: crowdFor(current).note });
  mapHandle?.setSightings?.(mapSightings(current, feature));
}

function refreshParking() {
  const list = app.querySelector("[data-park-list]");
  if (!current || !list) return;
  list.innerHTML = parkingList({ spots: parkFor(current).list, note: parkFor(current).note });
  mapHandle?.setParking?.(mapParking(current));
}

// Asks the backend for the pooled sightings. Quiet: no signal, a hidden page or a failure changes
// nothing but a line of words; the phone's own sightings stay.
async function pollCrowd(row) {
  if (document.visibilityState === "hidden" || navigator.onLine === false) return;
  pollParking(row);
  const got = await fetchCrowd(state.config.live, row.id, Date.now());
  if (current !== row) return;
  crowd = { parade: row.id, list: got.sightings ?? crowdFor(row).list, note: got.problem ?? "" };
  refreshSightings();
}

// The same call rhythm and timeout as the sightings: one more quiet ask on the parade page.
async function pollParking(row) {
  const feature = state.routes[row.routeGroup];
  if (!feature) return;
  const got = await fetchParking(state.config.live, feature.geometry.coordinates, Date.now());
  if (current !== row) return;
  parkReports = { parade: row.id, list: got.spots ?? (parkReports.parade === row.id ? parkReports.list : []), note: got.problem ?? "" };
  refreshParking();
}

// Sends one parking report from where the phone is. Asked for only on the tap; rounded before it goes.
function reportParkingHere(row, which) {
  const feature = state.routes[row.routeGroup];
  if (!feature || !crowdOn(row)) return;
  if (navigator.onLine === false) return say("No signal, so the report was not sent.");
  if (!navigator.geolocation) return say("Your phone did not give a position.");
  say("Asking your phone for its position.");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      if (current !== row) return;
      const got = await reportParking(state.config.live, feature.geometry.coordinates, { lat: pos.coords.latitude, lon: pos.coords.longitude }, which);
      if (got.problem) say(got.problem);
      else if (got.sent) { say(got.sent); pollParking(row); }
    },
    (err) => say(err?.code === 1 ? "Location is turned off for this page." : "Your position could not be found."),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Sends your own sighting to the backend, once. A failure is one quiet line; nothing retries.
async function shareWithCrowd(row, sighting) {
  if (!crowdOn(row) || navigator.onLine === false) return;
  const got = await postCrowd(state.config.live, sighting);
  if (got.problem) say(got.problem);
  else if (got.sent) {
    keepSightingFor(row.id, { ...sighting, sent: true });
    say("Saved on this phone and sent to the sightings service.");
    // Ask for the count again now: the one on show was taken before yours went, so until the next
    // poll it would neither include yours nor be safe to take yours out of.
    if (current === row) pollCrowd(row);
  }
}

function seeParade(row, kind) {
  const feature = state.routes[row.routeGroup];
  if (!feature) return;
  const refused = () => say("Your phone did not give a position.");
  if (!navigator.geolocation) return refused();
  say("Asking your phone for its position.");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (current !== row) return;
      const got = snapSighting(feature.geometry.coordinates, feature.properties.legs, { lat: pos.coords.latitude, lon: pos.coords.longitude }, kind, row.id, Date.now());
      if (got.problem) { say(got.problem); return; }
      if (!keepSightingFor(row.id, got.sighting)) { say("This phone would not save the sighting."); return; }
      say("Saved on this phone.");
      refreshSightings();
      shareWithCrowd(row, got.sighting);
    },
    (err) => say(err?.code === 1 ? "Location is turned off for this page." : "Your position could not be found."),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Passes your own sighting on by text: the share sheet, or the messages app with the words filled in.
async function sendSighting(row, kind) {
  const feature = state.routes[row.routeGroup];
  const mine = feature ? readSightings(row.id).find((s) => s.kind === kind && s.from === "you") : null;
  if (!mine) return;
  const link = new URL(seenHash(row.id, kind, mine.miles, Math.floor(mine.at / 60000)), location.href).href;
  const text = smsText(mine, routeOf(feature), link, state.config.timeZone);
  if (navigator.share) {
    try { await navigator.share({ title: row.name, text }); } catch { /* the person closed the sheet */ }
    return;
  }
  location.href = `sms:?&body=${encodeURIComponent(text)}`;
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
  if (shouldRerender({ before, after, view: parseHash(location.hash).view, busy: fixUi?.busy === true })) render();
  armClock();
}

// Same-day statuses (flag "status"): asked for on open, on resume and every 10 minutes while the page
// is in front, on a timer of its own. Kept in memory only. A change in what a line says draws the
// list, Today or parade screen again (never over a form); a change of age alone is written in place.
let statusTimer = 0;
let statusDrawn = "";

const wantsStatus = () => statusWanted({ flagOn: state.on("status"), live: state.config?.live, rows: state.rows, today: state.today });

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
  if (shouldRedrawStatus({ before: statusDrawn, after: statusSig(state.statuses, now), view: parseHash(location.hash).view, busy: fixUi?.busy === true })) {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    return;
  }
  app.querySelectorAll("[data-live-status]").forEach((el) => {
    const line = statusLine(state.statuses[el.dataset.liveStatus], now);
    if (line) el.textContent = line.text; else el.remove();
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
    savePacks((el.dataset.packs ?? "").split(" ").filter(Boolean)).then((reply) => { if (reply?.type !== "saved") say(saveFailLine(reply?.reason)); });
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
  if (el && el.dataset.action === "send-queued") { sendQueued(); return; }
  if (el && el.dataset.action === "discard-queued") { writeQueue([]); say("Unsent reports discarded."); showUnsent(); return; }
  if (el && el.dataset.action === "bingo-reset") { save(BINGO_KEY, null); render(); say("New card."); return; }
  if (el && el.dataset.action === "park-report") { if (current) reportParkingHere(current, el.dataset.state); return; }
  if (el && el.dataset.action === "park-here") { parkHere(); return; }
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
  else if (action === "share") share(new URL(paradeHash(current.id), location.href).href, current.name);
  else if (action === "share-spot") shareSpot(current);
  else if (action === "make-sign") makeSign(current);
  else if (action === "locate") mapHandle?.locate();
  else if (action === "how-far") howFar(current);
  else if (action === "see-front" || action === "see-end") seeParade(current, action.slice(4));
  else if (action === "send-sighting") sendSighting(current, el.dataset.kind);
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
  submitFix(form);
});

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && current && crowdTimer && crowdOn(current)) pollCrowd(current); });

document.addEventListener("visibilitychange", () => { if (state.config) { if (document.visibilityState === "visible") refreshClock(); else armClock(); } });

document.addEventListener("visibilitychange", armStatus);

window.addEventListener("hashchange", () => { say(""); if (state.config) render(); });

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
  render(); showPreviewNote(); showInstallHint(); showUnsent(); refreshClock();
}).catch(() => {
  const p = document.createElement("p");
  p.textContent = "Could not load the parade list. Check your connection and reload.";
  app.replaceChildren(p);
});
