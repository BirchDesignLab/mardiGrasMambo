// The agreement rules: what a parsed fact is worth, decided the way a person would, so no one has
// to. Input is the model (lib/data-files.mjs) and what scripts/parse-sources.mjs reads (each source
// with its matched candidates); output is the model with the changes made, each run written
// through lib/runs-edit.mjs with its season ledger lines, and a report of every change and of
// everything held back for a person. Pure: the model passed in is not touched.
//
// The rules (issue 121, and the honesty rules in docs/data-format.md):
//   1. An organiser, city or transit source makes a date Confirmed; a tourism or news source makes
//      it Reported. A source that lays dates out from each parade's usual day (`projected`) adds
//      nothing the slot does not already give, so it never writes a date: it is only reported.
//   2. Sources that disagree: the stronger one is kept and the weaker one is written into the
//      run's note ("A news list gives ..."). Two sources of the same weight that disagree are
//      held for a person and the data is left as it is. Nothing is picked silently.
//   3. The same source read again with a new date or time means the date was corrected: the new
//      reading replaces its old one. No state is ever written here.
//   4. A time is taken only from a source that gave the date, at the date's weight. A time the
//      parser read with no am or pm is not taken. Sources of the same weight that give different
//      times leave the time out and say so in the note.
//   5. A date off the parade's usual slot is written only from a Confirmed source, or when two
//      sources give it; the slot exception then says which. Otherwise it is held.
//   6. Nothing is ever removed. A parade a source leaves out is reported, not dropped. A name that
//      matches no parade is reported as a possible new parade, never added.
//   7. `checked` moves to the read date when a source the run already cites is read again and
//      still gives the same date. That alone is no change, so it writes no ledger line.
//   8. A written state (moved, cancelled, postponed, not held) is a person's call: a reading that
//      disagrees with it is held and the run left as it is. So is a season with more than one
//      run, and a season the series is retired for.
import { addSource, appendIds } from "./data-files.mjs";
import { RUN_KEYS, putRun, recheck } from "./runs-edit.mjs";
import { seasonOf, slotDate, writtenRuns } from "./occurrences.mjs";
import { formatDate, formatTime } from "./view-model.mjs";

export const STRENGTH = { organiser: 3, city: 3, transit: 3, tourism: 2, news: 2 };
const CONFIRMING = 3;

export const strengthOf = (source) => (source.projected ? 1 : STRENGTH[source.kind] ?? 0);

const WHO = { organiser: "The organizer's page", city: "The city's page", transit: "The transit page", tourism: "A tourism list", news: "A news list" };
const who = (kind) => WHO[kind] ?? "A source";
const whoLower = (kind) => who(kind).replace(/^./, (c) => c.toLowerCase());

const sameUrl = (a, b) => String(a ?? "").replace(/\/+$/, "").toLowerCase() === String(b ?? "").replace(/\/+$/, "").toLowerCase();
const bareTime = (c) => /no am or pm/i.test(c.note ?? "");
const say = (date, time) => `${formatDate(date)}${time ? ` at ${formatTime(time)}` : ""}`;
const gives = (n) => (n > 1 ? "give" : "gives");

function addNote(entry, sentence) {
  const note = entry.note ?? "";
  if (note.includes(sentence)) return false;
  entry.note = note ? `${note} ${sentence}` : sentence;
  return true;
}

// The source id for a parsed source's page: the existing one with the same address in any region,
// or a new one named after the source and the season, added to the parser's region and the ids ledger.
function sourceIdFor(model, sources, source, season, added, read) {
  for (const [id, s] of Object.entries(sources)) if (sameUrl(s.url, source.url)) return id;
  if (!source.publisher) throw new Error(`source ${source.id} has no publisher; give it one in lib/parsers/index.mjs`);
  const taken = (id) => Object.hasOwn(sources, id) || (model.ids ?? []).some((e) => e.kind === "source" && e.id === id);
  let id = `${source.id}-${season}`;
  for (let n = 2; taken(id); n++) id = `${source.id}-${season}-${n}`;
  const entry = { name: `${source.name} (${season})`, kind: source.kind, url: source.url, publisher: source.publisher };
  addSource(model, source.region, id, entry);
  appendIds(model, [{ kind: "source", id }], read);
  sources[id] = entry;
  added.push(id);
  return id;
}

