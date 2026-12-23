// Mobile Mask's season list for Mobile and Baldwin: a heading per day ("Saturday, Jan. 16"), then a
// line per start, "6:30 p.m. - Krewe of Serendipity (Spanish Fort)". The season is in the page's own
// heading ("2027 Mobile Area Mardi Gras Parades"). Lines in the city of Mobile are left out: there the
// list gives one start for several parades that follow each other, and the city's own schedule
// (mobile-city.mjs) gives each its time.
import { candidate, makeDate, monthNumber, htmlLines, parseTime, dedupe, seasonFromText, yearForMonth, addNote, MONTH_RE, WEEKDAY_RE } from "./common.mjs";

const SOURCE = "mobile-mask";
const REGION = "al-mobile";
const DAY = new RegExp(`^${WEEKDAY_RE},?\\s+${MONTH_RE}\\s+(\\d{1,2})\\b`, "i");
const LINE = /^(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?|noon)\s*[-\u2013\u2014]\s*(.+?)\s*\(([^()]+)\)$/i;

export function parseMobileMask(html, { year = null, read = null } = {}) {
  const lines = htmlLines(html);
  const season = year ?? seasonFromText(lines.find((l) => /\b20\d\d\b.*\bparades\b/i.test(l) && /mobile area/i.test(l)) ?? "");
  const out = [];
  let day = null;
  for (const line of lines) {
    const d = DAY.exec(line);
    if (d) {
      const month = monthNumber(d[2]);
      day = { asWritten: line, ...makeDate({ year: season ? yearForMonth(season, month) : null, month, day: Number(d[3]), weekday: d[1] }) };
      continue;
    }
    const m = day && LINE.exec(line);
    if (!m || /^(downtown )?mobile\b/i.test(m[3])) continue;
    const time = /^noon$/i.test(m[1]) ? "12:00" : parseTime(m[1]);
    // "Krewe of Goats, Prichard Carnival Association (Prichard)" is two parades from one start.
    for (const name of m[2].split(/,\s+/)) out.push(addNote(candidate({ source: SOURCE, region: REGION, name, date: day.date, time, place: m[3].split(",").at(-1), asWritten: day.asWritten, read }), day.problem));
  }
  return dedupe(out);
}
