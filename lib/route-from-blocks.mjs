// Route definitions from block ranges. Some route sources (the New Orleans City Council's parade
// order) write a route as streets with house-number blocks: "900 block through 1500 block of
// Napoleon Avenue", then "100 block through 4300 block of Saint Charles Avenue", and so on. This
// turns that into a definition in the data/route-defs.json shape, so tracing starts from the
// source's own words and no one reads the route off a map:
//
//   - each street's name is matched to the open data's spelling ("N Carrollton Avenue" is
//     "North Carrollton Avenue");
//   - inner turns are where one street meets the next ("along Napoleon Avenue to Saint Charles
//     Avenue");
//   - the two ends are placed from address points: where the house numbers cross into the first
//     block, or out of the last one. Each is written as the nearest corner when one is within a
//     short block, else as a point on the street.
//
// A route this cannot place returns { problem } and stays as words on the page.

const ABBR = { n: "north", s: "south", e: "east", w: "west", ave: "avenue", av: "avenue", blvd: "boulevard", dr: "drive", hwy: "highway", pkwy: "parkway", rd: "road" };

// A comparable form of a street name: lower case, no full stops, short words written out. "St" is
// "saint" at the front and "street" at the end.
export function streetKey(name) {
  const words = String(name).toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
  return words.map((w, i) => (w === "st" ? (i === 0 ? "saint" : "street") : ABBR[w] ?? w)).join(" ");
}

// The open data's spelling of a street, or null.
export function resolveStreet(name, names) {
  const key = streetKey(name);
  return [...names].find((n) => streetKey(n) === key) ?? null;
}

const R = 6371000;
export function metres([lon1, lat1], [lon2, lat2]) {
  const k = Math.PI / 180;
  const x = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k);
  const y = (lat2 - lat1) * k;
  return Math.sqrt(x * x + y * y) * R;
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// The nearest point of a set of ways to p.
export function snap(p, ways) {
  let best = null;
  for (const w of ways) {
    for (let i = 1; i < w.geometry.length; i++) {
      const a = w.geometry[i - 1];
      const b = w.geometry[i];
      const kx = Math.cos((p[1] * Math.PI) / 180);
      const dx = (b[0] - a[0]) * kx;
      const dy = b[1] - a[1];
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, (((p[0] - a[0]) * kx) * dx + (p[1] - a[1]) * dy) / len)) : 0;
      const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = metres(p, q);
      if (!best || d < best.d) best = { q, d };
    }
  }
  return best?.q ?? null;
}

// Where the house numbers on a street pass `n` (the start of block n): halfway between the last
// address below n and the first at or above it, each within a block of n; with one side only, its
// nearest address. Null when neither has one.
export function numberLine(addresses, n) {
  let below = null;
  let above = null;
  for (const a of addresses) {
    if (a.number < n && a.number >= n - 100 && (!below || a.number > below.number)) below = a;
    if (a.number >= n && a.number < n + 100 && (!above || a.number < above.number)) above = a;
  }
  if (below && above) return mid(below.at, above.at);
  // One side only (the street ends, or no one mapped the next block): the nearest address there is.
  return (above ?? below)?.at ?? null;
}

// Corners on a street: where one of its ways shares a node with a way of another named street.
export function cornersOf(street, streets) {
  const own = streets.filter((w) => w.name === street);
  const nodes = new Map();
  for (const w of own) w.nodes.forEach((id, i) => nodes.set(id, w.geometry[i]));
  const out = [];
  for (const w of streets) {
    if (!w.name || w.name === street) continue;
    w.nodes.forEach((id) => {
      if (nodes.has(id)) out.push({ cross: w.name, at: nodes.get(id) });
    });
  }
  return out;
}

const CORNER_METRES = 90;
const BLOCK_REACH = 250; // generous metres per block, for telling one town's Canal Street from another's

// How far from a turn a leg's blocks can lie.
const reachOf = (leg) => ((leg.to - leg.from) / 100 + 1) * BLOCK_REACH + 500;

// The addresses in a leg's named blocks, kept to those within reach of its turns: a region has more
// than one Canal Street.
export function legAddresses(leg, turns, ctx) {
  const reach = reachOf(leg);
  return ctx.addressesOn(leg.street).filter((a) => a.number >= leg.from && a.number < leg.to + 100 && turns.some((t) => metres(a.at, t) <= reach));
}

// Where each street meets the next. A pair can meet more than once in a region (two Canal Streets),
// so the chain of meetings that lies closest together is taken.
function turnsOf(legs, ctx) {
  const options = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const hits = cornersOf(legs[i].street, ctx.streets).filter((c) => c.cross === legs[i + 1].street).map((c) => c.at);
    if (!hits.length) return { problem: `${legs[i].street} does not meet ${legs[i + 1].street} in the open data` };
    options.push(hits);
  }
  // Cheapest chain, one meeting per turn.
  let best = options[0].map((at) => ({ cost: 0, path: [at] }));
  for (let i = 1; i < options.length; i++) {
    best = options[i].map((at) => {
      const from = best.reduce((m, b) => (b.cost + metres(b.path.at(-1), at) < m.cost + metres(m.path.at(-1), at) ? b : m));
      return { cost: from.cost + metres(from.path.at(-1), at), path: [...from.path, at] };
    });
  }
  return { turns: best.reduce((m, b) => (b.cost < m.cost ? b : m)).path };
}

