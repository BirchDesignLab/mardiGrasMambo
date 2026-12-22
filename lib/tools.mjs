// Tools for the wait and the walk back: throw bingo and where I parked. Pure and browser-safe:
// the page reads and saves what the phone holds and passes it in. Nothing here leaves the phone.
import { esc, band } from "./views.mjs";
import { distanceWords } from "./distance-words.mjs";
import { locationHelp, LOCATION_WHY } from "./location-help.mjs";

// ---- Throw bingo ----

// A 3 x 3 card, read left to right, top to bottom.
export const THROWS = ["Beads", "Cup", "Doubloon", "Moon Pie", "Stuffed toy", "Frisbee", "Football", "Light-up beads", "Candy"];

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

// A saved card as nine true/false marks; anything else reads as an empty card.
export function readCard(saved) {
  return THROWS.map((_, i) => Array.isArray(saved) && saved[i] === true);
}

// How many rows, columns and diagonals are complete.
export function bingoLines(card) {
  return LINES.filter((line) => line.every((i) => card[i] === true)).length;
}

export function bingoView({ card, undo = false }) {
  const lines = bingoLines(card);
  const got = card.filter(Boolean).length;
  const cells = THROWS.map((name, i) => `<label class="bingo-cell"><input type="checkbox" name="throw" value="${i}"${card[i] ? " checked" : ""}> <span>${esc(name)}</span></label>`);
  const status = lines > 0 ? `Bingo! ${lines} ${lines === 1 ? "line" : "lines"}.` : `${got} of ${THROWS.length} caught.`;
  return `<section class="bingo">
${band("Throw bingo", { sub: `<p class="sub">Tick each throw you catch. Three in a row, down or across, is a bingo.</p>` })}
<form class="bingo-card" data-form="bingo">
${cells.join("\n")}
</form>
<p class="bingo-status${lines > 0 ? " won" : ""}" role="status">${esc(status)}</p>
<div class="actions"><button type="button" data-action="bingo-reset">Start a new card</button>${undo ? `<button type="button" data-action="bingo-undo">Undo</button>` : ""}</div>
<p class="credit">Your card is kept on this phone only.</p>
</section>`;
}

// ---- Where I parked ----

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

