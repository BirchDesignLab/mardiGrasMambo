// The weekly season data pull request: the pure parts. scripts/season-data-pr.mjs reads the
// schedules, applies the agreement rules (lib/agree.mjs) and writes the data; this file decides
// which readings count, turns the before and after data into lines a person can check, and writes
// the pull request body. Pure: nothing passed in is touched.
import { season } from "./season.mjs";
import { seasonOf } from "./agree.mjs";
import { nearNames, nearWhy } from "./parsers/match.mjs";

export const MARKER = "<!-- season-data-bot -->";
// With this on, the first run of December, January and February opens a pull request that only
// moves `checked`, so the date shown on the page does not lag a month in season.
export const MONTHLY_REFRESH = true;
// A pull request body holds 65,536 characters; each list is cut well short of that.
const MAX_LINES = 150;

const FIELDS = ["date", "time", "status", "sources", "checked", "note", "slotException"];

// Readings for a season already over are dropped: after a season's last parade the bot works on
// the next one, and an old page still up never rewrites last year.
export function keepSeasonsFrom(results, year) {
  return results.map((r) => (r.state === "read" ? { ...r, candidates: (r.candidates ?? []).filter((c) => !c.date || seasonOf(c.date) >= year) } : r));
}

const show = (field, v) => {
  if (v === undefined || v === null || v === "") return "none";
  if (Array.isArray(v)) return v.join(", ") || "none";
  return String(v);
};

// Every season entry that differs between two copies of data/parades.json, field by field, with
// the sources the new entry cites. New parades and new sources are listed too.
export function dataChanges(before, after) {
  const was = new Map(before.parades.map((p) => [p.id, p]));
  const entries = [];
  const newParades = [];
  for (const p of after.parades) {
    const old = was.get(p.id);
    if (!old) {
      const seasons = Object.entries(p.years ?? {}).map(([y, e]) => ({ season: Number(y), sources: e.sources ?? [] }));
      newParades.push({ id: p.id, name: p.name, seasons });
      continue;
    }
    const seasons = [...new Set([...Object.keys(old.years ?? {}), ...Object.keys(p.years ?? {})])].sort();
    for (const y of seasons) {
      const a = old.years?.[y];
      const b = p.years?.[y];
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      const fields = [];
      for (const f of FIELDS) {
        const x = a?.[f];
        const z = b?.[f];
        if (JSON.stringify(x) !== JSON.stringify(z)) fields.push({ field: f, old: show(f, x), new: show(f, z), from: x ?? null, to: z ?? null });
      }
      const sources = (b?.sources ?? []).map((id) => ({ id, name: after.sources?.[id]?.name ?? id, url: after.sources?.[id]?.url ?? null }));
      entries.push({ id: p.id, name: p.name, season: Number(y), added: !a, fields, sources });
    }
  }
  const newSources = Object.keys(after.sources ?? {})
    .filter((id) => !before.sources?.[id])
    .map((id) => ({ id, name: after.sources[id].name, url: after.sources[id].url }));
  return { entries, newParades, newSources };
}

// Only `checked` moved: the same source read again, still giving the same date.
export const checkedOnly = (e) => !e.added && e.fields.length > 0 && e.fields.every((f) => f.field === "checked");

// Whether a run is worth a pull request: any real change, or, when the refresh is on, checked
// dates alone on the first run (days 1 to 7) of December, January and February.
export function shouldOpen({ changes, today, refresh }) {
  if (changes.entries.some((e) => !checkedOnly(e)) || changes.newParades.length || changes.newSources.length) return { open: true, why: "changes" };
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  if (refresh && changes.entries.length && (month === 12 || month <= 2) && day <= 7) return { open: true, why: "refresh" };
  return { open: false };
}

// The season ledger lines for a run, by season: one per changed field of a real change and one
// per season of a new parade; a moved `checked` leaves none.
export function ledgerLines(changes, { at, by }) {
  const out = {};
  const add = (season, line) => (out[season] ??= []).push({ at, kind: "series", ...line, by });
  for (const e of changes.entries) {
    const ids = e.sources.map((s) => s.id);
    for (const f of e.fields) {
      if (f.field === "checked" || JSON.stringify(f.from) === JSON.stringify(f.to)) continue;
      add(e.season, { id: e.id, field: f.field, from: f.from, to: f.to, sources: ids });
    }
  }
  for (const p of changes.newParades) for (const s of p.seasons) add(s.season, { id: p.id, field: "parade", from: null, to: p.name, sources: s.sources });
  return out;
}

