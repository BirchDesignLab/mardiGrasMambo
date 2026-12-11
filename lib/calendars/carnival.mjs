// The carnival calendar: a season is named for the year of its Fat Tuesday, and December opens
// the next one.
import { addDays, isIso, isoOf, yearOf } from "./dates.mjs";

// Western Easter Sunday (Gregorian computus, anonymous algorithm).
export function easter(season) {
  const year = yearOf(season);
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoOf(year, month, day);
}

export function fatTuesday(season) {
  return addDays(easter(season), -47);
}

export const anchors = { "fat-tuesday": fatTuesday, easter };

export function seasonOf(date) {
  if (!isIso(date)) throw new Error(`invalid ISO date: ${date}`);
  const year = Number(date.slice(0, 4));
  return String(date.slice(5, 7) === "12" ? year + 1 : year);
}

// The calendar year in which a month of the season falls.
export function yearFor(month, season) {
  const year = yearOf(season);
  return month === 12 ? year - 1 : year;
}

// The season whose Fat Tuesday is today or later.
export function upcomingSeason(today) {
  if (!isIso(today)) throw new Error(`invalid ISO date: ${today}`);
  const year = Number(today.slice(0, 4));
  return String(fatTuesday(year) >= today ? year : year + 1);
}
