// The season data pull request: the pure parts. scripts/season-data-pr.mjs reads the
// schedules, applies the agreement rules (lib/agree.mjs) and writes the model; this file decides
// which readings count, turns the before and after models into lines a person can check, and
// writes the pull request body. Pure: nothing passed in is touched.
import { flat } from "./data-files.mjs";
import { isRolling, runs, seasonOf, seasonsOf, writtenRuns } from "./occurrences.mjs";
import { nearNames, nearWhy, normaliseName } from "./parsers/match.mjs";
import { RUN_KEYS } from "./runs-edit.mjs";
import { formatDate, formatTime } from "./view-model.mjs";
import { newPagesLines } from "./find-pages.mjs";
import { inSeason } from "./stale.mjs";

export const MARKER = "<!-- season-data-bot -->";
// The workflow's days (cron `41 13 * * 1,3,5`): Monday, Wednesday, Friday.
export const SCHEDULE_WEEKDAYS = [1, 3, 5];
// With this on, every scheduled run in season (December 1 to Fat Tuesday) that only moved `checked`
// opens or updates the one pull request, so no date is more than 3 days from a robot's reading.
// Out of season the old rule stands: only the first scheduled run of the month in December, January
// and February.
export const SEASON_REFRESH = true;
// A pull request body holds 65,536 characters; each list is cut well short of that.
const MAX_LINES = 150;

// Readings for a season already over are dropped: after a season's last parade the bot works on
// the next one, and an old page still up never rewrites last year.
export function keepSeasonsFrom(results, season) {
  return results.map((r) => (r.state === "read" ? { ...r, candidates: (r.candidates ?? []).filter((c) => !c.date || Number(seasonOf(c.date)) >= Number(season)) } : r));
}

const show = (field, v) => {
  if (v === undefined || v === null || v === "") return "none";
  if (Array.isArray(v)) return v.join(", ") || "none";
  return String(v);
};

// Every written run that differs between two models, season by season and field by field, with
// the sources the new run cites. New series and new sources are listed too.
export function dataChanges(before, after) {
  const a = flat(before);
  const b = flat(after);
  const was = new Map(a.events.map((s) => [s.id, s]));
  const entries = [];
  const newParades = [];
  for (const s of b.events) {
    const old = was.get(s.id);
    if (!old) {
      newParades.push({ id: s.id, name: s.name });
      continue;
    }
    const seasons = [...new Set([...seasonsOf(old), ...seasonsOf(s)])].sort();
    for (const season of seasons) {
      const oldRuns = writtenRuns(old, season);
      const newRuns = writtenRuns(s, season);
      for (let index = 0; index < Math.max(oldRuns.length, newRuns.length); index++) {
        const x = oldRuns[index];
        const z = newRuns[index];
        if (JSON.stringify(x) === JSON.stringify(z)) continue;
        const fields = [];
        for (const f of RUN_KEYS) {
          const from = x?.[f] ?? null;
          const to = z?.[f] ?? null;
          if (JSON.stringify(from) !== JSON.stringify(to)) fields.push({ field: f, old: show(f, from), new: show(f, to), from, to });
        }
        const sources = (z?.sources ?? []).map((id) => ({ id, name: b.sources[id]?.name ?? id, url: b.sources[id]?.url ?? null }));
        entries.push({ id: s.id, name: s.name, season, index, added: !x, fields, sources, run: z ?? null });
      }
    }
  }
  const newSources = Object.keys(b.sources)
    .filter((id) => !a.sources[id])
    .map((id) => ({ id, name: b.sources[id].name, url: b.sources[id].url }));
  return { entries, newParades, newSources };
}

// Only `checked` moved: the same source read again, still giving the same date.
export const checkedOnly = (e) => !e.added && e.fields.length > 0 && e.fields.every((f) => f.field === "checked");

// A run's written state in plain words, or null for a scheduled run.
export function stateWords(run, season) {
  if (run?.state === "cancelled") return "Canceled.";
  if (run?.state === "moved") return `Moved from ${formatDate(run.movedFrom)}.`;
  if (run?.state === "postponed") return `Postponed from ${formatDate(run.movedFrom)}. No new date published yet.`;
  if (run?.state === "not-held") return `Not rolling in ${season}.`;
  return null;
}

// Whether a run is worth a pull request: any real change, or, when the refresh is on, checked
// dates alone on every scheduled run in season, and out of season only on the first scheduled run
// of the month (within days 1 to 7) in December, January and February.
export function shouldOpen({ changes, today, refresh }) {
  if (changes.entries.some((e) => !checkedOnly(e)) || changes.newParades.length || changes.newSources.length) return { open: true, why: "changes" };
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  if (refresh && changes.entries.length && inSeason(today)) return { open: true, why: "refresh" };
  if (refresh && changes.entries.length && (month === 12 || month <= 2) && day <= 7 && !scheduledEarlier(today)) return { open: true, why: "refresh" };
  return { open: false };
}

