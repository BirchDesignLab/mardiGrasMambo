// Carnival date maths. All UTC, ISO strings (YYYY-MM-DD).

const DAY_MS = 86400000;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function toMs(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`invalid ISO date: ${isoDate}`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Date.UTC rolls impossible dates over (Feb 30 becomes Mar 2); refuse them instead.
  if (new Date(ms).toISOString().slice(0, 10) !== isoDate) {
    throw new Error(`invalid ISO date: ${isoDate}`);
  }
  return ms;
}

// The Gregorian computus holds from 1583; four digits keeps ISO strings well formed.
function assertYear(year) {
  if (!Number.isInteger(year) || year < 1583 || year > 9999) {
    throw new Error(`bad year: ${year}`);
  }
}

function toIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// Western Easter Sunday (Gregorian computus, anonymous algorithm).
function easter(year) {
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
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function addDays(isoDate, n) {
  return toIso(toMs(isoDate) + n * DAY_MS);
}

export function weekdayOf(isoDate) {
  return WEEKDAYS[new Date(toMs(isoDate)).getUTCDay()];
}

export function fatTuesday(year) {
  assertYear(year);
  return addDays(easter(year), -47);
}

export function resolveSlot(slot, year) {
  assertYear(year);
  if (slot === null || typeof slot !== "object") {
    throw new Error("slot must be an object");
  }
  if (slot.type === "offset") {
    if (!Number.isInteger(slot.days)) {
      throw new Error("offset slot needs integer days");
    }
    return addDays(fatTuesday(year), slot.days);
  }
  if (slot.type === "date") {
    // A fixed day of the year, such as Twelfth Night (January 6). December belongs to the season
    // that follows it.
    const { month, day } = slot;
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) {
      throw new Error("date slot needs month 1-12 and day");
    }
    const y = month === 12 ? year - 1 : year;
    const date = `${y}-${pad(month)}-${pad(day)}`;
    if (toIso(toMs(date)) !== date) throw new Error(`date slot does not exist: ${date}`);
    return date;
  }
  if (slot.type === "nth-weekday") {
    const { month, n, weekday } = slot;
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error("nth-weekday slot needs month 1-12");
    }
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new Error("nth-weekday slot needs n 1-5");
    }
    const wd = WEEKDAYS.indexOf(weekday);
    if (wd === -1) {
      throw new Error(`nth-weekday slot has bad weekday: ${weekday}`);
    }
    const first = `${year}-${pad(month)}-01`;
    const shift = (wd - WEEKDAYS.indexOf(weekdayOf(first)) + 7) % 7;
    const date = addDays(first, shift + (n - 1) * 7);
    if (date.slice(0, 7) !== first.slice(0, 7)) {
      throw new Error(`nth-weekday slot does not exist: n=${n} ${weekday} in ${year}-${pad(month)}`);
    }
    return date;
  }
  throw new Error(`unknown slot type: ${slot.type}`);
}
