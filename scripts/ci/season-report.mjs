// CI: the season at a glance, written to the run's summary page and the pull request comment.
// A calendar of every parade, a timeline by county, how the dates are labelled, how much of the
// yearly hand work is done, how fresh the sources are, and (with BASE_REF set to a commit) what
// this change does to the data.
//   node scripts/ci/season-report.mjs            (BASE_REF=origin/main to compare)
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fatTuesday } from "../../lib/calendars/carnival.mjs";
import { flat } from "../../lib/data-files.mjs";
import { readModelAtAnyRef } from "../migrations/2026-12-events-with-runs.ref.mjs";
import { allWrittenRuns, currentSeason } from "../../lib/occurrences.mjs";
import { eventsWithoutNotice } from "../../lib/notices.mjs";
import { seasonRows } from "../../lib/season.mjs";
import { formatDate } from "../../lib/view-model.mjs";
import { inSeason } from "../../lib/source-health.mjs";
import { oldestFirst } from "../../lib/stale.mjs";
import { calendar, gantt, pie, readiness, dataDiff, staleWarning, daysFrom, FAT_TUESDAY_MARK } from "./season-lib.mjs";
import { publish, bar } from "./publish.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const SOURCE_RECHECK_DAYS = 60; // a source checked longer ago than this is flagged for a recheck

const routeSummary = (props) => ({
  group: props.group, town: props.town, review: props.review, lengthMiles: props.lengthMiles, defHash: props.defHash,
  boxedIn: props.boxedIn?.streets?.length ?? 0,
});

// The model at a git ref, flat, and the traced routes' summaries at that ref. A ref that still holds
// the old single-file layout is converted, so the base of a pull request before the cut-over compares too.
export function loadAt(ref, dir = root) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  const data = flat(readModelAtAnyRef(ref, dir));
  const routes = git("ls-tree", "--name-only", ref, "data/routes/").split("\n").filter((f) => f.endsWith(".geojson"))
    .map((f) => routeSummary(JSON.parse(git("show", `${ref}:${f}`)).properties));
  return { data, routes };
}

