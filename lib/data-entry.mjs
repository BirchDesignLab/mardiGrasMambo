// The pure parts of the entry tools (scripts/add-run.mjs, scripts/add-notice.mjs): what a region's
// season still lacks, and a run, source or notice added the way the data rules want. Runs are
// written through lib/runs-edit.mjs. Nothing passed in is touched.
import { STRENGTH } from "./agree.mjs";
import { checkData, NOTICE_KINDS, NOTICE_TEXT_MAX, SOURCE_KINDS } from "./check-data.mjs";
import { isRolling, runs, seasonOf, seasonsOf, upcomingSeason, writtenRuns } from "./occurrences.mjs";
import { ledgerText, putRun } from "./runs-edit.mjs";

const EM_DASH = String.fromCharCode(0x2014);
const PAGE_KINDS = ["organiser", "city"];
const fail = (message) => { throw new Error(message); };
// Scheme and host are case-blind; the path is not, so two pages that differ only in case stay two.
const urlKey = (u) => {
  const s = String(u ?? "").replace(/\/+$/, "");
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)(.*)$/i.exec(s);
  return m ? m[1].toLowerCase() + m[2] : s;
};
const sameUrl = (a, b) => urlKey(a) === urlKey(b);
const sourceOf = (sources, id) => (typeof id === "string" && Object.hasOwn(sources, id) ? sources[id] : undefined);

export function evidenceOf(kind) {
  if (STRENGTH[kind] === 3) return "confirmed";
  if (STRENGTH[kind] === 2) return "reported";
  return fail(`a ${kind} source gives no date evidence; dates come from organiser, city, transit, tourism or news sources`);
}

// Each series of the region with no confirmed run in the season, by its date, with the organiser and
// city pages its last written season cited. The season defaults to the one coming after `today`.
export function todo(events, { region, season, today, sources = {} }) {
  const items = [];
  for (const series of events) {
    if (series.region !== region) continue;
    const s = String(season ?? upcomingSeason(today, series.calendar));
    if (series.retired && s >= series.retired.since) continue;
    if (writtenRuns(series, s).some((r) => r.evidence === "confirmed")) continue;
    const all = runs(series, s);
    const first = all.find(isRolling) ?? all[0];
    const last = seasonsOf(series).filter((x) => x < s).at(-1);
    const cited = last === undefined ? [] : writtenRuns(series, last).flatMap((r) => r.sources).map((id) => sourceOf(sources, id));
    const pages = [...new Set(cited.filter((src) => src && PAGE_KINDS.includes(src.kind)).map((src) => src.url))];
    items.push({ id: series.id, name: series.name, place: series.place, season: s, date: first?.date ?? null, evidence: first?.evidence ?? null, pages });
  }
  const day = (i) => i.date ?? "9999";
  return items.sort((a, b) => (day(a) !== day(b) ? (day(a) < day(b) ? -1 : 1) : a.id < b.id ? -1 : 1));
}

export const todoLine = (item) =>
  `${item.date ?? "no date"} ${item.id} (${item.name}, ${item.place}), ${item.evidence}: ${item.pages.length ? item.pages.join(" ") : "no organiser page on file"}`;

// "<id>|<name>|<kind>|<publisher>|<url>", as --new-source takes it.
export function parseSourceSpec(text) {
  const parts = String(text).split("|").map((p) => p.trim());
  if (parts.length !== 5 || parts.some((p) => p === "")) fail("a new source is id|name|kind|publisher|url");
  const [id, name, kind, publisher, url] = parts;
  return { id, name, kind, publisher, url };
}

// A page already on file under another id is not added twice: its id comes back with added false.
export function addSource(sources, { id, name, kind, publisher, url }) {
  for (const [have, s] of Object.entries(sources)) {
    if (!sameUrl(s?.url, url)) continue;
    // The stored kind sets the evidence, so a page given again as another kind is refused, not quietly reused.
    for (const [field, given] of [["kind", kind], ["publisher", publisher]]) {
      if (s[field] !== given) fail(`${url} is already source ${have}, ${field} ${s[field]}, not ${given}`);
    }
    return { sources: { ...sources }, id: have, added: false };
  }
  if (Object.hasOwn(sources, id)) fail(`source ${id} already exists`);
  if (!/^[a-z0-9-]+$/.test(id ?? "")) fail(`source id ${JSON.stringify(id)} must be lowercase letters, digits and hyphens`);
  if (!SOURCE_KINDS.includes(kind)) fail(`source kind ${kind} is not one of ${SOURCE_KINDS.join(", ")}`);
  if (typeof name !== "string" || name.trim() === "") fail("a source needs a name");
  if (typeof publisher !== "string" || publisher === "") fail("a source needs a publisher");
  if (typeof url !== "string" || !url.startsWith("https://")) fail("a source url must start with https://");
  return { sources: { ...sources, [id]: { name, kind, url, publisher } }, id, added: true };
}

const joinNote = (had, note) => (note === undefined || had?.includes(note) ? had : had ? `${had} ${note}` : note);
const describe = (run) => [run.date ?? "no date", run.time].filter(Boolean).join(" ");

