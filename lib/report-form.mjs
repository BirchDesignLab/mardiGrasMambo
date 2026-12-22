// The visitor report form (flag "reports"): what it checks, its unsent queue, and its words on the page. Only
// site/report.mjs imports it, so with the flag off neither is part of the offline core.
import { band, backLink, esc } from "./views.mjs";
import { paradeHash } from "./links.mjs";
import { CALLS } from "./wire.mjs";
import { LIMITS, PLACE_OFFERS, REPORT_KINDS, SUBMIT_KINDS, isSubmitKind, kindLabel } from "./report.mjs";


const ID = /^[a-z0-9-]{1,40}$/;
const TOKEN_MAX = 2048;

function sourceOk(s) {
  if (s.length > LIMITS.source || !s.startsWith("https://")) return false;
  try {
    new URL(s);
    return true;
  } catch {
    return false;
  }
}

export function validateReport(input) {
  const i = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = {};
  // `parade` is the name an entry saved before the rename carries.
  const given = i.event ?? i.parade;
  const event = typeof given === "string" && ID.test(given) ? given : null;
  if (event === null) errors.event = "Pick a parade from the list.";
  const kind = kindLabel(i.kind) !== null ? i.kind : null;
  if (kind === null) errors.kind = "Choose what is wrong.";
  const text = typeof i.text === "string" ? i.text.trim() : "";
  if (text.length < 1 || text.length > LIMITS.text) errors.text = `Say what is wrong, in up to ${LIMITS.text} characters.`;
  const source = typeof i.source === "string" ? i.source.trim() : i.source === undefined || i.source === null ? "" : null;
  if (source === null || (source !== "" && !sourceOk(source))) errors.source = "The link must start with https://";
  else if (source === "" && isSubmitKind(kind)) errors.source = "A link is needed, so it can be checked before it is added.";
  const ok = Object.keys(errors).length === 0;
  const report = { event, kind, text, source: source ?? "", trapped: typeof i.trap === "string" ? i.trap !== "" : Boolean(i.trap) };
  if (typeof i.token === "string" && i.token.length <= TOKEN_MAX) report.token = i.token;
  return { ok, errors, report };
}

// The fields of each form that sends something to be added: name, label, longest length, needed.
export const SUBMIT_FIELDS = {
  "krewe-card": [
    { name: "theme", label: "This year's theme", max: 80 },
    { name: "signatureThrow", label: "Signature throw", max: 80 },
    { name: "floats", label: "How many floats", max: 4, digits: true },
    { name: "join", label: "How to join or ride", max: 200 },
  ],
  "open-place": [
    { name: "name", label: "Name of the business", max: 80, needed: true },
    { name: "where", label: "Where it is (street and corner)", max: 120, needed: true },
    { name: "hours", label: "Hours on parade day (optional)", max: 80 },
  ],
};

// Checks a form's fields and composes the report text the worker takes. `fields` is what was
// typed; `offers` the ticked PLACE_OFFERS ids. Returns { errors, text }.
export function composeSubmission(kind, fields = {}, offers = []) {
  const errors = {};
  const lines = [];
  for (const f of SUBMIT_FIELDS[kind] ?? []) {
    const v = typeof fields[f.name] === "string" ? fields[f.name].trim().replace(/\s+/g, " ") : "";
    if (f.needed && v === "") errors[f.name] = `${f.label.replace(/ \(optional\)$/, "")} is needed.`;
    else if (f.digits && v !== "" && !/^\d{1,4}$/.test(v)) errors[f.name] = "A number, like 24.";
    else if (v.length > f.max) errors[f.name] = `Up to ${f.max} characters.`;
    if (v !== "") lines.push(`${f.label.replace(/ \(optional\)$/, "")}: ${v}`);
  }
  if (kind === "open-place") {
    const ticked = PLACE_OFFERS.filter((o) => Array.isArray(offers) && offers.includes(o.id));
    if (ticked.length === 0) errors.offers = "Tick at least one.";
    else lines.push(`Offers: ${ticked.map((o) => o.label).join(", ")}`);
  } else if (kind === "krewe-card" && lines.length === 0) {
    errors.theme = "Fill in at least one line.";
  }
  return { errors, text: lines.join("\n") };
}

// A queued report never holds a token or the trap flag: a token is single use and expires.
export function addToQueue(queue, report) {
  const { event, kind, text, source } = report;
  return [...queue, { event, kind, text, source }].slice(-LIMITS.queue);
}

// What was saved on the phone, read as the queue holds it now. `changed` is true when an entry
// still carried `parade`, so the caller rewrites the saved copy once.
export function queueFrom(saved) {
  const list = Array.isArray(saved) ? saved : [];
  const changed = list.some((e) => e !== null && typeof e === "object" && e.event === undefined && e.parade !== undefined);
  const kept = list.map(validateReport).filter((v) => v.ok).map(({ report: r }) => ({ event: r.event, kind: r.kind, text: r.text, source: r.source }));
  return { list: kept, changed };
}

export function removeFromQueue(queue, index) {
  return queue.filter((_, n) => n !== index);
}

// Two reports are the same when what the person wrote is the same; the token and trap flag are not kept.
export const sameReport = (a, b) => a.event === b.event && a.kind === b.kind && a.text === b.text && a.source === b.source;

// What a send came to: "sent", "busy", "refused", "check" or "saved". `status` is the HTTP status,
// or 0 or null for no signal or a timeout; `error` is the error field of a 4xx body, if any.
export function sendOutcome({ status, error } = {}) {
  if (typeof status !== "number") return "saved";
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "busy";
  if (status >= 400 && status < 500) return error === "check" ? "check" : "refused";
  return "saved";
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
