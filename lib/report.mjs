// The rules for a "something wrong" report. Pure and browser-safe: the page and the worker both
// import this file, so what the form accepts and what the worker accepts cannot drift apart.
export const REPORT_KINDS = [
  { id: "date-time", label: "The date or time" },
  { id: "route", label: "The route" },
  { id: "parking", label: "Closures, bus or parking" },
  { id: "cancelled", label: "It is cancelled or moved" },
  { id: "other", label: "Something else" },
];

export const LIMITS = { text: 600, source: 300, queue: 5, body: 8192 };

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
  const parade = typeof i.parade === "string" && ID.test(i.parade) ? i.parade : null;
  if (parade === null) errors.parade = "Pick a parade from the list.";
  const kind = REPORT_KINDS.some((k) => k.id === i.kind) ? i.kind : null;
  if (kind === null) errors.kind = "Choose what is wrong.";
  const text = typeof i.text === "string" ? i.text.trim() : "";
  if (text.length < 1 || text.length > LIMITS.text) errors.text = `Say what is wrong, in up to ${LIMITS.text} characters.`;
  const source = typeof i.source === "string" ? i.source.trim() : i.source === undefined || i.source === null ? "" : null;
  if (source === null || (source !== "" && !sourceOk(source))) errors.source = "The link must start with https://";
  const ok = Object.keys(errors).length === 0;
  const report = { parade, kind, text, source: source ?? "", trapped: typeof i.trap === "string" ? i.trap !== "" : Boolean(i.trap) };
  if (typeof i.token === "string" && i.token.length <= TOKEN_MAX) report.token = i.token;
  return { ok, errors, report };
}

// A queued report never holds a token or the trap flag: a token is single use and expires.
export function addToQueue(queue, report) {
  const { parade, kind, text, source } = report;
  return [...queue, { parade, kind, text, source }].slice(-LIMITS.queue);
}

export function removeFromQueue(queue, index) {
  return queue.filter((_, n) => n !== index);
}

// Two reports are the same when what the person wrote is the same; the token and trap flag are not kept.
export const sameReport = (a, b) => a.parade === b.parade && a.kind === b.kind && a.text === b.text && a.source === b.source;

// What a send came to: "sent", "busy", "refused", "check" or "saved". `status` is the HTTP status,
// or 0 or null for no signal or a timeout; `error` is the error field of a 4xx body, if any.
export function sendOutcome({ status, error } = {}) {
  if (typeof status !== "number") return "saved";
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "busy";
  if (status >= 400 && status < 500) return error === "check" ? "check" : "refused";
  return "saved";
}
