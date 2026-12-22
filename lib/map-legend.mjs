// The words under a drawn map (site/chart.mjs): what its marks mean, in the words of the layer that is on. Pure.

export function isLoop(coords) {
  const a = coords[0];
  const b = coords.at(-1);
  return a[0] === b[0] && a[1] === b[1];
}

const LAYER_WORDS = {
  walk: "Dashed rings: about 5, 10 and 15 minutes on foot from the route, in a straight line. An estimate. Real streets take longer.",
  shut: "Red: streets the city posted as closed or narrowed. The notice gives its dates.",
  wait: "An estimate from the route order. Parades stop, bunch up and break down.",
  seats: "Dots: named parks, squares, plazas and benches in open map data, not checked.",
};

// `layer` is the layer's name, or none for the route alone. Direction is only claimed when the source shows it.
export function mapWords(feature, layer = null) {
  const p = feature.properties ?? {};
  if (layer === "parking") {
    return [p.lots?.list?.length && "P: parking lots in open map data, not checked.", p.boxedIn?.streets?.length && "Dashed streets are boxed in while the parade runs (an estimate)."].filter(Boolean).join(" ");
  }
  if (layer) return LAYER_WORDS[layer];
  if (p.directionKnown === false) return "No arrows are drawn: which way round it runs is not published.";
  return `${isLoop(feature.geometry.coordinates) ? "S is where it starts and ends." : "S is the start, F the finish."} Arrows show the way it rolls.`;
}
