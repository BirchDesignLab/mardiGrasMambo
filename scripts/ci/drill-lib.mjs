// The offline drill's pure parts: its command line, what it picks and changes, how its server
// routes a request, and its report. scripts/ci/offline-drill.mjs does the rest in real Chrome.
import { extname, join, resolve, sep } from "node:path";
import { routeGroups } from "../../lib/occurrences.mjs";
import { seriesNeeds } from "../../lib/offline.mjs";
import { publish } from "./publish.mjs";

// The page's registration, or null when there is none within 2 s (an eval must not hang on it).
export const REG = `Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 2000))])`;

// The in-page script behind both drivers' `ask`: posts `msg` to the worker that answers the page and
// resolves the first reply of one of `types` carrying its req id (prefixed `tag-`), or null after `ms`.
export const askScript = (msg, types, ms, tag) => `(async () => {
  const c = navigator.serviceWorker;
  c.startMessages();
  const w = c.controller ?? (await ${REG})?.active;
  if (!w) return null;
  const req = '${tag}-' + Math.random().toString(36).slice(2);
  return await new Promise((done) => {
    const on = (e) => {
      if (!e.data || e.data.req !== req || !${JSON.stringify(types)}.includes(e.data.type)) return;
      clearTimeout(timer);
      c.removeEventListener('message', on);
      done(e.data);
    };
    const timer = setTimeout(() => { c.removeEventListener('message', on); done(null); }, ${ms});
    c.addEventListener('message', on);
    w.postMessage({ ...${JSON.stringify(msg)}, req });
  });
})()`;

//   [--dist <dir>] [--before <dir>], each also as --name=<dir>
export function drillArgs(argv) {
  const out = { dist: "dist", before: null };
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(dist|before|region)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`unknown argument: ${argv[i]}`);
    const value = m[2] ?? argv[++i];
    if (!value || value.startsWith("--")) throw new Error(`--${m[1]} needs a ${m[1] === "region" ? "region id" : "folder"}`);
    out[m[1]] = value;
  }
  if (out.before !== null && resolve(out.before) === resolve(out.dist)) {
    throw new Error(`--before and --dist name the same build (${out.dist}); --before is an older build`);
  }
  return out;
}

// One report per flag mode, so the two drills of a pull request do not overwrite each other.
export const reportNameFor = (flags) => (Object.values(flags ?? {}).some(Boolean) ? "offline-drill-flags" : "offline-drill");

// The scenarios a run drills: all three, or with --before only the update. The failed install and
// the packs are about one build alone and ran in the plain run.
export const scenariosFor = (before) => (before ? ["The update"] : ["The update", "A failed install", "Repeatable packs"]);

// What the update scenario does with A's and B's versions. { run, ok, skip }: `run` false is an
// explicit skip (said in `skip`): a --before run whose two builds are the same version has nothing
// to update. In the plain run B must differ from A, and `ok` false is that failure.
export function updateVerdict(before, aVersion, bVersion) {
  const same = aVersion === bVersion;
  if (before && same) return { run: false, ok: true, skip: `The update: skipped, main's build and this one have the same version (${aVersion}), so a phone has nothing to update.` };
  return { run: true, ok: !same, skip: null };
}

// The map B must serve for the parade A saved a map for (`savedMap`, null when A had none). B's
// `needs` for that parade must still list a map, under any id; none left is a lost map, not a skip.
export function mapExpectation(savedMap, needs) {
  if (!savedMap) return { ok: true, map: null, detail: "skipped: main's build saved no map for this parade" };
  const map = (needs ?? []).find((id) => id.startsWith("map:")) ?? null;
  if (!map) return { ok: false, map: null, detail: `this build no longer lists a map for the parade; main saved ${savedMap}` };
  return { ok: true, map, detail: map === savedMap ? map : `${map}, main saved ${savedMap}` };
}

