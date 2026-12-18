// The stale-data guard: how long ago a region's dates were last checked, said on the list in
// season, and the parades checked longest ago for the season dashboard. Pure.
import { daysBetween } from "./calendars/dates.mjs";
import { fatTuesday } from "./calendars/carnival.mjs";
import { runs, seasonOf } from "./occurrences.mjs";

// Past this many days the page, the season report and the data check warn; past STALE_FAIL_DAYS the
// data check fails a pull request in season (developer, 12-17-26: warn 3, fail 7).
export const STALE_DAYS = 3;
export const STALE_FAIL_DAYS = 7;
export const LOOKAHEAD_DAYS = 21;
export const SHOW_AGE_AFTER_DAYS = 7;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// December 1 to Fat Tuesday; here, not in lib/source-health.mjs, so the browser gets the same window.
export function inSeason(today) {
  return today <= fatTuesday(seasonOf(today, "carnival"));
}

const checkedOf = (series, season) => runs(series, season).map((r) => r.checked).filter(Boolean).sort().at(-1) ?? null;

export function newestChecked(events, season) {
  return events.map((s) => checkedOf(s, season)).filter(Boolean).sort().at(-1) ?? null;
}

// The `inSeason` option lets a test hold the season open on any day.
export function staleLine(newest, today, { inSeason: open = inSeason } = {}) {
  if (!newest || !open(today)) return null;
  const days = daysBetween(newest, today);
  if (days <= STALE_DAYS) return null;
  const [, month, day] = newest.split("-").map(Number);
  return `Dates in this region were last checked ${MONTHS[month - 1]} ${day}, ${days} days ago. Check the source on the day.`;
}

export function oldestFirst(events, season, today) {
  return events
    .flatMap((s) => runs(s, season).map((r) => ({ id: s.id, date: r.date ?? r.movedFrom, checked: r.checked })))
    .filter((s) => s.checked)
    .map((s) => ({ ...s, days: daysBetween(s.checked, today) }))
    .filter((s) => s.days > STALE_DAYS)
    .sort((a, b) => (a.checked < b.checked ? -1 : a.checked > b.checked ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