// One end of a route, on `leg.street`, as far from `turn` as the named blocks go: where the house
// numbers pass the first or last block, as a corner when one is near, else as a point. A street
// with no addresses (a stadium's drive) ends at its corner farthest from the turn, within reach.
// `avoid` is the street the route turns onto there, never used as the corner's name.
function placeEnd(leg, turn, ctx, avoid) {
  const ways = ctx.streets.filter((w) => w.name === leg.street);
  const reach = reachOf(leg);
  const addrs = legAddresses({ ...leg, from: leg.from - 100, to: leg.to + 100 }, [turn], ctx);
  const corners = cornersOf(leg.street, ctx.streets).filter((c) => c.cross !== avoid && metres(c.at, turn) <= reach);
  const lines = [numberLine(addrs, leg.from), numberLine(addrs, leg.to + 100)].filter(Boolean);
  if (!lines.length) {
    const far = corners.map((c) => ({ ...c, d: metres(c.at, turn) })).filter((c) => c.d > 60).sort((a, b) => b.d - a.d)[0];
    return far ? { street: leg.street, cross: far.cross, at: far.at, guessed: true } : null;
  }
  const on = lines.map((l) => snap(l, ways)).filter(Boolean).sort((a, b) => metres(b, turn) - metres(a, turn))[0];
  if (!on) return null;
  const corner = corners.map((c) => ({ ...c, d: metres(c.at, on) })).sort((a, b) => a.d - b.d)[0];
  if (corner && corner.d <= CORNER_METRES) return { street: leg.street, cross: corner.cross, at: corner.at };
  return { street: leg.street, point: on.map((x) => Math.round(x * 1e6) / 1e6), at: on };
}

// A definition from a parsed route: { route, legs: [{ street, blocks: [[from, to]] }] }.
// ctx: { streets (the region's extract), addressesOn(street) }.
// Returns { def, legs, turns } or { problem }.
export function defFromBlocks(route, ctx, { town, year, readFrom, margin = 0.004 } = {}) {
  const names = new Set(ctx.streets.map((w) => w.name).filter(Boolean));
  const legs = [];
  for (const l of route.legs ?? []) {
    const street = resolveStreet(l.street, names);
    if (!street) return { problem: `no street named like "${l.street}" in the open data` };
    if (!l.blocks?.length) return { problem: `${l.street} has no block range` };
    // Two ranges on one street ("100 through 600, and 1200 through 1400 blocks of Basin Street")
    // are read as one run from the lowest to the highest; the checks then test every block between.
    legs.push({ street, from: Math.min(...l.blocks.flat()), to: Math.max(...l.blocks.flat()) });
  }
  if (legs.length < 2) return { problem: "fewer than two streets: no way to tell which way it runs" };
  for (let i = 1; i < legs.length; i++) if (legs[i].street === legs[i - 1].street) return { problem: `${legs[i].street} twice in a row` };

  const t = turnsOf(legs, ctx);
  if (t.problem) return { problem: t.problem };
  const { turns } = t;
  const start = placeEnd(legs[0], turns[0], ctx, legs[1].street);
  if (!start) return { problem: `nothing to place the start of ${legs[0].street} by` };
  const end = placeEnd(legs.at(-1), turns.at(-1), ctx, legs.at(-2).street);
  if (!end) return { problem: `nothing to place the end of ${legs.at(-1).street} by` };

  const defLegs = [];
  for (let i = 0; i < legs.length - 1; i++) defLegs.push({ along: legs[i].street, to: legs[i + 1].street });
  defLegs.push(end.cross ? { along: legs.at(-1).street, to: end.cross } : { along: legs.at(-1).street, point: end.point });
  // Each leg's turns, for the checks: the one before it and the one after it.
  const legTurns = legs.map((_, i) => [turns[i - 1], turns[i]].filter(Boolean));

  // The box: every placed point and every address in the named blocks, with a margin.
  const pts = [start.at, end.at, ...turns];
  legs.forEach((l, i) => {
    for (const a of legAddresses(l, legTurns[i], ctx)) pts.push(a.at);
  });
  const lats = pts.map((p) => p[1]);
  const lons = pts.map((p) => p[0]);
  const r6 = (x) => Math.round(x * 1e4) / 1e4;
  const def = {
    town,
    bbox: [r6(Math.min(...lats) - margin), r6(Math.min(...lons) - margin), r6(Math.max(...lats) + margin), r6(Math.max(...lons) + margin)],
    year,
    review: "unreviewed",
    directionKnown: true,
    start: start.cross ? { street: start.street, cross: start.cross } : { street: start.street, point: start.point },
    legs: defLegs,
    "read from": readFrom,
    note: `Written by scripts/routes-from-blocks.mjs from the source's block ranges: ${route.legs.map((l) => `${l.street} ${l.blocks.map((b) => b.join("-")).join(", ")}`).join("; ")}.`,
  };
  const guessed = [start, end].filter((e) => e.guessed).map((e) => e.street);
  if (guessed.length) def.note += ` No addresses on ${guessed.join(" or ")}: that end is its farthest corner within the named blocks' reach.`;
  return { def, legs, legTurns };
}
