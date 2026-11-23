// Thin glue: fetch the data, pick a view, put it on the page. Logic lives in lib/.
import { currentSeasonYear, paradeRows, filterRows, cityList, tagList, routeInfo } from "./lib/view-model.mjs";
import { parseHash, spotHash } from "./lib/links.mjs";
import { paradeIcs, icsFileName } from "./lib/ics.mjs";
import { listView, paradeView, aboutView, notFoundView, pageTitle } from "./lib/views.mjs";

const app = document.getElementById("app");
const statusEl = document.getElementById("status");
const state = { data: null, routes: null, config: null, build: null, year: 0, today: "", rows: [], filters: { city: null, tags: [], showPast: false } };
let current = null;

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

function render() {
  const route = parseHash(location.hash);
  current = null;
  let html;
  let row = null;
  if (route.view === "about") {
    const counts = { total: state.rows.length };
    for (const k of ["confirmed", "reported", "expected"]) counts[k] = state.rows.filter((r) => r.status === k).length;
    html = aboutView({ config: state.config, build: state.build, counts });
  } else if (route.view === "parade") {
    row = state.rows.find((r) => r.id === route.id) ?? null;
    if (row) {
      current = row;
      html = paradeView({ row, routeInfo: routeInfo(row, state.routes[row.routeGroup] ?? null, state.year), config: state.config, spot: route.spot });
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
}

function onFilter(form) {
  const f = new FormData(form);
  state.filters = { city: f.get("city") || null, tags: f.getAll("tag"), showPast: f.get("past") === "1" };
  const name = document.activeElement?.name;
  const value = document.activeElement?.value;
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

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || !current) return;
  e.preventDefault();
  say("");
  const action = el.dataset.action;
  if (action === "calendar") download(current);
  else if (action === "share") share(new URL(`#/p/${current.id}`, location.href).href, current.name);
  else if (action === "share-spot") shareSpot(current);
});

document.addEventListener("change", (e) => {
  const form = e.target.closest("[data-form='filters']");
  if (form) onFilter(form);
});

window.addEventListener("hashchange", () => { say(""); if (state.data) render(); });

load().then(render, () => {
  const p = document.createElement("p");
  p.textContent = "Could not load the parade list. Check your connection and reload.";
  app.replaceChildren(p);
});
