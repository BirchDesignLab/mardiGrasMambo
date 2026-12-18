// The source watcher's logic: turn a fetched page into normalised visible text, pull the dates and
// times out of it, compare them with what the data says for a season, and write the report.
// No I/O here; scripts/watch-sources.mjs fetches the pages and keeps the snapshot.
//
// The report carries facts only (dates, times, links, hashes), never the pages' own text.
import { createHash } from "node:crypto";
import { addDays, weekdayOf } from "./calendars/dates.mjs";
import { allWrittenRuns, runs, seasonOf } from "./occurrences.mjs";
import { noticeEvents } from "./notices.mjs";

// ---------------------------------------------------------------- text

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "...", middot: " ", bull: " ", eacute: "e", copy: " " };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Visible text of an HTML page, whitespace collapsed, dashes and quotes made plain.
export function normaliseText(html) {
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<(br|p|div|li|tr|td|th|h[1-6]|section|article|header|footer)\b[^>]*>/gi, " \n ");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  s = s.replace(/[‐-―−]/g, "-").replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/[  -​  　﻿]/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

export function hashText(textOrBytes) {
  return createHash("sha256").update(textOrBytes).digest("hex").slice(0, 16);
}

// ---------------------------------------------------------------- facts

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const WEEKDAY_RE = "(sun|mon|tue|wed|thu|fri|sat)[a-z]*\\.?,?";
const NAMED_DATE = new RegExp(`\\b(?:${WEEKDAY_RE}\\s+)?${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "gi");
// "06 Feb": the month must end there, so "10 Mardi Gras" is not March 10.
const DAY_FIRST_DATE = new RegExp(`\\b(\\d{1,2})\\s+${MONTH_RE}(?![a-z])(?:\\s+(\\d{4})\\b)?`, "gi");
const NUMERIC_DATE = /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g;
const ISO_DATE = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
const TIME = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)|\b(noon)\b/gi;

const pad = (n) => String(n).padStart(2, "0");
const validDay = (y, m, d) => {
  const t = new Date(Date.UTC(y ?? 2000, m - 1, d));
  return m >= 1 && m <= 12 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

// Every date and time the text mentions, with where it sits. A date has month, day, and year
// and weekday when the page gives them.
export function extractFacts(text) {
  const dates = [];
  for (const m of text.matchAll(NAMED_DATE)) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const day = Number(m[3]);
    const year = m[4] ? Number(m[4]) : null;
    if (!validDay(year, month, day)) continue;
    // "may 5" style false hits from the verb are rare enough; "mar" needs a capital or a dot to count.
    if (/^ma[ry]$/i.test(m[2]) && m[2] === m[2].toLowerCase()) continue;
    dates.push({ month, day, year, weekday: m[1] ? m[1].slice(0, 3).toLowerCase() : null, index: m.index });
  }
  for (const m of text.matchAll(DAY_FIRST_DATE)) {
    if (/^ma[ry]$/i.test(m[2]) && m[2] === m[2].toLowerCase()) continue;
    const day = Number(m[1]);
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const year = m[3] ? Number(m[3]) : null;
    if (validDay(year, month, day)) dates.push({ month, day, year, weekday: null, index: m.index });
  }
  for (const m of text.matchAll(NUMERIC_DATE)) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (validDay(year, month, day)) dates.push({ month, day, year, weekday: null, index: m.index });
  }
  for (const m of text.matchAll(ISO_DATE)) {
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (validDay(year, month, day)) dates.push({ month, day, year, weekday: null, index: m.index });
  }
  const times = [];
  for (const m of text.matchAll(TIME)) {
    if (m[4]) {
      times.push({ time: "12:00", index: m.index });
      continue;
    }
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h < 1 || h > 12 || min > 59) continue;
    const pm = m[3][0].toLowerCase() === "p";
    if (pm && h !== 12) h += 12;
    if (!pm && h === 12) h = 0;
    times.push({ time: `${pad(h)}:${pad(min)}`, index: m.index });
  }
  dates.sort((a, b) => a.index - b.index);
  times.sort((a, b) => a.index - b.index);
  return { dates, times };
}

// The year (from the candidates) whose calendar puts that weekday on that month and day.
function yearsFitting(d, candidates) {
  return candidates.filter((y) => validDay(y, d.month, d.day) && weekdayOf(`${y}-${pad(d.month)}-${pad(d.day)}`) === d.weekday);
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = { sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };
export function formatDate(d) {
  return `${d.weekday ? `${WD[d.weekday]} ` : ""}${MONTH_SHORT[d.month - 1]} ${d.day}${d.year ? ` ${d.year}` : ""}`;
}
export function formatIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return formatDate({ year: y, month: m, day: d, weekday: weekdayOf(iso) });
}
export function formatTime(hhmm) {
  if (hhmm === null || hhmm === undefined) return "no time";
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 12 && m === 0) return "noon";
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? "am" : "pm"}`;
}