// Straight-line distance in metres between two { lat, lon } points.
export function distanceMetres(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Compass bearing from a to b, 0 to 360 degrees, 0 is north.
export function bearingDegrees(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const WORDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compassWord = (deg) => WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// A distance in words: "about 350 feet", then "about 0.35 miles" (the steps are in lib/distance-words.mjs).
export const distanceText = distanceWords;

// A saved spot { lat, lon, at } as the phone stored it, or null when it is not one.
export function readSpot(saved) {
  if (!saved || typeof saved !== "object") return null;
  const { lat, lon, at } = saved;
  if (!(Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon, at: typeof at === "string" ? at : null, ...(typeof saved.note === "string" && saved.note && { note: saved.note }) };
}

// Close enough that the arrow and distance stop meaning much.
export const HERE_METRES = 15;
// A ring wider than this does not say which way to walk when the car is about as near.
const ROUGH_FIX_METRES = 60;

// A fix older than this reads as old, with its age (the sightings do the same).
export const STALE_FIX_MS = 60000;
export function fixAgeText(ms) {
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} ${min === 1 ? "minute" : "minutes"}` : `${Math.round(min / 60)} ${Math.round(min / 60) === 1 ? "hour" : "hours"}`;
}

// How old the position on show is: it ticks by itself while the page is open (site/app.mjs), and past a
// minute it warns.
export function fixAgeLine(ms) {
  if (ms < 10000) return "Position found just now.";
  if (ms < STALE_FIX_MS) return `Position found ${Math.round(ms / 5000) * 5} seconds ago.`;
  return `Position found about ${fixAgeText(ms)} ago. Distances may be off until your phone finds you again.`;
}

// The words that follow the position: how old it is, how far and which way the car is. Redrawn in place as the
// position moves, so the map beside it stays still. A reading too old or too broad to trust gives no direction.
export function parkedLive({ spot, here = null, problem = null, heading = null, canCompass = false, platform = "other", ask = false, fixAge = 0 }) {
  const out = [];
  if (problem === "denied" || problem === "slow") out.push(locationHelp({ platform, canPin: true, slow: problem === "slow" }));
  else if (problem === "unavailable") out.push(`<p class="warn" role="alert">Your position could not be found. Try again in the open, away from tall buildings.</p>`);
  else if (spot && ask) out.push(`<p>Your phone can point you back to the car. Your position stays on this phone.</p>`, `<div class="actions"><button type="button" data-action="locate-start">Use my location</button></div>`);
  else if (spot && !here) out.push(`<p role="status">Finding where you are.</p>`);
  if (!spot || !here) return out.join("\n");
  const m = distanceMetres(here, spot);
  const sure = here.accuracy ?? 0;
  const old = fixAge >= STALE_FIX_MS;
  if (sure > ROUGH_FIX_METRES && m <= sure * 2) out.push(`<p class="warn" role="status">Your phone is only sure to within ${esc(distanceText(sure))}, too broad to point the way. Try again in the open.</p>`);
  else if (m <= Math.max(HERE_METRES, sure)) out.push(`<p class="parked-far" role="status">You are about there.</p>`);
  else {
    const deg = bearingDegrees(here, spot);
    const words = `${distanceText(m)} ${compassWord(deg)}, in a straight line.`;
    out.push(`<p class="parked-far" role="status">${esc(words[0].toUpperCase() + words.slice(1))}</p>`);
    if (!old && heading !== null && Number.isFinite(heading)) {
      const turn = ((Math.round(deg - heading) % 360) + 360) % 360;
      out.push(`<div class="parked-arrow" aria-hidden="true"><span style="transform:rotate(${turn}deg)"></span></div>`, `<p class="credit">Hold the phone flat. The arrow points to your car.</p>`);
    } else if (!old && canCompass) out.push(`<div class="actions"><button type="button" data-action="compass">Point an arrow at it</button></div>`);
  }
  out.push(`<p class="${old ? "warn" : "credit"}" data-fix-age>${esc(fixAgeLine(fixAge))}</p>`);
  return out.join("\n");
}

// The page: the pin, the map (site/chart.mjs fills it), the words above, the tools. Each [data-car] part is
// redrawn on its own. map: parkedMap (lib/offline.mjs); note: the reminder kept with the pin.
export function parkedView({ spot, savedText = "", note = "", map = null, undo = false, ...now }) {
  const hint = map?.state === "unsaved" ? `<p class="map-note" data-map-unsaved>The streets here are not saved on this phone. <a href="#/regions">Save this region for the map</a>. The pin, distance and arrow still work.</p>`
    : map?.outside ? `<p class="map-note" data-map-outside>This spot is outside the areas the maps cover. The pin, distance and arrow still work.</p>` : "";
  return `<section class="parked">
${band("My car", { sub: `<p class="sub">Private on this phone</p>` })}
<div data-car="head">${spot ? `<p>Spot saved${savedText ? ` ${esc(savedText)}` : ""}.</p>` : `<h2>Standing by your car?</h2>
<div class="actions"><button type="button" class="primary" data-action="park-here">Save where I parked</button></div>
<p class="credit">Not there now? Use Pin my car under the map. ${LOCATION_WHY}</p>`}</div>
<div data-car="live">${parkedLive({ spot, ...now })}</div>
<section class="map-host" data-map-host="car"></section>
<div data-car="tools">${hint}${spot ? `<label class="field">Reminder <input type="text" data-parked-note maxlength="80" autocomplete="off" placeholder="Level 2, by the stairs" value="${esc(note)}"></label>
<div class="actions"><button type="button" data-action="park-here">Save a new spot here</button><button type="button" data-action="park-clear">Forget this spot</button></div>` : ""}
${undo ? `<div class="actions"><button type="button" data-action="park-undo">Put the pin back</button></div>` : ""}</div>
<p class="credit">Your car, reminder and position stay on this phone. Distances are straight lines. Streets take longer.</p>
</section>`;
}
