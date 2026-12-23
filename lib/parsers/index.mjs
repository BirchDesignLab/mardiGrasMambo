// The sources the parsers read, one entry each: where it is, what kind of source it is (the kinds
// in docs/data-format.md, which the agreement rules weigh), who publishes it (an id in
// data/publishers.json, given to the sources the agreement rules add), its region, and its
// parser. `projected` marks a list that lays dates out from each parade's usual day: lib/agree.mjs
// never writes its dates.
// `seed` lets a source add parades the data does not have yet (lib/seed.mjs), lowest number first.
// A parser is a pure function of the page (text, or bytes for a PDF) returning candidates, or
// { candidates, routes } when the source also writes routes out. scripts/parse-sources.mjs fetches.
//
// A source with `parse: null` is listed so the report says why it is not read.
// `finder` names a fixed index page of the publisher (and in `also`, its listing's next pages) and the
// words its new season's page carries:
// scripts/find-pages.mjs and the season data run propose links from it (lib/find-pages.mjs).
import { parseVisitMobile } from "./visit-mobile.mjs";
import { parseMobileCity } from "./mobile-city.mjs";
import { parseMardiGrasNola } from "./mardigras-nola.mjs";
import { parseNewOrleansCom } from "./neworleans-com.mjs";
import { parseMobileMask } from "./mobile-mask.mjs";
import { parseNolaCouncil } from "./nola-council.mjs";
import { parseWlox } from "./wlox.mjs";
import { parseWxxv } from "./wxxv.mjs";
import { parseVisitBatonRouge } from "./visit-baton-rouge.mjs";
import { parseCajunCoast } from "./cajun-coast.mjs";
import { parseLafourcheTourism } from "./lafourche-tourism.mjs";
import { parseMonroeCvb } from "./monroe-cvb.mjs";