// ---------------------------------------------------------------- which page is about which parade

const STOP = new Set(["the", "of", "parade", "parades", "krewe", "and", "a", "mardi", "gras", "s", "night", "day", "annual", "mystic"]);

// Phrases that find a parade on a page that lists many: the name with the filler words taken out,
// so "Krewe of Neptune" is looked for as "neptune".
export function paradeKeys(parade) {
  const wordsOf = (s) => s.toLowerCase().replace(/[^a-z0-9' -]/g, " ").replace(/'s\b/g, "").split(/[\s-]+/).filter((w) => w && !STOP.has(w));
  const words = wordsOf(parade.name);
  const keys = new Set();
  if (words.length) keys.add(words.join(" "));
  // Pages in a town's own listings name its parades without the town ("Krewe of Barkus").
  const town = parade.place ? wordsOf(parade.place) : [];
  if (town.length && town.every((w, i) => words[i] === w) && words.length > town.length) keys.add(words.slice(town.length).join(" "));
  if (parade.organiser) {
    const o = wordsOf(parade.organiser);
    if (o.length) keys.add(o.join(" "));
  }
  return [...keys].filter((k) => k.length >= 4);
}

// Source id to the series that cite it, from every written run, a retirement and every notice.
export function sourceParades(data) {
  const map = new Map();
  const add = (sid, id) => {
    if (!map.has(sid)) map.set(sid, new Set());
    map.get(sid).add(id);
  };
  for (const e of data.events) {
    for (const { run } of allWrittenRuns(e)) for (const s of run.sources) add(s, e.id);
    for (const s of e.retired?.sources ?? []) add(s, e.id);
  }
  for (const n of data.notices ?? []) for (const s of n.sources ?? []) for (const id of noticeEvents(n, data.events)) add(s, id);
  return map;
}

// A source keyed with a season (`biloxi-2026`) speaks for that season only.
export function sourceSeason(sourceId) {
  const m = /-(\d{4})$/.exec(sourceId);
  return m ? Number(m[1]) : null;
}

const WINDOW = 300;
const lower = (s) => s.toLowerCase().replace(/'s\b/g, "").replace(/[^a-z0-9]+/g, " ");

// Index ranges of the text that are about this parade. A page only this parade cites counts whole;
// on a page many parades cite, the stretches around the parade's name. Null when the name is not found.
const FILLER_GAP = `(?:\\s+(?:${[...STOP].join("|")}))*\\s+`;

export function paradeRanges(text, parade, shared) {
  if (!shared) return [[0, text.length]];
  // Search a copy with punctuation turned to spaces, same length, so indexes line up.
  const flat = text.toLowerCase().replace(/[^a-z0-9]/g, " ");
  const ranges = [];
  for (const key of paradeKeys(parade)) {
    // Filler words the key dropped may sit between its words on the page ("Iota Mardi Gras Festival").
    const re = new RegExp(`\\b${lower(key).trim().split(" ").join(FILLER_GAP)}\\b`, "g");
    for (const m of flat.matchAll(re)) ranges.push([Math.max(0, m.index - WINDOW), Math.min(text.length, m.index + m[0].length + WINDOW)]);
  }
  return ranges.length ? ranges : null;
}

const inRanges = (i, ranges) => ranges.some(([a, b]) => i >= a && i < b);

// What one page says about one parade, against the data's row for the season: { date, time }.
// A row with no date has none to match, so every date near the name is a mismatch; a row with no
// time key (a run that is not rolling) is not compared by time.
// Returns { found: bool, dateMatch: bool, dates: [...], times: [...] } of mismatches only.
export function compareParade({ text, facts, parade, row, year, shared }) {
  const ranges = paradeRanges(text, parade, shared);
  if (!ranges) return { found: false, dateMatch: false, dates: [], times: [] };
  const [, ourMonth, ourDay] = row.date ? row.date.split("-").map(Number) : [];
  let dateMatch = false;
  const dates = new Map();
  for (const d of facts.dates) {
    if (!inRanges(d.index, ranges)) continue;
    if (d.year !== null && d.year !== year) continue; // another season's date
    if (d.year === null && (d.month > 3 && d.month < 12)) continue; // outside carnival, likely another event
    const same = d.month === ourMonth && d.day === ourDay;
    let note = null;
    if (d.year === null && d.weekday) {
      const fits = yearsFitting(d, [year - 1, year, year + 1]);
      if (!fits.includes(year)) {
        if (same) continue; // our month and day under another year's weekday: stale page, not a new date
        note = fits.length ? `weekday fits ${fits.join(" or ")}` : "weekday fits none of these seasons";
      }
    }
    if (same) {
      dateMatch = true;
      continue;
    }
    const label = formatDate(d) + (note ? ` (${note})` : "");
    dates.set(label, label);
  }
  const times = new Set();
  for (const t of facts.times) {
    if (!inRanges(t.index, ranges)) continue;
    if (row.time !== undefined && t.time !== row.time) times.add(formatTime(t.time));
  }
  return { found: true, dateMatch, dates: [...dates.values()], times: [...times].slice(0, 6) };
}

// Fingerprint of the dates a page mentions, so the report can say whether the dates moved or only
// the rest of the page did.
export function datesFingerprint(facts) {
  const set = [...new Set(facts.dates.map((d) => `${d.year ?? ""}-${d.month}-${d.day}`))].sort();
  return hashText(set.join(","));
}

// ---------------------------------------------------------------- the whole run

// One series' occurrences of a season as the rows the report compares with. A written time of
// null on a confirmed run shows the usual time, as the page does. A run that is not rolling has
// no time to compare.
function rowsFor(event, season) {
  return runs(event, season).map((o) => {
    const usual = event.usualTime ?? null;
    const usesUsual = o.computed ? usual !== null : o.time === null && o.evidence === "confirmed" && usual !== null;
    return {
      state: o.state, date: o.date, movedFrom: o.movedFrom, evidence: o.evidence,
      time: usesUsual ? usual : o.time, timeIsUsual: usesUsual,
    };
  });
}

const ROLLING = new Set(["scheduled", "moved"]);

// What each page says compared with each of a series' rows: a date or time is a mismatch only
// when it differs from every row, and the page "has" the data's date when it names any row's.
function compareRows({ text, facts, parade, rows, year, shared }) {
  const results = rows.map((row) => compareParade({
    text, facts, parade, year, shared,
    row: { date: row.date, ...(ROLLING.has(row.state) ? { time: row.time } : {}) },
  }));
  if (!results[0].found) return results[0];
  const every = (key) => results[0][key].filter((v) => results.every((r) => r[key].includes(v)));
  return { found: true, dateMatch: results.some((r) => r.dateMatch), dates: every("dates"), times: every("times") };
}

// pages: { [sourceId]: { ok: true, kind: "text", text, finalUrl } | { ok: true, kind: "binary", hash, contentType } | { ok: false, error } }
// previous: the last run's snapshot ({ sources: { id: { hash, dates } } }) or null.
// `data` is the flat model: events, notices, sources and organisers.
export function buildRun(data, season, pages, previous) {
  const seasonId = String(season);
  const year = Number(seasonId);
  const cites = sourceParades(data);
  const snapshot = { season: seasonId, sources: {} };
  const sources = [];
  for (const [id, src] of Object.entries(data.sources)) {
    const page = pages[id];
    const prev = previous?.sources?.[id] ?? null;
    const entry = { id, name: src.name, url: src.url, kind: src.kind, events: [...(cites.get(id) ?? [])] };
    if (!page || !page.ok) {
      entry.state = "failed";
      entry.error = page?.error ?? "not fetched";
      if (prev) snapshot.sources[id] = prev; // keep the last good reading
      sources.push(entry);
      continue;
    }
    let hash;
    let dates = null;
    if (page.kind === "binary") {
      hash = page.hash;
      entry.binary = true;
    } else {
      hash = hashText(page.text);
      entry.facts = extractFacts(page.text);
      entry.text = page.text;
      dates = datesFingerprint(entry.facts);
    }
    snapshot.sources[id] = dates ? { hash, dates } : { hash };
    if (!prev) entry.state = "new";
    else if (prev.hash === hash) entry.state = "same";
    else {
      entry.state = "changed";
      entry.datesChanged = dates !== null && prev.dates !== undefined ? prev.dates !== dates : null;
    }
    sources.push(entry);
  }

  // Per series: mismatches on the pages it cites that speak for this season. A series that does
  // not roll this season (retired) has no rows and is left out.
  const events = [];
  for (const event of data.events) {
    const rows = rowsFor(event, seasonId);
    if (rows.length === 0) continue;
    const parade = { name: event.name, organiser: data.organisers?.[event.organiser]?.name ?? null };
    const findings = [];
    for (const s of sources) {
      if (!s.events.includes(event.id) || !s.facts) continue;
      const ss = sourceSeason(s.id);
      if (ss !== null && ss !== year) continue;
      const r = compareRows({ text: s.text, facts: s.facts, parade, rows, year, shared: s.events.length > 1 });
      if (!r.found) continue;
      if (r.dates.length || r.times.length) findings.push({ source: s, ...r });
    }
    events.push({ event, rows, findings });
  }
  for (const s of sources) delete s.text;
  return { season: seasonId, sources, events, snapshot, firstRun: !previous };
}

// ---------------------------------------------------------------- the rain-out watch

export const WATCH_DAYS = 14;
const CANCEL_WORDS = /cancel|postpone|reschedul/g;

// A page that says the parade's name and a cancel word near it. Only a reason to look: the word may
// be about something else, so the note never says the parade is cancelled.
function mentionsCancel(text, name) {
  if (typeof text !== "string") return false;
  const ranges = paradeRanges(text, { name }, true);
  if (!ranges) return false;
  return [...text.toLowerCase().matchAll(CANCEL_WORDS)].some((m) => inRanges(m.index, ranges));
}

// The notes for data/watch.json: one per occurrence dated today to WATCH_DAYS on and per source it
// cites whose page reads differently from `snapshot` (the last run's reading). `run` is this run
// (buildRun), `pages` what it read, `notes` the file's notes so far: one whose page has not
// changed again keeps its date. A page with no earlier reading has nothing to compare, so no note.
export function watchNotes({ snapshot, run, events, today, pages = {}, notes = [] }) {
  const until = addDays(today, WATCH_DAYS);
  const kept = new Map(notes.map((n) => [`${n.key} ${n.source}`, n]));
  const urls = new Map(run.sources.map((s) => [s.id, s.url]));
  const out = new Map();
  for (const event of events) {
    const seasons = new Set([seasonOf(today, event.calendar), seasonOf(until, event.calendar)]);
    for (const o of [...seasons].flatMap((s) => runs(event, s))) {
      if (!o.key || !o.date || o.date < today || o.date > until) continue;
      for (const source of o.sources) {
        const id = `${o.key} ${source}`;
        const was = snapshot?.sources?.[source]?.hash;
        const now = run.snapshot.sources[source]?.hash;
        if (was && now && was !== now && urls.has(source)) {
          out.set(id, { key: o.key, source, url: urls.get(source), changed: today, words: mentionsCancel(pages[source]?.text, event.name) ? "cancel" : "changed" });
        } else if (kept.has(id)) out.set(id, kept.get(id));
      }
    }
  }
  return [...out.values()].sort((a, b) => (a.key !== b.key ? (a.key < b.key ? -1 : 1) : a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
}

// The notes a run builds on: the open pull request's file when there is one, else main's. The
// issue's reading moves on daily whether or not that pull request merged, so a note made on an
// earlier day lives only there.
export function baseNotes(main, pending) {
  return Array.isArray(pending?.notes) ? pending.notes : main.notes;
}

// What the workflow does with the pull request. `main` and `pending` are data/watch.json files
// (`pending` the open pull request's, or null); `generated` alone never counts.
export function watchAction({ notes, main, pending }) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (Array.isArray(pending?.notes) && same(notes, main.notes)) return "close";
  return same(notes, baseNotes(main, pending)) ? "none" : "open-or-update";
}

// What scripts/watch-sources.mjs is asked to do: { mode, file, snapshotOut }, or { error }.
export function watchMode(args) {
  const has = (name) => args.includes(name);
  const value = (name) => {
    const v = args[args.indexOf(name) + 1];
    return v === undefined || v.startsWith("--") ? null : v;
  };
  if (has("--keep-snapshot")) {
    if (has("--daily")) return { error: "--keep-snapshot runs alone, not with --daily" };
    if (!value("--keep-snapshot")) return { error: "--keep-snapshot needs a file" };
    if (!has("--github")) return { error: "--keep-snapshot keeps the issue's reading, so it needs --github" };
    return { mode: "keep", file: value("--keep-snapshot") };
  }
  if (has("--daily")) {
    const snapshotOut = has("--snapshot-out") ? value("--snapshot-out") : null;
    if (has("--snapshot-out") && !has("--github")) return { error: "--snapshot-out hands the issue's reading on, so it needs --github" };
    // The issue's reading moves only in the workflow's last step, once the pull request is safe.
    if (has("--github") && !has("--dry-run") && !snapshotOut) return { error: "--daily --github needs --snapshot-out <file>" };
    return { mode: "daily", snapshotOut };
  }
  return { mode: has("--github") ? "github" : "local" };
}

// The reading a daily run hands to the keep step, and back; null when the file is not one.
export function writeReading(run, today) {
  return JSON.stringify({ today, run });
}

export function readReading(text) {
  try {
    const parsed = JSON.parse(text);
    return typeof parsed?.today === "string" && parsed.run?.snapshot ? parsed : null;
  } catch {
    return null;
  }
}

// The pull request's body for data/watch.json: each note with its parade, date and source link.
// `data` is the flat model.
export function watchBody(notes, { data, today }) {
  const names = new Map(data.events.map((e) => [e.id, e.name]));
  const out = [`# Source watch notes, ${today}`, ""];
  out.push(`A source page cited by a parade in the next ${WATCH_DAYS} days changed. Merging puts a line on the parade's page and its row: "Its source page changed on <date>. Check it before you go." When the page also mentions a cancellation or a new date near the parade's name, the line says so. It never says a parade is cancelled: read the page, and change the data by hand if it did.`, "");
  if (!notes.length) out.push(`No parade in the next ${WATCH_DAYS} days has a source page that changed. Merging clears the notes.`);
  for (const n of notes) {
    const at = n.key.lastIndexOf("@");
    const source = data.sources[n.source];
    const name = String(source?.name ?? n.source).replace(/[[\]]/g, "");
    out.push(`- ${names.get(n.key.slice(0, at)) ?? n.key.slice(0, at)}, ${formatIso(n.key.slice(at + 1))}: [${name}](${n.url.replace(/\(/g, "%28").replace(/\)/g, "%29")}) changed on ${formatIso(n.changed)}${n.words === "cancel" ? " and now mentions a cancellation or a new date" : ""}.`);
  }
  out.push("", "Opened with the built-in token, so CI does not start by itself: close and reopen this pull request to run it.");
  return out.join("\n") + "\n";
}

// ---------------------------------------------------------------- report

export const SNAPSHOT_START = "<!-- source-watch-snapshot";
export const SNAPSHOT_END = "-->";

export function readSnapshot(body) {
  if (typeof body !== "string") return null;
  const i = body.indexOf(SNAPSHOT_START);
  if (i < 0) return null;
  const j = body.indexOf(SNAPSHOT_END, i + SNAPSHOT_START.length);
  if (j < 0) return null;
  try {
    const parsed = JSON.parse(body.slice(i + SNAPSHOT_START.length, j).trim());
    return parsed && typeof parsed === "object" && parsed.sources ? parsed : null;
  } catch {
    return null;
  }
}

// What the data holds for one run, in the words of its state.
function dataSays(row) {
  const when = `${formatTime(row.time)}${row.timeIsUsual ? " (usual time)" : ""}, ${STATUS[row.evidence] ?? row.evidence}`;
  if (row.state === "cancelled") return `Data says ${formatIso(row.date)}: cancelled in the data.`;
  if (row.state === "moved") return `Data says moved from ${formatIso(row.movedFrom)} to ${formatIso(row.date)}, ${when}.`;
  if (row.state === "postponed") return `Data says postponed from ${formatIso(row.movedFrom)}: no date in the data.`;
  if (row.state === "not-held") return "Data says not held this season: no date in the data.";
  return `Data says ${formatIso(row.date)}, ${when}.`;
}

const link = (s) => `[${s.name.replace(/[[\]]/g, "")}](${s.url})`;
const STATUS = { confirmed: "confirmed", reported: "reported", expected: "expected from the usual slot" };

// The report as Markdown. `today` is an ISO date. With `withSnapshot`, the snapshot rides along in
// a hidden comment so the next run can tell what changed.
export function reportMarkdown(run, { today, withSnapshot = false } = {}) {
  const { season, sources } = run;
  const by = (st) => sources.filter((s) => s.state === st);
  const fetched = sources.filter((s) => s.state !== "failed").length;
  const failed = by("failed");
  const changed = by("changed");
  const fresh = by("new");
  const flagged = run.events.filter((p) => p.findings.length);
  const out = [];
  out.push(`# Source watch, ${season} season`);
  out.push("");
  out.push(`Run ${today}. ${sources.length} source pages: ${fetched} read, ${failed.length} failed, ${changed.length} changed since the last run${fresh.length ? `, ${fresh.length} new` : ""}. ${flagged.length} of ${run.events.length} parades have dates or times on their pages that differ from the data.`);
  out.push("");
  out.push("This report lists facts for a person to read. Nothing in the data is changed by it. A date or time below is what a page mentions near the parade's name; it may belong to something else on the page (a ball, a closure, last season).");
  out.push("");
  if (run.firstRun) {
    out.push("**First run: there is no earlier reading to compare with, so every page counts as new.** The next run says what changed.");
    out.push("");
  }

  out.push("## Changed since the last run");
  out.push("");
  if (!changed.length) out.push(run.firstRun ? "Nothing to compare yet." : "No page changed.");
  for (const s of changed) {
    const what = s.binary ? "file changed" : s.datesChanged === true ? "**the dates on the page changed**" : s.datesChanged === false ? "text changed, same dates" : "text changed";
    out.push(`- ${link(s)} (\`${s.id}\`): ${what}. Cited by ${s.events.length ? s.events.map((p) => `\`${p}\``).join(", ") : "no parade (route or notice reading)"}.`);
  }
  out.push("");

  out.push(`## Dates and times to read (${season})`);
  out.push("");
  if (!flagged.length) out.push("No page this season's data cites mentions a different date or time near a parade's name.");
  for (const { event, rows, findings } of flagged) {
    out.push(`### ${event.name} (\`${event.id}\`)`);
    for (const row of rows) out.push(dataSays(row));
    out.push("");
    for (const f of findings) {
      const parts = [];
      if (f.dates.length) parts.push(`page mentions ${f.dates.join("; ")}`);
      if (f.times.length) parts.push(`times near it: ${f.times.join(", ")}`);
      out.push(`- ${link(f.source)}: ${parts.join(". ")}.${f.dateMatch ? " The page also mentions the data's date." : ""}`);
    }
    out.push("");
  }

  out.push("## Failed: check these by hand");
  out.push("");
  if (!failed.length) out.push("Every page was read.");
  for (const s of failed) out.push(`- ${link(s)} (\`${s.id}\`): ${s.error}.`);
  out.push("");

  const files = sources.filter((s) => s.binary);
  if (files.length) {
    out.push("Files (PDF and the like) are compared by their bytes only; open them to read the dates.");
    out.push("");
  }
  const rest = sources.filter((s) => s.state === "same" || s.state === "new");
  if (rest.length) {
    out.push(`<details><summary>${rest.length} pages ${run.firstRun ? "read for the first time" : "unchanged"}</summary>`);
    out.push("");
    for (const s of rest) out.push(`- ${link(s)} (\`${s.id}\`)${s.binary ? ", file" : ""}`);
    out.push("");
    out.push("</details>");
    out.push("");
  }
  if (withSnapshot) out.push(`${SNAPSHOT_START} ${JSON.stringify(run.snapshot)} ${SNAPSHOT_END}`);
  return out.join("\n").trimEnd() + "\n";
}

// A short comment for the issue when something changed since the last run (not on the first run).
export function changeComment(run, today) {
  if (run.firstRun) return null;
  const changed = run.sources.filter((s) => s.state === "changed");
  if (!changed.length) return null;
  const lines = [`${changed.length} source page${changed.length === 1 ? "" : "s"} changed since the last run (${today}):`, ""];
  for (const s of changed) lines.push(`- ${link(s)}${s.datesChanged ? ": the dates on the page changed" : ""}`);
  lines.push("", "The issue body has the full report.");
  return lines.join("\n");
}
