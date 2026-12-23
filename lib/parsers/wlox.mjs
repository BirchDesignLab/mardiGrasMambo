// WLOX's season list for the Mississippi Coast: a heading per day ("Saturday, January 3", no
// year), then one entry per event, "TOWN: Name, 2 p.m., where", sometimes with a short list under
// it ("2 p.m.- Parade rolls ..."). The year is the season's: pass it, or it is read from the page
// title. Entries that are not parades (a 5K, a party) are left out; see PARADE_WORDS.
import { candidate, makeDate, parseTime, monthNumber, htmlText, addNote, dedupe, pageTitle, seasonFromText, titleCase, yearForMonth, PARADE_WORDS, MONTH_RE, WEEKDAY_RE } from "./common.mjs";

const SOURCE = "wlox";
const REGION = "ms-coast";

const DAY = new RegExp(`^${WEEKDAY_RE},?\\s+${MONTH_RE}\\s+(\\d{1,2})\\b`, "i");

// The time the parade rolls: a sub-line about rolling or starting wins over the first time named.
function rollTime(main, subs) {
  const roll = subs.find((s) => /\b(rolls?|start|starts|begins?)\b/i.test(s) && /parade/i.test(s) && parseTime(s));
  // "festivities begin at 1 p.m., parade rolls at 2 p.m." in the entry itself: the parade's time, not the first one.
  const inline = /\bparade\s+(?:rolls?|starts?|begins?)\s+(?:at\s+)?([^,;]+)/i.exec(main);
  return parseTime(roll ?? "") ?? parseTime(inline?.[1] ?? "") ?? parseTime(main) ?? null;
}

export function parseWlox(html, { year = null, read = null } = {}) {
  const page = String(html).replace(/<!--[\s\S]*?-->/g, " ").replace(/<figure\b[\s\S]*?<\/figure>/gi, " ");
  const season = year ?? seasonFromText(pageTitle(page));
  const out = [];
  const heads = [...page.matchAll(/<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]>/gi)];
  heads.forEach((h, i) => {
    const d = DAY.exec(htmlText(h[1]));
    if (!d) return;
    const chunk = page.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : page.length);
    const month = monthNumber(d[2]);
    const asWritten = htmlText(h[1]);
    const { date, problem } = makeDate({ year: season ? yearForMonth(season, month) : null, month, day: Number(d[3]), weekday: d[1] });
    // Each entry starts with its town in bold: "<b>MOSS POINT: </b>".
    const marks = [...chunk.matchAll(/<(b|strong)\b[^>]*>\s*([A-Z](?:[A-Z .'\u2019-]|&[a-z]+;|&#\d+;|&)+?):?\s*<\/\1>\s*:?/g)];
    marks.forEach((mk, j) => {
      const body = chunk.slice(mk.index + mk[0].length, j + 1 < marks.length ? marks[j + 1].index : chunk.length);
      const nested = body.search(/<ul\b/i);
      const mainHtml = nested >= 0 ? body.slice(0, nested) : body;
      const subs = nested >= 0 ? [...body.slice(nested).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((li) => htmlText(li[1])) : [];
      const main = htmlText(mainHtml);
      if (!main || !PARADE_WORDS.test(`${main} ${subs.join(" ")}`)) return;
      // The name runs to the first comma or to "starts at ..."; a quoted theme is not part of it,
      // and a bracket at its end ("(Day 2)") goes to the note.
      const unquoted = main.replace(/"[^"]*"/g, ",").replace(/\s+,/g, ",");
      let name = unquoted.split(",")[0].split(/\s+(?:starts|begins|leaves|rolls|ends)\b/)[0].replace(/\s+/g, " ").trim();
      const paren = /\s*\(([^)]*)\)\s*$/.exec(name);
      if (paren) name = name.slice(0, paren.index).trim();
      // "7th annual Mardi Hop hosted by Ocean Springs Carnival Association": the host is not the event's name, and
      // an event that is no parade without its host's name is left out.
      const [own, host] = name.split(/\s+(?:hosted|presented)\s+by\b/i);
      if (host !== undefined) name = own.trim();
      if (!name || (host !== undefined && !PARADE_WORDS.test(name))) return;
      const c = candidate({ source: SOURCE, region: REGION, name, date, time: rollTime(main, subs), place: titleCase(htmlText(mk[2])), note: paren ? paren[1] : null, asWritten, read });
      addNote(c, problem);
      out.push(c);
    });
  });
  return dedupe(out);
}
