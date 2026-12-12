// Proposes each season's new page for a source whose address changes every season: the links on a
// fixed index page of the same publisher that name the season and the source's words. A person
// confirms by setting the source's `url` in lib/parsers/index.mjs; nothing here edits it.
// Pure: the pages are fetched by the caller (readIndexPages takes the fetcher).
import { htmlText } from "./parsers/common.mjs";

const MAX_PROPOSALS = 5;
const LINK = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi;

const hostOf = (u) => u.hostname.toLowerCase().replace(/^www\./, "");

function absolute(href, base) {
  const raw = htmlText(href);
  if (!raw || raw.startsWith("#") || /^(mailto|javascript):/i.test(raw)) return null;
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

// The page a link names, whatever its scheme, www., trailing slash or fragment, so a source's
// current address is never proposed back to it.
const pageKey = (url) => {
  try {
    const u = new URL(url);
    return `${hostOf(u)}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url;
  }
};

// Every link to the index's own host, once each, in page order: [{ url, text }].
export function sameHostLinks(html, base) {
  const host = hostOf(new URL(base));
  const seen = new Set();
  const out = [];
  for (const m of String(html ?? "").matchAll(LINK)) {
    const u = absolute(m[1] ?? m[2] ?? m[3], base);
    if (!u || hostOf(u) !== host || seen.has(u.href)) continue;
    seen.add(u.href);
    out.push({ url: u.href, text: htmlText(m[4]) });
  }
  return out;
}

const spaced = (s) => s.replace(/%20/gi, " ").replace(/[-_]+/g, " ").toLowerCase();

export function findPages(html, { base, year, words, current = [], pdf = false }) {
  const skip = new Set(current.map(pageKey));
  const yearRe = new RegExp(`(?<!\\d)${year}(?!\\d)`);
  const wanted = words.map((w) => w.toLowerCase());
  const out = [];
  for (const { url, text } of sameHostLinks(html, base)) {
    if (skip.has(pageKey(url))) continue;
    const u = new URL(url);
    if (pdf && !/\.pdf$/i.test(u.pathname)) continue;
    const said = `${spaced(u.pathname + u.search)} ${text.toLowerCase()}`;
    if (!yearRe.test(said) || !wanted.some((w) => said.includes(w))) continue;
    out.push(url);
    if (out.length === MAX_PROPOSALS) break;
  }
  return out;
}

// `pages` maps a source id to its index page's text, or an Error when it could not be read. A
// source with no page in it was not looked at and is left out.
export function findProposals(sources, pages, { year }) {
  const out = [];
  for (const s of sources) {
    if (!s.finder || !(s.id in pages)) continue;
    const page = pages[s.id];
    if (page instanceof Error) out.push({ id: s.id, index: s.finder.index, failed: page.message });
    else out.push({ id: s.id, index: s.finder.index, proposals: findPages(page, { base: s.finder.index, year, words: s.finder.words, current: [s.url] }) });
  }
  return out;
}

export const whyOf = (e) => (e?.name === "TimeoutError" ? "timed out" : e?.cause?.code ? `network error (${e.cause.code})` : (e?.message ?? String(e)));

// Fetches every finder's index page with `fetcher(url, format)` (the parsers' fetchPage), then its
// `also` pages, joined: a listing that pages its news shows a week or two only across several.
export async function readIndexPages(sources, fetcher) {
  const pages = {};
  for (const s of sources) {
    if (!s.finder) continue;
    try {
      const texts = [];
      for (const url of [s.finder.index, ...(s.finder.also ?? [])]) texts.push(await fetcher(url, "html"));
      pages[s.id] = texts.join("\n");
    } catch (e) {
      pages[s.id] = new Error(whyOf(e));
    }
  }
  return pages;
}

// `proposals` is [{ id, url }]: the lines both the pull request body and the health issue show.
export function newPagesLines(proposals = []) {
  if (!proposals?.length) return [];
  return ["## New pages found", "", ...proposals.map((p) => `- New page found for ${p.id}: ${p.url}. To use it, set \`url\` for \`${p.id}\` in \`lib/parsers/index.mjs\`, in a pull request.`), ""];
}
