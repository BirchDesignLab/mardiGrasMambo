// The phone's routes file carries each line as one short string instead of a list of number pairs:
// positions at 5 decimals, each one written as its step from the one before, in the encoded
// polyline alphabet (63 to 126). Lossless at 5 decimals, so the decoded file is exactly the
// file the build wrote before (lib/slim-routes.mjs, positions rounded to 5 decimals). Pure and
// browser-safe; the build encodes, the page decodes as it loads a region.
//
// Encoded: a route's geometry coordinates (a LineString's line, a MultiLineString's lines), its
// boxed-in streets, and where its lots and seats are. Closures stay as they are.
//   boxedIn.streets  one string, a space between streets, in steps of GRID from the route's first point on
//   lots.list        [positions, tens of metres, and what else a lot has (0 for nothing) when any has more]
//   sitDown.at       the places' positions, then the benches'; a bench is left as its leg's number
// Anything these forms cannot hold exactly is sent written out, and decodes to itself.
//
// What is the same for nearly every route or series is left out too, and put back as the page loads:
// a route's type, group, credit and "unreviewed", a series' usual fields, and a notice's region. A leg is [to, miles], and
// [to, miles, along] only when it does not run along the street the last one ended on. A notice names its
// series by their place in the list. A file with everything written out decodes to itself.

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

// Boxed-in streets are thinned to this many 5-decimal steps (lib/slim-routes.mjs).
export const GRID = 2;
const originOf = (geometry) => {
  const first = geometry?.type === "LineString" ? geometry.coordinates[0] : null;
  return first ? first.map((v) => Math.round(Math.round(v * SCALE) / GRID) / SCALE) : [0, 0];
};
const shift = (line, k, [x, y]) => line.map((p) => [p[0] * k + x, p[1] * k + y]);

function encodeStreets(streets, geometry) {
  if (!streets.every((l) => Array.isArray(l) && l.length && l.flat().every((v) => Math.round(v * SCALE) % GRID === 0))) return streets.map((l) => (typeof l === "string" ? l : encodeLine(l)));
  let from = originOf(geometry);
  return streets.map((l) => {
    const line = shift(l, 1 / GRID, [0, 0]);
    const text = encodeLine(shift(line, 1, from.map((v) => -v)));
    from = line.at(-1);
    return text;
  }).join(" ");
}
function decodeStreets(streets, geometry) {
  if (typeof streets !== "string") return streets.map((l) => (typeof l === "string" ? decodeLine(l) : l));
  let from = originOf(geometry);
  return streets.split(" ").map((text) => {
    const line = shift(decodeLine(text), 1, from);
    from = line.at(-1);
    return line.map((p) => p.map((v) => Math.round(v * SCALE) * GRID / SCALE));
  });
}

function encodeLots(list) {
  if (!Array.isArray(list) || !list.length || !list.every((l) => Number.isInteger(l.metres / 10))) return list;
  const more = list.map(({ at, metres, ...rest }) => (Object.keys(rest).length ? rest : 0));
  return [encodeLine(list.map((l) => l.at)), list.map((l) => l.metres / 10), ...(more.some(Boolean) ? [more] : [])];
}
const decodeLots = (list) => (typeof list?.[0] !== "string" ? list
  : decodeLine(list[0]).map((at, i) => ({ at, metres: list[1][i] * 10, ...(list[2]?.[i] || {}) })));

function encodeSeats(seats) {
  const { places, benches, ...rest } = seats;
  if (benches?.some((b) => Object.keys(b).sort().join() !== "at,leg")) return seats;
  return { ...rest, at: encodeLine([...(places ?? []), ...(benches ?? [])].map((p) => p.at)), ...(places && { places: places.map(({ at, ...p }) => p) }), ...(benches && { benches: benches.map((b) => b.leg) }) };
}
function decodeSeats(seats) {
  if (typeof seats.at !== "string") return seats;
  const { at, places, benches, ...rest } = seats;
  const points = decodeLine(at);
  return { ...rest, ...(places && { places: places.map((p, i) => ({ ...p, at: points[i] })) }), ...(benches && { benches: benches.map((leg, i) => ({ at: points[i + (places?.length ?? 0)], leg })) }) };
}

const NOT_YET = { review: "unreviewed" };
const encodeParts = (p, geometry) => ({
  ...p,
  ...(p.boxedIn?.streets && { boxedIn: { ...without(p.boxedIn, NOT_YET), streets: encodeStreets(p.boxedIn.streets, geometry) } }),
  ...(p.lots?.list && { lots: { ...without(p.lots, NOT_YET), list: encodeLots(p.lots.list) } }),
  ...(p.sitDown && { sitDown: encodeSeats(p.sitDown) }),
});
const decodeParts = (p, geometry) => ({
  ...p,
  ...(p.boxedIn?.streets && { boxedIn: { ...NOT_YET, ...p.boxedIn, streets: decodeStreets(p.boxedIn.streets, geometry) } }),
  ...(p.lots?.list && { lots: { ...NOT_YET, ...p.lots, list: decodeLots(p.lots.list) } }),
  ...(p.sitDown && { sitDown: decodeSeats(p.sitDown) }),
});

