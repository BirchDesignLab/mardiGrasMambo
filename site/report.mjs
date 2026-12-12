// Something wrong? The form, the unsent queue (one key in localStorage) and the optional bot check.
// The glue (site/app.mjs) mounts it once and asks it for the form's screen and the unsent bar.
import { validateReport, addToQueue, removeFromQueue, sendOutcome, sameReport, composeSubmission, SUBMIT_FIELDS } from "./lib/report.mjs";
import { reportAddress, fixHash } from "./lib/links.mjs";
import { fixView, unsentBarView } from "./lib/live-views.mjs";

const QUEUE_KEY = "mambo-unsent";
const CHECK_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
const SEND_LIMIT_MS = 10000;

let app = null;
let notices = null;
let state = null;
let say = () => {};
let render = () => {};
let addNotice = () => {};
let fixUi = null; // the open form: its parade, what was typed, the sentences beside fields, the status line
let nextDraft = null; // a queued report to put back in the form when it opens
let checkWidget = null; // the bot check on the open form, if any

export function mount({ app: root, notices: bar, state: page, say: tell, render: draw, addNotice: add }) {
  app = root;
  notices = bar;
  state = page;
  say = tell;
  render = draw;
  addNotice = add;
}

// A report is on its way, so the clock and the status poll must not draw the screen over the form.
export const busy = () => fixUi?.busy === true;

function readQueue() {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(list) ? list.map(validateReport).filter((v) => v.ok).map((v) => v.report) : [];
  } catch { return []; }
}

function writeQueue(list) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

function queueReport(report) {
  const list = readQueue();
  if (list.some((r) => sameReport(r, report))) return true;
  return writeQueue(addToQueue(list, report));
}

function dropQueued(report) {
  const list = readQueue();
  const i = list.findIndex((r) => sameReport(r, report));
  if (i >= 0) writeQueue(removeFromQueue(list, i));
}

export function showUnsent() {
  notices.querySelector("[data-unsent]")?.remove();
  const count = readQueue().length;
  if (count > 0 && reportAddress(state.config)) addNotice(`<div data-unsent>${unsentBarView(count)}</div>`);
}

export function discardQueued() {
  writeQueue([]);
  say("Unsent reports discarded.");
  showUnsent();
}

// "sent", "busy", "refused", "check" or "saved" (no signal, a timeout or a 5xx).
async function postReport(r) {
  const body = JSON.stringify({ parade: r.parade, kind: r.kind, text: r.text, source: r.source, trap: r.trapped ? "1" : "", token: r.token });
  // A plain timer, not AbortSignal.timeout: older phones do not have it.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), SEND_LIMIT_MS);
  try {
    const res = await fetch(reportAddress(state.config), {
      method: "POST", headers: { "content-type": "application/json" }, body, signal: stop.signal,
    });
    let error = "";
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      try { error = (await res.json()).error; } catch { /* no body: a plain refusal */ }
    }
    return sendOutcome({ status: res.status, error });
  } catch { return sendOutcome({ status: 0 }); } finally { clearTimeout(timer); }
}

function fixHtml() {
  return fixView({ row: fixUi.row, config: state.config, draft: fixUi.draft, errors: fixUi.errors, status: fixUi.status, form: fixUi.form });
}

// The form's screen for the address: { row, html }, or null when there is no such parade or nowhere to send.
export function open(route) {
  const row = reportAddress(state.config) ? state.rows.find((r) => r.id === route.id) ?? state.notRolling.find((r) => r.id === route.id) ?? null : null;
  let html = "";
  if (row) {
    fixUi = { row, form: route.form ?? "fix", draft: nextDraft ?? {}, errors: {}, status: null, busy: false, checkFailed: false };
    html = fixHtml();
  }
  nextDraft = null;
  return row ? { row, html } : null;
}

function redrawFix() {
  app.innerHTML = fixHtml();
  mountCheck();
  const note = app.querySelector("[role='alert']") ?? app.querySelector("[role='status']");
  note?.setAttribute("tabindex", "-1");
  note?.focus();
}

// The bot check script is loaded only here, only when a site key is set.
let checkScript = null;
function loadCheck() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  checkScript ??= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = CHECK_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? ok(window.turnstile) : no(new Error("check")));
    s.onerror = () => { checkScript = null; no(new Error("check")); };
    document.head.appendChild(s);
  });
  return checkScript;
}

export function mountCheck() {
  checkWidget = null;
  const box = app.querySelector("[data-turnstile]");
  const key = state.config.turnstileSiteKey;
  if (!box || !key || fixUi.checkFailed) return;
  loadCheck()
    .then((t) => { if (box.isConnected) checkWidget = t.render(box, { sitekey: key, action: "report" }); })
    .catch(() => {
      if (!box.isConnected) return;
      fixUi.checkFailed = true;
      fixUi.status = "check";
      redrawFix();
    });
}

export async function submitFix(form) {
  if (!fixUi || fixUi.busy) return;
  const f = new FormData(form);
  let draft;
  let send;
  let fieldErrors = {};
  if (fixUi.form === "fix") {
    draft = { kind: f.get("kind"), text: f.get("text"), source: f.get("source") };
    send = draft;
  } else { // a krewe card or a business: the fields become the report's text
    draft = { source: f.get("source"), offers: f.getAll("offers") };
    for (const fl of SUBMIT_FIELDS[fixUi.form]) draft[fl.name] = f.get(fl.name) ?? "";
    const composed = composeSubmission(fixUi.form, draft, draft.offers);
    fieldErrors = composed.errors;
    send = { kind: fixUi.form, text: composed.text, source: draft.source };
  }
  const token = checkWidget !== null ? window.turnstile?.getResponse(checkWidget) : undefined;
  const checked = validateReport({ parade: fixUi.row.id, ...send, trap: f.get("website"), token: token || undefined });
  const errors = { ...checked.errors, ...fieldErrors };
  if (Object.keys(fieldErrors).length > 0) delete errors.text; // the fields say what is missing
  const ok = Object.keys(errors).length === 0;
  const report = checked.report;
  fixUi.draft = draft;
  fixUi.errors = errors;
  fixUi.status = null;
  if (!ok) return redrawFix();
  if (state.config.turnstileSiteKey && !report.token) { fixUi.status = "check"; return redrawFix(); }
  const mine = fixUi;
  mine.busy = true;
  form.querySelector("button[type='submit']").disabled = true;
  const result = await postReport(report);
  mine.busy = false;
  mine.status = result;
  if (result === "sent") { mine.draft = {}; dropQueued(report); }
  else if ((result === "busy" || result === "saved") && !queueReport(report)) mine.status = "unsaved";
  showUnsent();
  if (fixUi !== mine || !form.isConnected) return; // the person moved on while it sent
  redrawFix(); // a fresh bot check each time: a token is single use
}

let sendingQueued = false; // a second tap while reports are going must not send them twice
export async function sendQueued() {
  if (sendingQueued) return;
  const list = readQueue();
  if (list.length === 0) return showUnsent();
  if (state.config.turnstileSiteKey) { // the check has to run, so the person sends it from the form
    const first = list[0];
    nextDraft = { kind: first.kind, text: first.text, source: first.source };
    const target = fixHash(first.parade);
    if (location.hash === target) render(); else location.hash = target;
    return;
  }
  sendingQueued = true;
  try {
    for (const r of list) {
      const result = await postReport(r);
      if (result === "sent" || result === "refused") dropQueued(r);
      else break;
    }
  } finally { sendingQueued = false; }
  say(readQueue().length === 0 ? "Your saved reports were sent." : "Some reports could not be sent. They are still saved on this phone.");
  showUnsent();
}
