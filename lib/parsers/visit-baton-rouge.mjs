// Visit Baton Rouge's Mardi Gras page: a bulleted list under "Mardi Gras 2027 Parades", one line per
// parade, "Name - Friday, February 5, 2027". Dates only: no times, places or routes. A line that does
// not end in a full date with its weekday is left out, so the page's other text is never read as a parade.
import { candidate, makeDate, monthNumber, htmlText, addNote, dedupe, MONTH_RE, WEEKDAY_RE } from "./common.mjs";

const SOURCE = "visit-baton-rouge";
const REGION = "la-capital";

const LINE = new RegExp(`^(.+?)\\s*-\\s*${WEEKDAY_RE},?\\s+${MONTH_RE}\\s+(\\d{1,2}),?\\s+(\\d{4})$`, "i");

export function parseVisitBatonRouge(html, { read = null } = {}) {
  const out = [];
  for (const li of String(html).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const text = htmlText(li[1]);
    const m = LINE.exec(text);
    if (!m) continue;
    const { date, problem } = makeDate({ year: Number(m[5]), month: monthNumber(m[3]), day: Number(m[4]), weekday: m[2] });
    out.push(addNote(candidate({ source: SOURCE, region: REGION, name: m[1], date, place: null, asWritten: text, read }), problem));
  }
  return dedupe(out);
}
