// The live and correction screens as HTML text: sightings, parking reports and the "Something wrong?" form. Pure: data in, a fragment out.
import { esc, band, backLink } from "./views.mjs";
import { paradeHash } from "./links.mjs";
import { REPORT_KINDS, SUBMIT_KINDS, SUBMIT_FIELDS, PLACE_OFFERS, LIMITS } from "./report.mjs";
import { LIVE_WORDS } from "./live-words.mjs";
import { PARK_LABEL } from "./parking-reports.mjs";
import { CALLS } from "./wire.mjs";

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

// `w` is what is being sent: "report" for a mistake, "message" for something to be added.
const fixStatus = (status, w) => ({
  sent: w === "report" ? "Thanks. Your report was sent." : "Thanks. It was sent. Someone reads it and checks the link before anything is added.",
  saved: `No signal, or the report service is down. Your ${w} is saved on this phone and will be offered again when you open this page.`,
  busy: `Too many reports just now. Your ${w} is saved on this phone. Try again in a few minutes.`,
  refused: `The ${w} could not be accepted. Check the fields and try again.`,
  check: "The check could not be completed. Try again with a signal.",
  unsaved: `The ${w} could not be saved on this phone.`,
})[status] ?? null;

const fieldError = (errors, name) =>
  errors?.[name] ? `\n<p class="field-error" role="alert">${esc(errors[name])}</p>` : "";

// What each form asks for, beyond the shared warning and link.
const FORMS = {
  fix: { title: "Something wrong?", lead: "Tell us what is wrong with this parade's entry. Someone reads every report before anything is changed.", link: "A link that shows the right answer (optional)", button: "Send report" },
  "krewe-card": { title: "Your krewe's card", lead: "For the krewe that puts on this parade: a short card people can read while they wait. It is added by hand after the link is checked, for this season.", link: "A link to the krewe's own page or post, so it can be checked", button: "Send the card", words: { kind: "that it is a krewe's card", text: "your answers" } },
  "open-place": { title: "Open during the parade?", lead: "For a business on or near the route: say what you offer people on parade day. It is added by hand after the link is checked, for this season only.", link: "A link to the business's own page or map listing, so it can be checked", button: "Send it", words: { kind: "that it is a business open on parade day", text: "your answers" } },
};

// The wire's words for the body, a form's own where they do not fit; joined as privacyLine joins them.
function sentWords(own = {}, botCheck = false) {
  const w = Object.entries(CALLS.report.body).filter(([, f]) => f.words && (botCheck || f.when !== "botCheck")).map(([name, f]) => own[name] ?? f.words);
  return `${w.slice(0, -1).join(", ")}${w.at(-1).includes(",") ? " and, " : " and "}${w.at(-1)}`;
}

// The trap sits off screen, not display:none, so a bot that fills every visible-to-markup field
// fills it too. Screen readers and keyboards skip it. `form` is "fix", "krewe-card" or "open-place".
export function fixView({ row, config, draft = {}, errors = {}, status = null, form = "fix" }) {
  const d = draft ?? {};
  const f = FORMS[form] ?? FORMS.fix;
  const out = [
    `<section class="fix">`,
    band(f.title, { back: backLink(paradeHash(row.id), `Back to ${row.name}`), sub: `<p class="sub fix-parade">${esc(row.name)}</p>` }),
    `<p>${esc(f.lead)}</p>`,
    `<p class="warn">Do not put anyone's name, phone number or email here. We ask for no contact details, so we cannot reply.</p>`,
    `<form data-form="fix" novalidate>`,
  ];
  if (form === "fix") {
    // A queued submission reopened here (the bot check needs the form) keeps its own kind.
    const kinds = [...REPORT_KINDS, ...SUBMIT_KINDS.filter((k) => k.id === d.kind)];
    out.push(`<label>What is it about?<select name="kind">`,
      ...kinds.map((k) => `<option value="${esc(k.id)}"${d.kind === k.id ? " selected" : ""}>${esc(k.label)}</option>`),
      `</select></label>${fieldError(errors, "kind")}`,
      `<label>What is wrong?<textarea name="text" maxlength="${LIMITS.text}" rows="5" required>${esc(d.text)}</textarea></label>${fieldError(errors, "text")}`);
  } else {
    for (const fl of SUBMIT_FIELDS[form]) {
      out.push(`<label>${esc(fl.label)}<input name="${esc(fl.name)}" maxlength="${fl.max}" value="${esc(d[fl.name])}"${fl.digits ? ` inputmode="numeric"` : ""} autocomplete="off"${fl.needed ? " required" : ""}></label>${fieldError(errors, fl.name)}`);
    }
    if (form === "open-place") {
      const ticked = Array.isArray(d.offers) ? d.offers : [];
      out.push(`<fieldset class="offers"><legend>What you offer on parade day</legend>`,
        ...PLACE_OFFERS.map((o) => `<label class="tick"><input type="checkbox" name="offers" value="${esc(o.id)}"${ticked.includes(o.id) ? " checked" : ""}> ${esc(o.label)}</label>`),
        `</fieldset>${fieldError(errors, "offers")}`);
    }
    if (errors.text) out.push(fieldError(errors, "text"));
  }
  out.push(`<label>${esc(f.link)}<input name="source" type="url" maxlength="${LIMITS.source}" value="${esc(d.source)}" inputmode="url" autocomplete="off"${form === "fix" ? "" : " required"}></label>${fieldError(errors, "source")}`,
    `<div class="trap" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>`);
  if (config?.turnstileSiteKey) {
    out.push(`<div data-turnstile></div>`, `<p class="check-note">This check comes from Cloudflare and needs a signal.</p>`);
  }
  out.push(`<button type="submit">${esc(f.button)}</button>`, `</form>`);
  const said = status ? fixStatus(status, form === "fix" ? "report" : "message") : null;
  if (said) out.push(`<p role="status">${esc(said)}</p>`);
  out.push(
    `<p class="fix-sent">What is sent: ${esc(sentWords(f.words, Boolean(config?.turnstileSiteKey)))}. Nothing about you or your phone is added. This page does not keep your network address.</p>`,
    `</section>`,
  );
  return out.join("\n");
}

export function unsentBarView(count) {
  return `<div class="notice" role="note">
<p>You have ${esc(count)} unsent report${count === 1 ? "" : "s"} saved on this phone.</p>
<button type="button" data-action="send-queued">Send now</button>
<button type="button" data-action="discard-queued">Discard</button>
</div>`;
}
