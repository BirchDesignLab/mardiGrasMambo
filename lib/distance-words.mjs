// The one place metres become words. Rule (issue 251): anything a person reads is in feet and
// miles, never metres or kilometres. Code keeps metres inside (data, limits, the stored cell);
// only the words change, and they all come from here. Pure and browser-safe.

export const FEET_PER_METRE = 3.28084;
const MILE = 1609.344;

// "about 350 feet" under a tenth of a mile (to the nearest 10), otherwise "about 0.4 miles".
// Rounded on purpose: a phone's position is rarely better than a few metres.
export function distanceWords(metres) {
  if (metres < MILE / 10) {
    const feet = Math.max(10, Math.round((metres * FEET_PER_METRE) / 10) * 10);
    return `about ${feet} feet`;
  }
  const miles = Math.round((metres / MILE) * 10) / 10;
  return `about ${miles} ${miles === 1 ? "mile" : "miles"}`;
}
