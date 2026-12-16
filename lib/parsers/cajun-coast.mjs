// The Cajun Coast's Mardi Gras page (the St. Mary Parish visitors bureau): one paragraph per parade, the
// date in bold ("February 5, 2027"), then "Name. Town. The route; 7 pm". A parade that follows another
// reads "Name will follow Other Parade; 2:30 pm". The name is what comes before the first full stop, comma,
// "will follow" or "begins"; the town is the next short sentence when there is one; the time is the clock
// time after the last semicolon. A paragraph without a bold date is left out.
import { candidate, makeDate, monthNumber, htmlText, parseTime, addNote, dedupe, MONTH_RE } from "./common.mjs";

const SOURCE = "cajun-coast";
const REGION = "la-acadiana";

const ITEM = /<p\b[^>]*>\s*<(?:strong|b)\b[^>]*>\s*([^<]*?\d{4})\s*<\/(?:strong|b)>([\s\S]*?)<\/p>/gi;
const DATE = new RegExp(`^${MONTH_RE}\\s+(\\d{1,2}),?\\s+(\\d{4})$`, "i");

export function parseCajunCoast(html, { read = null } = {}) {
  const out = [];
  for (const m of String(html).matchAll(ITEM)) {
    const day = htmlText(m[1]);
    const d = DATE.exec(day);
    if (!d) continue;
    // Drop the dash (or a character the page's encoding lost) between the date and the name.
    const rest = htmlText(m[2]).replace(/^[\s\-\u2013\u2014\ufffd]+/, "");
    if (!rest) continue;
    const { date, problem } = makeDate({ year: Number(d[3]), month: monthNumber(d[1]), day: Number(d[2]) });
    const semi = rest.lastIndexOf(";");
    const body = semi >= 0 ? rest.slice(0, semi) : rest;
    const time = semi >= 0 ? parseTime(rest.slice(semi + 1)) : null;
    const follow = /\bwill follow\s+(.+)$/i.exec(body);
    const name = body.split(/\s+(?:will follow|begins|leaves|rolls)\b/i)[0].split(/[.,]/)[0].trim();
    const town = /^[^.,]+[.,]\s+([A-Z][A-Za-z' -]{1,30})\.(?:\s|$)/.exec(body);
    if (!name) continue;
    out.push(addNote(candidate({ source: SOURCE, region: REGION, name, date, time, place: town ? town[1] : null, follows: follow ? follow[1] : null, asWritten: day, read }), problem));
  }
  return dedupe(out);
}
