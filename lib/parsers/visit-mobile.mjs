// Visit Mobile's printed schedule (a one-page PDF): day headings in capitals, then one line per
// parade, "6:30 pm ......... Name Parade (Route G)". Downtown parades roll on Route A unless the
// line names another; the PDF says so in its intro, and the parser reads that default from there.
// The route labels of the map drawn beside the list sit in their own column and are left out.
import { pdfText } from "../pdf-text.mjs";
import { candidate, makeDate, parseTime, monthNumber, seasonFromText, addNote, dedupe, tidy, MONTH_RE } from "./common.mjs";

const SOURCE = "visit-mobile";
const REGION = "al-mobile";

const DAY = new RegExp(`^(sunday|monday|tuesday|wednesday|thursday|friday|saturday),?\\s+${MONTH_RE}\\s+(\\d{1,2})\\b\\s*[-,]?\\s*(.*)$`, "i");
const TIME_AT_START = /^(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?\s?m\b\.?|noon)(?:\s*noon)?)\s*(.*)$/i;
const ROUTE_AT_END = /\s*\((?:route\s+([a-i])|(texas st(?:reet|\.)?)(?:\s+route)?)\)\s*$/i;

// lines: the text of each line of the schedule column, top to bottom. The City of Mobile's page
// (mobile-city.mjs) writes the same list, so the source, and whether a line may carry on from the
// one above (a PDF's wrapped names), are options.
export function parseMobileLines(lines, { year = null, read = null, source = SOURCE, wrap = true } = {}) {
  let season = year;
  let defaultRoute = null;
  let day = null;
  const out = [];
  let last = null;
  for (const raw of lines) {
    const line = tidy(raw);
    if (!line) continue;
    if (season === null && /mardi gras/i.test(line)) season = seasonFromText(line);
    const def = /(?:roll|run)s? on route ([a-i])\b/i.exec(line);
    if (def) defaultRoute = def[1].toUpperCase();
    const d = DAY.exec(line);
    if (d) {
      day = { weekday: d[1], month: monthNumber(d[2]), day: Number(d[3]), label: d[4].replace(/^[-\s]+/, "").replace(/^\((.*)\)$/, "$1").trim() || null, asWritten: line };
      last = null;
      continue;
    }
    const t = TIME_AT_START.exec(line);
    if (t && day) {
      let name = t[2].replace(/^[.\s\u2026-]+/, "").trim();
      let route = defaultRoute;
      const r = ROUTE_AT_END.exec(name);
      if (r) {
        route = r[1] ? r[1].toUpperCase() : "Texas St";
        name = name.slice(0, r.index).trim();
      }
      if (!name) continue;
      const { date, problem } = makeDate({ year: season, month: day.month, day: day.day, weekday: day.weekday });
      const c = candidate({ source, region: REGION, name, date, time: parseTime(t[1].replace(/\s+/g, " ")), place: "Mobile", route, note: day.label, asWritten: day.asWritten, read });
      addNote(c, problem);
      out.push(c);
      last = c;
      continue;
    }
    // A name too long for one line carries on below it, with no time and no leader dots.
    if (wrap && last && day && !/\.{3}/.test(line) && /^[a-z]/i.test(line) && line.length < 60 && !/subject to change|visit|follow/i.test(line)) {
      last.name = tidy(`${last.name} ${line}`);
      last = null;
    }
  }
  return dedupe(out);
}

// The schedule column of a page: lines start left of the page's middle; a cell far to the right
// (the map's labels) is dropped.
export function scheduleLines(page) {
  const xs = page.items.map((it) => it.x);
  const mid = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  return page.lines.filter((l) => l.items[0].x < mid).map((l) => l.cells[0]);
}

export function parseVisitMobile(bytes, opts = {}) {
  const { pages } = pdfText(bytes);
  return parseMobileLines(pages.flatMap(scheduleLines), opts);
}
