import { streetArt } from "./art.mjs";
import { formerIds } from "./ids-ledger.mjs";
import { absolute, pagePath, pageUrl, regionUrl, stateUrl } from "./links.mjs";
import { currentSeason, isRolling, runs } from "./occurrences.mjs";
import { previewPath } from "./previews.mjs";
import { regionData, regionRoutes } from "./region-split.mjs";
import { seasonRows } from "./season.mjs";
import { kreweCardInfo, notRolling, pageRow, paradeRows, parkingInfo, placesInfo, othersOnDay, routeInfo, rulesInfo, shortDate } from "./view-model.mjs";
import { regionPath } from "./regions.mjs";
import { esc, band, listView, pageTitle, paradeView } from "./views.mjs";

export const isPublicOnly = (path) => /^(p|og|feed|print|changes|embed)\//.test(path)
  || ["404.html", "sitemap.xml", "robots.txt", "_redirects"].includes(path)
  || /^(?!(?:admin|data|lib|map|vendor|fonts|icons|card|embed)\/)[a-z][a-z0-9-]*\/(?:[a-z][a-z0-9-]*\/)?index\.html$/.test(path);

// The site's own robots.txt: everything may be read, and the sitemap is named. It lists no private path: a robots line is public and does
// not keep a page out of search (a crawler told not to fetch a page never sees its noindex). The admin screen is a `#/admin` fragment of the
// one page, so it has no address of its own to list. Preview hosts are kept out by header (`X-Robots-Tag: noindex`, site/_headers).
// Cloudflare may put its managed block in front of this file; nothing here depends on it.
export const robotsTxt = (config) => ["User-agent: *", "Allow: /", ...(config?.origin ? [`Sitemap: ${absolute(config, "sitemap.xml")}`] : [])].join("\n") + "\n";

