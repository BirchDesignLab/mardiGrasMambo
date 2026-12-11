// The civil calendar: a season is the calendar year.
import { isIso, yearOf } from "./dates.mjs";
import { easter } from "./carnival.mjs";

export const anchors = { easter };

export function seasonOf(date) {
  if (!isIso(date)) throw new Error(`invalid ISO date: ${date}`);
  return date.slice(0, 4);
}

export function yearFor(month, season) {
  return yearOf(season);
}

export function upcomingSeason(today) {
  return seasonOf(today);
}
