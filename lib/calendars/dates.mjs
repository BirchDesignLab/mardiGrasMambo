// ISO date maths (YYYY-MM-DD), all in UTC so no time zone or daylight saving shifts a day.

const DAY_MS = 86400000;
export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const pad = (n) => String(n).padStart(2, "0");

export function isoOf(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parse(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof isoDate === "string" ? isoDate : "");
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Date.UTC rolls impossible dates over (Feb 30 becomes Mar 2); refuse them instead.
  return new Date(ms).toISOString().slice(0, 10) === isoDate ? ms : null;
}

function toMs(isoDate) {
  const ms = parse(isoDate);
  if (ms === null) throw new Error(`invalid ISO date: ${isoDate}`);
  return ms;
}

export const isIso = (value) => parse(value) !== null;

export function addDays(isoDate, n) {
  return new Date(toMs(isoDate) + n * DAY_MS).toISOString().slice(0, 10);
}

export function weekdayOf(isoDate) {
  return WEEKDAYS[new Date(toMs(isoDate)).getUTCDay()];
}

export function daysBetween(fromIso, toIso) {
  return Math.round((toMs(toIso) - toMs(fromIso)) / DAY_MS);
}

// A season id ("2027") or a year as a number. The Gregorian computus holds from 1583; four digits
// keeps ISO strings well formed.
export function yearOf(season) {
  const year = typeof season === "string" && /^\d{4}$/.test(season) ? Number(season) : season;
  if (!Number.isInteger(year) || year < 1583 || year > 9999) {
    throw new Error(`bad year: ${season}`);
  }
  return year;
}
