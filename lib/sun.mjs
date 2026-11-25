// Sun side: for a daytime parade, which side of each street on the route has the sun behind you
// as you face the floats. Pure and browser-safe. An estimate: it ignores clouds, buildings and trees.

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const norm360 = (d) => ((d % 360) + 360) % 360;

// Sun position for a moment (a Date) and a place: altitude above the horizon and compass azimuth
// (0 is north, 90 east), in degrees. A short almanac formula, good to a fraction of a degree.
export function sunPosition(when, lat, lon) {
  const n = when.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = norm360(280.46 + 0.9856474 * n);
  const g = rad(norm360(357.528 + 0.9856003 * n));
  const lambda = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const eps = rad(23.439 - 0.0000004 * n);
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = norm360(280.46061837 + 360.98564736629 * n);
  const ha = rad(gmst + lon) - ra;
  const phi = rad(lat);
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { altitude: deg(alt), azimuth: norm360(deg(az)) };
}

// The nth Sunday (1-based) of a month, as a day of the month.
function nthSunday(year, month, nth) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (nth - 1) * 7;
}

// A Central-time date and "HH:MM" as a moment. Daylight time runs from the second Sunday of
// March to the first Sunday of November (the hour of the switch itself is ignored).
export function centralMoment(dateIso, hhmm) {
  const [y, m, d] = dateIso.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  const key = m * 100 + d;
  const dst = key >= 300 + nthSunday(y, 3, 2) && key < 1100 + nthSunday(y, 11, 1);
  return new Date(Date.UTC(y, m - 1, d, h + (dst ? 5 : 6), min));
}

const WORDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const word = (bearing) => WORDS[Math.round(norm360(bearing) / 45) % 8];

function segBearing(a, b) {
  const dx = (b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2));
  return norm360(deg(Math.atan2(dx, b[1] - a[1])));
}

const segLength = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), b[1] - a[1]);

// Each leg's main line as an axis (0 to 180 degrees, either way along the street) and how straight
// it is (1 straight, near 0 a street that turns back on itself). Legs are cut from the line by
// their share of its length; a route with no legs is one leg.
export function legAxes(coords, legs) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const len = segLength(coords[i - 1], coords[i]);
    if (len === 0) continue;
    segs.push({ mid: total + len / 2, len, bearing: segBearing(coords[i - 1], coords[i]) });
    total += len;
  }
  const shares = Array.isArray(legs) && legs.length > 0 ? legs.map((l) => Math.max(0, Number(l.lengthMiles) || 0)) : [1];
  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  const ends = [];
  let run = 0;
  for (const s of shares) ends.push((run += s) / sum * total);
  const acc = shares.map(() => ({ x: 0, y: 0, w: 0 }));
  for (const s of segs) {
    let i = ends.findIndex((e) => s.mid <= e);
    if (i < 0) i = ends.length - 1;
    acc[i].x += s.len * Math.cos(rad(2 * s.bearing));
    acc[i].y += s.len * Math.sin(rad(2 * s.bearing));
    acc[i].w += s.len;
  }
  return acc.map((a) => a.w === 0 ? null : {
    axis: norm360(deg(Math.atan2(a.y, a.x)) / 2) % 180,
    straightness: Math.hypot(a.x, a.y) / a.w,
  });
}

const ALONG = Math.sin(rad(20)); // within 20 degrees of the street's line, neither side has it behind
const BENDS = 0.6;
const LOW_SUN = 5; // degrees: lower than this, buildings and trees hide it anyway
const HOURS = [0, 1, 2];

// The side of a street (by its axis) with the sun behind you as you face the street; null when the
// sun is nearly along it. The same whichever way the floats run.
export function sunSide(axis, azimuth) {
  const s = Math.sin(rad(azimuth - axis));
  if (Math.abs(s) < ALONG) return null;
  return word(s > 0 ? axis + 90 : axis - 90);
}

const SPAN = {
  1: "at roll time; the sun is low and sets soon after",
  2: "from roll time to an hour after, when the sun gets low",
  3: "from roll time to two hours after",
};

// What the parade page shows, or null: no time, no line, or the sun is down or low at roll time.
// `row` needs date, time and timeIsUsual; `feature` is the route's line.
export function sunInfo(row, feature) {
  const coords = feature?.geometry?.coordinates;
  if (typeof row?.time !== "string" || typeof row?.date !== "string" || !Array.isArray(coords) || coords.length < 2) return null;
  const [lon, lat] = coords[0];
  const start = centralMoment(row.date, row.time);
  const suns = [];
  for (const h of HOURS) {
    const p = sunPosition(new Date(start.getTime() + h * 3600000), lat, lon);
    if (p.altitude < LOW_SUN) break;
    suns.push(p);
  }
  if (suns.length === 0) return null;
  const axes = legAxes(coords, feature.properties?.legs);
  const legs = (feature.properties?.legs?.length ? feature.properties.legs : [{ along: "the route", to: "the end" }]).map((l, i) => {
    const a = axes[i];
    const label = `Along ${l.along} to ${l.to ?? l.along}`;
    if (a === null) return { label, text: "Too short to tell." };
    if (a.straightness < BENDS) return { label, text: "This street bends, so the side changes along it." };
    const sides = [];
    for (const s of suns) {
      const w = sunSide(a.axis, s.azimuth);
      if (w !== null && sides.at(-1) !== w) sides.push(w);
    }
    if (sides.length === 0) return { label, text: "The sun is ahead of or behind the floats here: neither side has it at your back." };
    if (sides.length === 1) return { label, text: `The ${sides[0]} side.` };
    return { label, text: `The ${sides[0]} side at first, the ${sides.at(-1)} side later.` };
  });
  const lines = [`An estimate, if the sun is out: the side of each street where the sun is behind you as you face the floats, ${SPAN[suns.length]}.`];
  if (row.timeIsUsual === true) lines.push("The roll time is this parade's usual one, not yet published.");
  return {
    heading: "Sun at your back",
    lines,
    legs,
    note: "Worked out from the street's direction and the sun's position. Buildings and trees cast their own shade.",
  };
}