// The drill's report goes to the console, the job summary and ci-out/. A --before run adds its
// section to what the plain run wrote; the plain run overwrites.
export function publishDrill({ before, flags, results, dir }) {
  const md = drillReport(before ? { ...results, title: BEFORE_TITLE, outcome: results.outcome ?? "update" } : results);
  publish(reportNameFor(flags), md, { append: Boolean(before), ...(dir ? { dir } : {}) });
}
const BEFORE_TITLE = "Offline drill, from main's version to this one";

const drawn = (inputs) => (e) => routeGroups(e).some((g) => Object.hasOwn(inputs.routeFeatures, g));

// The data change B ships: one series renamed, by default the first with a drawn route in the
// first region that has one. Returns new inputs; the given ones are not touched.
export function tweakData(inputs, series) {
  const events = inputs.model.events;
  let target;
  if (series !== undefined) {
    target = events.find((e) => e.id === series);
    if (!target) throw new Error(`no series ${series} to rename`);
  } else {
    for (const region of Object.keys(inputs.model.regions)) {
      target = events.find((e) => e.region === region && drawn(inputs)(e));
      if (target) break;
    }
    if (!target) throw new Error("no region has a series with a drawn route");
  }
  const name = `${target.name} (drill)`;
  const model = { ...inputs.model, events: events.map((e) => (e === target ? { ...e, name } : e)) };
  return { inputs: { ...inputs, model }, series: target.id, name };
}

// A build with no map sources still gets map packs: a few bytes per drawn group, so saving and
// installing a map is drilled even where the map cannot be drawn.
export function standInPacks(inputs) {
  const groups = new Set(inputs.model.events.flatMap(routeGroups).filter((g) => Object.hasOwn(inputs.routeFeatures, g)));
  return Object.fromEntries([...groups].sort().map((g) => [g, new TextEncoder().encode(`offline drill stand-in map pack ${g}\n`)]));
}

// The packs one series needs (without core) in `build`: main's older builds list them per series, this
// one lists maps per division, so the series itself (`events`, its region's) says which maps it uses.
// An older entry always leads with its `region:` pack; a division's list (which may share the series' id) never does.
// Null when the build lists no needs, or the series is not in `events`.
export function needsOfSeries(build, series, events = []) {
  if (!build.needs) return null;
  const listed = build.needs[series];
  if (Array.isArray(listed) && String(listed[0]).startsWith("region:")) return listed;
  const own = events.find((e) => e.id === series);
  return own ? seriesNeeds(own, build.packs ?? {}) : null;
}

// The region card to tap and the series to open: the first region (in the picker's order) with a
// series that needs a map, and its first such series. With no map anywhere, the first series.
// `packs` is null when the build lists no needs (a build from before packs).
// `eventsOf(region)` gives the region's series (data/r/<region>/events.json), for a build that lists maps per division.
// Older builds carry the index in the region list and have no separate file.
// `only` names one region, for a change that touches its maps and not the first region's.
export function drillPick(build, { regions, index }, eventsOf = () => [], readIndex, only = null) {
  if (only) regions = regions.filter((r) => r.id === only);
  index ??= readIndex().index;
  const ids = Object.keys(index);
  const needsOf = (id) => needsOfSeries(build, id, eventsOf(index[id]));
  const mapOf = (id) => needsOf(id)?.find((p) => p.startsWith("map:")) ?? null;
  const pick = (series) => {
    const r = regions.find((x) => x.id === index[series]);
    return { region: r.id, slug: r.slug, path: r.path ?? r.slug, series, packs: needsOf(series), map: mapOf(series) };
  };
  for (const r of regions) {
    const series = ids.find((id) => index[id] === r.id && mapOf(id));
    if (series) return pick(series);
  }
  const first = regions.map((r) => ids.find((id) => index[id] === r.id)).find(Boolean);
  if (!first) throw new Error("the parade index lists no series");
  return pick(first);
}

// The ready strip's line (S5) for a build, its day where the parades are.
export function readyLine(built, timeZone) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(built));
  return `Ready for no signal. List from ${day}.`;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ics": "text/calendar; charset=utf-8",
};