// Whether a scheduled weekday falls on an earlier day of today's month.
function scheduledEarlier(today) {
  for (let d = 1; d < Number(today.slice(8, 10)); d++) {
    const weekday = new Date(`${today.slice(0, 8)}${String(d).padStart(2, "0")}T00:00:00Z`).getUTCDay();
    if (SCHEDULE_WEEKDAYS.includes(weekday)) return true;
  }
  return false;
}

// How far the season is from coming wholly from organisers' and cities' pages. Rolling runs only:
// a cancelled, postponed or not-held run is not a parade this season.
export function confirmedCount(model, season) {
  const rows = flat(model).events.flatMap((s) => runs(s, season).filter(isRolling).map((o) => ({ id: s.id, name: s.name, evidence: o.evidence })));
  const open = rows.filter((r) => r.evidence !== "confirmed");
  return { year: season, total: rows.length, confirmed: rows.length - open.length, open };
}

// Possible new parades, once each: what seeding would add (seed.added, with the parade it would
// write) and would hold, then names no seeding source covers. A source that lays dates out from
// the usual slot (`projected`) gives no date worth showing, so its dates are left out.
export function newParadeCandidates({ unmatched = [], seeded = { added: [], held: [] }, seededData = null, projected = [], index = null, regionOf = {}, distinct = [] }) {
  const out = [];
  const seen = new Set();
  const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const a of seeded.added) {
    const p = seededData && flat(seededData).events.find((x) => x.id === a.id);
    out.push({ name: a.name, source: a.source, seedable: true, id: a.id, city: p?.place ?? null });
    seen.add(key(a.name));
  }
  for (const h of seeded.held) {
    if (seen.has(key(h.name))) continue;
    out.push({ name: h.name, source: h.source, seedable: false, why: h.why });
    seen.add(key(h.name));
  }
  for (const u of unmatched) {
    if (seen.has(key(u.name))) continue;
    const near = index && !distinct.includes(normaliseName(u.name)) ? nearNames(u.name, regionOf[u.source], index) : [];
    const why = near.length ? nearWhy(near, regionOf[u.source], index) : "its list is not one that seeds parades";
    out.push({ name: u.name, source: u.source, seedable: false, date: projected.includes(u.source) ? null : u.date ?? null, place: u.place ?? null, why });
    seen.add(key(u.name));
  }
  return out;
}

const link = (s) => (s.url ? `[${s.name}](${s.url})` : s.name);
const cap = (lines, what) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `- ... and ${lines.length - MAX_LINES} more ${what}; run the script locally for the full list.`] : lines);