// One <url> per address. `lastmod` only where the entry has one; no changefreq or priority (Google ignores both).
export const sitemapXml = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((e) => `<url><loc>${esc(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;

// The newest checked date among a series' runs this season, or null when it has none.
const newestChecked = (series, season) => runs(series, season).map((r) => r.checked).filter(Boolean).sort().at(-1) ?? null;

const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 630;
const SCHEMA = "https://schema.org/";

// The UTC offset ("-06:00") the zone has at a wall-clock date and time, from Intl.
export function zoneOffset(date, time, timeZone) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  const minutesAt = (ms) => {
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(format.formatToParts(ms).find((p) => p.type === "timeZoneName").value);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  };
  const wall = Date.parse(`${date}T${time}:00Z`);
  const minutes = minutesAt(wall - minutesAt(wall) * 60000);
  const abs = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

// Only pages have static addresses. Actions like opening a form still need the app.
export const staticLinks = (html) => html
  .replace(/href="#\/p\/([a-z0-9-]+)"/g, (_, id) => `href="/${pagePath(id)}"`)
  .replace(/href="#\/r\/([a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)?)"/g, (_, path) => `href="/${path}/"`)
  .replace(/href="#\/s\/([a-z][a-z0-9-]*)"/g, (_, slug) => `href="/${slug}/"`);

const tag = (key, value, attr = "property") => `<meta ${attr}="${key}" content="${esc(value)}">`;

function imageFor(config, previews, ...kinds) {
  const path = [...kinds.map(([kind, id]) => previewPath(kind, id)), previewPath("site")]
    .find((p) => previews?.[p] != null);
  return path ? absolute(config, path) : null;
}

// The tags that make a link preview, for any page that has an address of its own.
function shareTags(config, { title, description, url, image, alt }) {
  if (!config?.origin) return [];
  return [
    `<link rel="canonical" href="${esc(url)}">`,
    tag("og:type", "website"), tag("og:site_name", config.name), tag("og:title", title), tag("og:description", description),
    tag("og:url", url),
    ...(image ? [
      tag("og:image", image), tag("og:image:width", IMAGE_WIDTH), tag("og:image:height", IMAGE_HEIGHT), tag("og:image:alt", alt),
      tag("twitter:card", "summary_large_image", "name"),
    ] : []),
  ];
}

// The root page's own tags. Its description is the tagline, already in the shell.
export function siteHead(config, previews = {}) {
  const url = absolute(config, "");
  return shareTags(config, { title: config.name, description: config.tagline, url, image: imageFor(config, previews), alt: config.name }).join("\n");
}

const sourceNames = (row) => row.sourceLinks.map((s) => s.name).join("; ");

// One sentence for a series' next run, as the page writes it: label, date, time (usual or not published),
// the state when it is not simply on, then its source and checked date.
function sentence(series, row) {
  const lead = `${series.name}, ${series.place}.`;
  const names = sourceNames(row);
  const tail = names ? `Source: ${names}${row.checkedText ? `, checked ${row.checkedText}` : ""}.` : "No source has published this date yet.";
  if (row.state === "retired") return `${lead} No longer rolls (since ${series.retired.since}). ${tail}`;
  if (row.state === "not-held") return `${lead} ${row.stateText} ${tail}`;
  if (row.state === "cancelled") return `${lead} Canceled for ${row.season}. ${tail}`;
  if (row.state === "postponed") return `${lead} Postponed from ${shortDate(row.movedFrom)}. No new date published yet. ${tail}`;
  const moved = row.state === "moved" ? ` Moved from ${shortDate(row.movedFrom)}.` : "";
  return `${lead} ${row.statusLabel}: ${row.dateText}, ${row.timeText}${row.timeIsUsual ? " (usual time)" : ""}.${moved} ${tail}`;
}

// Event data is written only for a confirmed run and for a cancelled, moved or postponed one (those need a
// source by rule). An expected or reported date, and a series that is not rolling, appear in the text only.
const eligible = (row) => row.state === "cancelled" || row.state === "moved" || row.state === "postponed" || (row.state === "scheduled" && row.status === "confirmed" && !row.reported);
const STATUS = { scheduled: "EventScheduled", cancelled: "EventCancelled", moved: "EventRescheduled", postponed: "EventPostponed" };

function eventData({ series, row, config, region, organiser, url, image }) {
  const published = typeof row.time === "string" && !row.timeIsUsual && row.state !== "postponed";
  const state = region.state ?? null;
  const out = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: series.name,
    startDate: published ? `${row.date}T${row.time}:00${zoneOffset(row.date, row.time, config.timeZone)}` : row.date,
    eventStatus: SCHEMA + STATUS[row.state],
    eventAttendanceMode: `${SCHEMA}OfflineEventAttendanceMode`,
    location: { "@type": "Place", name: series.place, address: { "@type": "PostalAddress", addressLocality: series.place, ...(state ? { addressRegion: state } : {}), addressCountry: "US" } },
  };
  if (row.state === "moved") out.previousStartDate = row.movedFrom;
  if (organiser) out.organizer = { "@type": "Organization", name: organiser };
  out.description = sentence(series, row);
  if (image) out.image = image;
  if (url) out.url = url;
  return out;
}

// `<` is escaped so no value can close the script element.
const ldScript = (data) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;

// The four places of the shell a page changes. A shell without all four (a stub in a test) gets no pages.
const TITLE = /<title>[^<]*<\/title>/;
const DESCRIPTION = /<meta name="description" content="[^"]*">/;
const HEAD = /\{\{head\}\}/;
const MAIN = /(<main id="app"[^>]*>)[\s\S]*?(<\/main>)/;
export const isPageShell = (shell) => [TITLE, DESCRIPTION, HEAD, MAIN].every((re) => re.test(shell));

// The built shell with this page's title, description, head tags and body, and nothing else changed. The body
// can be read before the app runs; if the app never arrives, site/theme.js says so in #boot, with a Try again.
export const fill = (shell, { title, description, head, body }) => shell
  .replace(TITLE, () => `<title>${esc(title)}</title>`)
  .replace(DESCRIPTION, () => `<meta name="description" content="${esc(description)}">`)
  .replace(HEAD, () => head)
  .replace(MAIN, (_, open, close) => `${open}\n<div id="boot" hidden><p role="status"></p></div>\n${body}\n${close}`);

// What an address with no page shows (wrangler.jsonc names it): a cut or mistyped link used to open an empty screen.
// It needs no code from the app, and a phone never saves it.
export const notFoundPage = (config) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="/">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex">
<title>Page not found | ${esc(config.name)}</title><link rel="icon" href="icon.svg" type="image/svg+xml"><script src="theme.js"></script><link rel="stylesheet" href="app.css"></head>
<body><main id="app"><section class="parade"><div class="marquee">${streetArt}<small>${esc(config.name)}</small><h1>We could not find that page.</h1></div><div><div class="actions"><a class="go primary" href="/">Browse all parades</a></div></div></section></main></body></html>
`;

export function pageFiles({ data, config, routes = {}, previews = {}, built, shell }) {
  const files = { "404.html": notFoundPage(config), "robots.txt": robotsTxt(config) };
  const redirects = [];
  const entries = [{ loc: absolute(config, "") }];
  for (const [old, id] of Object.entries(formerIds(data))) {
    const from = pagePath(old);
    const to = "/" + pagePath(id);
    redirects.push(`/${from} ${to} 301`);
    files[from + "index.html"] = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Parade moved</title>
${config.origin ? `<link rel="canonical" href="${esc(pageUrl(config, id))}">` : ""}
<meta http-equiv="refresh" content="0; url=${esc(to)}">
</head><body><a href="${esc(to)}">This parade moved to a new address</a></body></html>
`;
  }
  // A region's old one-segment address (data/edition.json oldPaths) moves to its nested one.
  for (const [slug, id] of Object.entries(data.edition?.oldPaths ?? {})) {
    const region = data.regions?.[id];
    if (region) redirects.push(`/${slug}/ /${regionPath(region)}/ 301`, `/${slug} /${regionPath(region)}/ 301`);
  }
  if (redirects.length) files._redirects = redirects.join("\n") + "\n";
  if (shell === undefined || !isPageShell(shell)) return files;
  const day = built.slice(0, 10);
  for (const id of [...new Set(data.events.map((e) => e.region))].filter(Boolean)) {
    const rd = regionData(data, id);
    const region = { id, slug: rd.region?.slug ?? id, path: rd.region ? regionPath(rd.region) : id, state: rd.region?.state ?? null, name: rd.region?.name ?? id, title: rd.region?.title ?? `Every parade in ${rd.region?.name ?? id}` };
    const season = currentSeason(rd.events, day);
    const rows = paradeRows(rd, season, day);
    const off = notRolling(rd, season);
    const features = regionRoutes(routes, rd.events);
    for (const series of rd.events) {
      const row = pageRow(rows, series.id) ?? off.find((r) => r.id === series.id);
      if (!row) continue;
      const url = config.origin ? pageUrl(config, series.id) : null;
      entries.push({ loc: url, lastmod: newestChecked(series, season) });
      const image = imageFor(config, previews, ["parade", series.id], ["region", id]);
      const description = sentence(series, row);
      const organiser = row.organiser;
      const ld = rows.filter((r) => r.id === series.id && eligible(r)).map((r) => ldScript(eventData({ series, row: r, config, region, organiser, url, image: config.origin ? image : null })));
      const parking = parkingInfo(rd, row, season, null);
      const feature = features[row.routeGroup] ?? null;
      const plain = { ...row, whenText: "" };
      const body = paradeView({
        row: plain, routeInfo: routeInfo(plain, feature, season, { hasMap: false, parking }), config, parking, rules: rulesInfo(rd, row, season), hasRings: false,
        krewe: kreweCardInfo(rd, row, season), places: placesInfo(rd, row, season), dayOthers: othersOnDay(rows, row),
      });
      const head = [...shareTags(config, { title: `${series.name}, ${series.place}`, description, url, image, alt: `${series.name}, ${series.place}, on ${config.name}` }), ...ld].join("\n");
      files[pagePath(series.id) + "index.html"] = fill(shell, { title: pageTitle({ view: "parade" }, row, config), description, head, body: staticLinks(body) });
    }
    const rolling = seasonRows(rd, season).filter(isRolling);
    const dates = rolling.map((r) => r.date).sort();
    const count = rolling.length;
    const description = count > 0
      ? `${count} ${count === 1 ? "parade" : "parades"}, ${shortDate(dates[0])} to ${shortDate(dates.at(-1))}. Every date says Confirmed or Expected, with its source.`
      : `No parades are rolling in ${season} yet. Every date says Confirmed or Expected, with its source.`;
    const title = `${region.title}, ${season}`;
    const body = listView({ rows, cities: [], tags: [], filters: {}, year: season, config, title: region.title, notRolling: off, plain: true });
    const url = config.origin ? regionUrl(config, region.path) : null;
    const head = shareTags(config, { title, description, url, image: imageFor(config, previews, ["region", id]), alt: `${region.name} on ${config.name}` }).join("\n");
    files[`${region.path}/index.html`] = fill(shell, { title: pageTitle({ view: "list" }, null, config, region), description, head, body: staticLinks(body) });
    if (url) entries.splice(1, 0, { loc: url });
  }
  // One page per state, listing its regions that have parades, each with a link to its own page.
  const states = Array.isArray(data.edition?.states) ? data.edition.states : [];
  for (const st of [...states].reverse()) {
    const own = st.regions.map((id) => data.regions?.[id]).filter((r) => r && data.events.some((e) => e.region === r.id));
    if (own.length === 0) continue;
    // Rolling runs this season, as each region's own page counts them.
    const count = (r) => { const rd = regionData(data, r.id); return seasonRows(rd, currentSeason(rd.events, day)).filter(isRolling).length; };
    const description = `Mardi Gras parades in ${st.name}: ${own.map((r) => r.name).join(", ")}.`;
    const body = `<section class="regions">
${band(`Parades in ${st.name}`, { cls: "hero" })}
<ul class="region-list">
${own.map((r) => `<li><a class="region-pick" href="${esc(`/${regionPath(r)}/`)}"><strong>${esc(r.name)}</strong> <span class="sub">${esc(`${count(r)} ${count(r) === 1 ? "parade" : "parades"}`)}</span></a></li>`).join("\n")}
</ul>
</section>`;
    const url = config.origin ? stateUrl(config, st.slug) : null;
    const head = shareTags(config, { title: `Parades in ${st.name}`, description, url, image: imageFor(config, previews), alt: `${st.name} on ${config.name}` }).join("\n");
    files[`${st.slug}/index.html`] = fill(shell, { title: `Parades in ${st.name}, ${config.name}`, description, head, body });
    if (url) entries.splice(1, 0, { loc: url });
  }
  if (config.origin) files["sitemap.xml"] = sitemapXml(entries);
  return files;
}
