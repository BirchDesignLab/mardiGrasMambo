// The one place metres become words. Rule (issue 251): anything a person reads is in feet and
// miles, never metres or kilometres. Code keeps metres inside (data, limits, the stored cell);
// only the words change, and they all come from here. Pure and browser-safe.

export const FEET_PER_METRE = 3.28084;
const MILE = 1609.344;

// Metres as feet, rounded to the nearest `step` feet.
export const feetRounded = (metres, step) => Math.round((metres * FEET_PER_METRE) / step) * step;

// "about 350 feet" under a tenth of a mile (to the nearest 10), otherwise "about 0.4 miles".
// Rounded on purpose: a phone's position is rarely better than a few metres.
export function distanceWords(metres) {
  if (!Number.isFinite(metres) || metres < 0) return "an unknown distance";
  if (metres < MILE / 10) return `about ${Math.max(10, feetRounded(metres, 10))} feet`;
  const miles = Math.round((metres / MILE) * 10) / 10;
  return `about ${miles} ${miles === 1 ? "mile" : "miles"}`;
}
