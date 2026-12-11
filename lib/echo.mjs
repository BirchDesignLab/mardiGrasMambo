// A tourism list that only repeats the computed dates adds no evidence: it is marked like a
// projected list, so its dates are not written and do not move `checked`. Its names still match
// and seed, and its times are kept as a reading. Pure: nothing passed in is touched.
import { seasonOf, slotDate } from "./occurrences.mjs";

export const ECHO_SHARE = 0.95;
export const ECHO_MIN_ROWS = 10;

// The source's dated candidates matched to one series each, from `year` on, and whether each
// date is the one the series' slot computes.
function rowsOf(result, byId, year) {
  const out = [];
  for (const c of result.candidates ?? []) {
    const series = c.date && c.match?.id ? byId.get(c.match.id) : null;
    if (!series) continue;
    const season = seasonOf(c.date, series.calendar);
    if (year !== undefined && Number(season) < Number(year)) continue;
    out.push({ c, series, same: slotDate(series, season) === c.date });
  }
  return out;
}

const countsOf = (rows) => ({ rows: rows.length, same: rows.filter((r) => r.same).length });
const indexOf = (events) => new Map(events.map((s) => [s.id, s]));

export function echoSources(results, events, { year } = {}) {
  const byId = indexOf(events);
  const found = [];
  for (const r of results) {
    if (r.kind !== "tourism" || r.state !== "read") continue;
    if (!results.some((o) => o.id !== r.id && o.region === r.region && o.projected && !o.echo)) continue;
    const { rows, same } = countsOf(rowsOf(r, byId, year));
    if (rows >= ECHO_MIN_ROWS && same >= ECHO_SHARE * rows) found.push({ id: r.id, rows, same, share: same / rows });
  }
  return found;
}

export function markEchoes(results, echoes) {
  const ids = new Set(echoes.map((e) => e.id));
  return results.map((r) => (ids.has(r.id) ? { ...r, projected: true, echo: true } : r));
}

// Times an echo gives that differ from the series' usual time: kept as a reading for the pull
// request body, never written.
export function echoTimes(results, events) {
  const byId = indexOf(events);
  const out = [];
  for (const r of results.filter((x) => x.echo)) {
    for (const { c, series } of rowsOf(r, byId)) {
      if (!c.time || c.time === series.usualTime || /no am or pm/i.test(c.note ?? "")) continue;
      out.push({ source: r.id, id: series.id, name: series.name, date: c.date, time: c.time, usual: series.usualTime ?? null });
    }
  }
  return out;
}

// Sources the last run flagged as echoes that no longer are, with how many of their dates now
// match the computed ones. A source not read has no dates to compare.
export function echoEnded(results, events, { year, previous, echoes }) {
  const byId = indexOf(events);
  const was = new Set((previous?.rows ?? []).filter((p) => p.flags?.includes("echo")).map((p) => p.id));
  const now = new Set(echoes.map((e) => e.id));
  return results
    .filter((r) => was.has(r.id) && !now.has(r.id) && r.state === "read")
    .map((r) => {
      const { same, rows } = countsOf(rowsOf(r, byId, year));
      return { id: r.id, same, rows };
    });
}
