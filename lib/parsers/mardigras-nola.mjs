// mardigrasneworleans.com/parades: the New Orleans area by each parade's traditional day. A date
// block (weekday, "Jan 6 2027"), then places ("Uptown New Orleans", "Metairie", "Slidell"), then
// parades with a time or "follows". The site lays the season out from the traditional days, so
// its dates are a projection until the city or the parish publishes the year's order.
import { candidate, makeDate, parseTime, monthNumber, htmlText, addNote, dedupe } from "./common.mjs";

const SOURCE = "mardigras-nola";
const REGION = "la-nola";

const TOKEN = new RegExp(
  [
    `<span[^>]*class="[^"]*\\bday\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/span>`,
    `<span[^>]*class="[^"]*\\bnumerical\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/span>`,
    `<li[^>]*class="[^"]*\\blisting-location\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/li>`,
    `<span[^>]*class="[^"]*\\bparade\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/span>\\s*(?:<span[^>]*class="[^"]*\\btime\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/span>)?`,
  ].join("|"),
  "gi",
);

export function parseMardiGrasNola(html, { read = null } = {}) {
  const page = String(html).replace(/<!--[\s\S]*?-->/g, " ");
  const out = [];
  let weekday = null;
  let day = null;
  let place = null;
  let prev = null;
  for (const m of page.matchAll(TOKEN)) {
    if (m[1] !== undefined) {
      weekday = htmlText(m[1]);
      continue;
    }
    if (m[2] !== undefined) {
      const text = htmlText(m[2]);
      const d = /([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
      day = d ? { month: monthNumber(d[1]), day: Number(d[2]), year: Number(d[3]), asWritten: `${weekday ?? ""} ${text}`.trim() } : null;
      place = null;
      prev = null;
      continue;
    }
    if (m[3] !== undefined) {
      place = htmlText(m[3]);
      prev = null;
      continue;
    }
    const name = htmlText(m[4]);
    if (!name || !day) continue;
    const when = htmlText(m[5] ?? "");
    const follows = /^follows?$/i.test(when) && prev ? prev.name : null;
    const { date, problem } = makeDate({ ...day, weekday });
    const c = candidate({ source: SOURCE, region: REGION, name, date, time: parseTime(when), place, follows, asWritten: day.asWritten, read });
    if (!c.time && !follows && when) addNote(c, `time given as "${when}"`);
    addNote(c, problem);
    out.push(c);
    prev = c;
  }
  return dedupe(out);
}