export const SOURCES = [
  {
    id: "visit-mobile",
    name: "Visit Mobile, Mardi Gras schedule (PDF)",
    kind: "tourism",
    publisher: "visit-mobile",
    seed: 2,
    region: "al-mobile",
    format: "pdf",
    url: "https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/mobilebay/Mardi_Gras_Schedule_2027_online_1__91dbe797-fc31-4b45-8195-4ed19008aac4.pdf",
    note: "The file's address changes when a new schedule is posted. Its file host's robots.txt disallows PDFs (read 12-11-26); no finder.",
    parse: parseVisitMobile,
  },
  {
    id: "mobile-city",
    name: "City of Mobile, Mardi Gras parade schedule",
    kind: "city",
    publisher: "city-of-mobile",
    seed: 3,
    region: "al-mobile",
    format: "json",
    url: "https://storymaps.arcgis.com/stories/aa1969cf3b68462a8676acdfb4839ad4",
    // The story is drawn by script; its text is read from the ArcGIS item behind it.
    fetchUrl: "https://www.arcgis.com/sharing/rest/content/items/aa1969cf3b68462a8676acdfb4839ad4/data?f=json",
    note: "The schedule on the city's StoryMap; each route's printable map repeats that route's dates.",
    parse: parseMobileCity,
  },
  {
    id: "mobile-mask",
    name: "Mobile Mask, parade schedule",
    kind: "news",
    publisher: "mobile-mask",
    region: "al-mobile",
    format: "html",
    url: "https://mobilemask.com/mobile-mardi-gras/parade-schedule-routes/",
    note: "One page, the same address each season (read 12-22-26). Baldwin County and Dauphin Island only; the city's own schedule covers Mobile.",
    parse: parseMobileMask,
  },
  {
    id: "mardigras-nola",
    name: "MardiGrasNewOrleans.com, parade schedule",
    kind: "tourism",
    publisher: "mardigrasneworleans-com",
    projected: true,
    seed: 1,
    region: "la-nola",
    format: "html",
    url: "https://www.mardigrasneworleans.com/parades/",
    note: "Laid out from each parade's traditional day; covers the whole metro, not only Orleans and Jefferson.",
    parse: parseMardiGrasNola,
  },
  {
    id: "neworleans-com",
    name: "New Orleans & Company, parade schedule",
    kind: "tourism",
    publisher: "new-orleans-and-company",
    seed: 2,
    region: "la-nola",
    format: "html",
    url: "https://www.neworleans.com/events/holidays-seasonal/mardi-gras/mardi-gras-parade-schedule",
    note: "Dates only.",
    parse: parseNewOrleansCom,
  },
  {
    id: "nola-council",
    name: "New Orleans City Council, Carnival parade order",
    kind: "city",
    publisher: "new-orleans-city-council",
    seed: 2,
    region: "la-nola",
    format: "html",
    url: "https://council.nola.gov/news/january-2026/city-council-shares-important-information-regardin/",
    note: "A new page each January, after the motion. The 2027 one was not found on 12-10-26 (looked at https://council.nola.gov/news/); this address is the 2026 one. Pass the year's with --url. The finder reads the news listing; the season item's title says Mardi Gras (read 12-11-26).",
    // The listing shows about five items a page, so three pages cover two to three weeks.
    finder: { index: "https://council.nola.gov/news/", also: ["https://council.nola.gov/news/?page=2", "https://council.nola.gov/news/?page=3"], words: ["parade", "carnival", "mardi gras"] },
    parse: parseNolaCouncil,
  },
  {
    id: "jefferson-parish",
    name: "Jefferson Parish, Carnival Season dashboard",
    kind: "city",
    publisher: "jefferson-parish",
    region: "la-nola",
    format: "html",
    url: "https://www.jeffparish.gov/CarnivalSeason",
    parse: null,
    why: "The site's bot protection refuses automated reads.",
  },
  {
    id: "visit-jefferson",
    name: "Visit Jefferson Parish, parade schedule",
    kind: "tourism",
    publisher: "visit-jefferson-parish",
    region: "la-nola",
    format: "html",
    url: "https://www.visitjeffersonparish.com/events/festivals/mardi-gras/parade-schedule-and-krewes/",
    parse: null,
    why: "The schedule is posted as a picture; the page's text lists krewes with no dates.",
  },
  {
    id: "wlox",
    name: "WLOX, Mardi Gras parade schedule",
    kind: "news",
    publisher: "wlox",
    region: "ms-coast",
    format: "html",
    url: "https://www.wlox.com/2026/12/21/official-2027-south-mississippi-mardi-gras-parade-schedule/",
    note: "A new article each season, near the end of December; this is the 2027 one (read 12-22-26). No finder: no WLOX index lists the season's Mardi Gras pages, but a season story there links the new list under Most Read.",
    parse: parseWlox,
  },
  {
    id: "wxxv",
    name: "WXXV, Mardi Gras schedule",
    kind: "news",
    publisher: "wxxv",
    region: "ms-coast",
    format: "html",
    url: "https://www.wxxv25.com/mardi-gras-2026-schedule/",
    note: "A new article each season. The 2027 one was not found on 12-10-26 (looked at https://www.wxxv25.com/?s=mardi+gras+2027); this address is the 2026 one. The finder reads the community headlines, which carried the 2026 one (read 12-11-26).",
    finder: { index: "https://www.wxxv25.com/category/community-headlines/", words: ["mardi gras", "parade"] },
    parse: parseWxxv,
  },
  {
    id: "visit-baton-rouge",
    name: "Visit Baton Rouge, Mardi Gras parades",
    kind: "tourism",
    publisher: "visit-baton-rouge",
    region: "la-capital",
    format: "html",
    url: "https://www.visitbatonrouge.com/events/mardi-gras/",
    note: "One bulleted list of parades with their dates, under the season's heading. Dates only. A tourism page, so what it states is Reported, not Confirmed. Read 12-16-26; robots.txt does not disallow it.",
    parse: parseVisitBatonRouge,
  },
  {
    id: "cajun-coast",
    name: "Cajun Coast, Mardi Gras on the Cajun Coast",
    kind: "tourism",
    publisher: "cajun-coast",
    region: "la-acadiana",
    format: "html",
    url: "https://cajuncoast.com/event/mardi-gras-2027/",
    note: "A new page each season; this address is the 2027 one. Each parade has its date, town, route and time. A tourism page, so what it states is Reported, not Confirmed. Read 12-16-26; robots.txt does not disallow it.",
    parse: parseCajunCoast,
  },
  {
    id: "lafourche-tourism",
    name: "Louisiana's Cajun Bayou, Mardi Gras parades",
    kind: "tourism",
    publisher: "lafourche-tourism",
    region: "la-bayou",
    format: "html",
    url: "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/",
    pages(data) {
      const urls = new Set();
      for (const { publisher, url } of Object.values(data.sources)) {
        if (publisher !== this.publisher || !url?.startsWith(this.url)) continue;
        if (/^[^/?#]/.test(url.slice(this.url.length))) urls.add(url);
      }
      return [...urls];
    },
    note: "One page per parade, from the sources already cited. Tourism dates are Reported. Read 12-17-26. robots.txt has no Disallow.",
    parse: parseLafourcheTourism,
  },
  {
    id: "monroe-cvb",
    name: "Monroe-West Monroe CVB, events",
    kind: "tourism",
    publisher: "monroe-west-monroe-cvb",
    region: "la-north",
    format: "html",
    url: "https://www.monroe-westmonroe.org/events/?categories=&date-from=&date-to=&display=summary/&keyword=&limit=all&range=1&regions=",
    note: "One listing of every event, rendered on the server. Dates only. A tourism page, so its dates are Reported. Read 12-17-26. robots.txt does not disallow it.",
    parse: parseMonroeCvb,
  },
];

// Runs a source's parser and returns { candidates, routes } whatever shape the parser gives.
export function runParser(source, page, opts = {}) {
  if (!source.parse) return { candidates: [], routes: [] };
  const r = source.parse(page, opts);
  return Array.isArray(r) ? { candidates: r, routes: [] } : { candidates: r.candidates ?? [], routes: r.routes ?? [] };
}
