// The agreement rules: what a parsed fact is worth, decided the way a person would, so no one has
// to. Input is what scripts/parse-sources.mjs reads (each source with its matched candidates);
// output is the data with the changes made, and a report of every change and of everything held
// back for a person. Pure: the data passed in is not touched.
//
// The rules (issue 121, and the honesty rules in docs/data-format.md):
//   1. An organiser, city or transit source makes a date Confirmed; a tourism or news source makes
//      it Reported. A source that lays dates out from each parade's usual day (`projected`) adds
//      nothing the slot does not already give, so it never writes a date: it is only reported.
//   2. Sources that disagree: the stronger one is kept and the weaker one is written into the
//      season's note ("A news list gives ..."). Two sources of the same weight that disagree are
//      held for a person and the data is left as it is. Nothing is picked silently.
//   3. The same source read again with a new date or time means the parade moved: the new reading
//      replaces its old one.
//   4. A time is taken only from a source that gave the date, at the date's weight. A time the
//      parser read with no am or pm is not taken. Sources of the same weight that give different
//      times leave the time out and say so in the note.
//   5. A date off the parade's usual slot is written only from a Confirmed source, or when two
//      sources give it; the slot exception then says which. Otherwise it is held.
//   6. Nothing is ever removed. A parade a source leaves out is reported, not dropped. A name that
//      matches no parade is reported as a possible new parade, never added.
//   7. `checked` moves to the read date when a source the season already cites is read again and
//      still gives the same date.
import { resolveSlot } from "./carnival.mjs";
import { formatDate, formatTime } from "./view-model.mjs";

export const STRENGTH = { organiser: 3, city: 3, transit: 3, tourism: 2, news: 2 };
const CONFIRMING = 3;

export const strengthOf = (source) => (source.projected ? 1 : STRENGTH[source.kind] ?? 0);

const WHO = { organiser: "The organiser's page", city: "The city's page", transit: "The transit page", tourism: "A tourism list", news: "A news list" };
const who = (kind) => WHO[kind] ?? "A source";
const whoLower = (kind) => who(kind).replace(/^./, (c) => c.toLowerCase());

// The carnival season a date belongs to: December dates open the next year's season.
export function seasonOf(iso) {
  const [y, m] = iso.split("-").map(Number);
  return m === 12 ? y + 1 : y;
}

const sameUrl = (a, b) => String(a ?? "").replace(/\/+$/, "").toLowerCase() === String(b ?? "").replace(/\/+$/, "").toLowerCase();
const bareTime = (c) => /no am or pm/i.test(c.note ?? "");
const say = (date, time) => `${formatDate(date)}${time ? ` at ${formatTime(time)}` : ""}`;

function addNote(entry, sentence) {
  const note = entry.note ?? "";
  if (note.includes(sentence)) return false;
  entry.note = note ? `${note} ${sentence}` : sentence;
  return true;
}

// The data source id for a parsed source's page: the existing entry with the same address, or a
// new one named after the source and the season.
function sourceIdFor(data, source, season, added) {
  for (const [id, s] of Object.entries(data.sources)) if (sameUrl(s.url, source.url)) return id;
  let id = `${source.id}-${season}`;
  for (let n = 2; data.sources[id]; n++) id = `${source.id}-${season}-${n}`;
  data.sources[id] = { name: `${source.name} (${season})`, kind: source.kind, url: source.url };
  added.push(id);
  return id;
}

// Every dated, matched candidate as one fact per parade: { id, season, date, time, source, strength, candidate }.
function factsOf(results) {
  const facts = [];
  for (const r of results) {
    if (r.state && r.state !== "read") continue;
    const source = { id: r.id, name: r.name, kind: r.kind, url: r.url, projected: !!r.projected };
    for (const c of r.candidates ?? []) {
      if (!c.date) continue;
      const ids = c.match?.id ? [c.match.id] : c.match?.ids ?? [];
      for (const id of ids) {
        facts.push({ id, season: seasonOf(c.date), date: c.date, time: bareTime(c) ? null : c.time ?? null, source, strength: strengthOf(source), candidate: c });
      }
    }
  }
  return facts;
}

