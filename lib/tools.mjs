// Tools for the wait and the walk back: throw bingo and where I parked. Pure and browser-safe:
// the page reads and saves what the phone holds and passes it in. Nothing here leaves the phone.
import { esc } from "./views.mjs";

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
<h1>Throw bingo</h1>
<p>Tick each throw you catch. Three in a row, down or across, is a bingo.</p>
<form class="bingo-card" data-form="bingo">
${cells.join("\n")}
</form>
<p class="bingo-status" role="status">${esc(status)}</p>
<div class="actions"><button type="button" data-action="bingo-reset">Start a new card</button></div>
<p class="credit">Your card is kept on this phone only.</p>
<p><a href="#/">Back to all parades</a></p>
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

const FEET_PER_METRE = 3.28084;
const MILE = 1609.344;

// "about 350 feet" under a tenth of a mile, otherwise "about 0.4 miles". Rounded: a phone's
// position is rarely better than a few metres.
export function distanceText(metres) {
  if (metres < MILE / 10) {
    const feet = Math.max(10, Math.round((metres * FEET_PER_METRE) / 10) * 10);
    return `about ${feet} feet`;
  }
  const miles = Math.round((metres / MILE) * 10) / 10;
  return `about ${miles} ${miles === 1 ? "mile" : "miles"}`;
}

// A saved spot { lat, lon, at } as the phone stored it, or null when it is not one.
export function readSpot(saved) {
  if (!saved || typeof saved !== "object") return null;
  const { lat, lon, at } = saved;
  if (!(Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon, at: typeof at === "string" ? at : null };
}

// Close enough that the arrow and distance stop meaning much.
export const HERE_METRES = 15;

// here: { lat, lon, accuracy } or null; problem: null, "waiting", "denied" or "unavailable";
// heading: the phone's compass heading in degrees, or null; canCompass: the phone has a compass.
export function parkedView({ spot, savedText = "", here = null, problem = null, heading = null, canCompass = false }) {
  const out = [`<section class="parked">`, `<h1>Where I parked</h1>`];
  if (!spot) {
    out.push(
      `<p>Standing by your car? Save the spot. Later this page points you back to it, with no signal needed.</p>`,
      `<div class="actions"><button type="button" data-action="park-here">Save my spot here</button></div>`,
    );
    if (problem === "denied") out.push(`<p class="warn" role="alert">This page is not allowed to use your location. Allow it in the phone's settings for this site, then try again.</p>`);
    if (problem === "unavailable") out.push(`<p class="warn" role="alert">Your position could not be found. Try again in the open, away from tall buildings.</p>`);
  } else {
    out.push(`<p>Spot saved${savedText ? ` ${esc(savedText)}` : ""}.</p>`);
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
          out.push(`<div class="parked-arrow" aria-hidden="true"><span style="transform:rotate(${turn}deg)">&#8593;</span></div>`, `<p class="credit">Hold the phone flat. The arrow points to your car.</p>`);
        } else if (canCompass) {
          out.push(`<div class="actions"><button type="button" data-action="compass">Point an arrow at it</button></div>`);
        }
      }
      if (Number.isFinite(here.accuracy)) out.push(`<p class="credit">Your position is good to within ${esc(distanceText(here.accuracy))}.</p>`);
    } else if (problem === "denied") {
      out.push(`<p class="warn" role="alert">This page is not allowed to use your location, so it cannot point you back. Allow it in the phone's settings for this site.</p>`);
    } else if (problem === "unavailable") {
      out.push(`<p class="warn" role="alert">Your position could not be found just now. It will keep trying.</p>`);
    } else {
      out.push(`<p role="status">Finding where you are.</p>`);
    }
    out.push(`<div class="actions"><button type="button" data-action="park-here">Save a new spot here</button><button type="button" data-action="park-clear">Forget this spot</button></div>`);
  }
  out.push(`<p class="credit">Your spot and position stay on this phone. Distances are straight lines; streets take longer.</p>`, `<p><a href="#/">Back to all parades</a></p>`, `</section>`);
  return out.join("\n");
}
