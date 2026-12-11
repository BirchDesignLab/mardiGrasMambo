// What every source parser shares: the candidate shape, HTML to text, and reading dates and times.
//
// A candidate is one parade as one source states it. Nothing here decides what it is worth; the
// agreement rules do that later. Shape:
//
//   { source, region, name, date, time, place, route, follows, note, asWritten, read }
//
//   source     the parser's source id (lib/parsers/index.mjs)
//   region     the region id the source covers (`al-mobile`, `la-nola`, `ms-coast`)
//   name       the parade's name as the source writes it, tidied (entities, quotes, spaces)
//   date       `YYYY-MM-DD`, or null when the source gives none or it fails a check (see note)
//   time       `HH:MM` 24-hour, or null (not given, "follows", "TBD")
//   place      the town or area the source puts it in, or null
//   route      the route as the source names it (`A`, `Uptown B`, `Mid-City`), or null
//   follows    the name of the parade it rolls right behind, as the source says, or null
//   note       anything else worth a person's eye, or null: a day's label, a weekday that does
//              not fit the date, a time read without am or pm
//   asWritten  the day as the source wrote it (`SATURDAY, JANUARY 23`), so a failed date can be read
//   read       the ISO date the source was read, stamped by the caller, or null
import { weekdayOf } from "../calendars/dates.mjs";

const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
  hellip: "...", middot: " ", bull: " ", copy: " ", reg: " ", trade: " ", rsaquo: " ", lsaquo: " ", raquo: " ", laquo: " ",
};

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    if (ENTITIES[e.toLowerCase()] !== undefined) return ENTITIES[e.toLowerCase()];
    // Accented letters: &eacute; and the like keep their letter.
    const acc = /^([a-z])(acute|grave|circ|uml|tilde|cedil|ring)$/i.exec(e);
    return acc ? acc[1] : m;
  });
}

// Plain characters for dashes, quotes and odd spaces.
export function tidy(s) {
  return String(s)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Visible text of an HTML fragment on one line.
export function htmlText(fragment) {
  return tidy(decodeEntities(String(fragment).replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[^>]+>/g, " ")));
}

// Visible text of a page as lines: block tags and <br> break lines; empty lines dropped.
export function htmlLines(html) {
  const s = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?(br|p|div|li|ul|ol|tr|table|h[1-6]|section|article|header|footer|figure|figcaption)\b[^>]*>/gi, "\n");
  return s
    .split("\n")
    .map((l) => htmlText(l))
    .filter(Boolean);
}

export function pageTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html));
  return m ? htmlText(m[1]) : "";
}

// ---------------------------------------------------------------- dates

export const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|dec(?:ember)?)\\.?";
export const WEEKDAY_RE = "(sun|mon|tue|wed|thu|fri|sat)(?:day|s|nes|rs|ur)?[a-z]*\\.?";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = { sun: "sun", mon: "mon", tue: "tue", wed: "wed", thu: "thu", fri: "fri", sat: "sat" };

export const monthNumber = (name) => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase()) + 1;
const pad = (n) => String(n).padStart(2, "0");

function realDay(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && m <= 12 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// An ISO date from its parts, checked: a real day, and on the weekday the source states, if it
// states one. Returns { date, problem } with date null and a short problem when a check fails.
export function makeDate({ year, month, day, weekday = null }) {
  if (!year || !month || !day) return { date: null, problem: "no year for this date" };
  if (!realDay(year, month, day)) return { date: null, problem: `${year}-${pad(month)}-${pad(day)} is not a real day` };
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  const wd = weekday ? WEEKDAYS[String(weekday).slice(0, 3).toLowerCase()] : null;
  if (wd && weekdayOf(iso) !== wd) return { date: null, problem: `the source says ${wd} but ${iso} is a ${weekdayOf(iso)}` };
  return { date: iso, problem: null };
}

// The calendar year of a carnival-season month: December belongs to the year before the season.
export const yearForMonth = (season, month) => (month === 12 ? season - 1 : season);

// A four-digit season year from text such as a page title ("Official 2026 Mardi Gras parade schedule").
export function seasonFromText(text) {
  const m = /\b(20\d{2})\b/.exec(String(text));
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------- times

// The first clock time in the text, as HH:MM. Reads "7:30pm", "5:00 p.m.", "6:00 p m", "12 p.m.",
// "noon", "12:00 noon". A range ("11 a.m.-3 p.m.") gives its start. Null when there is none.
export function parseTime(text) {
  const s = String(text);
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(?:(a|p)\.?\s?m\b\.?|(noon))|\b(noon)\b/gi;
  for (const m of s.matchAll(re)) {
    if (m[5]) return "12:00";
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h < 0 || h > 12 || min > 59) continue;
    if (m[4]) return h === 12 ? "12:00" : null;
    const pm = m[3].toLowerCase() === "p";
    if (pm && h !== 12) h += 12;
    if (!pm && h === 12) h = 0;
    return `${pad(h)}:${pad(min)}`;
  }
  return null;
}

// A clock time written with no am or pm ("at 5:30"), read the way a parade list means it:
// 8 to 11 in the morning, 12 as noon, 1 to 7 in the afternoon or evening.
export function bareTime(h, min = 0) {
  if (h < 1 || h > 12 || min > 59) return null;
  const hh = h === 12 ? 12 : h >= 8 ? h : h + 12;
  return `${pad(hh)}:${pad(min)}`;
}

// News lists mix parades with balls, 5Ks and parties. An entry counts as a parade when its text
// has one of these words.
export const PARADE_WORDS = /\b(parade|pawrade|krewe|crewe|carnival association|club|motorcade|marchers)\b/i;

// ---------------------------------------------------------------- candidates

export function candidate(fields) {
  const c = {
    source: fields.source,
    region: fields.region,
    name: tidy(fields.name ?? ""),
    date: fields.date ?? null,
    time: fields.time ?? null,
    place: fields.place ? tidy(fields.place) : null,
    route: fields.route ? tidy(fields.route) : null,
    follows: fields.follows ? tidy(fields.follows) : null,
    note: fields.note ? tidy(fields.note) : null,
    asWritten: fields.asWritten ? tidy(fields.asWritten) : null,
    read: fields.read ?? null,
  };
  return c;
}

export const addNote = (c, note) => {
  if (note) c.note = c.note ? `${c.note}; ${note}` : note;
  return c;
};

// One candidate per name and date: pages repeat an entry (a "next up" box, a slider).
export function dedupe(list) {
  const seen = new Set();
  return list.filter((c) => {
    const key = `${c.name.toLowerCase()}|${c.date ?? c.asWritten ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// "D'IBERVILLE & ST. MARTIN" as "D'Iberville & St. Martin".
export function titleCase(s) {
  return tidy(s)
    .toLowerCase()
    .replace(/(^|[\s\-/(&])([a-z])/g, (_, p, ch) => p + ch.toUpperCase())
    .replace(/\b(D|O)'([a-z])/gi, (_, a, b) => `${a.toUpperCase()}'${b.toUpperCase()}`);
}
