// Notes from the ground: what kinds there are, what each one asks, and the rules a note must pass.
// Pure and browser-safe: the admin screen builds its form from KINDS and the worker checks a note
// with validateNote, from this one file. A new kind of note is one entry in KINDS.
//
// A note carries the spot and the time it was saved, and nothing else about the phone. Notes are
// made only on the admin screen, by someone holding a device key; nothing about the public is here.

// Field types: "choice" (one of `options`) and "text" (up to `max` characters). `words`: the note
// must say something in its own words. `parade`: needs a parade. `spot`: the screen reads the position.
export const KINDS = [
  { id: "route-ok", group: "Route", label: "Route is right here", parade: true, spot: true, fields: [] },
  {
    id: "route-wrong", group: "Route", label: "Route is wrong here", parade: true, spot: true,
    fields: [{ id: "really", label: "What the parade really does here", type: "text", max: 300, required: true }],
  },
  {
    id: "route-reviewed", group: "Route", label: "Whole route checked", parade: true, spot: false,
    fields: [{ id: "verdict", label: "The line on the map", type: "choice", options: ["matches", "has problems (see my other notes)"], required: true }],
  },
  {
    id: "closure", group: "Streets", label: "Closure or barricade", spot: true,
    fields: [
      { id: "matches", label: "Against the page", type: "choice", options: ["as the page says", "not on the page", "on the page, not here"], required: true },
      { id: "posted", label: "Times posted", type: "text", max: 120 },
    ],
  },
  {
    id: "sign", group: "Streets", label: "Tow or no-parking sign", spot: true,
    fields: [{ id: "says", label: "What it says", type: "text", max: 300, required: true }],
  },
  {
    id: "boxed-in", group: "Streets", label: "Boxed-in street", parade: true, spot: true,
    fields: [{ id: "trapped", label: "Cars here", type: "choice", options: ["were trapped", "could get out", "could not tell"], required: true }],
  },
  {
    id: "lot", group: "Parking", label: "Parking lot or paid spot", spot: true,
    fields: [
      { id: "state", label: "The lot", type: "choice", options: ["open", "full", "closed", "gone", "not on the page"], required: true },
      { id: "price", label: "Price", type: "text", max: 60 },
      { id: "name", label: "Name or sign", type: "text", max: 120 },
    ],
  },
  {
    id: "timing", group: "Parade", label: "Timing", parade: true, spot: true,
    fields: [{ id: "moment", label: "What happened", type: "choice", options: ["rolled", "front passed here", "end passed here", "delayed", "cancelled"], required: true }],
  },
  {
    id: "place", group: "Places", label: "Restroom, first aid, water", spot: true,
    fields: [
      { id: "what", label: "What", type: "choice", options: ["restroom", "portable toilets", "first aid", "lost child station", "water", "food", "cash machine", "accessible viewing", "other"], required: true },
      { id: "posted", label: "Who put it there", type: "choice", options: ["official, posted or staffed", "a business", "could not tell"], required: true },
    ],
  },
  { id: "page", group: "Page", label: "Something on the page is wrong", parade: false, spot: false, words: true, fields: [] },
  { id: "general", group: "Other", label: "Anything else", spot: true, words: true, fields: [] },
];

export const NOTE_STATUSES = ["open", "used", "set-aside"];
export const TEXT_MAX = 2000;
export const BATCH_MAX = 20;
export const PHOTO_MAX_BYTES = 900 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/webp"];
export const PHOTO_EDGE = 1600; // the long side, in pixels, after the phone shrinks it

const ID = /^[a-f0-9]{32}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;
const kindById = new Map(KINDS.map((k) => [k.id, k]));
export const kindOf = (id) => kindById.get(id) ?? null;

const plainText = (s, max) => typeof s === "string" && s.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const num = (v) => typeof v === "number" && Number.isFinite(v);

// `parades`: optional set of known parade ids (the worker passes its list). `now`: for the time check.
export function validateNote(input, { parades = null, now = Date.now() } = {}) {
  const i = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = {};
  const id = typeof i.id === "string" && ID.test(i.id) ? i.id : null;
  if (id === null) errors.id = "A note id is 32 hex characters.";
  const kind = kindOf(i.kind);
  if (kind === null) errors.kind = "Pick what kind of note this is.";

  let parade = null;
  if (i.parade !== undefined && i.parade !== null && i.parade !== "") {
    if (typeof i.parade !== "string" || !SLUG.test(i.parade) || (parades && !parades.has(i.parade))) errors.parade = "Pick a parade from the list.";
    else parade = i.parade;
  }
  if (kind?.parade && parade === null && !errors.parade) errors.parade = "This kind of note needs a parade.";

  const region = typeof i.region === "string" && SLUG.test(i.region) ? i.region : null;

  // The time it was saved on the phone: not in the future (a minute's grace), not older than a year.
  const at = num(i.at) && i.at <= now + 60_000 && i.at >= now - 366 * 86_400_000 ? Math.round(i.at) : null;
  if (at === null) errors.at = "The time the note was saved.";

  // The spot is optional: a phone may refuse its position. When given, it must be a real place.
  let spot = null;
  if (i.lat !== undefined && i.lat !== null) {
    const okSpot = num(i.lat) && num(i.lon) && Math.abs(i.lat) <= 90 && Math.abs(i.lon) <= 180;
    if (!okSpot) errors.spot = "Latitude and longitude.";
    else spot = { lat: Math.round(i.lat * 1e6) / 1e6, lon: Math.round(i.lon * 1e6) / 1e6, acc: num(i.acc) && i.acc >= 0 ? Math.min(Math.round(i.acc), 100_000) : null };
  }

  const text = typeof i.text === "string" ? i.text.trim() : "";
  if (!plainText(text, TEXT_MAX)) errors.text = `Words, up to ${TEXT_MAX} characters.`;

  const fields = {};
  const given = i.fields !== null && typeof i.fields === "object" && !Array.isArray(i.fields) ? i.fields : {};
  for (const f of kind?.fields ?? []) {
    const v = typeof given[f.id] === "string" ? given[f.id].trim() : "";
    if (v === "") {
      if (f.required) errors[`fields.${f.id}`] = `${f.label}: needed.`;
      continue;
    }
    if (f.type === "choice" && !f.options.includes(v)) errors[`fields.${f.id}`] = `${f.label}: pick one.`;
    else if (f.type === "text" && !plainText(v, f.max)) errors[`fields.${f.id}`] = `${f.label}: up to ${f.max} characters.`;
    else fields[f.id] = v;
  }
  if (kind?.words && text === "" && !errors.text) errors.text = "Say what you saw.";

  if (Object.keys(errors).length) return { ok: false, errors, note: null };
  return { ok: true, errors: {}, note: { id, kind: kind.id, parade, region, at, lat: spot?.lat ?? null, lon: spot?.lon ?? null, acc: spot?.acc ?? null, text, fields } };
}

// One line for a note, for lists and the pull script's report.
export function noteSummary(note) {
  const kind = kindOf(note.kind);
  const bits = [kind?.label ?? note.kind];
  for (const f of kind?.fields ?? []) if (note.fields?.[f.id]) bits.push(`${f.label}: ${note.fields[f.id]}`);
  if (note.text) bits.push(note.text);
  return bits.join(". ");
}

// The phone's photo checks, also used by the worker on what arrives.
export const photoOk = (type, size) => PHOTO_TYPES.includes(type) && Number.isInteger(size) && size > 0 && size <= PHOTO_MAX_BYTES;
