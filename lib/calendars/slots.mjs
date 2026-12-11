// A series' slot: the rule that places it in any season, so a season with no published date still
// has an expected one.
import { WEEKDAYS, addDays, isIso, isoOf, weekdayOf } from "./dates.mjs";
import * as carnival from "./carnival.mjs";
import * as civil from "./civil.mjs";

const CALENDARS = { carnival, civil };

export function calendarFor(name) {
  if (typeof name !== "string" || !Object.hasOwn(CALENDARS, name)) throw new Error(`unknown calendar: ${name}`);
  return CALENDARS[name];
}

// A month and day of the season; a December day falls in the year before on carnival.
function dayOfSeason(type, { month, day }, season, cal) {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) {
    throw new Error(`${type} slot needs month 1-12 and day`);
  }
  const date = isoOf(cal.yearFor(month, season), month, day);
  if (!isIso(date)) throw new Error(`${type} slot does not exist: ${date}`);
  return date;
}

function weekdayIndex(type, weekday) {
  const wd = WEEKDAYS.indexOf(weekday);
  if (wd === -1) throw new Error(`${type} slot has bad weekday: ${weekday}`);
  return wd;
}

// Days forward from `date` to the next `wd`, 0 when it is that weekday.
const daysUntil = (date, wd) => (wd - WEEKDAYS.indexOf(weekdayOf(date)) + 7) % 7;

function offsetBase(slot, season, name, cal) {
  const from = slot.from ?? "fat-tuesday";
  if (typeof from === "string" && /^\d{2}-\d{2}$/.test(from)) {
    const month = Number(from.slice(0, 2));
    const date = isoOf(cal.yearFor(month, season), month, Number(from.slice(3)));
    if (!isIso(date)) throw new Error(`offset slot anchor does not exist: ${date}`);
    return date;
  }
  if (typeof from !== "string" || !Object.hasOwn(cal.anchors, from)) {
    throw new Error(`offset slot has no anchor ${from} on the ${name} calendar`);
  }
  return cal.anchors[from](season);
}

export function resolveSlot(slot, season, calendar) {
  const cal = calendarFor(calendar);
  if (slot === null || typeof slot !== "object") {
    throw new Error("slot must be an object");
  }
  const { type } = slot;
  if (type === "offset") {
    if (!Number.isInteger(slot.days)) {
      throw new Error("offset slot needs integer days");
    }
    return addDays(offsetBase(slot, season, calendar, cal), slot.days);
  }
  if (type === "date") {
    return dayOfSeason(type, slot, season, cal);
  }
  if (type === "nth-weekday") {
    const { month, n, weekday } = slot;
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error("nth-weekday slot needs month 1-12");
    }
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new Error("nth-weekday slot needs n 1-5");
    }
    const wd = weekdayIndex(type, weekday);
    const first = isoOf(cal.yearFor(month, season), month, 1);
    const date = addDays(first, daysUntil(first, wd) + (n - 1) * 7);
    if (date.slice(0, 7) !== first.slice(0, 7)) {
      throw new Error(`nth-weekday slot does not exist: n=${n} ${weekday} in ${first.slice(0, 7)}`);
    }
    return date;
  }
  if (type === "nearest-weekday") {
    const wd = weekdayIndex(type, slot.weekday);
    const date = dayOfSeason(type, slot, season, cal);
    const ahead = daysUntil(date, wd);
    return addDays(date, ahead <= 3 ? ahead : ahead - 7);
  }
  if (type === "weekday-on-or-after") {
    const wd = weekdayIndex(type, slot.weekday);
    const date = dayOfSeason(type, slot, season, cal);
    return addDays(date, daysUntil(date, wd));
  }
  throw new Error(`unknown slot type: ${type}`);
}
