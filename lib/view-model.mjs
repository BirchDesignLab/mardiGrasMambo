// View model: pure functions that turn the data into what the screens show. No HTML here.
import { seasonRows, daysBetween } from "./season.mjs";
import { noticeEvents, PRIMARY_SOURCE_KINDS } from "./notices.mjs";
import { fatTuesday } from "./calendars/carnival.mjs";
import { followsFor, isRolling, routeFor, runs, seasonsOf } from "./occurrences.mjs";
import { sunInfo } from "./sun.mjs";
import { legSpans, spanText, ALONG_FIRST } from "./along.mjs";
import { PLACE_OFFERS } from "./report.mjs";
import { traced } from "./passes.mjs";
import { isLoop } from "./map-legend.mjs";
import { distanceWords, fromRouteWords } from "./distance-words.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TAG_ORDER = ["day", "night", "kids", "pets", "walking", "golf-carts", "jeeps"];

// The two labels a visitor sees. A date the data holds as "reported" (a news or tourism source
// gives it, the organiser's or city's page does not yet) is shown as Expected, its source named.
export const STATUS = {
  confirmed: { label: "Confirmed", meaning: "Read on the organizer's or the city's page." },
  expected: { label: "Expected", meaning: "Not yet confirmed on the organizer's or the city's page. Either another source gives the date, or it is worked out from the parade's usual slot." },
};
const MEANING = {
  confirmed: STATUS.confirmed.meaning,
  reported: "A news or tourism source gives this date. Not yet confirmed on the organizer's or the city's page.",
  expected: "Worked out from this parade's usual slot. Not yet published.",
};

// What a visitor sees for a data status: "reported" shows as expected.
export const shownStatus = (s) => (s === "reported" ? "expected" : s);

export const TAG_LABELS = {
  day: "Day", night: "Night", kids: "Kids", pets: "Pets",
  walking: "Walking", "golf-carts": "Golf carts", jeeps: "Jeeps",
};

