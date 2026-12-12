// Looks for each season's new page of the sources whose address changes every season: reads each
// source's index page (its `finder` in lib/parsers/index.mjs) and lists the links that name the
// season and the source's words (lib/find-pages.mjs). Proposes only: a person sets the source's
// `url` in a pull request. Also probes one page, to check an index before it is written down.
// Fetches with the parsers' fetch (lib/read-sources.mjs), so the user agent and timeout match.
//
// Usage:
//   node scripts/find-pages.mjs --year 2027       every finder, its index, ok or the failure, its proposals
//   node scripts/find-pages.mjs --probe <url>     status, size in bytes and the same-host links (at most 50)
import { SOURCES } from "../lib/parsers/index.mjs";
import { fetchPage } from "../lib/read-sources.mjs";
import { findProposals, readIndexPages, sameHostLinks, whyOf } from "../lib/find-pages.mjs";

const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
const MAX_LINKS = 50;

const probe = value("--probe");
const year = value("--year");

if (probe) {
  // The status is read off fetchPage's own request, so the probe sees exactly what the finder sees.
  let status = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => {
    const res = await realFetch(...a);
    status = `${res.status}${res.redirected ? `, after redirects to ${res.url}` : ""}`;
    return res;
  };
  let html;
  try {
    html = await fetchPage(probe, "html");
  } catch (e) {
    const why = whyOf(e);
    console.log(`${probe}\nstatus: ${why}`);
    process.exit(1);
  }
  const links = sameHostLinks(html, probe);
  console.log(`${probe}\nstatus: ${status}\nsize: ${Buffer.byteLength(html)} bytes\nsame-host links: ${links.length}${links.length > MAX_LINKS ? `, the first ${MAX_LINKS}` : ""}`);
  for (const l of links.slice(0, MAX_LINKS)) console.log(`  ${l.url}${l.text ? `  ${l.text}` : ""}`);
} else if (year) {
  if (!/^\d{4}$/.test(year)) fail(`bad year: ${JSON.stringify(year)} (use YYYY)`);
  const found = findProposals(SOURCES, await readIndexPages(SOURCES, fetchPage), { year });
  if (!found.length) console.log("No source has a finder.");
  for (const f of found) {
    console.log(`${f.id}: ${f.index}\n  ${f.failed ? `failed: ${f.failed}` : "ok"}`);
    if (f.proposals) console.log(f.proposals.length ? f.proposals.map((u) => `  ${u}`).join("\n") : "  no proposals");
  }
} else {
  fail("Usage: node scripts/find-pages.mjs --year <yyyy> | --probe <url>");
}