// How far the season is from coming wholly from organisers' and cities' pages.
export function confirmedCount(data, year) {
  const rows = season(data, year);
  const open = rows.filter((r) => r.status !== "confirmed");
  return { year, total: rows.length, confirmed: rows.length - open.length, open: open.map((r) => ({ id: r.id, name: r.name, status: r.status })) };
}

// Possible new parades, once each: what seeding would add (seed.added, with the parade it would
// write) and would hold, then names no seeding source covers. A source that lays dates out from
// the usual slot (`projected`) gives no date worth showing, so its dates are left out.
export function newParadeCandidates({ unmatched = [], seeded = { added: [], held: [] }, seededData = null, projected = [], index = null, regionOf = {} }) {
  const out = [];
  const seen = new Set();
  const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const a of seeded.added) {
    const p = seededData?.parades.find((x) => x.id === a.id);
    out.push({ name: a.name, source: a.source, seedable: true, id: a.id, city: p?.city ?? null });
    seen.add(key(a.name));
  }
  for (const h of seeded.held) {
    if (seen.has(key(h.name))) continue;
    out.push({ name: h.name, source: h.source, seedable: false, why: h.why });
    seen.add(key(h.name));
  }
  for (const u of unmatched) {
    if (seen.has(key(u.name))) continue;
    const near = index ? nearNames(u.name, regionOf[u.source], index) : [];
    const why = near.length ? nearWhy(near, regionOf[u.source], index) : "its list is not one that seeds parades";
    out.push({ name: u.name, source: u.source, seedable: false, date: projected.includes(u.source) ? null : u.date ?? null, place: u.place ?? null, why });
    seen.add(key(u.name));
  }
  return out;
}

const link = (s) => (s.url ? `[${s.name}](${s.url})` : s.name);
const cap = (lines, what) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `- ... and ${lines.length - MAX_LINES} more ${what}; run the script locally for the full list.`] : lines);

// The pull request body. `changes` is dataChanges(); `confirmed` is confirmedCount() on the data
// after the run; `held`, `ambiguous` and `unread` come from the agreement rules and the reading.
export function prBody({ read, year, changes, confirmed, why = "changes", held = [], ambiguous = [], candidates = [], unread = [], townsChanged = [], workerChanged = false }) {
  const real = changes.entries.filter((e) => !checkedOnly(e));
  const rechecked = changes.entries.filter(checkedOnly);
  const refresh = why === "refresh";
  const out = [MARKER];
  if (refresh) out.push(`No dates changed. This pull request moves the checked date on ${rechecked.length} entries whose sources were read again with the same date.`, "");
  else out.push(`Season data, read ${read}. The weekly run read the published schedules and applied the agreement rules (\`lib/agree.mjs\`). Every change names the sources its entry now cites. Nothing is removed, and no parade is added: possible new parades are listed at the end for a yes or no.`, "");

  out.push(`## Season ${year}`, "");
  if (confirmed.total && confirmed.confirmed === confirmed.total) out.push("Every parade this season is confirmed.", "");
  else {
    out.push(`${confirmed.confirmed} of ${confirmed.total} parades confirmed on an organiser's, city's or transit page. ${confirmed.open.length} still come from another source or from the usual slot.`, "");
  }

  if (refresh) {
    out.push(`## Checked again (${rechecked.length})`, "", ...cap(rechecked.map((e) => `- **${e.name}** (\`${e.id}\`) ${e.season}`), "entries"), "");
  } else {
    out.push(`## Changes (${real.length})`, "");
    if (!real.length) out.push("No dates, times or notes changed.", "");
    const lines = [];
    for (const e of real) {
      lines.push(`- **${e.name}** (\`${e.id}\`) ${e.season}${e.added ? ", new season entry" : ""}`);
      for (const f of e.fields) lines.push(`  - ${f.field}: ${f.old} → ${f.new}`);
      if (e.sources.length) lines.push(`  - sources: ${e.sources.map(link).join("; ")}`);
    }
    out.push(...cap(lines, "lines"));
    if (real.length) out.push("");
    if (rechecked.length) {
      out.push(`Checked again with the same date (${rechecked.length}): ${rechecked.map((e) => `\`${e.id}\` ${e.season}`).join(", ")}.`, "");
    }
  }
  if (changes.newSources.length) {
    out.push(`New sources (${changes.newSources.length}):`, ...changes.newSources.map((s) => `- \`${s.id}\`: ${link(s)}`), "");
  }
  if (workerChanged) out.push("`worker/src/parades.json` rebuilt from the new data.", "");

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
    "- The next weekly run replaces this branch and this body while the pull request is open.",
  );
  return out.join("\n") + "\n";
}