export function formatDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatTime(hhmm) {
  if (hhmm === null || hhmm === undefined) return "Time not published";
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

// A source id the data does not define is left out (the data checker refuses such ids).
function linksFor(data, ids) {
  return ids.filter((id) => data.sources?.[id]).map((id) => ({ name: data.sources[id].name, url: data.sources[id].url }));
}

function whenText(daysAway) {
  if (daysAway < 0) return "Past";
  if (daysAway === 0) return "Today";
  if (daysAway === 1) return "Tomorrow";
  return `In ${daysAway} days`;
}

// The newest earlier season that rolled, and its first rolling run by date. A season not held,
// postponed or cancelled is passed over: it has no date to show, or a date that did not roll.
function lastSeasonFor(data, series, season) {
  const y = seasonsOf(series).filter((s) => s < season && runs(series, s).some(isRolling)).at(-1);
  if (y === undefined) return null;
  const e = runs(series, y).find(isRolling);
  return {
    year: Number(y),
    dateText: formatDate(e.date),
    timeText: formatTime(e.time),
    statusLabel: STATUS[shownStatus(e.evidence)].label,
    sourceLinks: linksFor(data, e.sources),
    checkedText: e.checked ? formatDate(e.checked) : null,
  };
}

// "Sat, Jan 2" and "Jan 2": a date without its year, for where the year is already said.
export const shortDate = (iso) => formatDate(iso).slice(0, -6);
const monthDay = (iso) => shortDate(iso).slice(5);

// The season at a glance, for the list's header: how many parades in how many towns, from when to
// when, and one bar per parade day placed by date (`left` in percent), Fat Tuesday marked. Null
// with no rows.
export function seasonGlance(allRows, season) {
  const rows = allRows.filter(rolls);
  if (rows.length === 0) return null;
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const first = dates[0];
  const last = dates.at(-1);
  const span = Math.max(daysBetween(first, last), 1);
  const counts = dayCounts(rows);
  const fat = fatTuesday(String(season));
  const n = rows.length;
  const towns = new Set(rows.map((r) => r.city)).size;
  return {
    summaryText: `${n} ${countWord(rows, n)} in ${towns} ${towns === 1 ? "town" : "towns"}, ${shortDate(first)} to ${shortDate(last)}.`,
    days: dates.map((d) => ({ left: Number((1 + (daysBetween(first, d) / span) * 98).toFixed(1)), count: counts[d], fat: d === fat })),
    firstText: monthDay(first),
    lastText: monthDay(last),
    fatText: fat >= first && fat <= last ? `Fat Tuesday, ${monthDay(fat)}` : null,
  };
}

// A row rolls unless its run is cancelled or postponed (rows built before states roll).
const rolls = (r) => r.rolling !== false;

// The About page's counts: the rolling rows only, so they agree with the header's season glance.
export function aboutCounts(rows) {
  const on = rows.filter(rolls);
  const counts = { total: on.length };
  for (const k of ["confirmed", "expected"]) counts[k] = on.filter((r) => shownStatus(r.status) === k).length;
  return counts;
}

// One season of the build's facts.json as a row for each region, or null.
export function factRows(facts, year, regions) {
  const counts = facts?.[year];
  return counts ? regions.filter((r) => counts[r.id]).map(({ id, name }) => {
    const [total, confirmed] = counts[id];
    return { id, name, total, confirmed, expected: total - confirmed };
  }) : null;
}

// The state of a run in words: for the time column, under the name, and on the date card.
function stateWords(row) {
  if (row.state === "cancelled") return { stateWord: "Canceled", stateLine: null, stateText: "Canceled." };
  if (row.state === "postponed") {
    return { stateWord: "Postponed", stateLine: `Was set for ${shortDate(row.movedFrom)}`, stateText: `Postponed from ${formatDate(row.movedFrom)}. No new date published yet.` };
  }
  if (row.state === "moved") return { stateWord: null, stateLine: `Moved from ${shortDate(row.movedFrom)}`, stateText: `Moved from ${formatDate(row.movedFrom)}.` };
  return { stateWord: null, stateLine: null, stateText: null };
}

// Only non-parade series need alternate labels. A civil parade is still a parade.
const eventKind = p => p.kind && p.kind !== "parade" ? { event: true } : {};
const countWord = (rows, n) => (rows.some(r => r.event) ? "event" : "parade") + (n === 1 ? "" : "s");

export function paradeRows(data, season, todayIso) {
  const s = String(season);
  const byId = new Map(data.events.map((p) => [p.id, p]));
  const ref = (p) => ({ id: p.id, name: p.name });
  const fat = fatTuesday(s);
  return seasonRows(data, s).map((row) => {
    const p = byId.get(row.id);
    const daysAway = daysBetween(todayIso, row.date);
    const route = routeFor(p, s);
    const follows = followsFor(p, s);
    // A reported date with no time stays without one, but says when the parade has rolled before.
    const historic = typeof row.time !== "string" && row.status === "reported" && typeof p.usualTime === "string"
      ? formatTime(p.usualTime) : null;
    return {
      ...row,
      ...eventKind(p),
      status: shownStatus(row.status),
      reported: row.status === "reported",
      dateText: formatDate(row.date),
      shortDateText: shortDate(row.date),
      isFatTuesday: row.date === fat,
      timeText: historic ? `Time not published (historically ${historic})` : formatTime(row.time),
      historicTimeText: historic,
      statusLabel: STATUS[shownStatus(row.status)].label,
      statusMeaning: p.kind && p.kind !== "parade" ? MEANING[row.status]?.replace("parade", "event") : MEANING[row.status],
      timeIsUsual: row.timeIsUsual === true,
      daysAway,
      whenText: whenText(daysAway),
      sourceLinks: linksFor(data, row.sources),
      checkedText: row.checked ? formatDate(row.checked) : null,
      checkedDays: row.checked ? daysBetween(row.checked, todayIso) : null,
      tags: p.tags,
      organiser: (p.organiser && data.organisers?.[p.organiser]?.name) ?? null,
      region: p.region,
      rollsBehind: follows && byId.has(follows) ? ref(byId.get(follows)) : null,
      followedBy: data.events.filter((q) => followsFor(q, s) === p.id).map(ref),
      lastSeason: row.status === "expected" ? lastSeasonFor(data, p, s) : null,
      routeGroup: route?.group ?? null,
      routeStatus: route?.status ?? null,
      routeNote: route?.note ?? "",
      rolling: isRolling(row),
      ...stateWords(row),
    };
  });
}

// The series that do not roll this season, not held or retired, as rows with no date: each says
// why, with its sources and checked date. In name order.
export function notRolling(data, season) {
  const s = String(season);
  const byId = new Map(data.events.map((p) => [p.id, p]));
  const out = [];
  for (const p of data.events) {
    const retired = p.retired != null && s >= p.retired.since ? p.retired : null;
    const notHeld = retired ? null : runs(p, s).find((o) => o.state === "not-held");
    if (!retired && !notHeld) continue;
    const route = routeFor(p, s);
    const follows = followsFor(p, s);
    const last = retired ? seasonsOf(p).filter((y) => y < retired.since && runs(p, y).some(isRolling)).at(-1) : undefined;
    const fact = retired ?? notHeld;
    out.push({
      ...eventKind(p),
      id: p.id, name: p.name, city: p.place, date: null, time: null, timeIsUsual: false, season: s, key: null, index: 0,
      state: retired ? "retired" : "not-held",
      rolling: false,
      status: notHeld ? shownStatus(notHeld.evidence) : null,
      stateWord: null,
      stateLine: null,
      stateText: retired ? `No longer rolls.${last ? ` Last rolled in ${last}.` : ""}` : `Not rolling in ${s}.`,
      note: retired ? retired.note ?? null : notHeld.note,
      sources: [...(fact.sources ?? [])],
      checked: fact.checked ?? null,
      sourceLinks: linksFor(data, fact.sources ?? []),
      checkedText: fact.checked ? formatDate(fact.checked) : null,
      tags: p.tags,
      organiser: (p.organiser && data.organisers?.[p.organiser]?.name) ?? null,
      region: p.region,
      rollsBehind: follows && byId.has(follows) ? { id: follows, name: byId.get(follows).name } : null,
      followedBy: [],
      lastSeason: null,
      routeGroup: route?.group ?? null,
      routeStatus: route?.status ?? null,
      routeNote: route?.note ?? "",
    });
  }
  return out.sort(byName);
}

// The row a parade's page shows: its next rolling run, else the one that rolled last, else its
// first row (a cancelled or postponed run). Null when the series has no row this season.
export function pageRow(rows, id) {
  const mine = rows.filter((r) => r.id === id);
  const on = mine.filter(rolls);
  return on.find((r) => r.daysAway >= 0) ?? on.at(-1) ?? mine[0] ?? null;
}

// The row a window sign is printed for: a rolling run only, so no sign gives a date that will not roll.
export function signRow(rows, id) {
  const r = pageRow(rows, id);
  return r && rolls(r) ? r : null;
}

// The first rolling row at least `minDays` away (0: today counts).
export function nextParade(rows, minDays = 0) {
  return rows.find((r) => rolls(r) && r.daysAway >= minDays) ?? null;
}

// How many other parades roll on this row's day; none for a row with no date.
export function othersOnDay(rows, row) {
  if (typeof row.date !== "string") return 0;
  return rows.filter((r) => r !== row && rolls(r) && r.date === row.date).length;
}

const hourOf = (hhmm) => Number(hhmm.slice(0, 2));
const minutesOf = (hhmm) => hourOf(hhmm) * 60 + Number(hhmm.slice(3, 5));
const byName = (a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

// How many parades roll on each date.
export function dayCounts(rows) {
  const out = {};
  for (const r of rows.filter(rolls)) out[r.date] = (out[r.date] ?? 0) + 1;
  return out;
}

// One date's parades: the ones with a roll time on an hour scale, the rest listed apart. Cancelled
// and postponed ones are `off`, a key present only when there are any.
export function dayInfo(rows, date) {
  const mine = rows.filter((r) => r.date === date && rolls(r));
  const off = rows.filter((r) => r.date === date && !rolls(r)).sort(byName);
  const towns = [...new Set(mine.map((r) => r.city))].sort((a, b) => a.localeCompare(b));
  const timedRows = mine.filter((r) => typeof r.time === "string")
    .sort((a, b) => minutesOf(a.time) - minutesOf(b.time) || byName(a, b));
  let axis = null;
  if (timedRows.length > 0) {
    const startHour = hourOf(timedRows[0].time);
    const endHour = Math.max(hourOf(timedRows.at(-1).time) + 1, startHour + 4);
    axis = { startHour, endHour };
  }
  const timed = timedRows.map((r) => ({
    ...r, position: (minutesOf(r.time) - axis.startHour * 60) / ((axis.endHour - axis.startHour) * 60),
  }));
  const n = mine.length;
  return {
    date,
    dateText: formatDate(date),
    count: n,
    towns,
    ...(mine.some(r => r.event) || off.some(r => r.event) ? { mixed: true } : {}),
    summaryText: `${n} ${countWord(mine, n)} in ${towns.length} ${towns.length === 1 ? "town" : "towns"}`,
    timed,
    untimed: mine.filter((r) => typeof r.time !== "string").sort(byName),
    axis,
    busy: n >= 2,
    ...(off.length > 0 ? { off } : {}),
  };
}

// The town a parade city names: a city written "A and B" uses A. (Same rule as the drive table's.)
const townOf = (city) => String(city).split(" and ")[0].trim();

function gapWords(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const parts = [];
  if (h > 0) parts.push(`${h} ${h === 1 ? "hour" : "hours"}`);
  if (m > 0 || h === 0) parts.push(`${m} ${m === 1 ? "minute" : "minutes"}`);
  return `${parts.join(" ")} between roll times`;
}

const DRIVE_ESTIMATE = "An estimate: parade-day traffic, closed streets and parking take longer.";

// Two parades of one day, the earlier first: their times, the gap between roll times, and the
// drive between their towns. States facts only; it never says whether both can be made.
export function doubleHeader(a, b, drive) {
  const timed = (r) => typeof r.time === "string";
  const earlier = timed(a) && (!timed(b) || minutesOf(a.time) < minutesOf(b.time)
    || (minutesOf(a.time) === minutesOf(b.time) && byName(a, b) <= 0));
  const [x, y] = earlier ? [a, b] : [b, a];
  const side = (r) => ({ id: r.id, name: r.name, town: townOf(r.city), timeText: r.timeText, timeIsUsual: r.timeIsUsual === true, statusLabel: r.statusLabel });
  const first = side(x);
  const second = side(y);
  const sameTown = first.town === second.town;
  const gapText = timed(x) && timed(y) ? gapWords(minutesOf(y.time) - minutesOf(x.time)) : null;
  const entry = sameTown ? undefined : drive?.pairs?.[[first.town, second.town].sort().join("|")];
  const driveText = entry ? `About ${entry.miles} miles, about ${entry.minutes} minutes by car with no traffic. ${DRIVE_ESTIMATE}` : null;
  return { first, second, gapText, sameTown, driveText };
}

// The pair shown before anyone chooses: the earliest two timed parades in different towns, else
// the first two timed, else none. `day` comes from dayInfo.
export function defaultPair(day) {
  const t = day.timed;
  for (let i = 0; i < t.length; i++) {
    for (let j = i + 1; j < t.length; j++) {
      if (townOf(t[i].city) !== townOf(t[j].city)) return [t[i], t[j]];
    }
  }
  return t.length >= 2 ? [t[0], t[1]] : null;
}

export function filterRows(rows, { city = null, tags = [], showPast = false } = {}) {
  return rows.filter((r) => {
    if (!showPast && r.daysAway < 0) return false;
    if (city !== null && r.city !== city) return false;
    return tags.every((t) => r.tags.includes(t));
  });
}

export function cityList(rows) {
  return [...new Set(rows.map((r) => r.city))].sort((a, b) => a.localeCompare(b));
}

export function tagList(rows) {
  const have = new Set(rows.flatMap((r) => r.tags));
  return TAG_ORDER.filter((t) => have.has(t));
}

const BOXED_MAP = "The route may box in some streets. Choose Parking on the route map to see them. If you park there, you may have to wait until streets reopen.";
const BOXED_PLAIN = "The route may box in some streets. If you park inside it, you may have to wait until streets reopen.";
const BOXED_NOTE = "Worked out from the route line and the street map. An estimate: a street may have a way out this page cannot see.";

// `hasMap`: the page has a map to show. `parking` (from parkingInfo): a closure time published
// for this season starts the boxed-in text.
function boxedInInfo(area, hasMap, parking) {
  if (!Array.isArray(area?.streets) || area.streets.length === 0) return null;
  const timed = (parking?.groups ?? []).filter((g) => g.kind === "closure").flatMap((g) => g.items)
    .filter((it) => it.lastSeasonYear === null && it.timeText);
  const closure = timed.find((it) => it.reported === false) ?? timed[0]; // a published time over a news-reported one
  const lead = !closure ? "" : closure.reported === false ? `Streets close at ${closure.timeText}. ` : `Reported: streets close at ${closure.timeText}. `;
  return {
    text: lead + (hasMap ? BOXED_MAP : BOXED_PLAIN),
    note: area.review === "unreviewed" ? `${BOXED_NOTE} Not yet checked by someone who knows the area.` : BOXED_NOTE,
  };
}

const SIT_FIRST = "From open map data, not checked: named parks, squares and plazas within about 300 feet of the route, and benches mapped beside it.";
const SIT_LAST = "The map misses some and may list some that have changed. A park on the map is not always open to the public on parade day.";
const SIT_KIND = { park: "park", square: "square", plaza: "plaza" };

// The places to sit beside a route (properties.sitDown, from scripts/build-sit-down.mjs), in words.
function sitDownInfo(p, hasMap) {
  const s = p.sitDown;
  const places = Array.isArray(s?.places) ? s.places : [];
  const benches = Array.isArray(s?.benches) ? s.benches : [];
  if (places.length === 0 && benches.length === 0) return null;
  const legName = (i) => p.legs?.[i]?.along ?? null;
  const items = places.map((pl) => {
    const where = legName(pl.leg) ? ` along ${legName(pl.leg)}` : "";
    const how = `${fromRouteWords(pl.metres)}${where}`;
    return `${pl.name}, a ${SIT_KIND[pl.kind] ?? "place"}: ${how}.`;
  });
  const perLeg = new Map();
  for (const b of benches) perLeg.set(b.leg, (perLeg.get(b.leg) ?? 0) + 1);
  for (const [leg, n] of [...perLeg].sort((a, b) => a[0] - b[0])) {
    items.push(`${n} ${n === 1 ? "bench" : "benches"}${legName(leg) ? ` along ${legName(leg)}` : ""}.`);
  }
  return { heading: "Places to sit nearby", first: SIT_FIRST, items, last: hasMap ? `${SIT_LAST} Choose Seats on the route map to see them.` : SIT_LAST };
}

const LOTS_NOTE = "From open map data, not checked. A lot may be private, full, or closed for the parade. Distances are in a straight line.";

// Distance in words, in feet and miles (lib/distance-words.mjs).
const lotDistance = (metres) => `${distanceWords(metres)} from the route`;

// The parking lots near a route (properties.lots, from scripts/build-lots.mjs), in words. Most lots
// in the open data have no name; with a map on the page those are counted and left to the P marks,
// so the words list only lots a reader can look for.
function lotsInfo(p, hasMap = false) {
  const list = Array.isArray(p.lots?.list) ? p.lots.list : [];
  if (list.length === 0) return null;
  const row = (l) => ({
    name: l.name || "Parking lot",
    distanceText: lotDistance(l.metres),
    feeText: l.fee === "yes" ? "Marked as charging a fee" : l.fee === "no" ? "Marked as free" : null,
    boxedText: l.boxedIn === true ? "Boxed in while it runs" : null,
  });
  const shown = hasMap ? list.filter((l) => l.name) : list;
  const more = list.length - shown.length;
  const lot = (n) => (n === 1 ? "1 lot" : `${n} lots`);
  const moreText = more === 0 ? null
    : shown.length === 0 ? `${lot(more)} near the route ${more === 1 ? "is" : "are"} marked P on the route map, under Parking.`
    : `${more === 1 ? "1 more lot" : `${more} more lots`} with no name ${more === 1 ? "is" : "are"} marked P on the route map, under Parking.`;
  return { rows: shown.map(row), moreText, note: p.lots.review === "developer-reviewed" ? LOTS_NOTE : `${LOTS_NOTE} Not yet checked by someone who knows the area.` };
}

const ALONG_UNKNOWN = "Distances are counted from the start. Which way round it runs is not published, so the front may reach these stretches in the other order. How fast it moves and how long it takes to pass are not published, so this page gives no times.";

// What a traced line was drawn from, by the parade's route.status. Only "map-seen" means a published
// map was looked at; "text" routes come from written descriptions, "image-reported" from a map that
// was reported but not seen. Anything else claims no map.
export function tracedFrom(status, year) {
  if (status === "map-seen") return `Traced from the ${year} published map.`;
  if (status === "image-reported") return `Traced from the route as described in ${year}. The published map was not seen.`;
  return `Traced from the route as written in ${year}, not from a published map.`;
}

export function routeInfo(row, routeFeature, season, { hasMap = false, parking = null } = {}) {
  const year = Number(season);
  if (!routeFeature) {
    const lines = [row.event ? "Schedule only." : "No route line yet. This parade shows as schedule only."];
    if (row.routeNote) lines.push(row.routeNote);
    return { kind: "none", heading: "Route", lines, legs: [], lengthText: null, boxedIn: null, sun: null, sitDown: null, lots: null };
  }
  const p = routeFeature.properties;
  const lines = [tracedFrom(row.routeStatus, p.year)];
  if (p.year < year) lines.push(`Not yet confirmed for ${year}.`);
  if (p.review === "unreviewed") lines.push("Not yet checked by someone who knows the route.");
  if (row.routeNote) lines.push(row.routeNote);
  if (p.scriptChecked) lines.push(p.scriptCheckedAgainst === "map" ? "A script checked the line against the published map." : "A script checked the line against the blocks the source names.");
  if (p.directionKnown === false) lines.push("It runs as a loop, but which way round is not published.");
  return {
    kind: "line",
    year: p.year,
    heading: "Route",
    lines,
    legs: p.legs.map((l, i) => ({ text: `Along ${l.along} to ${l.to}`, span: p.directionKnown === false ? "" : spanText(legSpans(p.legs)[i]) })),
    lengthText: `${p.lengthMiles.toFixed(2)} miles`,
    boxedIn: boxedInInfo(p.boxedIn, hasMap, parking),
    sun: sunInfo(row, routeFeature),
    along: { first: p.directionKnown === false ? ALONG_UNKNOWN : ALONG_FIRST },
    sitDown: sitDownInfo(p, hasMap),
    lots: lotsInfo(p, hasMap),
    wait: waitInfo(routeFeature, hasMap),
  };
}

const WAIT_MIN_MILES = 0.5; // shorter, and the whole route passes quickly: nothing to pick between
const WAIT_STRETCH = 0.3; // miles, at most a fifth of the route

// Where the wait is shortest and where a latecomer has the most time: the first and last stretch
// of the route, in the order it rolls. Words only, never a time. Null when the direction is not
// published or the route is short. `stretches` are [from, to] in miles, for the map bands.
export function waitStretches(feature) {
  const p = feature?.properties;
  if (!p || p.directionKnown === false || !Array.isArray(p.legs) || p.legs.length === 0) return null;
  const total = legSpans(p.legs).at(-1).to;
  if (!(total >= WAIT_MIN_MILES)) return null;
  const s = Math.min(WAIT_STRETCH, total / 5);
  // The first and last bands can be the same blocks, traveled in reverse.
  const c = feature.geometry?.coordinates;
  if (c?.length && isLoop(c)) {
    const { points, mpu } = traced(feature);
    let run = 0;
    for (let i = 1; i < c.length / 2 && String(c[i]) === String(c.at(-1 - i)); i++) {
      run += Math.hypot(points[i][0] - points[i-1][0], points[i][1] - points[i-1][1]);
      if (run * mpu >= s * 1609.344) return null;
    }
  }
  return { first: [0, s], last: [total - s, total], miles: s };
}

export function waitInfo(feature, hasMap) {
  const st = waitStretches(feature);
  if (!st) return null;
  const legs = feature.properties.legs;
  const first = legs[0];
  const last = legs.at(-1);
  const coords = feature.geometry?.coordinates;
  const loop = Array.isArray(coords) && coords.length > 1 && isLoop(coords);
  const lines = [
    `Shortest wait: the first stretch, along ${first.along} from the start (roughly the first ${st.miles.toFixed(1)} miles). The parade reaches it first, so it has passed soonest and you can leave first.`,
    `Most time if you are running late: the last stretch, along ${last.along} to ${last.to}. The parade reaches it last.`,
  ];
  if (loop) lines.push("It starts and ends near the same spot, so the two stretches sit close together: stand on the side the parade rolls out along for the shortest wait.");
  lines.push("Parades stop, bunch up and break down, so the order holds but the wait does not.");
  const mapText = "Choose Wait on the route map to see both stretches.";
  return { heading: "Shortest wait", lines, mapText: hasMap ? mapText : null };
}

const NOTICE_GROUPS = [
  { kind: "closure", heading: "Street closures" },
  { kind: "bus", heading: "Bus" },
  { kind: "tow", heading: "No parking and towing" },
];
const RULE_GROUPS = [
  { kind: "rule", heading: "Rules for parade-goers" },
  { kind: "help", heading: "Restrooms, medical help and lost children" },
];

// The season of a notice, a krewe card or a business entry, as a number.
const seasonNumber = (x) => Number(x.season);
const isPrimary = (data, n) => n.sources.some((id) => PRIMARY_SOURCE_KINDS.includes(data.sources?.[id]?.kind));

// Published closures, bus changes and tow rules for one parade. For each kind: the notices of the
// newest season up to this one. When none of those comes from a city, transit or organiser page,
// the newest older season that has one is shown after them. Earlier seasons are marked with their year.
// `closures` is the contents of data/closures.json when the page has it: closure notices that
// have a drawn shape are marked `drawn`, and `closures` on the result lists the shapes.
export function parkingInfo(data, row, season, closures = null) {
  const info = noticeGroups(data, row, Number(season), NOTICE_GROUPS);
  const shapes = closureShapes(info, closures);
  if (shapes.length === 0) return info;
  const ids = new Set(shapes.map((s) => s.id));
  for (const g of info.groups) for (const it of g.items) if (g.kind === "closure" && ids.has(it.id)) it.drawn = true;
  return { ...info, closures: { shapes, unreviewed: shapes.some((s) => s.unreviewed) } };
}

// The drawn shapes (data/closures.json) of the closure notices this parking info already shows,
// each with its notice id, sources, checked date and whether it is unreviewed. Notices without a
// shape are left out, and so are shapes whose notice the page does not show.
export function closureShapes(info, closures) {
  const drawn = closures?.closures;
  if (!drawn || typeof drawn !== "object") return [];
  const out = [];
  for (const g of info.groups) {
    if (g.kind !== "closure") continue;
    for (const it of g.items) {
      const d = Object.hasOwn(drawn, it.id) ? drawn[it.id] : null;
      const lines = Array.isArray(d?.lines) ? d.lines : [];
      const points = Array.isArray(d?.points) ? d.points : [];
      if (lines.length === 0 && points.length === 0) continue;
      out.push({ id: it.id, lines, points, sourceLinks: it.sourceLinks, checkedText: it.checkedText, unreviewed: d.review !== "developer-reviewed" });
    }
  }
  return out;
}

// What the city or organiser posts for parade-goers: conduct rules, and where to find restrooms,
// medical help and a lost child. Chosen by season the same way as closures.
export function rulesInfo(data, row, season) {
  return noticeGroups(data, row, Number(season), RULE_GROUPS);
}

// The krewe's own card for this parade: the newest one up to `year`, marked with its season when
// it is older. Null when the krewe has sent none.
export function kreweCardInfo(data, row, season) {
  const year = Number(season);
  const mine = (Array.isArray(data.kreweCards) ? data.kreweCards : []).filter((c) => c.event === row.id && seasonNumber(c) <= year);
  if (mine.length === 0) return null;
  const c = mine.reduce((a, b) => (seasonNumber(b) > seasonNumber(a) ? b : a));
  const cy = seasonNumber(c);
  const lines = [];
  if (c.theme) lines.push(["Theme", cy < year ? `${c.theme} (${cy})` : c.theme]);
  if (c.signatureThrow) lines.push(["Signature throw", c.signatureThrow]);
  if (Number.isInteger(c.floats)) lines.push(["Floats", cy < year ? `${c.floats} in ${cy}` : String(c.floats)]);
  if (c.join) lines.push(["How to join", c.join]);
  return { lines, lastSeasonYear: cy < year ? cy : null, sourceLinks: linksFor(data, c.sources), checkedText: formatDate(c.checked) };
}

const OFFER_WORDS = Object.fromEntries(PLACE_OFFERS.map((o) => [o.id, o.label]));

// Businesses that said they are open during this parade, this season only: a place goes stale.
export function placesInfo(data, row, season) {
  const year = Number(season);
  const mine = (Array.isArray(data.openDuring) ? data.openDuring : []).filter((p) => seasonNumber(p) === year && p.events?.includes(row.id));
  if (mine.length === 0) return null;
  return { year, items: mine.sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({
    name: p.name,
    where: p.where,
    offers: p.offers.map((o) => OFFER_WORDS[o]).filter(Boolean).join(", "),
    hours: p.hours ?? null,
    sourceLinks: linksFor(data, p.sources),
    checkedText: formatDate(p.checked),
  })) };
}

// What each city posts for parade-goers, for the first-timer card: per city, the posted rules
// and help lines of the newest season up to `year`, and the cities with nothing posted.
export function postedByCity(data, season) {
  const year = Number(season);
  const notices = Array.isArray(data.notices) ? data.notices : [];
  const cityOf = new Map((data.events ?? []).map((p) => [p.id, p.place]));
  const byCity = new Map();
  for (const n of notices) {
    if (!RULE_GROUPS.some((g) => g.kind === n.kind) || !(seasonNumber(n) <= year)) continue;
    for (const city of new Set(noticeEvents(n, data.events).map((id) => cityOf.get(id)).filter(Boolean))) {
      if (!byCity.has(city)) byCity.set(city, []);
      byCity.get(city).push(n);
    }
  }
  const cities = [...byCity.keys()].sort((a, b) => a.localeCompare(b)).map((city) => {
    const mine = byCity.get(city);
    const newest = Math.max(...mine.map((n) => seasonNumber(n)));
    const items = RULE_GROUPS.flatMap((g) => mine.filter((n) => seasonNumber(n) === newest && n.kind === g.kind)).map((n) => ({
      kind: n.kind,
      text: n.text,
      lastSeasonYear: seasonNumber(n) < year ? seasonNumber(n) : null,
      reported: !isPrimary(data, n),
      sourceLinks: linksFor(data, n.sources),
      checkedText: n.checked ? formatDate(n.checked) : null,
    }));
    return { city, items };
  });
  const without = [...new Set((data.events ?? []).map((p) => p.place))].filter((c) => !byCity.has(c)).sort((a, b) => a.localeCompare(b));
  return { cities, without, year };
}

function noticeGroups(data, row, year, kinds) {
  const mine = (Array.isArray(data.notices) ? data.notices : []).filter((n) => noticeEvents(n, data.events).includes(row.id));
  const groups = [];
  for (const { kind, heading } of kinds) {
    const ofKind = mine.filter((n) => n.kind === kind);
    const upTo = ofKind.filter((n) => seasonNumber(n) <= year);
    if (upTo.length === 0) continue;
    const newest = Math.max(...upTo.map((n) => seasonNumber(n)));
    let chosen = upTo.filter((n) => seasonNumber(n) === newest);
    if (!chosen.some((n) => isPrimary(data, n))) {
      const official = upTo.filter((n) => seasonNumber(n) < newest && isPrimary(data, n));
      if (official.length > 0) {
        const y = Math.max(...official.map((n) => seasonNumber(n)));
        chosen = [...chosen, ...upTo.filter((n) => seasonNumber(n) === y && isPrimary(data, n))];
      }
    }
    const items = chosen.map((n) => ({
      id: n.id,
      text: n.text,
      timeText: typeof n.time === "string" ? formatTime(n.time) : null,
      lastSeasonYear: seasonNumber(n) < year ? seasonNumber(n) : null,
      reported: !isPrimary(data, n),
      sourceLinks: linksFor(data, n.sources),
      checkedText: n.checked ? formatDate(n.checked) : null,
    }));
    groups.push({ kind, heading, items });
  }
  return { groups, empty: groups.length === 0, year };
}
