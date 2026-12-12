// The one answer to "when": every occurrence of a series in a season, written or computed from its
// slot. Pure, so the page, the backend and scripts all load it.
import { addDays } from "./calendars/dates.mjs";
import { calendarFor, resolveSlot } from "./calendars/slots.mjs";

export function seasonOf(date, calendar = "carnival") {
  return calendarFor(calendar).seasonOf(date);
}

export function upcomingSeason(today, calendar) {
  return calendarFor(calendar).upcomingSeason(today);
}

const formatters = new Map();
function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }));
  }
  return formatters.get(timeZone);
}

export function today(timeZone, now = Date.now()) {
  const parts = Object.fromEntries(formatterFor(timeZone).formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Searched rather than computed from an offset, so a daylight saving change on any day, at any
// hour, in any zone still lands on the first instant of the next local day.
export function msUntilNextDay(timeZone, now) {
  const next = addDays(today(timeZone, now), 1);
  let lo = now;
  let hi = now + 2 * 86400000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (today(timeZone, mid) >= next) hi = mid;
    else lo = mid;
  }
  return hi - now;
}

export function slotDate(series, season) {
  return resolveSlot(series.slot, String(season), series.calendar);
}

export function keyOf(seriesId, date) {
  return `${seriesId}@${date}`;
}

const writtenSeason = (series, season) => series.seasons?.[season];
const hasRuns = (s) => Array.isArray(s?.runs) && s.runs.length > 0;

function written(series, season, run, index) {
  const date = run.date ?? null;
  const movedFrom = run.movedFrom ?? null;
  const state = run.state ?? "scheduled";
  return {
    key: state === "not-held" ? null : keyOf(series.id, date ?? movedFrom),
    seriesId: series.id,
    season,
    index,
    date,
    time: run.time ?? null,
    evidence: run.evidence ?? null,
    state,
    movedFrom,
    sources: [...(run.sources ?? [])],
    checked: run.checked ?? null,
    note: run.note ?? null,
    slotException: run.slotException ?? null,
    computed: false,
  };
}

function computed(series, season) {
  const date = slotDate(series, season);
  return {
    key: keyOf(series.id, date),
    seriesId: series.id,
    season,
    index: 0,
    date,
    time: series.usualTime ?? null,
    evidence: "expected",
    state: "scheduled",
    movedFrom: null,
    sources: [],
    checked: null,
    note: null,
    slotException: null,
    computed: true,
  };
}

const isRetiredIn = (series, season) => series.retired != null && season >= series.retired.since;
const dayOf = (o) => o.date ?? o.movedFrom ?? "";

export function runs(series, season) {
  const s = String(season);
  const entry = writtenSeason(series, s);
  if (hasRuns(entry)) {
    return entry.runs
      .map((run, index) => written(series, s, run, index))
      .sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : a.index - b.index));
  }
  return isRetiredIn(series, s) ? [] : [computed(series, s)];
}

export function isRolling(occurrence) {
  return occurrence.state === "scheduled" || occurrence.state === "moved";
}

// A slot can resolve just outside its own season (nearest Wednesday to Jan 1 on 2026-12-30, civil
// season 2027), so a date is looked up in its season and the seasons either side.
function seasonsAround(date, calendar) {
  const s = Number(seasonOf(date, calendar));
  return [s - 1, s, s + 1].map(String);
}

const runsAround = (series, date) => seasonsAround(date, series.calendar).flatMap((s) => runs(series, s));

export function occurrencesOn(date, events) {
  return events.flatMap((series) => runsAround(series, date).filter((o) => dayOf(o) === date));
}

export function nextRun(series, now, timeZone) {
  const day = today(timeZone, now);
  // The season before is searched too: its run can fall after today (see seasonsAround).
  const ahead = runsAround(series, day).filter((o) => isRolling(o) && o.date >= day);
  return ahead.reduce((first, o) => (first === null || o.date < first.date ? o : first), null);
}

export function routeFor(series, season) {
  return writtenSeason(series, String(season))?.route ?? series.route;
}

export function followsFor(series, season) {
  return writtenSeason(series, String(season))?.follows ?? series.follows;
}

export function seasonsOf(series) {
  return Object.keys(series.seasons ?? {}).filter((s) => hasRuns(series.seasons[s])).sort();
}

export function writtenRuns(series, season) {
  const entry = writtenSeason(series, String(season));
  return hasRuns(entry) ? structuredClone(entry.runs) : [];
}

export function allWrittenRuns(series) {
  return seasonsOf(series).flatMap((season) => writtenRuns(series, season).map((run) => ({ season, run })));
}

// Every route group the series uses: its own and each season's, a season with only a route included.
export function routeGroups(series) {
  const own = series.route?.group;
  const perSeason = Object.values(series.seasons ?? {}).map((s) => s?.route?.group);
  return [...new Set([own, ...perSeason].filter(Boolean))];
}

// [season, route] for each season that names its own route, a season with no runs included.
export function seasonRoutes(series) {
  return Object.keys(series.seasons ?? {}).sort().filter((s) => series.seasons[s]?.route).map((s) => [s, series.seasons[s].route]);
}

// [] removes the season, unless it also carries its own route or follows, which are kept. The
// seasons stay sorted by id (JavaScript sorts only integer-like keys itself).
export function withRuns(series, season, runList) {
  const s = String(season);
  const seasons = { ...series.seasons };
  const rest = { ...seasons[s] };
  delete rest.runs;
  if (runList.length === 0 && Object.keys(rest).length === 0) delete seasons[s];
  else seasons[s] = { runs: structuredClone(runList), ...rest };
  return { ...series, seasons: Object.fromEntries(Object.keys(seasons).sort().map((k) => [k, seasons[k]])) };
}

export function newestSeason(events) {
  return events.flatMap(seasonsOf).sort().at(-1) ?? null;
}

// The season the page shows: the first, from today's year, that still has an occurrence to come.
export function currentSeason(events, day) {
  const start = Number(day.slice(0, 4));
  for (let y = start; y < start + 10; y++) {
    const last = events.flatMap((series) => runs(series, String(y)).map(dayOf)).filter(Boolean).sort().at(-1);
    if (last !== undefined && last >= day) return String(y);
  }
  return String(start);
}

export function acceptsOn(series, date) {
  const found = runsAround(series, date).find((o) => isRolling(o) && o.date === date);
  return found ? found.key : null;
}
