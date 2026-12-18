// What the legend under the map says, and the loop test it needs. Core: the page reads it before the
// map code is loaded, so it must not import the map code. Pure.

export function isLoop(coords) {
  const a = coords[0];
  const b = coords.at(-1);
  return a[0] === b[0] && a[1] === b[1];
}

const BOXED_LEGEND = " Orange streets are boxed in while the parade runs (an estimate).";

// The legend without the orange-streets sentence, for when those streets could not be drawn.
export function dropBoxedLegend(text) {
  return String(text).split(BOXED_LEGEND).join("");
}

// What the legend under the map says. Direction is only claimed when the source shows it.
export const CLOSURE_LEGEND = " Red dashes: other streets the city posted as closed or narrowed.";

// The legend without the red-dashes sentence, for when those closures could not be drawn.
export function dropClosureLegend(text) {
  return String(text).split(CLOSURE_LEGEND).join("");
}

// The legend sentence for the parking lot squares.
export const LOTS_LEGEND = " P: parking lots in open map data (not checked).";

// The legend without the lots sentence, for when the squares could not be drawn.
export function dropLotsLegend(text) {
  return String(text).split(LOTS_LEGEND).join("");
}

export function mapLegend(feature, { closures = false } = {}) {
  const p = feature.properties ?? {};
  const loop = isLoop(feature.geometry.coordinates);
  const marks = loop ? "The green dot is where it starts and ends." : "The green dot is the start, the red dot the end.";
  const direction = p.directionKnown === false
    ? "No arrows are drawn: which way round it runs is not published."
    : "Arrows show the way it rolls.";
  const boxed = Array.isArray(p.boxedIn?.streets) && p.boxedIn.streets.length > 0 ? BOXED_LEGEND : "";
  const lots = Array.isArray(p.lots?.list) && p.lots.list.length > 0 ? LOTS_LEGEND : "";
  return `${marks} ${direction}${boxed}${closures ? CLOSURE_LEGEND : ""}${lots}`;
}
