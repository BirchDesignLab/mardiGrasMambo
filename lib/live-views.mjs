// The live parts of a parade page as HTML text: sightings and parking reports. Pure: data in, a fragment out.
import { esc } from "./views.mjs";
import { LIVE_WORDS } from "./live-words.mjs";
import { PARK_LABEL } from "./parking-reports.mjs";

// Parking reports from people near the route: the two buttons on the day, the list, and what it is.
// `spots` are ready sentences ({ text }), nearest first. Always labelled as other people, unchecked.
export function parkingLive({ canReport, spots, note = "" }) {
  const out = [`<div class="park-live" data-park-live>`];
  if (canReport) {
    out.push(`<div class="actions">`,
      `<button type="button" data-action="park-report" data-state="full">Full here</button>`,
      `<button type="button" data-action="park-report" data-state="spaces">Spaces here</button>`,
      `</div>`);
  }
  out.push(`<div data-park-list role="status">`, parkingList({ spots, note }), `</div>`, `</div>`);
  return out.join("\n");
}

export function parkingList({ spots, note = "" }) {
  const out = [`<p class="note">${esc(PARK_LABEL)}</p>`];
  if (note) out.push(`<p class="warn">${esc(note)}</p>`);
  out.push(spots.length ? `<ul class="rows park-list">${spots.map((s) => `<li>${esc(s.text)}</li>`).join("")}</ul>` : `<p>None yet.</p>`);
  return out.join("\n");
}

const LOCAL_NOTE = "Your phone gives a position once, when you tap. It stays on this phone unless you send it by text.";
const SHARED_NOTE = "Your phone gives a position once, when you tap. Only how far along the route you are goes to the sightings service, with no name, and it is deleted within a day.";

// "Where is the parade?": what people saw, each with its age, and on the day the two buttons.
// `items` are ready sentences, newest first; `send` marks your own, which can be sent on.
// `shared` is true when taps also go to the sightings service, and the note says what is sent.
export function sightingsView({ items, last = [], canSee, note = "", crowdNote = "", shared = false }) {
  if (!canSee && items.length === 0 && last.length === 0 && !note && !crowdNote) return "";
  const out = [`<section class="sightings" data-sightings>`, `<h2>Where is the parade?</h2>`];
  if (note) out.push(`<p class="warn">${esc(note)}</p>`);
  if (canSee) {
    out.push(`<div class="actions">`,
      `<button type="button" data-action="see-front">I see the front</button>`,
      `<button type="button" data-action="see-end">I see the end</button>`,
      `</div>`,
      `<p class="note">${shared ? SHARED_NOTE : LOCAL_NOTE} Sightings are readings, not times: how fast a parade moves is not published.</p>`);
  }
  out.push(`<div data-sightings-list role="status">`, sightingsList({ items, last, canSee, crowdNote }), `</div>`, `</section>`);
  return out.join("\n");
}

// `muted` items (one report, or an older reading) read as notes; `last` holds readings too old for
// a headline, under "Last report". A state note (paused, resting, before the window) stands in for
// "none yet".
export function sightingsList({ items, last = [], canSee, crowdNote = "" }) {
  const tail = (crowdNote ? `<p class="note">${esc(crowdNote)}</p>` : "")
    + (last.length ? `\n<h3>Last report</h3>\n${last.map((l) => `<p class="note">${esc(l.text)}</p>`).join("\n")}` : "");
  if (items.length === 0) return (canSee && !crowdNote && last.length === 0 ? `<p>${esc(LIVE_WORDS.noneYet)}</p>` : "") + tail;
  const out = [`<ul class="rows sight-list">`];
  for (const it of items) {
    out.push(`<li${it.muted ? ` class="note"` : ""}>${it.label ? `<strong>${esc(it.label)}</strong> ` : ""}${esc(it.text)}${it.send === true ? ` <button type="button" data-action="send-sighting" data-kind="${esc(it.kind)}">Send it by text</button>` : ""}</li>`);
  }
  out.push(`</ul>`, tail);
  return out.join("\n");
}

// The 30-second refresh only re-ages text: a list is written only when its words changed, and a
// control inside it that had the focus gets it back.
const written = new WeakMap();
export function writeIfChanged(el, html, doc = globalThis.document) {
  if (!el || written.get(el) === html) return false;
  const active = doc?.activeElement;
  const held = active && el.contains(active) ? active.dataset ?? {} : null;
  el.innerHTML = html;
  written.set(el, html);
  if (held?.action) el.querySelector(`[data-action='${held.action}']${held.kind ? `[data-kind='${held.kind}']` : ""}`)?.focus();
  return true;
}
