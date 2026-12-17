// The phone's routes file carries each line as one short string instead of a list of number pairs:
// positions at 5 decimals, each one written as its step from the one before, in the encoded
// polyline alphabet (63 to 126). Lossless at 5 decimals, so the decoded file is exactly the
// file the build wrote before (lib/slim-routes.mjs, positions rounded to 5 decimals). Pure and
// browser-safe; the build encodes, the page decodes as it loads a region.
//
// Encoded: a route's geometry coordinates (a LineString's line, a MultiLineString's lines) and
// its boxed-in streets. Lots, places and closures stay as they are.

const SCALE = 1e5;

export function encodeLine(points) {
  let out = "";
  let px = 0, py = 0;
  for (const [x, y] of points) {
    const X = Math.round(x * SCALE), Y = Math.round(y * SCALE);
    for (let d of [X - px, Y - py]) {
      d = d < 0 ? ~(d * 2) : d * 2;
      while (d >= 0x20) {
        out += String.fromCharCode((0x20 | (d & 0x1f)) + 63);
        d = Math.floor(d / 32);
      }
      out += String.fromCharCode(d + 63);
    }
    px = X;
    py = Y;
  }
  return out;
}

export function decodeLine(text) {
  const points = [];
  let i = 0, X = 0, Y = 0;
  const next = () => {
    let d = 0, shift = 1, c;
    do {
      if (i >= text.length) throw new Error("a route line ends part way through a number");
      c = text.charCodeAt(i++) - 63;
      if (c < 0 || c > 63) throw new Error("a route line holds a character outside its alphabet");
      d += (c & 0x1f) * shift;
      shift *= 32;
    } while (c >= 0x20);
    return d % 2 ? -(d + 1) / 2 : d / 2;
  };
  while (i < text.length) {
    X += next();
    Y += next();
    points.push([X / SCALE, Y / SCALE]);
  }
  return points;
}

const mapLines = (geometry, fn) => {
  if (geometry?.type === "LineString") return { ...geometry, coordinates: fn(geometry.coordinates) };
  if (geometry?.type === "MultiLineString") return { ...geometry, coordinates: geometry.coordinates.map(fn) };
  return geometry;
};

function mapRoute(feature, fn) {
  const p = feature.properties ?? {};
  const properties = Array.isArray(p.boxedIn?.streets) ? { ...p, boxedIn: { ...p.boxedIn, streets: p.boxedIn.streets.map(fn) } } : p;
  return { ...feature, properties, geometry: mapLines(feature.geometry, fn) };
}

const each = (routes, fn) => Object.fromEntries(Object.entries(routes ?? {}).map(([group, f]) => [group, mapRoute(f, fn)]));

// group -> feature, lines as lists of [lon, lat] -> the same with lines as strings.
export const encodeRoutes = (routes) => each(routes, (line) => (typeof line === "string" ? line : encodeLine(line)));
// The reverse. A line already a list (a file from before encoding) is left as it is.
export const decodeRoutes = (routes) => each(routes, (line) => (typeof line === "string" ? decodeLine(line) : line));
