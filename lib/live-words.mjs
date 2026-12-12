// The page's sighting and live-read wording: sentences, the state words, ages and the short map label.
import { legSpans } from "./along.mjs";
import { SHOW_MS } from "./live.mjs";
import { KINDS, withoutYours } from "./sightings.mjs";

const KIND_WORD = { front: "Front", end: "End" };

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ageText(minutes) {
  const m = Math.floor(minutes);
  if (!(m >= 1)) return "just now";
  if (m < 60) return `${plural(m, "minute")} ago`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${plural(h, "hour")}${rest ? ` ${plural(rest, "minute")}` : ""} ago`;
}

export function sightingLabel(s) {
  return s.from === "link" ? "A text link says" : "You saw";
}

// The street the route is on at `miles`, or null.
function streetAt(route, miles) {
  const legs = route?.legs ?? [];
  const spans = legSpans(legs);
  let i = spans.findIndex((s) => miles <= s.to + 1e-9);
  if (i < 0) i = spans.length - 1;
  return legs[i]?.along ?? null;
}

// "about 0.8 miles along, on Howard Avenue", or on a loop or out-and-back route, where miles along
// could be either way past, "on this stretch, on Howard Avenue".
function whereText(route, miles, loop, street = true) {
  const name = street ? streetAt(route, miles) : null;
  return `${loop ? "on this stretch" : `about ${miles.toFixed(1)} miles along`}${name ? `, on ${name}` : ""}`;
}

const spotClaim = (miles, spot) => (miles >= spot.miles ? "It had passed your spot." : "It had not reached your spot yet.");
const hasSpot = (spot) => Boolean(spot) && Number.isFinite(spot.miles);

// "Front seen about 0.8 miles along, on Howard Avenue, 12 minutes ago." With a saved spot on the
// route (`spot` = { miles }), says whether it had passed it. `directionKnown` false reads as a loop.
export function sightingText(s, route, now, spot, directionKnown = true) {
  const base = `${KIND_WORD[s.kind]} seen ${whereText(route, s.miles, directionKnown === false)}, ${ageText((now - s.at) / 60000)}.`;
  if (directionKnown === false || !hasSpot(spot)) return base;
  return `${base} ${spotClaim(s.miles, spot)}`;
}

// The text message: "Front passed Howard Avenue, 6:42 pm: <link>".
export function smsText(s, route, link, timeZone) {
  const street = streetAt(route, s.miles);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(s.at).replace(/\s/g, " ").toLowerCase();
  return `${KIND_WORD[s.kind]} passed ${street ?? `about ${s.miles.toFixed(1)} miles along`}, ${time}: ${link}`;
}

// The short label on the map: "F 12m", "E 1h5m", "F now".
export function markerText(s, now) {
  const m = Math.max(0, Math.floor((now - s.at) / 60000));
  const age = m < 1 ? "now" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ""}`;
  const crowd = s.from === "crowd" && Number.isInteger(s.count) ? ` x${s.count}` : "";
  return `${s.kind === "end" ? "E" : "F"} ${age}${crowd}`;
}

// Every call has a timeout, fails quietly into these words and is never retried in a loop. Nothing
// from other people is shown without its count, its basis and its age.
export const CROWD_WORDS = {
  unreachable: "Could not reach the sightings service. Your own sightings still work.",
  odd: "The sightings service sent something this page could not read. Your own sightings still work.",
  notSent: "Could not send it to the sightings service. It is saved on this phone.",
  slowDown: "Too many sightings sent just now. It is saved on this phone; try again in a minute.",
  notToday: "The sightings service only takes sightings on the parade's date. It is saved on this phone.",
};
export const LIVE_WORDS = {
  noneYet: "No one has reported this parade yet. Most parades get no reports. Check the source for delays.",
  noRoute: "This route has no map yet, so live reports are off.",
  beforeWindow: "Live reports from people on the route show here from 90 minutes before the start.",
  paused: "Live reports are paused for this parade.",
  resting: "Live reports are resting. Everything else on this page works.",
  noSignal: "No signal. Your sighting is saved and will be sent if you get signal within 20 minutes.",
};
// A trusted reading says where it came from, by the label on the key that sent it, never a name.
export const TRUSTED_WORDS = { organiser: "From the parade's organisers", city: "From a city source", volunteer: "From a volunteer on the route" };
export const TRUSTED_DEFAULT = "From a trusted reporter";


const MAY_MOVE_MS = 15 * 60000;

// The words for one reading, from the server's age plus the seconds since the answer came, measured
// on the phone's own clock. Readings over 45 minutes old go under "Last report", without a headline.
// `own` is this phone's kept list: your sent readings are taken out of the count.
export function readingLines({ answer, receivedAt, now, route, spot, loop, own = [] }) {
  const items = [];
  const last = [];
  for (const kind of KINDS) {
    const r = answer?.[kind];
    if (!r) continue;
    const age = r.age + Math.max(0, Math.floor((now - receivedAt) / 1000));
    const at = now - age * 1000;
    let { count, basis } = r;
    if (basis !== "trusted") {
      const left = withoutYours([{ kind, miles: r.miles, at, count }], own);
      if (left.length === 0) continue;
      count = left[0].count;
      if (count === 1) basis = "single";
    }
    if (age * 1000 > SHOW_MS) {
      last.push({ kind, text: `${KIND_WORD[kind]} ${whereText(route, r.miles, loop, false)}, ${ageText(age / 60)}.` });
      continue;
    }
    const lead = basis === "trusted" ? TRUSTED_WORDS[r.label] ?? TRUSTED_DEFAULT : basis === "single" ? "1 report, not confirmed" : `${count} reports`;
    const words = [`${lead}: ${kind} ${whereText(route, r.miles, loop)}, ${ageText(age / 60)}.`];
    if (basis !== "single" && !loop && hasSpot(spot)) words.push(spotClaim(r.miles, spot));
    const old = age * 1000 >= MAY_MOVE_MS;
    if (old) words.push("It may have moved since.");
    items.push({ kind, miles: r.miles, at, count, text: words.join(" "), muted: basis === "single" || old });
  }
  return { items, last };
}
