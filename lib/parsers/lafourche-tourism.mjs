// Louisiana's Cajun Bayou gives each parade a page. The small date block just after the
// heading gives the year, even when the description still names last season. The intro
// puts the town and time after a pipe. Stop before the related parades and their dates.
import { candidate, makeDate, monthNumber, htmlText, parseTime, addNote, MONTH_RE } from "./common.mjs";

const DATE = new RegExp("^" + MONTH_RE + "\\s+(\\d{1,2}),?\\s+(\\d{4})$", "i");

export function parseLafourcheTourism(html, { read = null } = {}) {
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(String(html));
  if (!heading) return [];
  const name = htmlText(heading[1]);
  const body = heading.input.slice(heading.index + heading[0].length).split(/<\/?section\b|<h[1-3]\b/i, 1)[0];
  const block = /^\s*<small\b[^>]*>([\s\S]*?)<\/small>/i.exec(body);
  if (!name || !block) return [];
  const asWritten = htmlText(block[1]);
  const d = DATE.exec(asWritten);
  if (!d) return [];
  const { date, problem } = makeDate({ year: Number(d[3]), month: monthNumber(d[1]), day: Number(d[2]) });
  const intro = htmlText(/<p\b[^>]*\bmain__intro\b[^>]*>([\s\S]*?)<\/p>/i.exec(body)?.[1] ?? "");
  const town = intro.split("|")[1]?.split(/\s+-\s+/)[0].trim();
  const address = htmlText(/<span\b[^>]*\bbl-label__val\b[^>]*>([\s\S]*?)<\/span>/i.exec(body)?.[1] ?? "");
  const place = town && !parseTime(town) ? town : /([^,]+),\s*LA\b/i.exec(address)?.[1];
  const time = parseTime(intro) ?? parseTime(htmlText(body.split(/<aside\b/i, 1)[0]));
  return [addNote(candidate({ source: "lafourche-tourism", region: "la-bayou", name, date, time, place, asWritten, read }), problem)];
}