const normTown = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

// A candidate placed in another parade town of the same region was probably matched to the wrong
// parade.
function wrongTown(fact, parade, towns) {
  const place = normTown(fact.candidate.place);
  const city = normTown(parade.city);
  if (!place || !city || place.includes(city) || city.includes(place)) return false;
  return towns.some((t) => t !== city && (place === t || place.includes(t)));
}

export function agree({ data: input, results, read }) {
  const data = structuredClone(input);
  const changes = [];
  const held = [];
  const addedSources = [];
  const byId = new Map(data.parades.map((p) => [p.id, p]));
  const townsOf = new Map();
  for (const p of data.parades) {
    if (!townsOf.has(p.region)) townsOf.set(p.region, new Set());
    if (p.city) townsOf.get(p.region).add(normTown(p.city));
  }

  const groups = new Map();
  for (const f of factsOf(results)) {
    const parade = byId.get(f.id);
    if (!parade) continue;
    if (wrongTown(f, parade, [...townsOf.get(parade.region)])) {
      held.push({ id: f.id, season: f.season, why: `${f.source.id} puts "${f.candidate.name}" in ${f.candidate.place}, not ${parade.city}; probably another parade` });
      continue;
    }
    const key = `${f.id}|${f.season}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }

  for (const facts of groups.values()) {
    const { id, season } = facts[0];
    const parade = byId.get(id);
    const change = (what, detail) => changes.push({ id, season, what, detail });
    const hold = (why) => held.push({ id, season, why });

    const writers = facts.filter((f) => f.strength >= 2);
    if (!writers.length) continue; // only projected lists: the slot already says as much
    const top = Math.max(...writers.map((f) => f.strength));
    const strong = writers.filter((f) => f.strength === top);
      const entry = parade.years[season];
    const cited = entry ? [...entry.sources] : [];
    const cites = (f) => cited.some((sid) => sameUrl(data.sources[sid]?.url, f.source.url));

    // A source the season already cites, read again with a new date: the parade moved (rule 3).
    const moved = entry && strong.filter((f) => cites(f) && f.date !== entry.date);
    const dates = [...new Set(strong.map((f) => f.date))];
    if (dates.length > 1 && !(moved?.length && new Set(moved.map((f) => f.date)).size === 1)) {
      hold(`sources of the same weight disagree: ${strong.map((f) => `${f.source.id} gives ${f.date}`).join(", ")}`);
      continue;
    }
    const date = moved?.length ? moved[0].date : dates[0];
    const agreeing = strong.filter((f) => f.date === date);
    const status = top >= CONFIRMING ? "confirmed" : "reported";
    const entryStrength = entry ? (entry.status === "confirmed" ? CONFIRMING : 2) : 0;

    // A stronger season already written stays; a weaker source that disagrees goes in the note.
    if (entryStrength > top) {
      for (const f of agreeing) if (f.date !== entry.date && addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`)) change("note", `${f.source.id} disagrees with the confirmed date`);
      continue;
    }

    // Time from the sources that gave the date (rule 4).
    const times = [...new Set(agreeing.map((f) => f.time).filter(Boolean))];
    let time = times.length === 1 ? times[0] : null;
    const timeNote = times.length > 1 ? `Sources give ${times.map(formatTime).join(" and ")}.` : null;

    // The slot (rule 5).
    const expected = resolveSlot(parade.slot, season);
    const distinct = new Set(agreeing.map((f) => f.source.url)).size;
    let slotException = null;
    // A same-weight dispute with the written date is noted and held below, whatever the slot.
    const disputed = entry && entryStrength === top && entry.date !== date && !moved?.length;
    if (date !== expected && !disputed) {
      if (top < CONFIRMING && distinct < 2 && !(entry && entry.date === date)) {
        hold(`only ${agreeing[0].source.id} gives ${date}, off the usual slot (${expected})`);
        continue;
      }
      const givers = [...new Set(agreeing.map((f) => whoLower(f.source.kind)))];
      slotException = entry?.date === date && entry.slotException ? entry.slotException : `Off the usual day; ${givers.join(" and ")} ${distinct > 1 ? "give" : "gives"} this date.`;
    }

    const sourceIds = [...new Set(agreeing.map((f) => sourceIdFor(data, f.source, season, addedSources)))];

    if (!entry) {
      const fresh = { date, time, status, sources: sourceIds, checked: read };
      if (slotException) fresh.slotException = slotException;
      if (timeNote) fresh.note = timeNote;
      for (const f of writers) if (f.date !== date) addNote(fresh, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`);
      parade.years[season] = fresh;
      change("add", `${status} ${say(date, time)} from ${agreeing.map((f) => f.source.id).join(", ")}`);
      continue;
    }

    const prev = structuredClone(entry);
    const before = JSON.stringify(entry);
    if (entryStrength < top) {
      // Reported becomes Confirmed. The old sources stay only where they give the same date; a
      // time they gave stays only in the note (rule 4).
      const oldSources = entry.sources.filter((sid) => entry.date === date && !sourceIds.includes(sid));
      if (entry.date !== date) addNote(entry, `${who(data.sources[entry.sources[0]]?.kind)} gave ${say(entry.date, entry.time)}.`);
      else if (entry.time && entry.time !== time) addNote(entry, `${who(data.sources[entry.sources[0]]?.kind)} gives ${formatTime(entry.time)}.`);
      Object.assign(entry, { date, time, status, sources: [...sourceIds, ...oldSources], checked: read });
      change("upgrade", `${status} ${say(date, time)} from ${agreeing.map((f) => f.source.id).join(", ")}`);
    } else if (entry.date !== date) {
      if (!moved?.length) {
        // Same weight, a different source, a different date: record it and leave the date.
        for (const f of agreeing) if (addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`)) change("note", `${f.source.id} gives ${f.date}, the data has ${entry.date}`);
        hold(`${agreeing.map((f) => f.source.id).join(", ")} ${agreeing.length > 1 ? "give" : "gives"} ${date}; the data has ${entry.date} from a source of the same weight`);
        continue;
      }
      const from = entry.date;
      Object.assign(entry, { date, time, sources: sourceIds, checked: read });
      change("moved", `${from} to ${say(date, time)}, as ${agreeing.map((f) => f.source.id).join(", ")} now ${agreeing.length > 1 ? "give" : "gives"}`);
    } else {
      // Same date. More sources may now give it, and one may add or change the time.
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
      const newer = entry.sources.filter((sid) => !prev.sources.includes(sid));
      if (reread || newer.length) entry.checked = read;
      if (newer.length) change("source", `${newer.join(", ")} also ${newer.length > 1 ? "give" : "gives"} this date`);
    }
    if (slotException) entry.slotException = slotException;
    else if (entry.date === expected) delete entry.slotException;
    if (timeNote) addNote(entry, timeNote);
    for (const f of writers) if (f.date !== entry.date) addNote(entry, `${who(f.source.kind)} gives ${say(f.date, f.time)}.`);
    if (JSON.stringify(entry) !== before && !changes.some((c) => c.id === id && c.season === season)) change("checked", `read again ${read}`);
  }

  // Rule 6: what the lists leave out, and what they name that matches nothing.
  const missing = [];
  const unmatched = [];
  const ambiguous = [];
  for (const r of results) {
    if (r.state && r.state !== "read") continue;
    const seasons = new Set((r.candidates ?? []).filter((c) => c.date).map((c) => seasonOf(c.date)));
    const named = new Set((r.candidates ?? []).flatMap((c) => (c.match?.id ? [c.match.id] : c.match?.ids ?? [])));
    for (const p of data.parades) if (p.region === r.region && seasons.size && !named.has(p.id)) missing.push({ source: r.id, id: p.id });
    for (const c of r.candidates ?? []) {
      if (c.match?.ambiguous) ambiguous.push({ source: r.id, name: c.name, parades: c.match.ambiguous });
      else if (!c.match?.id && !c.match?.ids) unmatched.push({ source: r.id, name: c.name, date: c.date, time: c.time, place: c.place });
    }
  }

  return { data, changes, held, missing, unmatched, ambiguous, addedSources };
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
