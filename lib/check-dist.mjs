// The go-live check over the built site: what must be true of dist/ before it is published.
// Pure: takes the files as a Map of relative path to text, the private word list as RegExps, and
// the parsed data/edition.json. Returns a list of { where, problem }. Matched word-list text is never
// echoed (the list is private). Run through scripts/check-dist.mjs.

const EM_DASH = String.fromCharCode(0x2014);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const PHONE = /\(\d{3}\)\s?\d{3}[-. ]\d{4}|(?<![\d.\-])(?:\+?1[-. ])?\d{3}[-. ]\d{3}[-. ]\d{4}(?!\d)/;
const LOCAL_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]+[\w.-]|(?<![\w.-])\/(?:Users|home)\/[\w.-]+/;
const ORIGIN = /^https:\/\/[^/\s?#]+\/?$/;
const TEXT = /(\.(html|css|mjs|js|json|webmanifest|svg|ics|txt)|(^|\/)_headers)$/; // _headers has no extension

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
  // build.json says which flags the build ran with; a preview turns them all on and drops the backend.
  let built = {};
  try { built = JSON.parse(files.get("build.json") ?? "{}"); } catch { built = null; }
  if (built === null || typeof built !== "object" || Array.isArray(built)) add("build.json", "is not a readable build record, so the flag rules cannot be checked");
  else if (!built.preview) {
    const reports = built.flags?.reports === true;
    if (reports && !live) add("data/edition.json", "the reports flag is on but live is not set; the form needs a backend");
    if (turnstileSiteKey != null && !reports) add("data/edition.json", "turnstileSiteKey is set but the reports flag is off; the check belongs to the form");
  }

  const index = files.get("index.html");
  if (index === undefined) add("index.html", "is missing");

  return problems;
}
