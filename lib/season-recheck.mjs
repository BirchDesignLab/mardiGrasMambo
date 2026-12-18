// The season data run's second robot reading: a run no parser covered is rechecked when a page it
// cites still names its date for this season, using the source watcher's matcher
// (lib/source-watch.mjs compareParade). Only `checked` moves, never a date, a time or a note.
//
// Never moves `checked` on a page that could not be read, a file, a page that does not name the
// parade or its date, a page that names the date beside another date near the parade, a projected source, or mardigrasneworleans.com (its dates are projections).
// A page that names another year's weekday for the date does not count (the matcher skips it).
// Pure apart from the pages handed in: scripts/season-data-pr.mjs reads them.
import { daysBetween } from "./calendars/dates.mjs";
import { flat } from "./data-files.mjs";
import { isRolling, writtenRuns } from "./occurrences.mjs";
import { recheck } from "./runs-edit.mjs";
import { compareParade, extractFacts, sourceParades, sourceSeason } from "./source-watch.mjs";

const NEVER_HOSTS = /(^|\.)mardigrasneworleans\.com$/i;

const sameUrl = (a, b) => String(a ?? "").replace(/\/+$/, "").toLowerCase() === String(b ?? "").replace(/\/+$/, "").toLowerCase();

// A page this source gives that is worth reading: it has an address, is not from a projected
// publisher and is not on a projection site; a source keyed with another season speaks for that one.
// `projected` is the addresses of the pages the season run treats as projected: a list that lays
// dates out from usual days, or only repeats the computed ones (lib/echo.mjs), whose dates are never evidence.
export function readableSource(data, id, season, projected = []) {
  const s = data.sources[id];
  if (!s?.url) return false;
  if (data.publishers?.[s.publisher]?.projected === true) return false;
  let host;
  try {
    host = new URL(s.url).hostname;
  } catch {
    return false;
  }
  if (NEVER_HOSTS.test(host) || projected.some((u) => sameUrl(u, s.url))) return false;
  const keyed = sourceSeason(id);
  return keyed === null || keyed === Number(season);
}

// The written runs of `season` a robot may recheck: a parade's rolling run with a date, checked
// before `read`, that `skip` ({ id|season } keys, runs the agreement rules changed or held) leaves
// alone. Each: { id, name, index, date, checked, sources } where `sources` are the readable pages it cites.
export function recheckTargets(model, season, { read, skip = new Set(), projected = [] }) {
  const data = flat(model);
  const out = [];
  for (const series of data.events) {
    if (series.kind !== "parade" || skip.has(`${series.id}|${season}`)) continue;
    if (series.retired && String(season) >= series.retired.since) continue;
    writtenRuns(series, season).forEach((run, index) => {
      if (!isRolling({ state: run.state ?? "scheduled" }) || !run.date || !(run.checked < read)) return;
      out.push({ id: series.id, name: series.name, place: series.place ?? null, organiser: data.organisers?.[series.organiser]?.name ?? null, index, date: run.date, checked: run.checked, sources: (run.sources ?? []).filter((id) => readableSource(data, id, season, projected)) });
    });
  }
  return out;
}

// The ids of the pages to read for these targets, once each.
export const pagesToRead = (targets) => [...new Set(targets.flatMap((t) => t.sources))];

// `pages`: { [sourceId]: { ok: true, kind: "text", text } | { ok: true, kind: "binary" } | { ok: false, error } }.
// Returns the model with `checked` moved to `read` on every run a page still dates, `moved`
// ([{ id, name, season, source, from }]) and `notRechecked` ([{ id, name, season, date, checked, days, why }],
// oldest first), the list a person reads by hand.
export function recheckByPages({ model, season, read, pages, targets, at, by }) {
  const data = flat(model);
  const cites = sourceParades(data);
  const facts = new Map();
  const factsOf = (id) => (facts.has(id) ? facts.get(id) : facts.set(id, extractFacts(pages[id].text)).get(id));
  const next = structuredClone(model);
  const moved = [];
  const notRechecked = [];
  for (const t of targets) {
    const why = [];
    let source = null;
    for (const id of t.sources) {
      const page = pages[id];
      if (!page?.ok) why.push(`${id}: page not read (${page?.error ?? "not fetched"})`);
      else if (page.kind !== "text") why.push(`${id}: a file, not read`);
      else {
        const r = compareParade({ text: page.text, facts: factsOf(id), parade: { name: t.name, organiser: t.organiser, place: t.place }, row: { date: t.date }, year: Number(season), shared: (cites.get(id)?.size ?? 0) > 1 });
        // A page that names our date beside another one near the parade (a postponement, last year's
        // date with no year) may be signalling a change: it is left for a person.
        if (r.dateMatch && !r.dates.length) {
          source = id;
          break;
        }
        why.push(r.dateMatch ? `${id}: names ${t.date} and also ${r.dates.join(", ")}` : r.found ? `${id}: no date found for ${t.date}` : `${id}: the parade's name is not on the page`);
      }
    }
    if (source) {
      const list = Object.values(next.regions).find((r) => r.events.some((s) => s.id === t.id)).events;
      const i = list.findIndex((s) => s.id === t.id);
      list[i] = recheck(list[i], season, t.index, read, { at, by }).series;
      moved.push({ id: t.id, name: t.name, season, source, from: t.checked });
    } else {
      notRechecked.push({ id: t.id, name: t.name, season, date: t.date, checked: t.checked, days: daysBetween(t.checked, read), why: why.length ? why.join("; ") : "no readable page: its sources are projected lists, files or have no address" });
    }
  }
  notRechecked.sort((a, b) => b.days - a.days || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { model: next, moved, notRechecked };
}
