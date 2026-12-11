// The one writer of runs and of season-ledger lines; all but appendLedger are pure and return new objects.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const RUN_KEYS = ["date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note", "slotException"];
const OPTIONAL = new Set(["state", "movedFrom", "note", "slotException"]);
const EVIDENCE = ["confirmed", "reported"];
const STATES = ["cancelled", "moved", "postponed", "not-held"];
const LINE_KINDS = ["series", "group", "notice"];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// The round trip through Date catches shapes like 2026-02-30 that the pattern lets through.
const isDate = (v) => {
  if (typeof v !== "string" || !ISO_DATE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
};
// A season id names a file and an object key, so __proto__, paths and blanks are refused.
const SEASON_ID = /^[0-9A-Za-z-]+$/;
const checkSeason = (season) => {
  if (typeof season !== "string" || !SEASON_ID.test(season) || season === "__proto__") fail(`season ${JSON.stringify(season)} is not a season id`);
};
const isStrings = (v) => Array.isArray(v) && v.every((s) => typeof s === "string" && s !== "");
const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const fail = (message) => { throw new Error(message); };

export function cleanRun(run) {
  if (run === null || typeof run !== "object" || Array.isArray(run)) fail("a run must be an object");
  for (const key of Object.keys(run)) if (!RUN_KEYS.includes(key)) fail(`run has an unknown key ${key}`);
  const { date, time, evidence, state, movedFrom, sources, checked, slotException } = run;
  if (!EVIDENCE.includes(evidence)) fail(`run evidence ${JSON.stringify(evidence)} is not confirmed or reported`);
  if (!isStrings(sources) || sources.length === 0) fail("run sources must be a non-empty list of source ids");
  if (!isDate(checked)) fail(`run checked ${JSON.stringify(checked)} is not an ISO date`);
  if (time !== null && !(typeof time === "string" && HH_MM.test(time))) fail(`run time ${JSON.stringify(time)} is neither HH:MM nor null`);
  if (state !== undefined && !STATES.includes(state)) fail(`run state ${JSON.stringify(state)} is not one of ${STATES.join(", ")}`);
  const label = state ?? "scheduled";
  if (state === "postponed" || state === "not-held") {
    if (date !== null) fail(`a ${label} run has date ${JSON.stringify(date)}; it must be null`);
    if (time !== null) fail(`a ${label} run has time ${JSON.stringify(time)}; it must be null`);
  } else if (!isDate(date)) fail(`a ${label} run needs an ISO date, not ${JSON.stringify(date)}`);
  if (state === "moved" || state === "postponed") {
    if (!isDate(movedFrom)) fail(`a ${label} run needs movedFrom, an ISO date`);
    if (movedFrom === date) fail(`a ${label} run has movedFrom equal to its date`);
  } else if (movedFrom !== undefined) fail(`a ${label} run cannot carry movedFrom`);
  if (slotException !== undefined && !nonEmpty(slotException)) fail("run slotException, when present, must be a non-empty reason");
  const out = {};
  for (const key of RUN_KEYS) {
    if (OPTIONAL.has(key) && run[key] === undefined) continue;
    out[key] = structuredClone(run[key]);
  }
  return out;
}

export function ledgerLine({ at, kind, id, field, from, to, sources, by }) {
  if (!(typeof at === "string" && ISO_DATE_TIME.test(at) && !Number.isNaN(Date.parse(at)))) fail(`ledger at ${JSON.stringify(at)} is not an ISO date-time`);
  if (!LINE_KINDS.includes(kind)) fail(`ledger kind ${JSON.stringify(kind)} is not one of ${LINE_KINDS.join(", ")}`);
  if (!nonEmpty(id)) fail("ledger id is empty");
  if (!nonEmpty(field)) fail("ledger field is empty");
  if (!nonEmpty(by)) fail("ledger by is empty");
  if (!isStrings(sources)) fail("ledger sources must be a list of source ids");
  return { at, kind, id, field, from: structuredClone(from ?? null), to: structuredClone(to ?? null), sources: [...sources], by };
}

// Lines are compared as instants, so offsets other than Z still sort right.
const instant = (line) => Date.parse(line.at);

export function ledgerText(lines) {
  const clean = lines.map(ledgerLine);
  for (let i = 1; i < clean.length; i++) {
    if (instant(clean[i]) < instant(clean[i - 1])) fail(`ledger line ${i} (${clean[i].at}) is out of at order`);
  }
  return clean.map((l) => JSON.stringify(l) + "\n").join("");
}

export function appendLedger(root, season, lines) {
  checkSeason(season);
  const path = join(root, "data", "ledger", `${season}.jsonl`);
  let text = ledgerText(lines);
  if (text === "") return path;
  if (existsSync(path)) {
    const had = readFileSync(path, "utf8");
    const last = had.split(/\r?\n/).filter(Boolean).at(-1);
    if (last && instant(lines[0]) < instant(JSON.parse(last))) fail(`ledger line ${lines[0].at} is out of at order after ${JSON.parse(last).at}`);
    if (had !== "" && !had.endsWith("\n")) text = "\n" + text;
  }
  mkdirSync(join(root, "data", "ledger"), { recursive: true });
  appendFileSync(path, text);
  return path;
}

export function putRun(series, season, index, run, { at, by }) {
  checkSeason(season);
  const clean = cleanRun(run);
  const old = series.seasons[season]?.runs ?? [];
  if (!Number.isInteger(index) || index < 0 || index > old.length) fail(`index ${index} is outside season ${season} of ${series.id} (${old.length} runs)`);
  const runs = [...old];
  runs[index] = clean;
  if (runs.length > 1 && runs.some((r) => r.state === "not-held")) fail(`a not-held run must be the only run of season ${season} of ${series.id}`);
  const line = (field, from, to) => ledgerLine({ at, kind: "series", id: series.id, field, from, to, sources: clean.sources, by });
  const lines = index === old.length
    ? [line("run", null, clean)]
    : RUN_KEYS.filter((k) => !same(old[index][k], clean[k])).map((k) => line(k, old[index][k], clean[k]));
  if (lines.length === 0) return { series: structuredClone(series), season, lines };
  const next = structuredClone(series);
  next.seasons[season] = next.seasons[season] ? { ...next.seasons[season], runs: structuredClone(runs) } : { runs: structuredClone(runs) };
  // Integer-like keys sort themselves in JavaScript; any other season id needs the explicit sort.
  next.seasons = Object.fromEntries(Object.keys(next.seasons).sort().map((k) => [k, next.seasons[k]]));
  return { series: next, season, lines };
}

function runAt(series, season, index) {
  const run = series.seasons[season]?.runs[index];
  if (!run) fail(`${series.id} has no run ${index} in season ${season}`);
  return run;
}

export const setEvidence = (series, season, index, evidence, sources, ctx) =>
  putRun(series, season, index, { ...runAt(series, season, index), evidence, sources }, ctx);

export const setChecked = (series, season, index, checked, ctx) =>
  putRun(series, season, index, { ...runAt(series, season, index), checked }, ctx);

// A source read again that still gives the same run is not a change, so it leaves no ledger line.
export const recheck = (series, season, index, checked, ctx) => ({ ...setChecked(series, season, index, checked, ctx), lines: [] });

export const setSources = (series, season, index, sources, ctx) =>
  putRun(series, season, index, { ...runAt(series, season, index), sources }, ctx);

// An undefined date or time keeps the run's own; movedFrom is taken as given.
export function setState(series, season, index, { state, date, time, movedFrom }, ctx) {
  const old = runAt(series, season, index);
  const scheduled = state === undefined || state === "scheduled";
  const run = {
    ...old,
    date: date === undefined ? old.date : date,
    time: time === undefined ? old.time : time,
    state: scheduled ? undefined : state,
    movedFrom: scheduled ? undefined : movedFrom,
  };
  return putRun(series, season, index, run, ctx);
}
