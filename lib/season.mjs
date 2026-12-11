// The season view: one row per occurrence for the Carnival season ending on Fat Tuesday.
import { fatTuesday } from "./calendars/carnival.mjs";
import { daysBetween } from "./calendars/dates.mjs";
import { resolveSlot } from "./calendars/slots.mjs";
import { runs } from "./occurrences.mjs";

export { daysBetween };

const EXPECTED_NOTE = "Expected from this parade's usual slot. Not yet published.";

function compare(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time !== b.time) {
    if (a.time === null) return 1;
    if (b.time === null) return -1;
    return a.time < b.time ? -1 : 1;
  }
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return a.index - b.index;
}

// `index` is the occurrence's place by date among its series' occurrences of the season (0 first).
export function seasonRows(data, season) {
  const s = String(season);
  const fat = fatTuesday(s);
  const rows = data.events.flatMap((series) => runs(series, s).map((o, index) => {
    // A season that is not held has no day to sit on: the list names it apart.
    if (o.state === "not-held") return null;
    // A confirmed date whose source gives no time shows the usual time, and says it is the usual one.
    // A postponed run has no time to show.
    const usesUsual = o.computed ? series.usualTime !== null
      : o.time === null && o.evidence === "confirmed" && series.usualTime !== null && o.state !== "postponed";
    // A postponed run sits at the date it was set for.
    const date = o.date ?? o.movedFrom;
    return {
      id: series.id,
      name: series.name,
      city: series.place,
      date,
      time: usesUsual ? series.usualTime : o.time,
      timeIsUsual: usesUsual,
      status: o.evidence,
      sources: [...o.sources],
      checked: o.checked,
      note: o.computed ? EXPECTED_NOTE : o.note,
      fatTuesdayOffset: daysBetween(fat, date),
      key: o.key,
      season: s,
      state: o.state,
      movedFrom: o.movedFrom,
      computed: o.computed,
      index,
    };
  })).filter(Boolean);
  return rows.sort(compare);
}

export function summary(rows) {
  const count = (s) => rows.filter((r) => r.status === s).length;
  const dates = rows.map((r) => r.date).sort();
  return {
    total: rows.length,
    confirmed: count("confirmed"),
    reported: count("reported"),
    expected: count("expected"),
    first: dates[0] ?? null,
    last: dates.at(-1) ?? null,
  };
}

// The legacy shape (data/parades.json, `years`), kept only for the scripts and the backend data that
// still read that file; they move to the model, and this goes with the file.
export function season(data, year) {
  const fat = fatTuesday(year);
  const rows = data.parades.map((p) => {
    const e = p.years?.[String(year)];
    const base = { id: p.id, name: p.name, city: p.city };
    if (e) {
      const usesUsual = e.time === null && e.status === "confirmed" && p.usualTime !== null;
      return {
        ...base, date: e.date, time: usesUsual ? p.usualTime : e.time, timeIsUsual: usesUsual, status: e.status,
        sources: [...e.sources], checked: e.checked, note: e.note, fatTuesdayOffset: daysBetween(fat, e.date),
      };
    }
    const date = resolveSlot(p.slot, String(year), "carnival");
    return {
      ...base, date, time: p.usualTime, timeIsUsual: p.usualTime !== null, status: "expected",
      sources: [], checked: null, note: EXPECTED_NOTE, fatTuesdayOffset: daysBetween(fat, date),
    };
  });
  return rows.sort((a, b) => compare({ ...a, index: 0 }, { ...b, index: 0 }));
}

export function noticeParades(n, parades) {
  const ids = new Set(Array.isArray(n?.parades) ? n.parades : []);
  if (Array.isArray(n?.cities) && n.cities.length > 0) for (const p of parades ?? []) if (n.cities.includes(p.city)) ids.add(p.id);
  return [...ids];
}

const RECHECK_KINDS = ["closure", "bus", "tow"];
export function paradesWithoutNotice(data, year) {
  const covered = new Set((Array.isArray(data.notices) ? data.notices : []).filter((n) => n.year === year && RECHECK_KINDS.includes(n.kind)).flatMap((n) => noticeParades(n, data.parades)));
  return data.parades.filter((p) => !covered.has(p.id));
}
