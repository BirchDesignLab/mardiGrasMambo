// The rules for a "something wrong" report. Pure and browser-safe: the page and the worker both
// import this file, so what the form accepts and what the worker accepts cannot drift apart.
export const REPORT_KINDS = [
  { id: "date-time", label: "The date or time" },
  { id: "route", label: "The route" },
  { id: "parking", label: "Closures, bus or parking" },
  { id: "cancelled", label: "It is cancelled or moved" },
  { id: "other", label: "Something else" },
];

// Things people send to be added, read and approved by hand before anything shows: a krewe's own
// card, and a business on the route that is open during the parade. They travel the same way as a
// report; the page composes the fields into the text.
export const SUBMIT_KINDS = [
  { id: "krewe-card", label: "A card from the krewe" },
  { id: "open-place", label: "Open during the parade" },
];
export const PLACE_OFFERS = [
  { id: "open", label: "Open during the parade" },
  { id: "restroom", label: "Restroom for customers" },
  { id: "food", label: "Food" },
  { id: "drinks", label: "Drinks" },
  { id: "king-cake", label: "Sells king cake" },
];
export const kindLabel = (id) => [...REPORT_KINDS, ...SUBMIT_KINDS].find((k) => k.id === id)?.label ?? null;
export const isSubmitKind = (id) => SUBMIT_KINDS.some((k) => k.id === id);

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
  // The old worker's issue title still reads `parade`; it goes with that worker.
  const report = { event, parade: event, kind, text, source: source ?? "", trapped: typeof i.trap === "string" ? i.trap !== "" : Boolean(i.trap) };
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