// `at` is the ledger time. A date already in the season gains the source; another date replaces a
// reported run (its sources gave the old date), and replaces a confirmed one only as a move from it.
export function addRun(events, sources, { series: id, date, time, evidence, source, checked, note, state, movedFrom, slotException, at, by = "add-run" }) {
  const series = events.find((s) => s.id === id);
  if (!series) fail(`unknown series ${id}`);
  const src = sourceOf(sources, source);
  if (!src) fail(`unknown source ${source}; add it with --new-source`);
  const ev = evidence ?? evidenceOf(src.kind);
  const st = state === "scheduled" ? undefined : state;
  if (st !== undefined && checked === undefined) fail(`a ${st} run needs a checked date`);
  const day = date ?? movedFrom;
  if (!day) fail("a run needs a date, or movedFrom when it has none");
  const season = seasonOf(day, series.calendar);
  const old = writtenRuns(series, season);
  const fresh = { date: date ?? null, time: time ?? null, evidence: ev, state: st, movedFrom, sources: [source], checked, note, slotException };

  let index;
  let run;
  let what;
  const same = date == null ? -1 : old.findIndex((r) => r.date === date);
  const from = st === "moved" || st === "postponed" ? old.findIndex((r) => r.date === movedFrom || (r.date === null && r.movedFrom === movedFrom)) : -1;
  if (same >= 0) {
    const had = old[same];
    index = same;
    run = {
      ...had,
      time: time === undefined ? had.time : time,
      evidence: had.evidence === "confirmed" || ev === "confirmed" ? "confirmed" : "reported",
      sources: [...new Set([...had.sources, source])],
      checked,
      note: joinNote(had.note, note),
      slotException: slotException ?? had.slotException,
    };
    if (state !== undefined) Object.assign(run, { state: st, movedFrom: st ? movedFrom ?? had.movedFrom : undefined });
    what = `${describe(run)} now cites ${source}`;
  } else if (from >= 0) {
    [index, run, what] = [from, fresh, `moved ${movedFrom} to ${describe(fresh)}`];
  } else if (old.length === 0) {
    [index, run, what] = [0, fresh, `added ${describe(fresh)}`];
  } else if (old.length === 1 && old[0].evidence !== "confirmed") {
    [index, run, what] = [0, fresh, `replaced ${describe(old[0])} with ${describe(fresh)}`];
  } else if (old.length === 1) {
    const was = old[0].date ?? old[0].movedFrom;
    fail(`${id} has a confirmed run on ${was} in ${season}; for a new date give --state moved --moved-from ${was}`);
  } else {
    fail(`${id} has ${old.length} runs in ${season} and none on ${date}; edit that season by hand`);
  }
  const out = putRun(series, season, index, run, { at, by });
  const written = writtenRuns(out.series, season)[index];
  return {
    events: events.map((s) => (s === series ? out.series : s)),
    season,
    lines: out.lines,
    change: `${id} ${season}: ${what}, ${written.evidence}, ${written.sources.join(" ")}${written.state ? `, ${written.state}` : ""}`,
  };
}

// `ids` is the ledger of ids, so a fresh id never takes one a gone notice had.
export function addNotice(notices, sources, { id, kind, region, season, events, places, time, text, sources: cited, checked }, { ids = [] } = {}) {
  if (!NOTICE_KINDS.includes(kind)) fail(`kind ${kind} is not one of ${NOTICE_KINDS.join(", ")}`);
  if (typeof text !== "string" || text.trim() === "") fail("a notice needs text");
  if (text.length > NOTICE_TEXT_MAX) fail(`text is ${text.length} characters; at most ${NOTICE_TEXT_MAX}`);
  if (text.includes(EM_DASH)) fail("text has an em dash; use a comma, a colon or a full stop");
  if (text.includes("@")) fail("text has an @ sign");
  if (!/^\d{4}$/.test(season ?? "")) fail(`season ${JSON.stringify(season)} must be four digits`);
  if (!Array.isArray(cited) || cited.length === 0) fail("a notice needs a source");
  for (const s of cited) if (!sourceOf(sources, s)) fail(`unknown source ${s}; add it with --new-source`);
  const taken = new Set([...notices.map((n) => n.id), ...ids.filter((e) => e.kind === "notice").map((e) => e.id)]);
  let nid = id;
  if (nid === undefined) {
    let k = 1;
    while (taken.has(`${region}-${kind}-${season}-${k}`)) k++;
    nid = `${region}-${kind}-${season}-${k}`;
  } else if (taken.has(nid)) fail(`notice ${nid} already exists`);
  const notice = { id: nid, kind, region, season };
  if (events !== undefined) notice.events = [...events];
  if (places !== undefined) notice.places = [...places];
  if (time !== undefined) notice.time = time;
  Object.assign(notice, { text, sources: [...cited], checked });
  return { notices: [...notices, notice], notice, change: `notice ${nid} (${kind}, ${region} ${season}): ${text}` };
}

// What the checker finds in `after` that `before` lacked. `lines` ({ season: ledger lines }) join the
// season ledgers; texts are dropped so the layout rule does not judge the files as they were read.
export function newProblems(before, after, { seasonLedgers = {}, lines = {} } = {}) {
  const key = (p) => `${p.where}: ${p.problem}`;
  const plain = (m) => ({ ...m, texts: {} });
  const had = new Set(checkData(plain(before), { seasonLedgers }).map(key));
  const ledgers = { ...seasonLedgers };
  for (const [season, added] of Object.entries(lines)) {
    const text = ledgers[season] ?? "";
    ledgers[season] = `${text}${text && !text.endsWith("\n") ? "\n" : ""}${ledgerText(added)}`;
  }
  return checkData(plain(after), { seasonLedgers: ledgers }).filter((p) => !had.has(key(p)));
}