// The report's Markdown for `data` and the traced `routes`, today an ISO date. With `base`
// (`{ ref, data, routes }`, or `{ ref, error }` when the ref could not be read), the section on
// what this change does to the data.
export function seasonMarkdown(data, routes, today, base = null) {
  const season = currentSeason(data.events, today);
  const rows = seasonRows(data, season);
  const fat = fatTuesday(season);
  const cities = new Set(rows.map((r) => r.city));
  const counties = new Set(data.events.flatMap((p) => p.counties ?? []));
  const count = (s) => rows.filter((r) => r.status === s).length;
  const upcoming = rows.filter((r) => r.date >= today);
  const next = upcoming[0];
  const busiest = Object.entries(Object.groupBy(rows, (r) => r.date)).sort((a, b) => b[1].length - a[1].length)[0];
  const miles = routes.reduce((s, r) => s + (r.lengthMiles ?? 0), 0);
  const boxed = routes.reduce((s, r) => s + r.boxedIn, 0);

  // The latest season the notices were gathered for is the one the yearly recheck works from.
  const noticeSeason = data.notices.map((n) => n.season).sort().at(-1);
  const noticeGaps = eventsWithoutNotice(data, noticeSeason);
  const kinds = Object.entries(Object.groupBy(data.notices.filter((n) => n.season === noticeSeason), (n) => n.kind));

  const checked = [
    ...data.events.flatMap((p) => allWrittenRuns(p).map(({ run }) => run.checked)),
    ...data.notices.map((n) => n.checked),
  ].filter(Boolean).sort();
  const stale = checked.filter((c) => daysFrom(c, today) > SOURCE_RECHECK_DAYS).length;

  const ready = readiness({ rows, routes, parades: data.events, noticeGaps });
  const when = (iso) => {
    const d = daysFrom(today, iso);
    return d === 0 ? "today" : d > 0 ? `in ${d} day${d === 1 ? "" : "s"}` : `${-d} days ago`;
  };

  const names = new Map(data.events.map((p) => [p.id, p.name]));
  const staleSection = inSeason(today) ? staleWarning(oldestFirst(data.events, season, today), names) : [];

  let diffSection = [];
  if (base?.error) {
    diffSection = ["### What this change does to the data", "", `Could not read the data at \`${base.ref}\`: ${base.error}`, ""];
  } else if (base) {
    const changes = dataDiff(base.data, data, base.routes, routes);
    diffSection = ["### What this change does to the data", "",
      changes.length ? changes.slice(0, 40).map((c) => `- ${c}`).join("\n") + (changes.length > 40 ? `\n- and ${changes.length - 40} more` : "") : "No changes to parades, notices, sources or routes.", ""];
  }

  return [
    `## The ${season} season`,
    "",
    `**${rows.length} parades** in ${cities.size} towns across ${counties.size} counties, ${formatDate(rows[0].date)} to ${formatDate(rows.at(-1).date)}.`,
    next ? `Next up: **${next.name}** (${next.city}), ${formatDate(next.date)}, ${when(next.date)}. ` : "",
    `Fat Tuesday ${FAT_TUESDAY_MARK} ${formatDate(fat)}, ${when(fat)}. Busiest day: ${formatDate(busiest[0])}, ${busiest[1].length} parades.`,
    "",
    "| | Confirmed | Reported | Expected | Route miles traced | Boxed-in streets found |",
    "|---|---:|---:|---:|---:|---:|",
    `| **${season}** | ${count("confirmed")} | ${count("reported")} | ${count("expected")} | ${miles.toFixed(1)} | ${boxed} |`,
    "",
    calendar(rows, fat),
    "",
    `${"●"} one parade &nbsp; ${FAT_TUESDAY_MARK} Fat Tuesday`,
    "",
    "### Season readiness",
    "",
    "The hand work each season needs before it goes out. The page works without any of it; each row makes it better.",
    "",
    "| | Done | Progress | Still to do |",
    "|---|---:|---|---|",
    ...ready.map(([label, done, total, left]) => {
      const rest = left.length ? (left.length > 4 ? `${left.slice(0, 4).join(", ")} and ${left.length - 4} more` : left.join(", ")) : "nothing";
      return `| ${label} | ${done} / ${total} | \`${bar(total ? done / total : 1, 16)}\` ${total ? Math.round((done / total) * 100) : 100}% | ${rest} |`;
    }),
    "",
    `Sources: ${Object.keys(data.sources).length}, each date and notice carries its checked date (oldest ${checked[0]}, newest ${checked.at(-1)}). ${stale ? `**${stale} checked more than ${SOURCE_RECHECK_DAYS} days ago.**` : `None older than ${SOURCE_RECHECK_DAYS} days.`}`,
    `Notices for ${noticeSeason}: ${kinds.map(([k, v]) => `${v.length} ${k}`).join(", ")}.`,
    "",
    ...staleSection,
    ...diffSection,
    "<details><summary>Every parade on a timeline</summary>",
    "",
    gantt(rows, data.events, fat, season),
    "",
    "Done: confirmed. Active: reported. Plain: expected from the usual slot.",
    "",
    "</details>",
    "",
    "<details><summary>How the dates are labelled</summary>",
    "",
    pie({ Confirmed: count("confirmed"), Reported: count("reported"), Expected: count("expected") }, `${season} dates by label`),
    "",
    "</details>",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { data, routes } = loadAt("HEAD");
  const ref = process.env.BASE_REF;
  let base = null;
  if (ref) {
    try {
      base = { ref, ...loadAt(ref) };
    } catch (err) {
      base = { ref, error: err.message.split("\n")[0] };
    }
  }
  publish("season", seasonMarkdown(data, routes, new Date().toISOString().slice(0, 10), base));
}