// The pull request body. `changes` is dataChanges(); `confirmed` is confirmedCount() on the data
// after the run; `held`, `ambiguous` and `unread` come from the agreement rules and the reading;
// `health` is the source health section (lib/source-health.mjs), given without its proposals;
// `echoEnded` and `echoTimes` come from lib/echo.mjs; `proposals` ([{ id, url }]) from lib/find-pages.mjs.
export function prBody({ read, year, changes, confirmed, why = "changes", held = [], ambiguous = [], candidates = [], unread = [], townsChanged = [], workerChanged = false, health = "", echoEnded = [], echoTimes = [], proposals = [], viaPage = [], notRechecked = null }) {
  const real = changes.entries.filter((e) => !checkedOnly(e));
  const rechecked = changes.entries.filter(checkedOnly);
  const refresh = why === "refresh";
  // Runs a source page still dating (lib/season-recheck.mjs), with the page, for the list below.
  const via = new Map(viaPage.map((v) => [`${v.id}|${v.season}`, v.source]));
  const out = [MARKER];
  if (refresh) out.push(`No dates changed. This pull request moves the checked date on ${rechecked.length} runs whose sources were read again with the same date.`, "");
  else out.push(`Season data, read ${read}. The run read the published schedules and applied the agreement rules (\`lib/agree.mjs\`). Every change names the sources its run now cites. Nothing is removed, and no parade is added: possible new parades are listed at the end for a yes or no.`, "");

  out.push(`## Season ${year}`, "");
  if (confirmed.total && confirmed.confirmed === confirmed.total) out.push("Every parade this season is confirmed.", "");
  else {
    out.push(`${confirmed.confirmed} of ${confirmed.total} parades confirmed on an organizer's, city's or transit page. ${confirmed.open.length} still come from another source or from the usual slot.`, "");
  }
  const ended = echoEnded.map((e) => `${e.id} no longer repeats the computed dates (${e.same} of ${e.rows}); its dates count again.`);
  if (health || ended.length) {
    const [heading, ...table] = (health || "## Source health\n").trimEnd().split(/\n\n/);
    out.push(heading, "", ...(ended.length ? [ended.join("\n\n"), ""] : []), ...(table.length ? [table.join("\n\n"), ""] : []));
  }
  out.push(...newPagesLines(proposals));

  if (refresh) {
    out.push(`## Checked again (${rechecked.length})`, "", ...cap(rechecked.map((e) => `- **${e.name}** (\`${e.id}\`) ${e.season}${via.has(`${e.id}|${e.season}`) ? `, the page \`${via.get(`${e.id}|${e.season}`)}\` still names the date` : ""}`), "runs"), "");
  } else {
    out.push(`## Changes (${real.length})`, "");
    if (!real.length) out.push("No dates, times or notes changed.", "");
    const lines = [];
    for (const e of real) {
      lines.push(`- **${e.name}** (\`${e.id}\`) ${e.season}${e.added ? ", new run" : ""}`);
      const words = stateWords(e.run, e.season);
      if (words) lines.push(`  - ${words}`);
      for (const f of e.fields) lines.push(`  - ${f.field}: ${f.old} → ${f.new}`);
      if (e.sources.length) lines.push(`  - sources: ${e.sources.map(link).join("; ")}`);
    }
    out.push(...cap(lines, "lines"));
    if (real.length) out.push("");
    if (rechecked.length) {
      out.push(`Checked again with the same date (${rechecked.length}): ${rechecked.map((e) => `\`${e.id}\` ${e.season}`).join(", ")}.`, "");
    }
  }
  if (notRechecked) {
    out.push(`## Not rechecked (${notRechecked.length})`, "");
    if (!notRechecked.length) out.push("Every run with a readable page was rechecked.", "");
    else {
      out.push("Runs whose checked date did not move: the page could not be read, or no date was found on it. Oldest first. A lane reads these by hand.", "");
      out.push(...cap(notRechecked.map((n) => `- **${n.name}** (\`${n.id}\`) ${n.season}, ${n.date}: checked ${n.checked}, ${n.days} ${n.days === 1 ? "day" : "days"} ago: ${n.why}`), "runs"), "");
    }
  }
  if (changes.newSources.length) {
    out.push(`New sources (${changes.newSources.length}):`, ...changes.newSources.map((s) => `- \`${s.id}\`: ${link(s)}`), "");
  }
  if (workerChanged) out.push("`worker/src/rules.json` rebuilt from the new data.", "");

  if (echoTimes.length) {
    out.push("## Times from a list that repeats computed dates", "", "Kept here as a reading; the list's dates add nothing, so none of this is written.", "");
    out.push(...cap(echoTimes.map((t) => `- **${t.name}** (\`${t.id}\`), ${formatDate(t.date)}: ${formatTime(t.time)} from \`${t.source}\`, ${t.usual ? `usual ${formatTime(t.usual)}` : "no usual time"}`), "times"), "");
  }

  if (held.length) out.push(`## Held for a person (${held.length})`, "", ...cap(held.map((h) => `- \`${h.id}\` ${h.season}: ${h.why}`), "held"), "");
  if (ambiguous.length) out.push(`## More than one parade fits (${ambiguous.length})`, "", ...cap(ambiguous.map((a) => `- ${a.source}: ${a.name}: ${a.parades.join(", ")}`), "names"), "");

  if (candidates.length) {
    out.push(`## Possible new parades (${candidates.length}), for a yes or no`, "");
    out.push("Not added. For a yes: on a branch, run `node scripts/agree-sources.mjs --seed --write`, which adds the ones marked addable. For a no: put the name in `skip` in `data/seed.json` so it is not listed again.", "");
    out.push(
      ...cap(
        candidates.map((c) => {
          const where = [c.date, c.place].filter(Boolean).join(", ");
          const what = c.seedable ? `addable as \`${c.id}\`${c.city ? ` in ${c.city}` : ""}` : `not addable as it stands: ${c.why}`;
          return `- [ ] ${c.name} (${c.source}${where ? `, ${where}` : ""}): ${what}`;
        }),
        "names",
      ),
      "",
    );
  }

  if (unread.length) out.push(`## Sources not read (${unread.length})`, "", ...unread.map((u) => `- ${u.id}: ${u.state}: ${u.why}`), "");
  if (townsChanged.length) out.push(`**Towns changed** (${townsChanged.join(", ")}): run \`node scripts/build-drive-times.mjs\` by hand; it needs the state street files, which this run does not have.`, "");

  out.push(
    "## Before merging",
    "",
    "- This pull request was opened with the workflow's built-in token, so CI does not start on it by itself. Close and reopen it (or push to the branch) to run CI.",
    "- The workflow needs the repository setting \"Allow GitHub Actions to create and approve pull requests\" (Settings, Actions, General).",
    "- The next run replaces this branch and this body while the pull request is open.",
  );
  return out.join("\n") + "\n";
}

// After a data change the public numbers in the README and the how-it-works page may be stale: build, then
// rewrite their spans (scripts/facts.mjs), so the bot's pull request carries them. `run(script, ...args)`
// returns the exit status. Nothing runs when no data changed.
export async function refreshFacts({ changed, run, keepHealth }) {
  if (!changed) return;
  try {
    for (const cmd of [["scripts/build-site.mjs"], ["scripts/facts.mjs", "--write"]]) {
      if (run(...cmd) !== 0) throw new Error(`${cmd.join(" ")} failed`);
    }
  } catch (error) {
    await keepHealth();
    throw error;
  }
}
