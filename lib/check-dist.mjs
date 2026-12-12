// The go-live check over the built site: what must be true of dist/ before it is published.
// Pure: takes the files as a Map of relative path to text, the private word list as RegExps, and
// the parsed data/edition.json. Returns a list of { where, problem }. Matched word-list text is never
// echoed (the list is private). Also the units and spelling rule below (issue 251). Run through scripts/check-dist.mjs.

const EM_DASH = String.fromCharCode(0x2014);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const PHONE = /\(\d{3}\)\s?\d{3}[-. ]\d{4}|(?<![\d.\-])(?:\+?1[-. ])?\d{3}[-. ]\d{3}[-. ]\d{4}(?!\d)/;
const LOCAL_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]+[\w.-]|(?<![\w.-])\/(?:Users|home)\/[\w.-]+/;
const ORIGIN = /^https:\/\/[^/\s?#]+\/?$/;
const TEXT = /(\.(html|css|mjs|js|json|webmanifest|svg|ics|txt)|(^|\/)_headers)$/; // _headers has no extension

// RULE (issue 251): what a person reads is in feet and miles with American spelling. Strings and
// page text in the built site may not say metre, kilometre, "N m", "N km", centre, colour,
// neighbour and the like. Code may keep metres inside (identifiers, comments, JSON keys); only
// the words a person reads are checked, so a `${n} m` in a template is caught and `offMetres`
// is not. Distances in words come from lib/distance-words.mjs. A bare "5m" is minutes and passes.
const HOLE = "\u0001"; // stands in for a ${...} hole in a template string
const UNIT = new RegExp(String.raw`\b(?:kilo)?metres?\b|\bkilometers?\b|(?:\d|${HOLE})\s?(?:km|meters?)\b|(?:\d|${HOLE}) m\b`, "i");
const BRITISH = /\b(?:(?:centre|colour|neighbour|favour|behaviour|honour|harbour)\w*|(?:organis|normalis|recognis|summaris|authoris|realis|minimis|customis|prioritis|categoris|finalis|apologis|specialis|analys)(?:e|es|ed|er|ers|ing|ation|ations)\b)/i;
const DATA_TOKEN = /^[a-z0-9-]*organisers?[a-z0-9-]*$/; // a data kind, key or id ("organiser", "st-pauls-tow-organiser"), not words a person reads
const STRING = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const lineAt = (text, i) => text.slice(0, i).split("\n").length;

function wordsIn(text, add, base = 0, whole = text) {
  const hit = (s, at) => {
    const prose = s.replace(/\$\{[^}]*\}/g, HOLE).replace(/\bclass=\\?["'][^"']*["']/g, "class=_"); // a CSS class name is not reader text
    if (UNIT.test(prose)) add(lineAt(whole, base + at), "has metric units in words a person reads (units rule: feet and miles only)");
    if (BRITISH.test(prose) && !DATA_TOKEN.test(prose.replace(/^["'`]|["'`]$/g, "").trim())) add(lineAt(whole, base + at), "has a British spelling in words a person reads (spelling rule: American only)");
  };
  return hit;
}

// Problems with the words a person reads in one built file: [{ line, problem }].
export function readableWordsProblems(path, text) {
  const found = [];
  // The map style (map/layers-light.json and -dark) holds the tile schema's own ids and filter values
  // (the places layer's "neighbourhood" kind), which must match the tile data letter for letter. Every
  // label on the map is read from the tile data (text-field is a ["get", ...] expression), never written here.
  if (/^map\/layers-[^/]+\.json$/.test(path)) return found;
  const add = (line, problem) => found.push({ line, problem });
  const strings = (code, base, whole) => {
    const blanked = code.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, (m) => " ".repeat(m.length));
    const hit = wordsIn(blanked, add, base, whole);
    for (const m of blanked.matchAll(STRING)) hit(m[0], m.index);
  };
  if (/\.(mjs|js)$/.test(path)) strings(text, 0, text);
  else if (/\.(json|webmanifest)$/.test(path)) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    if (parsed === undefined) strings(text, 0, text);
    else {
      const hit = wordsIn(text, add);
      const walk = (v) => { if (typeof v === "string") { const i = text.indexOf(JSON.stringify(v).slice(1, -1)); hit(v, Math.max(0, i)); } else if (v && typeof v === "object") Object.values(v).forEach(walk); };
      walk(parsed);
    }
  } else if (/\.(html|txt|ics|svg)$/.test(path)) {
    let rest = text;
    for (const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      strings(m[1], m.index + m[0].indexOf(m[1]), text);
      rest = rest.replace(m[0], (s) => s.replace(/[^\n]/g, " "));
    }
    rest = rest.replace(/<style\b[\s\S]*?<\/style>|<[^>]*>/gi, (s) => s.replace(/[^\n]/g, " "));
    const hit = wordsIn(rest, add, 0, text);
    rest.split("\n").forEach((line, i) => { if (line.trim()) hit(line, rest.split("\n").slice(0, i).join("\n").length + (i ? 1 : 0)); });
  }
  return found;
}

// Which built files the check reads, by their path relative to dist/.
export const isTextFile = (rel) => TEXT.test(rel);

export function checkDist({ files, patterns = [], config = {}, skipPrefixes = ["vendor/", "fonts/"], allowUnsetOrigin = false }) {
  const problems = [];
  const add = (where, problem) => problems.push({ where, problem });

  for (const [path, text] of files) {
    const skipped = skipPrefixes.some((p) => path.startsWith(p));
    text.split(/\r?\n/).forEach((line, i) => {
      const where = `${path}:${i + 1}`;
      // Skipped paths hold other people's files (the map library, the fonts and their licence texts), shipped as they are.
      if (skipped) return;
      if (line.includes(EM_DASH)) add(where, "has an em dash");
      if (patterns.some((re) => re.test(line))) add(where, "matches the word list");
      if (EMAIL.test(line)) add(where, "has an email address");
      if (PHONE.test(line)) add(where, "has a phone number");
      if (LOCAL_PATH.test(line)) add(where, "has a local file path");
    });
    if (!skipped) for (const { line, problem } of readableWordsProblems(path, text)) add(`${path}:${line}`, problem);
  }

  const { origin, name, live, turnstileSiteKey } = config;
  if (origin === null || origin === undefined) {
    if (!allowUnsetOrigin) add("data/edition.json", "origin is not set; choose the public address first");
  } else if (typeof origin !== "string" || !ORIGIN.test(origin)) {
    add("data/edition.json", "origin must be an https:// address with no path after it");
  }
  if (typeof name !== "string" || !name.trim()) add("data/edition.json", "name must be a non-empty string");
  if (live !== null && live !== undefined && !(typeof live === "string" && ORIGIN.test(live))) {
    add("data/edition.json", "live must be null or an https:// address with no path after it");
  }
  // build.json says whether this is a preview, which drops the backend, so the backend rule skips it.
  let built = {};
  try { built = JSON.parse(files.get("build.json") ?? "{}"); } catch { built = null; }
  if (built === null || typeof built !== "object" || Array.isArray(built)) add("build.json", "is not a readable build record, so the rules that depend on it cannot be checked");
  else if (!built.preview) {
    if (turnstileSiteKey != null && !live) add("data/edition.json", "turnstileSiteKey is set but live is not set; the check belongs to the form, which needs a backend");
  }

  const index = files.get("index.html");
  if (index === undefined) add("index.html", "is missing");

  return problems;
}