// Every dated, matched candidate as one fact per parade: { id, date, time, source, strength, candidate }.
function factsOf(results) {
  const facts = [];
  for (const r of results) {
    if (r.state && r.state !== "read") continue;
    for (const c of r.candidates ?? []) {
      if (!c.date) continue;
      const source = { id: r.id, name: r.name, kind: r.kind, url: c.pageUrl ?? r.url, region: r.region, publisher: r.publisher ?? null, projected: !!r.projected };
      const ids = c.match?.id ? [c.match.id] : c.match?.ids ?? [];
      for (const id of ids) {
        facts.push({ id, date: c.date, time: bareTime(c) ? null : c.time ?? null, source, strength: strengthOf(source), candidate: c });
      }
    }
  }
  return facts;
}

const normTown = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

// A candidate placed in another parade town of the same region was probably matched to the wrong
// parade.
function wrongTown(fact, series, towns) {
  const place = normTown(fact.candidate.place);
  const town = normTown(series.place);
  if (!place || !town || place.includes(town) || town.includes(place)) return false;
  return towns.some((t) => t !== town && (place === t || place.includes(t)));
}

// Why the readings for a season go to a person instead (rule 8), or null.
function heldByState(series, season, written, writers) {
  const giving = [...new Set(writers.map((f) => `${f.source.id} gives ${f.date}`))].join(", ");
  if (series.retired && season >= series.retired.since) return `${giving}; the data says retired since ${series.retired.since}`;
  if (written.length > 1) return `${giving}; the season has ${written.length} runs, for a person to read`;
  const run = written[0];
  if (!run?.state) return null;
  if (run.state === "moved") return writers.every((f) => f.date === run.date) ? null : `${giving}; the data says moved from ${formatDate(run.movedFrom)} to ${formatDate(run.date)}`;
  if (run.state === "cancelled") return `${giving}; the data says cancelled`;
  if (run.state === "postponed") return `${giving}; the data says postponed from ${formatDate(run.movedFrom)}`;
  return `${giving}; the data says not held in ${season}`;
}

const differing = (a, b) => RUN_KEYS.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));

