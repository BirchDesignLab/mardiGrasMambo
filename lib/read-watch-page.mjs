// Reads one source page the way the source watcher does: visible text normalised for the matcher in
// lib/source-watch.mjs, or a hash for a file. Used by scripts/watch-sources.mjs and by the season
// data run's page match (lib/season-recheck.mjs). One page at a time, with a timeout.
import { hashText, normaliseText } from "./source-watch.mjs";
import { readMecListing } from "./mec-listing.mjs";

const TIMEOUT_MS = 25000;
const MAX_BYTES = 15 * 1024 * 1024;

// { ok: true, kind: "text", text } | { ok: true, kind: "binary", hash, contentType } | { ok: false, error }
export async function readPage(url, userAgent, fetcher = fetch) {
  try {
    const res = await fetcher(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8" },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return { ok: false, error: "too large" };
    const isText = /text\/html|text\/plain|xhtml|xml/.test(type) || (!type && !/\.pdf$/i.test(url));
    if (!isText) return { ok: true, kind: "binary", hash: hashText(bytes), contentType: type };
    const html = bytes.toString("utf8");
    const complete = await readMecListing(html, { fetchPage: fetcher, pageUrl: url });
    return { ok: true, kind: "text", text: normaliseText(complete) };
  } catch (e) {
    const c = e?.cause?.code;
    const why = e?.name === "TimeoutError" ? "timed out" : c === "ENOTFOUND" || c === "EAI_AGAIN" ? "address not found (DNS)" : c ? `network error (${c})` : `could not read (${e?.name ?? "error"})`;
    return { ok: false, error: why };
  }
}
