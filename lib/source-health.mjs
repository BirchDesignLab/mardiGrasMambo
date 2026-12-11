// One health line per source for the season data run: what it read, the newest season among its
// dates, and how that compares with the last run. In season, a source that fails or reads nothing
// turns the run red; one holding only last season's list is a warning, since publishers post late.
// Pure: nothing passed in is touched.
import { seasonOf } from "./occurrences.mjs";
import { fatTuesday } from "./calendars/carnival.mjs";

export const HEALTH_START = "<!-- season-data-health";
export const HEALTH_END = "-->";
const DROP = 0.3;

// Rows in input order. Call it on the results as read, before older seasons are dropped, or a
// source holding only last season's list would look as if it read nothing.
export function healthOf(results, { year, previous }) {
  const before = new Map((previous?.rows ?? []).map((r) => [r.id, r]));
  return results.map((r) => {
    const list = r.state === "read" ? (r.candidates ?? []) : [];
    const seasons = list.filter((c) => c.date).map((c) => Number(seasonOf(c.date, "carnival")));
    const newestSeason = seasons.length ? String(Math.max(...seasons)) : null;
    const last = before.get(r.id);
    const was = typeof last?.candidates === "number" ? last.candidates : null;
    const current = newestSeason !== null && Number(newestSeason) >= Number(year);
    const flags = [];
    if (r.state === "failed") flags.push("failed");
    if (r.state === "not read") flags.push("not-read");
    if (r.state === "read" && !list.length) flags.push("reads-nothing");
    if (list.length && !current) flags.push("only-last-season");
    if (was !== null && was - list.length > was * DROP) flags.push("dropped");
    if (previous && current && !(last?.newestSeason != null && Number(last.newestSeason) >= Number(year))) flags.push("new-season");
    return { id: r.id, state: r.state, candidates: list.length, newestSeason, was, why: r.why ?? null, flags };
  });
}

// December 1 through that season's Fat Tuesday.
export function inSeason(today) {
  return today <= fatTuesday(seasonOf(today, "carnival"));
}

export function loud(rows, today) {
  return inSeason(today) ? rows.filter((r) => r.flags.includes("reads-nothing") || r.flags.includes("failed")) : [];
}

const cell = (v) => (v === null || v === undefined || v === "" ? "none" : String(v).replace(/\s*\r?\n\s*/g, " ").replaceAll("|", "\\|"));
const flagsCell = (r) => (r.flags.length ? r.flags.map((f) => (f === "failed" && r.why ? `failed: ${r.why}` : f)).join(", ") : null);

export function healthMarkdown(rows, { loud = [] }) {
  const out = ["## Source health", ""];
  if (loud.length) {
    const ids = loud.map((r) => r.id).join(", ");
    out.push(loud.length === 1 ? `In season and 1 source reads nothing: ${ids}.` : `In season and ${loud.length} sources read nothing: ${ids}.`, "");
  }
  out.push("| Source | State | Read | Newest season | Last run | Flags |", "| --- | --- | --- | --- | --- | --- |");
  for (const r of rows) out.push(`| ${[r.id, r.state, r.candidates, r.newestSeason, r.was, flagsCell(r)].map(cell).join(" | ")} |`);
  return out.join("\n") + "\n";
}

export function healthSnapshot(rows, today) {
  return { version: 1, at: today, rows: rows.map(({ id, state, candidates, newestSeason, flags }) => ({ id, state, candidates, newestSeason, flags })) };
}

export function writeHealthSnapshot(rows, today) {
  return `${HEALTH_START} ${JSON.stringify(healthSnapshot(rows, today))} ${HEALTH_END}`;
}

export const isHealthSnapshot = (s) => !!s && typeof s === "object" && s.version === 1 && Array.isArray(s.rows);

export function readHealthSnapshot(body) {
  if (typeof body !== "string") return null;
  const i = body.indexOf(HEALTH_START);
  if (i < 0) return null;
  const j = body.indexOf(HEALTH_END, i + HEALTH_START.length);
  if (j < 0) return null;
  try {
    const parsed = JSON.parse(body.slice(i + HEALTH_START.length, j).trim());
    return isHealthSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