// Where a request goes: { status: 200, file, type } under `root` (which may be switched), 400 for
// a path that does not decode, 403 for one that leaves the root, 500 for the one path told to fail.
export function serverRoutes(root) {
  let failing = null;
  return {
    root,
    fail(path) {
      failing = path;
    },
    route(url) {
      let path;
      try {
        path = decodeURIComponent(new URL(url, "http://drill.invalid").pathname);
      } catch {
        return { status: 400 };
      }
      if (path === failing) return { status: 500 };
      if (path.endsWith("/")) path += "index.html";
      const base = resolve(this.root);
      const file = join(base, path);
      if (path.split(/[\\/]/).includes("..") || path.includes("\0") || !file.startsWith(base + sep)) return { status: 403 };
      return { status: 200, file, type: TYPES[extname(file)] ?? "application/octet-stream" };
    },
  };
}

const cell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

// Asks Chrome (`send`, a tab's DevTools call) for the page's installability errors. Fails only on
// a manifest or icon error. A call that fails, or an answer with no error list, is a check that did
// not run: install stays null and the reason is kept for the report, never read as "no errors".
export async function installCheck(send) {
  let answer;
  try {
    answer = await send("Page.getInstallabilityErrors");
  } catch (err) {
    return { install: null, error: String(err?.message ?? err).split("\n")[0] };
  }
  if (!Array.isArray(answer?.installabilityErrors)) return { install: null, error: "Chrome gave no installability error list" };
  const install = answer.installabilityErrors.map((e) => e.errorId);
  const named = install.filter((id) => /manifest|icon/i.test(id));
  return { install, error: null, ok: !named.length, detail: named.length ? named.join(", ") : `${install.length} other error(s)` };
}

// `results`: { maps: "real" | "stand-in" | "none", steps: [{ scenario, label, ok, detail }],
// install: [installability error ids] or null when not reached or not run, installError: why the
// install check could not run, or null, notes: [lines] }.
// `outcome`: "plain" (the default), "update" (a --before run that went through) or "skipped" (a --before
// run with nothing to update). Failed steps come first whatever the outcome. `mapSkipped`: the update had
// no saved map to check, so its headline does not claim one came back.
export function drillReport({ title = "Offline drill", outcome = "plain", mapSkipped = false, maps, steps, install = null, installError = null, notes = [] }) {
  const failed = steps.filter((s) => !s.ok);
  const headline = failed.length
    ? `**${failed.length} of ${steps.length} steps failed.**`
    : outcome === "skipped" ? "**Skipped.** No step ran: main's build and this one are the same version, so there is nothing to update."
    : outcome === "update" ? `Every step passed: a parade saved on main's version, this version installed whole beside it, the signal lost, the browser killed and reopened, and the list, the parade${mapSkipped ? "" : ", its map"} and a day were there and current${mapSkipped ? " (main's build saved no map for it, so no map was checked)" : ""}.`
    : "Every step passed: a parade saved, a data change installed whole, the signal lost, the browser killed and reopened, and everything saved was there and current; a failed install left the old copy working.";
  return [
    `## ${title}`,
    "",
    headline,
    ...(failed.length ? ["", ...failed.map((s) => `- ${s.scenario}: ${s.label}: ${s.detail}`)] : []),
    "",
    "| Scenario | Step | Result | What it saw |",
    "|---|---|---|---|",
    ...steps.map((s) => `| ${cell(s.scenario)} | ${cell(s.label)} | ${s.ok ? "pass" : "**fail**"} | ${cell(s.detail)} |`),
    "",
    maps === "stand-in"
      ? "The build had no map packs, so the maps were stand-ins: a few bytes per route group, saved and installed like real ones but not drawn."
      : maps === "none" ? "The build lists no packs, so no map was saved." : "The maps were the build's real map packs.",
    "",
    install === null ? (installError ? `Install check: could not run: ${installError}.` : "Install check: not reached.")
      : install.length ? `Install check: Chrome named ${install.map((e) => `\`${e}\``).join(", ")}.` : "Install check: Chrome named no installability errors.",
    ...(notes.length ? ["", ...notes.map((n) => `- ${n}`)] : []),
  ].join("\n");
}
