// The go-live check over the built site: what must be true of dist/ before it is published.
// Pure: takes the files as a Map of relative path to text, the private word list as RegExps, and
// the parsed data/edition.json. Returns a list of { where, problem }. Matched word-list text is never
// echoed (the list is private). Also the units and spelling rule below (issue 251). Run through scripts/check-dist.mjs.

import { publicInputs } from "./build-site.mjs";
import { formerIds } from "./ids-ledger.mjs";
import { pagePath } from "./links.mjs";
import { checkFeed as validateFeed } from "./feed.mjs";

const EM_DASH = String.fromCharCode(0x2014);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const PHONE = /\(\d{3}\)\s?\d{3}[-. ]\d{4}|(?<![\d.\-])(?:\+?1[-. ])?\d{3}[-. ]\d{3}[-. ]\d{4}(?!\d)/;
const LOCAL_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]+[\w.-]|(?<![\w.-])\/(?:Users|home)\/[\w.-]+/;
const NOT_OFFICIAL = /\bnot\s+official\b/i; // ruled 11-30-26: the words come off everything the site ships
const ORIGIN = /^https:\/\/[^/\s?#]+\/?$/;
const TEXT = /(\.(html|css|mjs|js|json|geojson|webmanifest|svg|ics|txt|xml)|(^|\/)(_headers|_redirects))$/;

// RULE (issue 251): what a person reads is in feet and miles with American spelling. Strings and
// page text in the built site may not say metre, kilometre, "N m", "N km", centre, colour,
// neighbour and the like. Code may keep metres inside (identifiers, comments, JSON keys); only
// the words a person reads are checked, so a `${n} m` in a template is caught and `offMetres`
// is not. Distances in words come from lib/distance-words.mjs. A number glued to "m" ("5m") reads as
// meters and fails, unless it is plainly minutes: "1h30m", or "12m ago", "5m left" and the like.
// Source strings come from a small tokenizer (jsStrings) so nested template literals, comments and
// regex literals do not confuse it. Hand-written docs get both rules on prose outside code spans (docsProblems).
const HOLE = "\u0001"; // stands in for a ${...} hole in a template string
const UNIT = new RegExp(String.raw`\b(?:kilo)?metres?\b|\bkilometers?\b|(?:\d|${HOLE})\s?(?:km|meters?)\b|(?:\d|${HOLE}) m\b|(?<![\w.-])\d+(?:\.\d+)?m\b`, "i");
// Minutes, which "5m" may be: "1h30m", "12m ago", "5m left".
const MINUTES = new RegExp(String.raw`(?:\d|${HOLE})+\s?h\s?(?:\d|${HOLE})+m\b|(?<![\w.-])\d+m(?=\s+(?:ago|left|late|early|later|before|after|from|to go)\b)`, "gi");
const BRITISH = /\b(?:(?:centre|colour|neighbour|favour|behaviour|honour|harbour)\w*|(?:organis|normalis|recognis|summaris|authoris|realis|minimis|customis|prioritis|categoris|finalis|apologis|specialis|analys)(?:e|es|ed|er|ers|ing|ation|ations)\b|(?:cancell(?:ed|ing)|greys?|defences?|offences?|licences?|labell(?:ed|ing)|travell(?:ed|ing|ers?)|modell(?:ed|ing)|programmes?|whilst|amongst)\b)/i;
// A data kind, key, state or id ("organiser", "st-pauls-tow-organiser", the run state "cancelled"), not words a person reads.
// iCalendar spells its status CANCELLED (RFC 5545): that keyword, in capitals, is not prose either.
const RFC_WORDS = /\bCANCELLED\b/g;
const DATA_TOKEN = /^[a-z0-9-]*(?:organisers?|cancelled)[a-z0-9-]*$/;

// Every string in JavaScript source, as { text, at }: quotes, and template literals with each ${...}
// hole marked HOLE (the strings inside a hole come out on their own). Comments and regex literals are
// skipped. Not a parser: a "/" starts a regex only where a value cannot end the line before it.
export function jsStrings(src) {
  const out = [];
  const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]/;
  const scan = (i, inHole) => {
    let depth = 0;
    let prev = "";
    while (i < src.length) {
      const c = src[i];
      const n = src[i + 1];
      if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "/" && n === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
        out.push({ text: src.slice(i, j + 1), at: i });
        i = j + 1;
        prev = "x";
        continue;
      }
      if (c === "`") {
        let j = i + 1;
        let text = "`";
        while (j < src.length && src[j] !== "`") {
          if (src[j] === "\\") { text += src.slice(j, j + 2); j += 2; } else if (src[j] === "$" && src[j + 1] === "{") { text += HOLE; j = scan(j + 2, true); } else text += src[j++];
        }
        out.push({ text: `${text}\``, at: i });
        i = j + 1;
        prev = "x";
        continue;
      }
      if (c === "/" && (prev === "" || REGEX_AFTER.test(prev))) {
        let j = i + 1;
        while (j < src.length && src[j] !== "\n") {
          if (src[j] === "\\") j += 2;
          else if (src[j] === "[") { while (j < src.length && src[j] !== "]" && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1; j++; } else if (src[j] === "/") break;
          else j++;
        }
        i = j + 1;
        prev = "x";
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") { if (inHole && depth === 0) return i + 1; depth--; }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
    return i;
  };
  scan(0, false);
  return out.sort((a, b) => a.at - b.at);
}
// The line number of an offset: the line starts of the last text asked about are kept, so a long
// file is scanned once and each lookup is a binary search.
let lineStarts = { text: null, starts: [] };
function lineAt(text, i) {
  if (lineStarts.text !== text) {
    const starts = [0];
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
    lineStarts = { text, starts };
  }
  const { starts } = lineStarts;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= i) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

function wordsIn(text, add, base = 0, whole = text) {
  const hit = (s, at) => {
    const prose = s.replace(/\$\{[^}]*\}/g, HOLE).replace(/\bclass=\\?["'][^"']*["']/g, "class=_"); // a CSS class name is not reader text
    if (UNIT.test(prose.replace(MINUTES, ""))) add(lineAt(whole, base + at), "has metric units in words a person reads (units rule: feet and miles only)");
    if (BRITISH.test(prose.replace(RFC_WORDS, "")) && !DATA_TOKEN.test(prose.replace(/^["'`]|["'`]$/g, "").trim())) add(lineAt(whole, base + at), "has a British spelling in words a person reads (spelling rule: American only)");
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
    const hit = wordsIn(code, add, base, whole);
    for (const m of jsStrings(code)) hit(m.text, m.at);
  };
  if (/\.(mjs|js)$/.test(path)) strings(text, 0, text);
  else if (/\.(json|geojson|webmanifest)$/.test(path)) {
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
    let offset = 0;
    for (const line of rest.split("\n")) {
      if (line.trim()) hit(line, offset);
      offset += line.length + 1;
    }
  }
  return found;
}

// Which built files the check reads, by their path relative to dist/.
export const isTextFile = (rel) => TEXT.test(rel);

function hiddenSeriesIds(events, ids, built) {
  // Only an explicit flag in the build record can exempt a ledger entry.
  if (built?.flags?.events !== false) return new Set();
  const { data } = publicInputs({ model: { events }, flags: built.flags, preview: built.preview });
  const hidden = new Set(events.map((e) => e.id));
  for (const e of data.events) hidden.delete(e.id);
  for (const [id, target] of Object.entries(formerIds({ events, ids }))) {
    if (hidden.has(target)) hidden.add(id);
  }
  return hidden;
}

export function checkDist({ files, patterns = [], config = {}, ids = [], events = [], skipPrefixes = ["vendor/", "fonts/"], allowUnsetOrigin = false, requirePreviews = false, checkFeed = validateFeed }) {
  const problems = [];
  const add = (where, problem) => problems.push({ where, problem });
  const { origin, name, live, turnstileSiteKey } = config;
  const siteOrigin = typeof origin === "string" && ORIGIN.test(origin) ? URL.parse(origin)?.origin : undefined;

  for (const [path, text] of files) {
    if (typeof text !== "string") continue;
    if (requirePreviews && path.endsWith(".html")) {
      for (const match of text.matchAll(/<meta\b[^>]*>/gi)) {
        const [tag] = match;
        if (!/\sproperty\s*=\s*["']og:image["']/i.test(tag)) continue;
        const where = `${path}:${lineAt(text, match.index)}`;
        const content = /\scontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
        const url = content ? URL.parse(content, siteOrigin ?? "https://example.invalid/") : null;
        if (url && siteOrigin && url.origin !== siteOrigin) add(where, "og:image does not match the configured origin");
        const image = url?.pathname.slice(1);
        if (!image || !files.has(image)) {
          const hidden = image && patterns.some((re) => re.test(image) || re.test(url.pathname));
          add(where, hidden ? "missing og:image file" : "missing og:image file: " + (image || "invalid address"));
        }
      }
    }
    const skipped = skipPrefixes.some((p) => path.startsWith(p));
    text.split(/\r?\n/).forEach((line, i) => {
      const where = `${path}:${i + 1}`;
      // Skipped paths hold other people's files (the map library, the fonts and their licence texts), shipped as they are.
      if (skipped) return;
      if (line.includes(EM_DASH)) add(where, "has an em dash");
      if (NOT_OFFICIAL.test(line)) add(where, "has the words Not official (ruled out of everything the site ships)");
      if (patterns.some((re) => re.test(line))) add(where, "matches the word list");
      if (EMAIL.test(line)) add(where, "has an email address");
      if (PHONE.test(line)) add(where, "has a phone number");
      if (LOCAL_PATH.test(line)) add(where, "has a local file path");
    });
    if (!skipped) for (const { line, problem } of readableWordsProblems(path, text)) add(`${path}:${line}`, problem);
  }

  let built = {};
  try { built = JSON.parse(files.get("build.json") ?? "{}"); } catch { built = null; }
  const hidden = hiddenSeriesIds(events, ids, built);
  for (const { kind, id } of ids) {
    if (kind !== "series" || hidden.has(id)) continue;
    const path = pagePath(id);
    if (!files.has(path + "index.html")) add("data/ids.json", `series ${id} has no page at /${path}`);
  }
  problems.push(...checkFeed(files));
  if (origin === null || origin === undefined) {
    if (!allowUnsetOrigin) add("data/edition.json", "origin is not set; choose the public address first");
  } else if (!siteOrigin) {
    add("data/edition.json", "origin must be an https:// address with no path after it");
  }
  if (typeof name !== "string" || !name.trim()) add("data/edition.json", "name must be a non-empty string");
  if (live !== null && live !== undefined && !(typeof live === "string" && ORIGIN.test(live))) {
    add("data/edition.json", "live must be null or an https:// address with no path after it");
  }
  // build.json says whether this is a preview, which drops the backend, so the backend rule skips it.
  if (built === null || typeof built !== "object" || Array.isArray(built)) add("build.json", "is not a readable build record, so the rules that depend on it cannot be checked");
  else if (!built.preview) {
    if (turnstileSiteKey != null && !live) add("data/edition.json", "turnstileSiteKey is set but live is not set; the check belongs to the form, which needs a backend");
  }

  const index = files.get("index.html");
  if (index === undefined) add("index.html", "is missing");

  return problems;
}

// Hand-written docs (README.md, docs/*.md and the code READMEs): the spelling and units rules on
// prose. A doc that explains a data key or a limit says `metres` in a code span, and code spans,
// fenced blocks and link addresses are skipped: `organiser` and `bridgeGapsMetres` are data tokens,
// not words a person reads. Prose that says metres, "N m" or "N km" fails.
export function docsProblems(path, text) {
  const found = [];
  let fenced = false;
  text.split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
    if (fenced) return;
    const prose = line.replace(/`[^`]*`/g, " ").replace(/\]\([^)]*\)/g, "] ").replace(/https?:\/\/\S+/g, " ");
    if (UNIT.test(prose.replace(MINUTES, ""))) found.push({ where: `${path}:${i + 1}`, problem: "has metric units in words a person reads (units rule: feet and miles only)" });
    if (BRITISH.test(prose)) found.push({ where: `${path}:${i + 1}`, problem: "has a British spelling in words a person reads (spelling rule: American only)" });
  });
  return found;
}
