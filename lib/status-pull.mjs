// Turns the backend's same-day statuses into the dated record. Only a cancelled, moved or postponed
// status changes a run (the data contract's state, date, movedFrom, checked and a source); rolled,
// delayed and ended are same-day and never written. Pure: scripts/admin/pull-status.mjs does the
// reading and writing, through the one run editor (lib/runs-edit.mjs) and the formatter.
import { SOURCE_KINDS } from "./check-data.mjs";
import { addRun, addSource, newProblems } from "./data-entry.mjs";
import { addSource as putSource, appendIds, flat } from "./data-files.mjs";

// Scheme and host are case-blind; the path is not (the same rule the source list uses).
const urlKey = (u) => {
  const s = String(u ?? "").replace(/\/+$/, "");
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)(.*)$/i.exec(s);
  return m ? m[1].toLowerCase() + m[2] : s;
};

// The run a status says, as the data contract writes it; null for a same-day status.
export function runChange(status) {
  if (status.state === "cancelled") return { state: "cancelled", date: status.date };
  if (status.state === "moved") return { state: "moved", date: status.newDate, movedFrom: status.date };
  if (status.state === "postponed") return { state: "postponed", date: null, movedFrom: status.date };
  return null;
}

const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

// The id of the source a status cites: the page already on file, else a new source in the series'
// region. A new one needs a kind and a publisher, which a status cannot give.
function sourceFor(after, status, region, { kind, publisher, checked }) {
  const { name, url } = status.source ?? {};
  if (typeof url !== "string" || url === "") return { missing: `the source "${name}" has no link; a source needs an https page to cite` };
  const sources = flat(after).sources;
  const have = Object.entries(sources).find(([, s]) => urlKey(s.url) === urlKey(url));
  if (have) return { id: have[0], added: false };
  const missing = [];
  if (!kind) missing.push(`a kind (${SOURCE_KINDS.join(", ")})`);
  else if (!SOURCE_KINDS.includes(kind)) missing.push(`a kind (${SOURCE_KINDS.join(", ")}), not "${kind}"`);
  if (!publisher) missing.push("a publisher (an id from data/publishers.json)");
  else if (!Object.hasOwn(after.publishers, publisher)) missing.push(`publisher ${publisher} is not in data/publishers.json`);
  if (missing.length) return { missing: `the new source "${name}" (${url}) needs ${missing.join(" and ")}` };
  let id = slug(name) || "source";
  for (let k = 2; Object.hasOwn(sources, id); k++) id = `${slug(name)}-${k}`;
  const out = addSource(sources, { id, name, kind, publisher, url });
  putSource(after, region, id, out.sources[id]);
  appendIds(after, [{ kind: "source", id }], checked);
  return { id, added: true };
}

// `statuses` are the backend's rows ({ o, series, region, date, newDate, state, source }). Answers the
// changed model (`after`, the input untouched), what each change was, the statuses left alone, the
// ledger lines per season, what stopped it, and what the data checker newly finds. When anything
// stopped, the caller writes nothing.
export function planPull(model, statuses, { checked, at, kind, publisher, seasonLedgers = {} }) {
  const after = structuredClone(model);
  const out = { after, changes: [], skipped: [], stops: [], lines: {}, problems: [] };
  const ordered = [...statuses].sort((a, b) => a.at - b.at || (a.o < b.o ? -1 : 1));
  for (const s of ordered) {
    const run = runChange(s);
    if (!run) { out.skipped.push({ o: s.o, state: s.state }); continue; }
    const stop = (words) => out.stops.push(`${s.o}: ${words}`);
    const series = flat(after).events.find((e) => e.id === s.series);
    if (!series) { stop(`no series ${s.series} in the data`); continue; }
    if (run.state === "moved" && !run.date) { stop("a moved status has no new date"); continue; }
    try {
      const src = sourceFor(after, s, series.region, { kind, publisher, checked });
      if (src.missing) { stop(src.missing); continue; }
      const added = addRun(after.regions[series.region].events, flat(after).sources, {
        series: s.series, date: run.date, source: src.id, checked, state: run.state, movedFrom: run.movedFrom, at, by: "pull-status",
      });
      after.regions[series.region].events = added.events;
      if (added.lines.length) out.lines[added.season] = [...(out.lines[added.season] ?? []), ...added.lines];
      const shown = `state ${run.state}, date ${run.date ?? "none"}${run.movedFrom ? `, movedFrom ${run.movedFrom}` : ""}, checked ${checked}, source ${src.id}${src.added ? " (new)" : ""}`;
      out.changes.push({
        o: s.o, series: s.series, run: { ...run, checked }, source: { id: src.id, added: src.added },
        text: `${s.o}: ${added.change}\n  ${shown}`,
      });
    } catch (e) {
      stop(e.message);
    }
  }
  if (out.stops.length === 0) out.problems = newProblems(model, after, { seasonLedgers, lines: out.lines });
  return out;
}