const encodeLegs = (legs) => legs.map((l, i) => (Object.keys(l).join() !== "along,to,lengthMiles" ? l : [l.to, l.lengthMiles, ...(l.along === legs[i - 1]?.to ? [] : [l.along])]));
function decodeLegs(legs) {
  let last;
  return legs.map((l) => {
    const leg = Array.isArray(l) ? { along: l[2] ?? last, to: l[0], lengthMiles: l[1] } : l;
    last = leg.to;
    return leg;
  });
}

const CREDIT = "© OpenStreetMap contributors";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const without = (o, usual) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !(Object.hasOwn(usual, k) && same(v, usual[k]))));

const usualRoute = (group) => ({ group, attribution: CREDIT, ...NOT_YET });
const each = (routes, fn) => Object.fromEntries(Object.entries(routes ?? {}).map(([group, f]) => [group, fn(group, f)]));

// group -> feature, lines as lists of [lon, lat] -> the same, packed.
export const encodeRoutes = (routes) => each(routes, (group, f) => ({
  ...without(f, { type: "Feature" }),
  properties: { ...without(encodeParts(f.properties ?? {}, f.geometry), usualRoute(group)), ...(f.properties?.legs && { legs: encodeLegs(f.properties.legs) }) },
  geometry: without(mapLines(f.geometry, (line) => (typeof line === "string" ? line : encodeLine(line))) ?? {}, { type: "LineString" }),
}));
// The reverse. What is already written out (a file from before encoding) is left as it is.
export const decodeRoutes = (routes) => each(routes, (group, f) => {
  const geometry = mapLines({ type: "LineString", ...f.geometry }, (line) => (typeof line === "string" ? decodeLine(line) : line));
  return { type: "Feature", ...f, properties: { ...usualRoute(group), ...decodeParts(f.properties ?? {}, geometry), ...(f.properties?.legs && { legs: decodeLegs(f.properties.legs) }) }, geometry };
});

const USUAL = { was: [], kind: "parade", shape: "route", calendar: "carnival", organiser: null, tags: [], usualTime: null, follows: null, retired: null };

// "Krewe of Bacchus parade" -> krewe-of-bacchus, the id most series have: those go without it.
const idOf = (name) => name?.normalize("NFD").replace(/[\u0300-\u036f.'’]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-parade$/, "");

// One region's events.json (lib/region-split.mjs regionData) for the phone, and back. A source goes by its place in
// the list, on the phone too: the page only ever looks one up, so its id stays behind.
export function encodeEvents(given) {
  const place = new Map(Object.keys(given.sources ?? {}).map((id, i) => [id, i]));
  const data = JSON.parse(JSON.stringify(given, (k, v) => (k !== "sources" ? v : Array.isArray(v) ? v.map((id) => place.get(id) ?? id) : Object.values(v))));
  const at = new Map(data.events.map((e, i) => [e.id, i]));
  const usual = { region: data.region.id };
  return { ...data, events: data.events.map((e) => without(e, { ...USUAL, ...usual, id: idOf(e.name) })), notices: data.notices.map((n) => ({ ...without(n, usual), events: n.events.map((id) => at.get(id) ?? id) })) };
}
export function decodeEvents(data) {
  const region = data.region?.id;
  if (!region) return data;
  const events = data.events.map((e) => ({ ...USUAL, region, id: idOf(e.name), ...e }));
  return { ...data, events, notices: data.notices.map((n) => ({ region, ...n, events: n.events.map((i) => events[i]?.id ?? i) })) };
}

// The drive times between a region's towns: the towns, then each pair's miles and minutes in the order of the towns.
export function encodeDrive({ pairs }) {
  const towns = [...new Set(Object.keys(pairs).flatMap((k) => k.split("|")))].sort();
  const all = towns.flatMap((a, i) => towns.slice(i + 1).map((b) => pairs[`${a}|${b}`]));
  return { towns, miles: all.map((p) => p?.miles ?? 0), minutes: all.map((p) => p?.minutes ?? 0) };
}
export function decodeDrive(drive) {
  if (!drive?.towns) return drive;
  const pairs = {};
  let n = 0;
  drive.towns.forEach((a, i) => drive.towns.slice(i + 1).forEach((b) => {
    if (drive.miles[n]) pairs[`${a}|${b}`] = { miles: drive.miles[n], minutes: drive.minutes[n] };
    n++;
  }));
  return { pairs };
}
