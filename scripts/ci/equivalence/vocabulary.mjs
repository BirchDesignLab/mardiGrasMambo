// What every snapshot holds, whichever adapter writes it: the fixed days, the stamp, the row fields
// kept, and the file names. Two snapshots compare only if both follow this file.

// The days the page is looked at: before the season, its first parade day, Fat Tuesday, after it.
export const TODAYS = ["2026-12-10", "2027-01-02", "2027-02-09", "2027-02-15"];
// The day every other screen is drawn on.
export const PAGE_TODAY = "2027-01-02";
// The Today screen at 9:00 am and 8:00 pm.
export const TODAY_MINUTES = [540, 1200];
// The calendar files' stamp and the build's `built`.
export const STAMP = "2026-12-10T12:00:00Z";

export const ROW_FIELDS = ["id", "name", "city", "date", "time", "timeIsUsual", "status", "reported", "dateText", "shortDateText",
  "isFatTuesday", "timeText", "historicTimeText", "statusLabel", "statusMeaning", "daysAway", "whenText", "sourceLinks",
  "checkedText", "checked", "sources", "note", "fatTuesdayOffset", "tags", "counties", "organiser", "region", "rollsBehind",
  "followedBy", "lastSeason", "routeGroup", "routeStatus", "routeNote"];

// A field one model leaves out and the other sets to null reads the same.
export const reduceRow = (row) => Object.fromEntries(ROW_FIELDS.map((k) => [k, row[k] ?? null]));

export const reduceDay = (day) => ({
  ...day,
  timed: day.timed.map((r) => ({ ...reduceRow(r), position: r.position })),
  untimed: day.untimed.map(reduceRow),
});

// Every season written in the data, the newest, and the one after it, as strings.
export function seasonsFor(written) {
  const seasons = [...new Set(written.map(String))].sort();
  if (seasons.length === 0) return [];
  return [...seasons, String(Number(seasons.at(-1)) + 1)];
}

// The days the backend's gate is asked about for a season: December 1 before it to March 15.
export function gateWindow(season) {
  const days = [];
  const end = Date.UTC(Number(season), 2, 15);
  for (let t = Date.UTC(Number(season) - 1, 11, 1); t <= end; t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

export const FILES = {
  current: () => "current.json",
  index: () => "index.json",
  rows: (region, season, today) => `rows/${region}/${season}/${today}.json`,
  day: (region, date) => `day/${region}/${date}.json`,
  list: (region, season, today) => `html/list/${region}-${season}-${today}.html`,
  regions: () => "html/regions.html",
  dayPage: (region, date) => `html/day/${region}-${date}.html`,
  today: (region, today, minutes) => `html/today/${region}-${today}-${minutes}.html`,
  parade: (id, season) => `html/parade/${id}-${season}.html`,
  card: (id) => `html/card/${id}.html`,
  sign: (id) => `html/sign/${id}.html`,
  firstTime: (region, season) => `html/first-time/${region}-${season}.html`,
  about: (region, season) => `html/about/${region}-${season}.html`,
  ics: (id, season) => `ics/${id}-${season}.ics`,
  seasonIcs: (region, season) => `ics/season-${region}-${season}.ics`,
  svg: (id) => `svg/card/${id}.svg`,
  gate: (season) => `gate/${season}.json`,
};
