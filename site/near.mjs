import { guessRegion } from "./lib/regions.mjs";
import { nearAddress } from "./lib/links.mjs";
import { nearCardModel, nearHere, nearMakeView, nearView } from "./lib/near.mjs";
import { qrSvg } from "./lib/qr.mjs";
import { esc } from "./lib/views.mjs";

let maker = null;
let makerController = null;

function cardHtml(ctx, spot, from, to, walk) {
  const address = nearAddress(ctx.config, { ...spot, from, to, walk });
  const card = nearCardModel({ from, to, walk, address, asOf: ctx.today });
  return `<p><a data-near-address href="${esc(address)}">${esc(address)}</a></p>
<div class="sign-sheet"><h2>${esc(card.title)}</h2><p>${esc(card.walkWords)}</p>
${qrSvg(address, { size: 180, label: "QR code for this near here list" })}
<p>${esc(card.reminder)}</p><p>${esc(card.asOf)}</p></div>
<div class="actions no-print"><button type="button" data-action="near-copy">Copy</button><button type="button" data-action="near-print">Print this card</button></div>`;
}

function updateMaker() {
  const ctx = maker?.ctx;
  const form = ctx?.app.querySelector('[data-form="near-make"]');
  const output = ctx?.app.querySelector("[data-near-result]");
  if (!ctx || !form || !output || !maker.spot) return;
  const values = new FormData(form);
  const from = values.get("startDate"), to = values.get("endDate"), walk = Number(values.get("walk"));
  if (!from || !to || from > to || ![5, 10, 15].includes(walk)) {
    output.innerHTML = "<p>Choose a valid date range and walking time.</p>";
    return;
  }
  const lastAllowed = new Date(Date.parse(`${from}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
  if (to > lastAllowed) form.elements.endDate.value = lastAllowed;
  output.innerHTML = cardHtml(ctx, maker.spot, from, to > lastAllowed ? lastAllowed : to, walk);
}

function positionForMaker(ctx) {
  const status = ctx.app.querySelector("[data-near-position]");
  if (!navigator.geolocation) { status.textContent = "This phone cannot give a position."; return; }
  status.textContent = "Finding your position.";
  navigator.geolocation.getCurrentPosition((position) => {
    maker.spot = { lat: position.coords.latitude, lon: position.coords.longitude };
    status.textContent = "Position used for this link. It stays on this phone and in the link.";
    updateMaker();
  }, () => { status.textContent = "Your phone did not give a position."; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

async function showList(ctx) {
  const { route, regions } = ctx;
  const found = guessRegion({ regions, lat: route.spot.lat, lon: route.spot.lon });
  if (!found) {
    ctx.app.innerHTML = `<section>${`<h1>No parade region covers this spot.</h1>`}</section>`;
    return;
  }
  let loaded;
  try { loaded = await ctx.loadRegionForVisit(found.region.id); }
  catch {
    ctx.app.innerHTML = `<p>This list needs a signal the first time, or ${esc(found.region.name)} saved on this phone.</p>`;
    return;
  }
  const model = nearHere({ ...route, events: loaded.data.events, sources: loaded.data.sources, routes: loaded.routes });
  model.config = ctx.config;
  ctx.app.innerHTML = nearView(model);
}

export function show(ctx) {
  makerController?.abort();
  makerController = null;
  if (ctx.route.view === "near-make") {
    maker = { ctx, spot: null };
    ctx.app.innerHTML = nearMakeView(ctx);
    makerController = new AbortController();
    const { signal } = makerController;
    ctx.app.addEventListener("click", (event) => {
      const action = event.target.closest?.("[data-action]")?.dataset.action;
      if (action === "near-location") positionForMaker(ctx);
      if (action === "near-print") window.print();
      if (action === "near-copy") {
        const link = ctx.app.querySelector("[data-near-address]")?.href;
        if (link) navigator.clipboard?.writeText(link).then(() => ctx.say("Copied."), () => ctx.say("Copy did not work."));
      }
    }, { signal });
    ctx.app.addEventListener("input", updateMaker, { signal });
    ctx.app.addEventListener("change", updateMaker, { signal });
    return;
  }
  if (!ctx.route.spot) {
    ctx.app.innerHTML = "<section><h1>That parade is not on the list.</h1></section>";
    return;
  }
  showList(ctx);
}
