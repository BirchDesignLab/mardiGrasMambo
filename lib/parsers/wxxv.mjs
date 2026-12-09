// WXXV's season list for the Mississippi Coast: a line per day ("January 3:", no weekday, no
// year), then one line per event, "Name- 2 p.m. in Moss Point" or "Name at 1:30 in Town". The year
// is the season's: pass it, or it is read from the page title. A time with no am or pm is read
// the way a parade list means it (see bareTime) and says so in the note.
import { candidate, makeDate, parseTime, bareTime, monthNumber, htmlLines, addNote, dedupe, pageTitle, seasonFromText, yearForMonth, PARADE_WORDS, MONTH_RE } from "./common.mjs";

const SOURCE = "wxxv";
const REGION = "ms-coast";

const DAY = new RegExp(`^${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?:?$`, "i");
const NAME_END = /\s*-\s+(?=\d)|\s+(?:at|from|on)\s+(?=\d)|\s+(?:at|in|from|on)\s+(?=[A-Z])|\s+(?:kick off|festivities)\b/;

export function parseWxxvLine(line) {
  const roll = /parade (?:rolls|starts|begins) at (\d{1,2}(?::\d{2})?\s*(?:[ap]\.?\s?m\b\.?|noon))/i.exec(line);
  let time = parseTime(roll ? roll[1] : line);
  let note = null;
  if (!time) {
    const bare = /\bat\s+(\d{1,2}):(\d{2})\b(?!\s*[ap]\.?\s?m)/i.exec(line);
    if (bare) {
      time = bareTime(Number(bare[1]), Number(bare[2]));
      if (time) note = `time written as "${bare[1]}:${bare[2]}" with no am or pm`;
    }
  }
  const cut = line.search(NAME_END);
  const name = (cut > 0 ? line.slice(0, cut) : line).replace(/[.\s]+$/, "").trim();
  // The place: the last "in Town" (words in capitals, "St." allowed), or failing that "at Place".
  const PLACE = "([A-Z][\\w'-]*(?:\\s+(?:St\\.|[A-Z][\\w'-]*))*)";
  const ins = [...line.matchAll(new RegExp(`\\bin\\s+${PLACE}`, "g"))];
  const ats = [...line.matchAll(new RegExp(`\\bat\\s+${PLACE}`, "g"))];
  const place = (ins.at(-1) ?? ats.at(-1))?.[1] ?? null;
  return { name, time, place, note };
}

export function parseWxxv(html, { year = null, read = null } = {}) {
  const season = year ?? seasonFromText(pageTitle(html));
  const out = [];
  let day = null;
  for (const line of htmlLines(html)) {
    if (/^categories\s*:/i.test(line)) break;
    const d = DAY.exec(line);
    if (d) {
      const month = monthNumber(d[1]);
      day = { month, day: Number(d[2]), asWritten: line.replace(/:$/, "") };
      continue;
    }
    if (!day || !PARADE_WORDS.test(line) || line.length > 200) continue;
    const e = parseWxxvLine(line);
    if (!e.name) continue;
    const { date, problem } = makeDate({ year: season ? yearForMonth(season, day.month) : null, month: day.month, day: day.day });
    const c = candidate({ source: SOURCE, region: REGION, name: e.name, date, time: e.time, place: e.place, note: e.note, asWritten: day.asWritten, read });
    addNote(c, problem);
    out.push(c);
  }
  return dedupe(out);
}
