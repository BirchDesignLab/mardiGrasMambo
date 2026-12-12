// The stale-data guard: how long ago a region's dates were last checked, said on the list in
// season, and the parades checked longest ago for the season dashboard. Pure.
import { daysBetween } from "./calendars/dates.mjs";
import { fatTuesday } from "./calendars/carnival.mjs";
import { runs, seasonOf } from "./occurrences.mjs";

export const STALE_DAYS = 14;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The same window as lib/source-health.mjs, which the browser does not get.
const inCarnival = (today) => today <= fatTuesday(seasonOf(today, "carnival"));

const checkedOf = (series, season) => runs(series, season).map((r) => r.checked).filter(Boolean).sort().at(-1) ?? null;

export function newestChecked(events, season) {
  return events.map((s) => checkedOf(s, season)).filter(Boolean).sort().at(-1) ?? null;
}

// `inSeason` answers for a day; the carnival season is the default.
export function staleLine(newest, today, { inSeason = inCarnival } = {}) {
  if (!newest || !inSeason(today)) return null;
  const days = daysBetween(newest, today);
  if (days <= STALE_DAYS) return null;
  const [, month, day] = newest.split("-").map(Number);
  return `Dates in this region were last checked ${MONTHS[month - 1]} ${day}, ${days} days ago. Check the source on the day.`;
}

export function oldestFirst(events, season, today) {
  return events
    .map((s) => ({ id: s.id, checked: checkedOf(s, season) }))
    .filter((s) => s.checked && daysBetween(s.checked, today) > STALE_DAYS)
    .map((s) => ({ ...s, days: daysBetween(s.checked, today) }))
    .sort((a, b) => (a.checked < b.checked ? -1 : a.checked > b.checked ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
