// Fetches the schedule sources (lib/parsers/index.mjs), runs each parser and matches the names to
// series ids in `data`, the flat model (lib/data-files.mjs `flat`). Shared by
// scripts/parse-sources.mjs (report only) and scripts/agree-sources.mjs (the agreement rules).
// Each result: { id, name, kind, publisher, region, url, projected, state, ... } with
// state "read" (candidates, matched, unmatched, ambiguous, routes), "failed" or "not read" (why).
// For pages(data), keep one result and stamp each candidate with its pageUrl for agreement.
// A partial read keeps the successful pages and reports the failures in why.
import { runParser } from "./parsers/index.mjs";
import { matchCandidates } from "./parsers/match.mjs";

const USER_AGENT = "MardiGrasMambo-parse-sources/1 (+https://github.com/BirchDesignLab/mardiGrasMambo)";
const TIMEOUT_MS = 30000;
const MAX_BYTES = 15 * 1024 * 1024;
const RETRY_PAUSE_MS = 15000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A slow or dropped connection is often gone a moment later; a refusal (HTTP status, bot check) is not.
const transient = (e) => e?.name === "TimeoutError" || !!e?.cause?.code;

async function fetchOnceMore(fetcher, url, format, pause) {
  try {
    return await fetcher(url, format);
  } catch (e) {
    if (!transient(e)) throw e;
    await pause(RETRY_PAUSE_MS);
    return fetcher(url, format);
  }
}

export async function fetchPage(url, format) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // A real language: the council's site answers 404 to fetch's default of "*".
    headers: { "user-agent": USER_AGENT, "accept-language": "en-US,en;q=0.8", accept: format === "pdf" ? "application/pdf,*/*;q=0.8" : "text/html,application/xhtml+xml,*/*;q=0.8" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("too large");
  if (format === "pdf") {
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a PDF");
    return new Uint8Array(bytes);
  }
  const text = bytes.toString("utf8");
  if (/<title>\s*(attention required|just a moment)/i.test(text)) throw new Error("refused by the site's bot protection");
  return text;
}

export async function readSources({ sources, data, aliases, today, url = null, year = null, fetcher = fetchPage, log = () => {}, pause = wait }) {
  const results = [];
  for (const s of sources) {
    const entry = { id: s.id, name: s.name, kind: s.kind, publisher: s.publisher, region: s.region, url: url ?? s.url, projected: !!s.projected, seed: s.seed ?? null };
    if (!s.parse) {
      Object.assign(entry, { state: "not read", why: s.why });
      results.push(entry);
      continue;
    }
    const pages = url ? [url] : s.pages?.(data) ?? [s.url];
    const candidates = [], routes = [], failures = [];
    for (const pageUrl of pages) {
      try {
        // A page drawn by script is read from the data behind it (`fetchUrl`); the page stays the source.
        const page = await fetchOnceMore(fetcher, url ?? s.fetchUrl ?? pageUrl, s.format, pause);
        const parsed = runParser(s, page, { read: today, year });
        for (const c of parsed.candidates) candidates.push(s.pages ? { ...c, pageUrl } : c);
        routes.push(...parsed.routes);
      } catch (e) {
        const code = e?.cause?.code;
        const why = e?.name === "TimeoutError" ? "timed out" : code ? `network error (${code})` : e.message;
        failures.push(s.pages ? `${pageUrl}: ${why}` : why);
      }
    }
    if (failures.length) entry.why = failures.join("; ");
    if (failures.length && failures.length === pages.length) {
      entry.state = "failed";
    } else {
      const m = matchCandidates(candidates, data, aliases);
      Object.assign(entry, { state: "read", candidates: m.candidates, matched: m.matched, unmatched: m.unmatched, ambiguous: m.ambiguous, routes });
    }
    results.push(entry);
    log(`${s.id}: ${entry.state}`);
  }
  return results;
}
