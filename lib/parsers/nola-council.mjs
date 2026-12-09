// The New Orleans City Council's yearly Carnival news page: a table of parades (date, carnival
// organization, start time, route), then each route block by block ("900 block through 1500
// block of Napoleon Avenue"). The table gives candidates; the route text gives `routes`, each an
// ordered list of legs (street plus block ranges) in the order the page lists them.
import { candidate, makeDate, parseTime, monthNumber, htmlText, addNote, dedupe, MONTH_RE } from "./common.mjs";

const SOURCE = "nola-council";
const REGION = "la-nola";

const DATE = new RegExp(`${MONTH_RE}\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i");

function rows(tableHtml) {
  const out = [];
  for (const tr of tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    out.push([...tr[1].matchAll(/<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map((c) => htmlText(c[2])));
  }
  return out;
}

// The route's name as the table writes it: "Uptown Route A" is "Uptown A", "Mid-City Route" is "Mid-City".
export const routeKey = (heading) => heading.replace(/:\s*$/, "").replace(/\s+route\b/i, "").replace(/\s+/g, " ").trim();

// One line of route text as a leg. "100 block through 600, and 1200 through 1400 blocks of Basin
// Street" is Basin Street with blocks [[100, 600], [1200, 1400]]. A line that does not read is kept
// as text with street null.
export function parseLeg(text) {
  const t = text.trim();
  const m = /^(.*?)\bblocks?\s+of\s+(.+)$/i.exec(t);
  if (!m) return { street: null, blocks: [], note: null, text: t };
  let street = m[2].trim();
  let note = null;
  const paren = /\s*\(([^)]*)\)\s*$/.exec(street);
  if (paren) {
    note = paren[1].trim();
    street = street.slice(0, paren.index).trim();
  }
  const blocks = [];
  for (const r of m[1].matchAll(/(\d+)(?:\s+blocks?)?\s+(?:through|to|-)\s+(\d+)/gi)) blocks.push([Number(r[1]), Number(r[2])]);
  if (!blocks.length) {
    const one = /^(\d+)\s*$/.exec(m[1].trim());
    if (one) blocks.push([Number(one[1]), Number(one[1])]);
  }
  if (!blocks.length) return { street: null, blocks: [], note: null, text: t };
  return { street: street.replace(/\.$/, ""), blocks, note, text: t };
}

export function parseNolaCouncil(html, { read = null } = {}) {
  const page = String(html).replace(/<!--[\s\S]*?-->/g, " ");
  const candidates = [];
  for (const table of page.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const rs = rows(table[0]);
    const head = rs.find((r) => r.some((c) => /organi[sz]ation|krewe/i.test(c)));
    if (!head) continue;
    const col = (re) => head.findIndex((c) => re.test(c));
    const iName = col(/organi[sz]ation|krewe/i);
    const iTime = col(/time/i);
    const iRoute = col(/route/i);
    const width = head.length;
    let day = null;
    for (const r of rs) {
      if (r === head || !r.length) continue;
      // A row that starts a date has every column; the rows under it (rowspan) have one fewer.
      let cells = r;
      if (r.length === width) {
        const d = DATE.exec(r[0]);
        if (d) day = { month: monthNumber(d[1]), day: Number(d[2]), year: Number(d[3]), asWritten: r[0] };
      } else if (r.length === width - 1) cells = ["", ...r];
      else continue;
      const name = cells[iName];
      if (!name || !day) continue;
      const when = iTime >= 0 ? cells[iTime] : "";
      const f = /follows\s+(.+)$/i.exec(when);
      const { date, problem } = makeDate(day);
      const c = candidate({
        source: SOURCE,
        region: REGION,
        name,
        date,
        time: parseTime(when),
        place: "New Orleans",
        route: iRoute >= 0 ? cells[iRoute] || null : null,
        follows: f ? f[1] : null,
        asWritten: day.asWritten,
        read,
      });
      addNote(c, problem);
      candidates.push(c);
    }
  }

  // Route text: a bold "... Route ...:" heading with a list of block ranges right under it.
  const routes = [];
  const HEAD = /<(strong|b|h[2-6])\b[^>]*>([^<]*\broute\b[^<]*)<\/\1>\s*(?:<\/p>\s*)?<(?:ul|ol)\b[^>]*>([\s\S]*?)<\/(?:ul|ol)>/gi;
  for (const m of page.matchAll(HEAD)) {
    const heading = htmlText(m[2]);
    const legs = [...m[3].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((li) => parseLeg(htmlText(li[1])));
    if (!legs.length) continue;
    const name = heading.replace(/:\s*$/, "").trim();
    routes.push({ source: SOURCE, region: REGION, name, route: routeKey(name), legs, parsed: legs.every((l) => l.street !== null), read });
  }
  return { candidates: dedupe(candidates), routes };
}
