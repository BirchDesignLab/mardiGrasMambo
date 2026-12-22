// The dark map style, brought into the page's palette at build time. The basemap's dark flavour is
// plain grey; this turns its greys toward the page's purple, keeping their lightness, and lifts dim
// label text so street names read on a phone at night. Coloured layers (water, parks, places) keep
// their own colour. Pure; build side only. site/map/layers-dark.json stays as generated.

const HUE = 265; // the page's purple
const GREY = 0.08; // at or under this saturation a colour counts as grey
const TINT = 0.22; // the saturation a grey is given (scaled down for the darkest and lightest)
const LABEL_MIN = 0.62; // the least lightness for label text

function parse(c) {
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: null };
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? null : +m[4] };
  return null;
}

function toHsl({ r, g, b }) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2, d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function toHex({ h, s, l }) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
}

const ROAD_LIFT = 1.75; // roads are drawn this much lighter, so the street grid reads in the dark

// One colour. `label` is true for text-color, which is also lifted to LABEL_MIN.
export function tintColour(colour, label = false, road = false) {
  const p = parse(colour);
  if (!p || p.a !== null && p.a < 1) return colour;
  let hsl = toHsl(p);
  if (hsl.s <= GREY && hsl.l > 0 && hsl.l < 1) hsl = { h: HUE, s: TINT * Math.min(1, hsl.l / 0.1, (1 - hsl.l) / 0.1), l: hsl.l };
  if (label && hsl.l < LABEL_MIN) hsl = { ...hsl, l: LABEL_MIN };
  if (road) hsl = { ...hsl, l: Math.min(0.5, hsl.l * ROAD_LIFT) };
  return toHex(hsl);
}

const walk = (v, label, road) => typeof v === "string" ? tintColour(v, label, road)
  : Array.isArray(v) ? v.map((x) => walk(x, label, road)) : v;

// The whole layer list. Only paint colours change; layout, filters and ids stay as they are.
export function tintDark(layers) {
  return layers.map((layer) => {
    if (!layer.paint) return layer;
    const road = layer.type === "line" && /^roads_(?!rail)/.test(layer.id) && !/_casing/.test(layer.id);
    const paint = {};
    for (const [k, v] of Object.entries(layer.paint)) paint[k] = /color$/.test(k) ? walk(v, k === "text-color", road) : v;
    return { ...layer, paint };
  });
}
