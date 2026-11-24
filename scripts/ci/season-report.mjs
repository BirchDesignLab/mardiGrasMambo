// CI: the season at a glance, written to the run's summary page and the pull request comment.
// A calendar of every parade, a timeline by county, how the dates are labelled, how much of the
// yearly hand work is done, how fresh the sources are, and (with BASE_REF set to a commit) what
// this change does to the data.
//   node scripts/ci/season-report.mjs            (BASE_REF=origin/main to compare)
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { season, paradesWithoutNotice } from "../../lib/season.mjs";
import { fatTuesday } from "../../lib/carnival.mjs";
import { currentSeasonYear, formatDate } from "../../lib/view-model.mjs";
import { calendar, gantt, pie, readiness, dataDiff, daysFrom, FAT_TUESDAY_MARK } from "./season-lib.mjs";
import { publish, bar } from "./publish.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const STALE_DAYS = 60; // a source checked longer ago than this is flagged for a recheck

const routeSummary = (props) => ({
  group: props.group, town: props.town, review: props.review, lengthMiles: props.lengthMiles, defHash: props.defHash,
  boxedIn: props.boxedIn?.streets?.length ?? 0,
});

function loadHere() {
  const data = JSON.parse(readFileSync(`${root}data/parades.json`, "utf8"));
  const routes = readdirSync(`${root}data/routes`).filter((f) => f.endsWith(".geojson"))
    .map((f) => routeSummary(JSON.parse(readFileSync(`${root}data/routes/${f}`, "utf8")).properties));
  return { data, routes };
}

function loadAt(ref) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  const data = JSON.parse(git("show", `${ref}:data/parades.json`));
  const routes = git("ls-tree", "--name-only", `${ref}`, "data/routes/").split("\n").filter((f) => f.endsWith(".geojson"))
    .map((f) => routeSummary(JSON.parse(git("show", `${ref}:${f}`)).properties));
  return { data, routes };
}

const { data, routes } = loadHere();
const today = new Date().toISOString().slice(0, 10);
const year = currentSeasonYear(data, today);
const rows = season(data, year);
const fat = fatTuesday(year);
const cities = new Set(rows.map((r) => r.city));
const counties = new Set(data.parades.flatMap((p) => p.counties ?? []));
const count = (s) => rows.filter((r) => r.status === s).length;
const upcoming = rows.filter((r) => r.date >= today);
const next = upcoming[0];
const busiest = Object.entries(Object.groupBy(rows, (r) => r.date)).sort((a, b) => b[1].length - a[1].length)[0];
const miles = routes.reduce((s, r) => s + (r.lengthMiles ?? 0), 0);
const boxed = routes.reduce((s, r) => s + r.boxedIn, 0);

// The latest season the notices were gathered for is the one the yearly recheck works from.
const noticeYear = Math.max(...data.notices.map((n) => n.year));
const noticeGaps = paradesWithoutNotice(data, noticeYear);
const kinds = Object.entries(Object.groupBy(data.notices.filter((n) => n.year === noticeYear), (n) => n.kind));

const checked = [
  ...data.parades.flatMap((p) => Object.values(p.years ?? {}).map((e) => e.checked)),
  ...data.notices.map((n) => n.checked),
].filter(Boolean).sort();
const stale = checked.filter((c) => daysFrom(c, today) > STALE_DAYS).length;

const ready = readiness({ rows, routes, parades: data.parades, noticeGaps });
const when = (iso) => {
  const d = daysFrom(today, iso);
  return d === 0 ? "today" : d > 0 ? `in ${d} day${d === 1 ? "" : "s"}` : `${-d} days ago`;
};

let diffSection = [];
const baseRef = process.env.BASE_REF;
if (baseRef) {
  try {
    const base = loadAt(baseRef);
    const changes = dataDiff(base.data, data, base.routes, routes);
    diffSection = ["### What this change does to the data", "",
      changes.length ? changes.slice(0, 40).map((c) => `- ${c}`).join("\n") + (changes.length > 40 ? `\n- and ${changes.length - 40} more` : "") : "No changes to parades, notices, sources or routes.", ""];
  } catch (err) {
    diffSection = ["### What this change does to the data", "", `Could not read the data at \`${baseRef}\`: ${err.message.split("\n")[0]}`, ""];
  }
}

const md = [
  `## The ${year} season`,
  "",
  `**${rows.length} parades** in ${cities.size} towns across ${counties.size} counties, ${formatDate(rows[0].date)} to ${formatDate(rows.at(-1).date)}.`,
  next ? `Next up: **${next.name}** (${next.city}), ${formatDate(next.date)}, ${when(next.date)}. ` : "",
  `Fat Tuesday ${FAT_TUESDAY_MARK} ${formatDate(fat)}, ${when(fat)}. Busiest day: ${formatDate(busiest[0])}, ${busiest[1].length} parades.`,
  "",
  "| | Confirmed | Reported | Expected | Route miles traced | Boxed-in streets found |",
  "|---|---:|---:|---:|---:|---:|",
  `| **${year}** | ${count("confirmed")} | ${count("reported")} | ${count("expected")} | ${miles.toFixed(1)} | ${boxed} |`,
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
  `Sources: ${Object.keys(data.sources).length}, each date and notice carries its checked date (oldest ${checked[0]}, newest ${checked.at(-1)}). ${stale ? `**${stale} checked more than ${STALE_DAYS} days ago.**` : `None older than ${STALE_DAYS} days.`}`,
  `Notices for ${noticeYear}: ${kinds.map(([k, v]) => `${v.length} ${k}`).join(", ")}.`,
  "",
  ...diffSection,
  "<details><summary>Every parade on a timeline</summary>",
  "",
  gantt(rows, data.parades, fat, year),
  "",
  "Done: confirmed. Active: reported. Plain: expected from the usual slot.",
  "",
  "</details>",
  "",
  "<details><summary>How the dates are labelled</summary>",
  "",
  pie({ Confirmed: count("confirmed"), Reported: count("reported"), Expected: count("expected") }, `${year} dates by label`),
  "",
  "</details>",
].join("\n");
publish("season", md);
