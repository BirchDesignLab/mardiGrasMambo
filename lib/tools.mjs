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

export function bingoView({ card }) {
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
<div class="actions"><button type="button" data-action="bingo-reset">Start a new card</button></div>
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
  return { lat, lon, at: typeof at === "string" ? at : null };
}

// Close enough that the arrow and distance stop meaning much.
export const HERE_METRES = 15;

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

// The map on the parked page. map: { state, bounds } from parkedMap (lib/offline.mjs), or null.
// "ready" draws the map block (site/map.mjs fills it); "unsaved" says the region is not on this phone.
function parkedMapBlock({ map, spot, here, problem, mapNote, undo }) {
  if (map?.state === "unsaved" && spot) {
    return [`<p class="map-note" data-map-unsaved>The map for this area is not saved on this phone. <a href="#/regions">Save this region for the map</a>, maps included. The distance and arrow below still work.</p>`];
  }
  if (map?.outside && spot) return [`<p class="map-note" data-map-outside>This spot is outside the areas the maps cover. The distance and arrow below still work.</p>`];
  if (map?.state === "failed") return [`<p class="map-note">The map could not be loaded. The distance and arrow below still work.</p>`];
  if (map?.state !== "ready") return [];
  const out = [
    `<div class="map-block" data-parked-block>`,
    `<div class="map-frame"><div class="map" data-parked-map aria-label="Map of where you parked"></div></div>`,
    `<div class="actions"><button type="button" data-action="map-me">Center on me</button><button type="button" data-action="map-car"${spot ? "" : " disabled"}>Center on my car</button></div>`,
    `<p class="map-note" data-map-note role="status">${esc(mapNote ?? "Loading the map.")}</p>`,
    `<p class="credit">${spot ? "Tap the map to move the car pin." : "No car saved yet. Tap the map where your car is to save it."}</p>`,
  ];
  if (undo) out.push(`<div class="actions"><button type="button" data-action="park-undo">Put the pin back</button></div>`);
  if (problem === "denied" || problem === "slow" || problem === "unavailable") out.push(`<p class="credit">Your position is not shown on the map.</p>`);
  else if (here && Number.isFinite(here.accuracy) && here.accuracy > 0 && here.lon >= map.bounds[0] && here.lon <= map.bounds[2] && here.lat >= map.bounds[1] && here.lat <= map.bounds[3]) out.push(`<p class="credit">The ring on the map shows how sure your phone is: within ${esc(distanceText(here.accuracy))}. It is never drawn smaller than a thumb, so you can see it.</p>`);
  else if (here && !(here.lon >= map.bounds[0] && here.lon <= map.bounds[2] && here.lat >= map.bounds[1] && here.lat <= map.bounds[3])) out.push(`<p class="credit">You are outside the saved map, so your position is not drawn on it.</p>`);
  out.push(`</div>`);
  return out;
}

// here: { lat, lon, accuracy } or null; problem: null, "waiting", "denied", "slow" or "unavailable";
// heading: the phone's compass heading in degrees, or null; canCompass: the phone has a compass.
// "denied" covers a refusal and a phone with Location off, "slow" a phone that has not answered yet:
// one help panel for both, for the platform ("ios", "android" or "other"). ask: the page has not asked yet, so it explains and waits for a tap.
export function parkedView({ spot, savedText = "", here = null, problem = null, heading = null, canCompass = false, platform = "other", ask = false, map = null, mapNote, undo = false, fixAge = 0 }) {
  const out = [`<section class="parked">`, band("Where I parked")];
  if (!spot) {
    out.push(
      `<p>Standing by your car? Save the spot. Later this page points you back to it, with no signal needed.</p>`,
      `<div class="actions"><button type="button" data-action="park-here">Save my spot here</button></div>`,
    );
    out.push(...parkedMapBlock({ map, spot, here, problem, mapNote, undo }));
    out.push(`<p class="credit">${LOCATION_WHY}</p>`);
    if (problem === "denied" || problem === "slow") out.push(locationHelp({ platform, canPin: map?.state === "ready", slow: problem === "slow" }));
    if (problem === "unavailable") out.push(`<p class="warn" role="alert">Your position could not be found. Try again in the open, away from tall buildings.</p>`);
  } else {
    out.push(`<p>Spot saved${savedText ? ` ${esc(savedText)}` : ""}.</p>`);
    out.push(...parkedMapBlock({ map, spot, here, problem, mapNote, undo }));
    if (here) out.push(`<p class="${fixAge >= STALE_FIX_MS ? "warn" : "credit"}" data-fix-age>${esc(fixAgeLine(fixAge))}</p>`);
    if (here) {
      const m = distanceMetres(here, spot);
      if (m <= Math.max(HERE_METRES, here.accuracy ?? 0)) {
        out.push(`<p class="parked-far" role="status">You are about there.</p>`);
      } else {
        const deg = bearingDegrees(here, spot);
        const words = `${distanceText(m)} ${compassWord(deg)}, in a straight line.`;
        out.push(`<p class="parked-far" role="status">${esc(words[0].toUpperCase() + words.slice(1))}</p>`);
        if (heading !== null && Number.isFinite(heading)) {
          const turn = ((Math.round(deg - heading) % 360) + 360) % 360;
          out.push(`<div class="parked-arrow" aria-hidden="true"><span style="transform:rotate(${turn}deg)"></span></div>`, `<p class="credit">Hold the phone flat. The arrow points to your car.</p>`);
        } else if (canCompass) {
          out.push(`<div class="actions"><button type="button" data-action="compass">Point an arrow at it</button></div>`);
        }
      }
      if (Number.isFinite(here.accuracy)) out.push(`<p class="credit">Your position is good to within ${esc(distanceText(here.accuracy))}.</p>`);
    } else if (problem === "denied" || problem === "slow") {
      out.push(locationHelp({ platform, canPin: map?.state === "ready", slow: problem === "slow" }));
    } else if (ask) {
      out.push(`<p>${LOCATION_WHY}</p>`, `<div class="actions"><button type="button" data-action="locate-start">Use my location</button></div>`);
    } else if (problem === "unavailable") {
      out.push(`<p class="warn" role="alert">Your position could not be found just now. It will keep trying.</p>`);
    } else {
      out.push(`<p role="status">Finding where you are.</p>`);
    }
    out.push(`<div class="actions"><button type="button" data-action="park-here">Save a new spot here</button><button type="button" data-action="park-clear">Forget this spot</button></div>`);
  }
  out.push(`<p class="credit">Your spot and position stay on this phone. Distances are straight lines; streets take longer.</p>`, `</section>`);
  return out.join("\n");
}
