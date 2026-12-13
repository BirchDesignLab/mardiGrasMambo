// The one place metres become words. Rule (issue 251): anything a person reads is in feet and
// miles, never metres or kilometres. Code keeps metres inside (data, limits, the stored cell);
// only the words change, and they all come from here. Pure and browser-safe.

export const FEET_PER_METRE = 3.28084;
const MILE = 1609.344;

// Metres as feet, rounded to the nearest `step` feet.
export const feetRounded = (metres, step) => Math.round((metres * FEET_PER_METRE) / step) * step;

// A measured length as plain feet for a developer's console and messages, no "about": "330 feet".
export const feetWords = (metres) => `${feetRounded(metres, 10).toLocaleString("en-US")} feet`;

// Closer than this to a line (about 10 feet), a position is on it as far as a phone can tell.
export const ON_LINE_METRES = 3;

// "on the route", or "about 350 feet from the route": a distance from a line, in words.
export const fromRouteWords = (metres, line = "route") => (metres < ON_LINE_METRES ? `on the ${line}` : `${distanceWords(metres)} from the ${line}`);

// Steps a walking distance reads sensibly in. Rounded on purpose: a phone's position is rarely
// better than a few metres.
//   under 200 feet: nearest 10 feet ("about 130 feet")
//   up to 1,000 feet: nearest 50 feet ("about 450 feet")
//   up to a mile: nearest twentieth of a mile ("about 0.35 miles")
//   a mile and more: nearest tenth ("about 2.5 miles")
const THOUSAND_FEET = 1000 / FEET_PER_METRE;
const NEAR_FEET = 200 / FEET_PER_METRE;

export function distanceWords(metres) {
  if (!Number.isFinite(metres) || metres < 0) return "an unknown distance";
  if (metres < THOUSAND_FEET) {
    const feet = metres < NEAR_FEET ? Math.max(10, feetRounded(metres, 10)) : feetRounded(metres, 50);
    return `about ${feet.toLocaleString("en-US")} feet`;
  }
  const miles = metres < MILE ? Math.round((metres / MILE) * 20) / 20 : Math.round((metres / MILE) * 10) / 10;
  return `about ${miles} ${miles === 1 ? "mile" : "miles"}`;
}
