// The season view: one row per parade for the Carnival season ending on Fat Tuesday.
import { fatTuesday, resolveSlot } from "./carnival.mjs";

const DAY_MS = 86400000;
const EXPECTED_NOTE = "Expected from this parade's usual slot. Not yet published.";

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
}

function compare(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time !== b.time) {
    if (a.time === null) return 1;
    if (b.time === null) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function season(data, year) {
  const fat = fatTuesday(year);
  const rows = data.parades.map((p) => {
    const e = p.years?.[String(year)];
    const base = { id: p.id, name: p.name, city: p.city };
    if (e) {
      // A confirmed date whose source gives no time shows the usual time, and says it is the usual one.
      const usesUsual = e.time === null && e.status === "confirmed" && p.usualTime !== null;
      const time = usesUsual ? p.usualTime : e.time;
      return {
        ...base,
        date: e.date,
        time,
        timeIsUsual: usesUsual,
        status: e.status,
        sources: [...e.sources],
        checked: e.checked,
        note: e.note,
        fatTuesdayOffset: daysBetween(fat, e.date),
      };
    }
    const date = resolveSlot(p.slot, year);
    return {
      ...base,
      date,
      time: p.usualTime,
      timeIsUsual: p.usualTime !== null,
      status: "expected",
      sources: [],
      checked: null,
      note: EXPECTED_NOTE,
      fatTuesdayOffset: daysBetween(fat, date),
    };
  });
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

// The parades a notice covers: the ones it names, and every parade in a city it names (`cities`),
// so a rule a city posts for its whole season also covers parades added next year, with no edit.
export function noticeParades(n, parades) {
  const ids = new Set(Array.isArray(n?.parades) ? n.parades : []);
  if (Array.isArray(n?.cities) && n.cities.length > 0) for (const p of parades ?? []) if (n.cities.includes(p.city)) ids.add(p.id);
  return [...ids];
}

// The parades no closure, bus or tow notice covers for `year`: the list the yearly recheck of
// closures and parking rules works from. Posted conduct rules and help lines do not count.
const RECHECK_KINDS = ["closure", "bus", "tow"];
export function paradesWithoutNotice(data, year) {
  const covered = new Set((Array.isArray(data.notices) ? data.notices : []).filter((n) => n.year === year && RECHECK_KINDS.includes(n.kind)).flatMap((n) => noticeParades(n, data.parades)));
  return data.parades.filter((p) => !covered.has(p.id));
}
