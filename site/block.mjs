import { addSpot, blockIcs, blockSeason, blockView, readSpots, removeSpot, renameSpot } from "./lib/block.mjs";

const SPOTS = "spots";
const RADIUS = "block-radius";
const PAST = "block-show-past";
let mountedController;

function radiusValue(value) {
  const n = Number(value);
  return [100, 200, 400].includes(n) ? n : 200;
}

export async function show(ctx) {
  mountedController?.abort();
  mountedController = new AbortController();
  const { signal } = mountedController;
  let spots = readSpots(ctx.load(SPOTS));
  let radius = radiusValue(ctx.load(RADIUS));
  let showPast = ctx.load(PAST) === true;
  let active = spots[0]?.name ?? "";
  let editor = null;
  let pendingPosition = null;
  const render = () => {
    const results = spots.map((spot) => blockSeason({
      spot, events: ctx.data.events, routes: ctx.routes, regions: ctx.regions,
      noticesFor: ctx.noticesFor, season: ctx.season, radius, today: ctx.today, showPast,
    }));
    const index = Math.max(0, spots.findIndex((spot) => spot.name === active));
    const result = results[index] ?? { rows: [], noLine: [], outside: null };
    ctx.app.innerHTML = blockView({ spots, spot: spots[index] ?? null, result, results, radius, showPast, season: ctx.season, config: ctx.config, regions: ctx.regions, sources: ctx.data.sources, editor });
    const chooser = ctx.app.querySelector("[data-active-spot]");
    if (chooser) chooser.value = active;
  };
  const announce = (message) => ctx.say?.(message);
  const download = (spotName) => {
    const spot = spots.find((item) => item.name === spotName);
    const result = blockSeason({ spot, events: ctx.data.events, routes: ctx.routes, regions: ctx.regions, noticesFor: ctx.noticesFor, season: ctx.season, radius, today: ctx.today, showPast });
    const text = blockIcs({ spots, result, season: ctx.season, sources: ctx.data.sources }, spotName, ctx.config, { stamp: new Date().toISOString() });
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${spotName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "spot"}-${ctx.season}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };
  render();
  ctx.app.addEventListener("change", (event) => {
    if (event.target.matches("[data-radius]")) { radius = radiusValue(event.target.value); ctx.save(RADIUS, radius); render(); }
    if (event.target.matches("[data-show-past]")) { showPast = event.target.checked; ctx.save(PAST, showPast); render(); }
    if (event.target.matches("[data-active-spot]")) { active = event.target.value; render(); }
  }, { signal });
  ctx.app.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove]");
    if (remove) { spots = removeSpot(spots, remove.dataset.remove); ctx.save(SPOTS, spots); active = spots[0]?.name ?? ""; render(); return; }
    const rename = event.target.closest("[data-rename]");
    if (rename) {
      editor = { mode: "rename", oldName: rename.dataset.rename, name: rename.dataset.rename };
      render();
      return;
    }
    const calendar = event.target.closest("[data-calendar]");
    if (calendar) { download(calendar.dataset.calendar); return; }
    if (event.target.closest("[data-save-position]")) {
      if (!navigator.geolocation) { announce("Your browser cannot share a position. You can still use the parade list."); return; }
      if (spots.length >= 3) { announce("Remove a saved spot before adding another."); return; }
      navigator.geolocation.getCurrentPosition((position) => {
        pendingPosition = { lat: position.coords.latitude, lon: position.coords.longitude };
        editor = { mode: "add", name: "Home" };
        render();
      }, () => announce("Your position was not available. You can still choose a region and check its parades."), { maximumAge: 0, timeout: 15000, enableHighAccuracy: false });
    }
  }, { signal });
  ctx.app.addEventListener("submit", (event) => {
    const form = event.target.closest('[data-form="spot-name"]');
    if (!form || !editor) return;
    event.preventDefault();
    const name = String(new FormData(form).get("spotName") ?? "").trim().slice(0, 24).trim();
    const oldName = editor.oldName;
    const duplicate = spots.some((spot) => spot.name !== oldName && spot.name.trim().toLowerCase() === name.toLowerCase());
    if (duplicate) { announce("You already have a spot with that name."); return; }
    if (editor.mode === "rename") {
      const updated = renameSpot(spots, oldName, name);
      if (updated.length !== spots.length || updated.some((spot, index) => spot.name !== spots[index].name || spot.lat !== spots[index].lat || spot.lon !== spots[index].lon)) {
        spots = updated;
        active = spots.find((spot) => spot.name === oldName)?.name ?? name;
        ctx.save(SPOTS, spots);
      }
    } else if (pendingPosition) {
      // addSpot rounds the position and may refuse the spot: it was saved if the list grew.
      const before = spots.length;
      spots = addSpot(spots, { name, ...pendingPosition });
      if (spots.length > before) {
        active = spots.at(-1)?.name ?? active;
        ctx.save(SPOTS, spots);
        announce("Spot saved on this phone.");
      }
      pendingPosition = null;
    }
    editor = null;
    render();
  }, { signal });
}
