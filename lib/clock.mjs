import { msUntilNextDay } from "./occurrences.mjs";

// Rechecking while the page is in front of someone, in milliseconds.
export const CLOCK_INTERVAL_MS = 900000;

// Screens that must not be redrawn under a person's hands: a form being filled in, the admin screen.
const KEPT_AS_IS = new Set(["fix", "admin"]);

// When the page next looks at the clock. The interval runs only while the page is visible; the
// midnight timeout runs either way, so a page left open flips to the new day on its own.
export function planClock({ timeZone, now, visible }) {
  return { intervalMs: visible ? CLOCK_INTERVAL_MS : null, midnightMs: msUntilNextDay(timeZone, now) };
}

// A redraw is for a changed day or season, and never over a form, the admin screen, or work in flight.
export function shouldRerender({ before, after, view, busy }) {
  if (busy || KEPT_AS_IS.has(view)) return false;
  return before.today !== after.today || before.season !== after.season;
}