export function agree({ model: input, results, read, at, by }) {
  const model = structuredClone(input);
  const ctx = { at, by };
  const changes = [];
  const held = [];
  const addedSources = [];
  const lines = {};
  const sources = Object.assign({}, ...Object.values(model.regions).map((r) => r.sources));
  const byId = new Map(Object.values(model.regions).flatMap((r) => r.events).map((s) => [s.id, s]));
  const townsOf = new Map();
  for (const s of byId.values()) {
    if (!townsOf.has(s.region)) townsOf.set(s.region, new Set());
    if (s.place) townsOf.get(s.region).add(normTown(s.place));
  }
  // The series runs-edit returns takes the old one's place in its region.
  const apply = (series, season, { series: next, lines: written }) => {
    const list = model.regions[series.region].events;
    list[list.indexOf(series)] = next;
    byId.set(series.id, next);
    if (written.length) (lines[season] ??= []).push(...written);
  };

  const groups = new Map();
  for (const f of factsOf(results)) {
    const series = byId.get(f.id);
    if (!series) continue;
    const season = seasonOf(f.date, series.calendar);
    if (wrongTown(f, series, [...townsOf.get(series.region)])) {
      held.push({ id: f.id, season, why: `${f.source.id} puts "${f.candidate.name}" in ${f.candidate.place}, not ${series.place}; probably another parade` });
      continue;
    }
    const key = `${f.id}|${season}`;
    if (!groups.has(key)) groups.set(key, { id: f.id, season, facts: [] });
    groups.get(key).facts.push(f);
  }

  for (const { id, season, facts } of groups.values()) {
    const series = byId.get(id);
    const change = (what, detail) => changes.push({ id, season, what, detail });
    const hold = (why) => held.push({ id, season, why });

    const writers = facts.filter((f) => f.strength >= 2);
    if (!writers.length) continue; // only projected lists: the slot already says as much
    const written = writtenRuns(series, season);
    const stateWhy = heldByState(series, season, written, writers);
    if (stateWhy) {
      hold(stateWhy);
      continue;
    }
    const entry = written[0];
    const original = entry && structuredClone(entry);

    // Applies the rules to the season's one run (`entry`, changed in place), or returns a new run.
    const decide = () => {
      const top = Math.max(...writers.map((f) => f.strength));
      const strong = writers.filter((f) => f.strength === top);
      const cited = entry ? [...entry.sources] : [];
      const cites = (f) => cited.some((sid) => sameUrl(sources[sid]?.url, f.source.url));

      // A source the run already cites, read again with a new date: the date was corrected (rule 3).
      const moved = entry && strong.filter((f) => cites(f) && f.date !== entry.date);
      const dates = [...new Set(strong.map((f) => f.date))];
      if (dates.length > 1 && !(moved?.length && new Set(moved.map((f) => f.date)).size === 1)) {
        hold(`sources of the same weight disagree: ${strong.map((f) => `${f.source.id} gives ${f.date}`).join(", ")}`);
        return null;
      }
      const date = moved?.length ? moved[0].date : dates[0];
      const agreeing = strong.filter((f) => f.date === date);
      const evidence = top >= CONFIRMING ? "confirmed" : "reported";
      const entryStrength = entry ? (entry.evidence === "confirmed" ? CONFIRMING : 2) : 0;

      // A stronger run already written stays; a weaker source that disagrees goes in the note.
      if (entryStrength > top) {
        for (const f of agreeing) if (f.date !== entry.date && addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`)) change("note", `${f.source.id} disagrees with the confirmed date`);
        return null;
      }

      // Time from the sources that gave the date (rule 4).
      const times = [...new Set(agreeing.map((f) => f.time).filter(Boolean))];
      const time = times.length === 1 ? times[0] : null;
      const timeNote = times.length > 1 ? `Sources give ${times.map(formatTime).join(" and ")}.` : null;

      // The slot (rule 5).
      const expected = slotDate(series, season);
      const distinct = new Set(agreeing.map((f) => f.source.url)).size;
      let slotException = null;
      // A same-weight dispute with the written date is noted and held below, whatever the slot.
      const disputed = entry && entryStrength === top && entry.date !== date && !moved?.length;
      // A moved run is judged by its movedFrom, not its new date (the checker's rule), so its
      // slot exception is a person's to write and is left as it stands.
      const wasMoved = entry?.state === "moved";
      if (date !== expected && !disputed && !wasMoved) {
        if (top < CONFIRMING && distinct < 2 && !(entry && entry.date === date)) {
          hold(`only ${agreeing[0].source.id} gives ${date}, off the usual slot (${expected})`);
          return null;
        }
        const givers = [...new Set(agreeing.map((f) => whoLower(f.source.kind)))];
        slotException = entry?.date === date && entry.slotException ? entry.slotException : `Off the usual day; ${givers.join(" and ")} ${gives(distinct)} this date.`;
      }

      const sourceIds = [...new Set(agreeing.map((f) => sourceIdFor(model, sources, f.source, season, addedSources, read)))];

      if (!entry) {
        const run = { date, time, evidence, sources: sourceIds, checked: read };
        if (slotException) run.slotException = slotException;
        if (timeNote) run.note = timeNote;
        for (const f of writers) if (f.date !== date) addNote(run, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`);
        change("add", `${evidence} ${say(date, time)} from ${agreeing.map((f) => f.source.id).join(", ")}`);
        return run;
      }

      if (entryStrength < top) {
        // Reported becomes Confirmed. The old sources stay only where they give the same date; a
        // time they gave stays only in the note (rule 4).
        const oldSources = entry.sources.filter((sid) => entry.date === date && !sourceIds.includes(sid));
        if (entry.date !== date) addNote(entry, `${who(sources[entry.sources[0]]?.kind)} gave ${say(entry.date, entry.time)}.`);
        else if (entry.time && entry.time !== time) addNote(entry, `${who(sources[entry.sources[0]]?.kind)} gives ${formatTime(entry.time)}.`);
        Object.assign(entry, { date, time, evidence, sources: [...sourceIds, ...oldSources], checked: read });
        change("upgrade", `${evidence} ${say(date, time)} from ${agreeing.map((f) => f.source.id).join(", ")}`);
      } else if (entry.date !== date) {
        if (!moved?.length) {
          // Same weight, a different source, a different date: record it and leave the date.
          for (const f of agreeing) if (addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`)) change("note", `${f.source.id} gives ${f.date}, the data has ${entry.date}`);
          hold(`${agreeing.map((f) => f.source.id).join(", ")} ${gives(agreeing.length)} ${date}; the data has ${entry.date} from a source of the same weight`);
          return null;
        }
        const from = entry.date;
        Object.assign(entry, { date, time, sources: sourceIds, checked: read });
        change("moved", `${from} to ${say(date, time)}, as ${agreeing.map((f) => f.source.id).join(", ")} now ${gives(agreeing.length)}`);
      } else {
        // Same date. More sources may now give it, and one may add or change the time.
        const had = [...entry.sources];
        for (const sid of sourceIds) if (!entry.sources.includes(sid)) entry.sources.push(sid);
        const reread = agreeing.some(cites);
        if (time && entry.time !== time) {
          const sameSourceSaysSo = agreeing.some((f) => cites(f) && f.time === time);
          if (!entry.time || sameSourceSaysSo) {
            change("time", `${entry.time ? formatTime(entry.time) : "none"} to ${formatTime(time)}`);
            entry.time = time;
          } else if (addNote(entry, `${who(agreeing.find((f) => f.time === time).source.kind)} gives ${formatTime(time)}.`)) {
            change("note", `a time of ${formatTime(time)}, the data has ${formatTime(entry.time)}`);
          }
        }
        const newer = entry.sources.filter((sid) => !had.includes(sid));
        if (reread || newer.length) entry.checked = read;
        if (newer.length) change("source", `${newer.join(", ")} also ${gives(newer.length)} this date`);
      }
      if (slotException) entry.slotException = slotException;
      else if (entry.date === expected && !wasMoved) delete entry.slotException;
      if (timeNote) addNote(entry, timeNote);
      for (const f of writers) if (f.date !== entry.date) addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`);
      return null;
    };

    const fresh = decide();
    if (fresh) apply(series, season, putRun(series, season, 0, fresh, ctx));
    else if (entry) {
      const diff = differing(original, entry);
      if (diff.length && !changes.some((c) => c.id === id && c.season === season)) change("checked", `read again ${read}`);
      if (diff.length === 1 && diff[0] === "checked") apply(series, season, recheck(series, season, 0, entry.checked, ctx));
      else if (diff.length) apply(series, season, putRun(series, season, 0, entry, ctx));
    }
  }

  // Rule 6: what the lists leave out, and what they name that matches nothing.
  const missing = [];
  const unmatched = [];
  const ambiguous = [];
  for (const r of results) {
    if (r.state && r.state !== "read") continue;
    const dated = (r.candidates ?? []).some((c) => c.date);
    const named = new Set((r.candidates ?? []).flatMap((c) => (c.match?.id ? [c.match.id] : c.match?.ids ?? [])));
    for (const s of byId.values()) if (s.region === r.region && dated && !named.has(s.id)) missing.push({ source: r.id, id: s.id });
    for (const c of r.candidates ?? []) {
      if (c.match?.ambiguous) ambiguous.push({ source: r.id, name: c.name, parades: c.match.ambiguous });
      else if (!c.match?.id && !c.match?.ids) unmatched.push({ source: r.id, name: c.name, date: c.date, time: c.time, place: c.place });
    }
  }

  return { model, changes, held, missing, unmatched, ambiguous, addedSources, lines };
}

// The report as plain lines, for the terminal and the weekly pull request.
export function agreeReport({ changes, held, missing, unmatched, ambiguous, addedSources }) {
  const out = [];
  const list = (title, items, line) => {
    if (!items.length) return;
    out.push(`${title} (${items.length})`);
    for (const i of items) out.push(`  ${line(i)}`);
    out.push("");
  };
  list("Changes", changes, (c) => `${c.id} ${c.season}: ${c.what}: ${c.detail}`);
  list("New sources", addedSources, (s) => s);
  list("Held for a person", held, (h) => `${h.id} ${h.season}: ${h.why}`);
  list("Possible new parades", unmatched, (u) => `${u.source}: ${u.name}${u.date ? `, ${u.date}` : ""}${u.time ? ` ${u.time}` : ""}${u.place ? `, ${u.place}` : ""}`);
  list("More than one parade fits", ambiguous, (a) => `${a.source}: ${a.name}: ${a.parades.join(", ")}`);
  const bySource = [...new Set(missing.map((m) => m.source))].map((source) => ({ source, ids: missing.filter((m) => m.source === source).map((m) => m.id) }));
  list("Left out by a list (nothing dropped)", bySource, (g) => `${g.source} (${g.ids.length}): ${g.ids.join(", ")}`);
  if (!out.length) out.push("Nothing to change.");
  return out.join("\n");
}
