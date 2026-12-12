// One health line per source for the season data run: what it read, the newest season among its
// dates, and how that compares with the last run. In season, a source that fails or reads nothing
// turns the run red; one holding only last season's list is a warning, since publishers post late.
// Pure: nothing passed in is touched.
import { seasonOf } from "./occurrences.mjs";
import { fatTuesday } from "./calendars/carnival.mjs";
import { newPagesLines } from "./find-pages.mjs";

export const HEALTH_START = "<!-- season-data-health";
export const HEALTH_END = "-->";
const DROP = 0.3;

// Rows in input order. Call it on the results as read, before older seasons are dropped, or a
// source holding only last season's list would look as if it read nothing.
// A source that was an echo and is not read this run keeps the flag: nothing ended, and the next
// read still has to announce it. `finders` maps an id to { failed } when its finder (lib/find-pages.mjs)
// could not read its index: a warning only, the source itself may read fine.
export function healthOf(results, { year, previous, echoes = [], finders = {} }) {
  const echo = new Map(echoes.map((e) => [e.id, e]));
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
    if (r.state === "read" && was !== null && was - list.length > was * DROP) flags.push("dropped");
    if (previous && current && !(last?.newestSeason != null && Number(last.newestSeason) >= Number(year))) flags.push("new-season");
    if (echo.has(r.id)) flags.push("echo");
    else if (last?.flags?.includes("echo")) flags.push(r.state === "read" ? "echo-ended" : "echo");
    const finderWhy = finders[r.id]?.failed;
    if (finderWhy) flags.push("finder-failed");
    const row = { id: r.id, state: r.state, candidates: list.length, newestSeason, was, why: r.why ?? null, flags };
    if (echo.has(r.id)) row.echo = { same: echo.get(r.id).same, rows: echo.get(r.id).rows };
    if (finderWhy) row.finder = { failed: finderWhy };
    return row;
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
const flagWords = (f, r) => {
  if (f === "failed" && r.why) return `failed: ${r.why}`;
  if (f === "echo" && r.echo) return `echo, ${r.echo.same} of ${r.echo.rows} on the computed date`;
  if (f === "finder-failed" && r.finder) return `finder-failed: ${r.finder.failed}`;
  return f;
};
const flagsCell = (r) => (r.flags.length ? r.flags.map((f) => flagWords(f, r)).join(", ") : null);

// `proposals` ([{ id, url }]) are listed under the table, so the kept issue shows them too.
export function healthMarkdown(rows, { loud = [], proposals = [] }) {
  const out = ["## Source health", ""];
  if (loud.length) {
    const ids = loud.map((r) => r.id).join(", ");
    out.push(loud.length === 1 ? `In season and 1 source reads nothing: ${ids}.` : `In season and ${loud.length} sources read nothing: ${ids}.`, "");
  }
  out.push("| Source | State | Read | Newest season | Last run | Flags |", "| --- | --- | --- | --- | --- | --- |");
  for (const r of rows) out.push(`| ${[r.id, r.state, r.candidates, r.newestSeason, r.was, flagsCell(r)].map(cell).join(" | ")} |`);
  const found = newPagesLines(proposals);
  if (found.length) out.push("", ...found.slice(0, -1));
  return out.join("\n") + "\n";
}

export function healthSnapshot(rows, today) {
  return { version: 1, at: today, rows: rows.map(({ id, state, candidates, newestSeason, flags }) => ({ id, state, candidates, newestSeason, flags })) };
}

export function writeHealthSnapshot(rows, today) {
  return `${HEALTH_START} ${JSON.stringify(healthSnapshot(rows, today))} ${HEALTH_END}`;
}

export const isHealthSnapshot = (s) =>
  !!s && typeof s === "object" && s.version === 1 && Array.isArray(s.rows) && s.rows.every((r) => r && typeof r === "object" && typeof r.id === "string");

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

// The kept issue is a side channel: an issues API that fails costs the snapshot, never the
// data pull request, so these warn in one line and carry on. `gh(path, { method, body })` is
// the caller's REST helper. `ok: false` means the issue is unknown, so nothing should be written.
export async function findHealthIssue(gh, { label, title = null, warn }) {
  try {
    const open = (await gh(`/issues?labels=${label}&state=open&per_page=100`)) ?? [];
    // With a title, an issue a person filed under the same label is never overwritten.
    const issue = open.filter((i) => !i.pull_request && (title === null || i.title === title)).sort((a, b) => a.number - b.number)[0] ?? null;
    return { ok: true, issue, previous: issue ? readHealthSnapshot(issue.body) : null };
  } catch (e) {
    warn(`Health issue not read, no last run to compare: ${e.message.replace(/\s+/g, " ")}`);
    return { ok: false, issue: null, previous: null };
  }
}

export async function keepHealthIssue(gh, { issue, body, label, title, warn }) {
  try {
    if (issue) await gh(`/issues/${issue.number}`, { method: "PATCH", body: { body } });
    else {
      if (!(await gh(`/labels/${label}`))) await gh("/labels", { method: "POST", body: { name: label, color: "c5def5", description: "The season data run's source health" } });
      await gh("/issues", { method: "POST", body: { title, body, labels: [label] } });
    }
    return true;
  } catch (e) {
    warn(`Health issue not written: ${e.message.replace(/\s+/g, " ")}`);
    return false;
  }
}
