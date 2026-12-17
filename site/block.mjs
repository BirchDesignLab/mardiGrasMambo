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
  const render = () => {
    const results = spots.map((spot) => blockSeason({
      spot, events: ctx.data.events, routes: ctx.routes, regions: ctx.regions,
      noticesFor: ctx.noticesFor, season: ctx.season, radius, today: ctx.today, showPast,
    }));
    const index = Math.max(0, spots.findIndex((spot) => spot.name === active));
    const result = results[index] ?? { rows: [], noLine: [], outside: null };
    ctx.app.innerHTML = blockView({ spots, spot: spots[index] ?? null, result, results, radius, showPast, season: ctx.season, config: ctx.config, regions: ctx.regions, sources: ctx.data.sources });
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
      const value = globalThis.prompt?.("Name this spot", rename.dataset.rename);
      if (value) { spots = renameSpot(spots, rename.dataset.rename, value); ctx.save(SPOTS, spots); active = value.trim().slice(0, 24); render(); }
      return;
    }
    const calendar = event.target.closest("[data-calendar]");
    if (calendar) { download(calendar.dataset.calendar); return; }
    if (event.target.closest("[data-save-position]")) {
      if (!navigator.geolocation) { announce("Your browser cannot share a position. You can still use the parade list."); return; }
      if (spots.length >= 3) { announce("Remove a saved spot before adding another."); return; }
      navigator.geolocation.getCurrentPosition((position) => {
        const entered = globalThis.prompt?.("Name this spot", "Home");
        if (entered === null) return;
        const name = entered ?? "Home";
        if (!name.trim()) return;
        spots = addSpot(spots, { name, lat: position.coords.latitude, lon: position.coords.longitude });
        active = spots.at(-1)?.name ?? active;
        ctx.save(SPOTS, spots);
        render();
        announce("Spot saved on this phone.");
      }, () => announce("Your position was not available. You can still choose a region and check its parades."), { maximumAge: 0, timeout: 15000, enableHighAccuracy: false });
    }
  }, { signal });
}
