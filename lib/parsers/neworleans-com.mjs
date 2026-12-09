// neworleans.com's parade schedule (New Orleans & Company): one line per event, "01/06/2027 -
// Name", linking to the event's own page. Dates only, no times or routes. Lines that are not a
// parade (balcony tickets and the like) are left out.
import { candidate, makeDate, htmlText, dedupe } from "./common.mjs";

const SOURCE = "neworleans-com";
const REGION = "la-nola";

const ITEM = /<span[^>]*class="[^"]*\blist-date\b[^"]*"[^>]*>([\s\S]*?)<\/span>[\s\S]*?<a[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
const NOT_A_PARADE = /\b(tickets?|balcon(y|ies)|viewing|stands?|brunch|party|ball|gala|tour)\b/i;

export function parseNewOrleansCom(html, { read = null } = {}) {
  const out = [];
  for (const m of String(html).matchAll(ITEM)) {
    const when = htmlText(m[1]);
    const name = htmlText(m[2]);
    const d = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(when);
    if (!name || !d || NOT_A_PARADE.test(name)) continue;
    const { date, problem } = makeDate({ year: Number(d[3]), month: Number(d[1]), day: Number(d[2]) });
    out.push(candidate({ source: SOURCE, region: REGION, name, date, place: "New Orleans", note: problem, asWritten: when, read }));
  }
  return dedupe(out);
}
