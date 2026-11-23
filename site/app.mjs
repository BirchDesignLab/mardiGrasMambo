// Thin glue: fetch the data, pick a view, put it on the page. Logic lives in lib/.
import { currentSeasonYear, paradeRows, filterRows, cityList, tagList, routeInfo, parkingInfo } from "./lib/view-model.mjs";
import { parseHash, paradeHash, spotHash } from "./lib/links.mjs";
import { paradeIcs, icsFileName } from "./lib/ics.mjs";
import { listView, paradeView, aboutView, notFoundView, pageTitle, installHintView, updateBarView, MAP_FAILED } from "./lib/views.mjs";
import { installHint, needsReload } from "./lib/offline.mjs";
import { mapLegend } from "./lib/map-data.mjs";

const app = document.getElementById("app");
const statusEl = document.getElementById("status");
const notices = document.getElementById("notices");
const state = { data: null, routes: null, config: null, build: null, year: 0, today: "", rows: [], filters: { city: null, tags: [], showPast: false } };
let current = null;
let mapHandle = null; // the map on the page now, if any
let renderCount = 0;

const say = (text) => { statusEl.textContent = text; };

function todayIn(timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

async function load() {
  const get = async (p) => {
    const res = await fetch(p);
    if (!res.ok) throw new Error(p);
    return res.json();
  };
  [state.data, state.routes, state.config, state.build] = await Promise.all(
    ["data/parades.json", "data/routes.json", "data/site.json", "build.json"].map(get));
  state.today = todayIn(state.config.timeZone);
  state.year = currentSeasonYear(state.data, state.today);
  state.rows = paradeRows(state.data, state.year, state.today);
}

function listHtml() {
  const rows = filterRows(state.rows, state.filters);
  return listView({ rows, cities: cityList(state.rows), tags: tagList(state.rows), filters: state.filters, year: state.year, config: state.config });
}

// The map is an extra: any failure leaves one sentence in its place and the route in words.
// Every sentence that speaks of the walk rings goes when the rings are not on the map.
const dropRingsNotes = () => app.querySelectorAll("[data-rings-note]").forEach((el) => el.remove());

function startMap(feature, spot, turn) {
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
  };
  import("./map.mjs")
    .then((m) => m.showMap(box, { feature, spot, noRings: dropRingsNotes, say: (text) => { if (note.isConnected) note.textContent = text; } }))
    .then((handle) => {
      if (turn !== renderCount) return handle.destroy(); // the person moved on while it loaded
      mapHandle = handle;
      note.textContent = "";
    })
    .catch(failed);
}

function render() {
  const route = parseHash(location.hash);
  const turn = ++renderCount;
  mapHandle?.destroy();
  mapHandle = null;
  current = null;
  let html;
  let row = null;
  let feature = null;
  if (route.view === "about") {
    const counts = { total: state.rows.length };
    for (const k of ["confirmed", "reported", "expected"]) counts[k] = state.rows.filter((r) => r.status === k).length;
    html = aboutView({ config: state.config, build: state.build, counts });
  } else if (route.view === "parade") {
    row = state.rows.find((r) => r.id === route.id) ?? null;
    if (row) {
      current = row;
      feature = state.routes[row.routeGroup] ?? null;
      html = paradeView({
        row, routeInfo: routeInfo(row, feature, state.year), config: state.config, spot: route.spot,
        mapLegend: feature ? mapLegend(feature) : null,
        parking: parkingInfo(state.data, row, state.year), hasRings: feature !== null,
      });
    } else {
      html = notFoundView();
    }
  } else {
    html = listHtml();
  }
  app.innerHTML = html;
  document.title = pageTitle(route, row, state.config);
  const heading = app.querySelector("h1") ?? app;
  heading.setAttribute("tabindex", "-1");
  heading.focus();
  window.scrollTo(0, 0);
  if (feature) startMap(feature, route.spot ?? null, turn);
}

// `changed` is the control the person used. Safari does not focus a clicked checkbox, so the
// focused element cannot be trusted to say which one it was.
function onFilter(form, changed) {
  const f = new FormData(form);
  state.filters = { city: f.get("city") || null, tags: f.getAll("tag"), showPast: f.get("past") === "1" };
  const name = changed?.name;
  const value = changed?.value;
  app.innerHTML = listHtml();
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

const HINT_KEY = "parade-day-hint-seen";

function addNotice(html) {
  notices.insertAdjacentHTML("beforeend", html);
}

function showInstallHint() {
  try {
    if (localStorage.getItem(HINT_KEY)) return;
  } catch { /* storage blocked: show the hint, it just may repeat */ }
  const kind = installHint({ userAgent: navigator.userAgent, standalone: navigator.standalone === true, touchPoints: navigator.maxTouchPoints ?? 0 });
  if (!kind) return;
  addNotice(installHintView(kind));
  try { localStorage.setItem(HINT_KEY, "1"); } catch { /* ignored */ }
}

async function checkForUpdate() {
  try {
    const res = await fetch("build.json", { cache: "no-store" });
    if (!res.ok) return;
    const fetched = await res.json();
    if (needsReload({ currentVersion: state.build?.version, fetchedVersion: fetched?.version })) addNotice(updateBarView());
  } catch { /* no signal: stay quiet */ }
}

// Reload only once the newer copy is in place; reloading while it is still being saved would
// show the old page again with the bar gone.
async function reloadWhenReady() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    const sw = reg?.installing ?? reg?.waiting;
    if (sw && sw.state !== "activated") {
      await new Promise((done) => {
        sw.addEventListener("statechange", () => { if (sw.state === "activated" || sw.state === "redundant") done(); });
        setTimeout(done, 8000);
      });
    }
  } catch { /* no worker or no signal: a plain reload is all there is */ }
  location.reload();
}

function setUpOffline() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch { /* ignored */ }
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (el && el.dataset.action === "dismiss-hint") { el.closest(".notice")?.remove(); return; }
  if (el && el.dataset.action === "reload") { reloadWhenReady(); return; }
  if (!el || !current) return;
  e.preventDefault();
  say("");
  const action = el.dataset.action;
  if (action === "calendar") download(current);
  else if (action === "share") share(new URL(paradeHash(current.id), location.href).href, current.name);
  else if (action === "share-spot") shareSpot(current);
  else if (action === "locate") mapHandle?.locate();
});

document.addEventListener("change", (e) => {
  const form = e.target.closest("[data-form='filters']");
  if (form) onFilter(form, e.target);
});

window.addEventListener("hashchange", () => { say(""); if (state.data) render(); });

setUpOffline();

// One message whether the data could not be fetched or the first screen could not be drawn:
// either way there is no list to show.
load().then(() => { render(); showInstallHint(); checkForUpdate(); }).catch(() => {
  const p = document.createElement("p");
  p.textContent = "Could not load the parade list. Check your connection and reload.";
  app.replaceChildren(p);
});
