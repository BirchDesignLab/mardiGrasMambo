// Something wrong? The form, the unsent queue (one key in localStorage) and the optional bot check.
// The glue (site/app.mjs) mounts it once and asks it for the form's screen and the unsent bar.
import { validateReport, addToQueue, removeFromQueue, sendOutcome, sameReport, composeSubmission, queueFrom, SUBMIT_FIELDS } from "./lib/report.mjs";
import { fixHash } from "./lib/links.mjs";
import { fixView, unsentBarView } from "./lib/live-views.mjs";
import { liveBase } from "./lib/live-fetch.mjs";
import { pack } from "./lib/wire.mjs";

const CHECK_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
const SEND_LIMIT_MS = 10000;

let app = null;
let notices = null;
let state = null;
let say = () => {};
let render = () => {};
let addNotice = () => {};
// The open form: its parade, what was typed, the sentences beside fields, the status line.
let fixUi = null;
// A queued report to put back in the form when it opens.
let nextDraft = null;
// The bot check on the open form, if any.
let checkWidget = null;

export function mount({ app: root, notices: bar, state: page, say: tell, render: draw, addNotice: add }) {
  app = root;
  notices = bar;
  state = page;
  say = tell;
  render = draw;
  addNotice = add;
}

// The form shows only with the reports flag on and a backend to send to.
export const enabled = () => state.on("reports") && Boolean(state.config.live);

const queueKey = () => `${state.config.storagePrefix}unsent`;

// A report is on its way, so the clock and the status poll must not draw the screen over the form.
export const busy = () => fixUi?.busy === true;

function readQueue() {
  try {
    const { list, changed } = queueFrom(JSON.parse(localStorage.getItem(queueKey()) ?? "[]"));
    if (changed) writeQueue(list);
    return list;
  } catch { return []; }
}

function writeQueue(list) {
  try { localStorage.setItem(queueKey(), JSON.stringify(list)); return true; } catch { return false; }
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
  const count = enabled() ? readQueue().length : 0;
  if (count > 0) addNotice(`<div data-unsent>${unsentBarView(count)}</div>`);
}

export function discardQueued() {
  writeQueue([]);
  say("Unsent reports discarded.");
  showUnsent();
}

// Only the wire's declared fields go out; an empty link or trap and a missing token are left off.
export const reportBody = (r) => pack("report", { event: r.event, kind: r.kind, text: r.text, source: r.source, trap: r.trapped ? "1" : "", token: r.token });

// "sent", "busy", "refused", "check" or "saved" (no signal, a timeout or a 5xx). The time limit
// covers the refusal's body too, so a stalled body cannot leave the form busy.
async function postReport(r) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), SEND_LIMIT_MS);
  const late = new Promise((_, no) => stop.signal.addEventListener("abort", no, { once: true }));
  late.catch(() => {});
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: reportBody(r), signal: stop.signal };
  try {
    const res = await Promise.race([fetch(`${liveBase(state.config.live)}/v1/report`, init), late]);
    let error = "";
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      try { error = (await Promise.race([res.json(), late])).error; } catch { /* no body in time: a plain refusal */ }
    }
    return sendOutcome({ status: res.status, error });
  } catch { return sendOutcome({ status: 0 }); } finally { clearTimeout(timer); }
}

function fixHtml() {
  return fixView({ row: fixUi.row, config: state.config, draft: fixUi.draft, errors: fixUi.errors, status: fixUi.status, form: fixUi.form });
}

// The form's screen for the address: { row, html }, or null when there is no such parade or the form is off.
export function open(route) {
  const row = enabled() ? state.rows.find((r) => r.id === route.id) ?? state.notRolling.find((r) => r.id === route.id) ?? null : null;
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
  } else {
    // A krewe card or a business: the fields become the report's text.
    draft = { source: f.get("source"), offers: f.getAll("offers") };
    for (const fl of SUBMIT_FIELDS[fixUi.form]) draft[fl.name] = f.get(fl.name) ?? "";
    const composed = composeSubmission(fixUi.form, draft, draft.offers);
    fieldErrors = composed.errors;
    send = { kind: fixUi.form, text: composed.text, source: draft.source };
  }
  const token = checkWidget !== null ? window.turnstile?.getResponse(checkWidget) : undefined;
  const checked = validateReport({ event: fixUi.row.id, ...send, trap: f.get("website"), token: token || undefined });
  const errors = { ...checked.errors, ...fieldErrors };
  // The fields say what is missing.
  if (Object.keys(fieldErrors).length > 0) delete errors.text;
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
  let result;
  try { result = await postReport(report); } finally { mine.busy = false; }
  mine.status = result;
  if (result === "sent") { mine.draft = {}; dropQueued(report); }
  else if ((result === "busy" || result === "saved") && !queueReport(report)) mine.status = "unsaved";
  showUnsent();
  // The person moved on while it sent.
  if (fixUi !== mine || !form.isConnected) return;
  // A fresh bot check each time: a token is single use.
  redrawFix();
}

// A second tap while reports are going must not send them twice.
let sendingQueued = false;
export async function sendQueued() {
  if (sendingQueued || !enabled()) return;
  const list = readQueue();
  if (list.length === 0) return showUnsent();
  if (state.config.turnstileSiteKey) {
    // The check has to run, so the person sends it from the form.
    const first = list[0];
    nextDraft = { kind: first.kind, text: first.text, source: first.source };
    const target = fixHash(first.event);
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
