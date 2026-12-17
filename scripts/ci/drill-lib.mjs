// The offline drill's pure parts: its command line, what it picks and changes, how its server
// routes a request, and its report. scripts/ci/offline-drill.mjs does the rest in real Chrome.
import { extname, join, resolve, sep } from "node:path";
import { routeGroups } from "../../lib/occurrences.mjs";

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
    const m = /^--(dist|before)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`unknown argument: ${argv[i]}`);
    const value = m[2] ?? argv[++i];
    if (!value || value.startsWith("--")) throw new Error(`--${m[1]} needs a folder`);
    out[m[1]] = value;
  }
  if (out.before !== null && resolve(out.before) === resolve(out.dist)) {
    throw new Error(`--before and --dist name the same build (${out.dist}); --before is an older build`);
  }
  return out;
}

// One report per flag mode, so the two drills of a pull request do not overwrite each other.
export const reportNameFor = (flags) => (Object.values(flags ?? {}).some(Boolean) ? "offline-drill-flags" : "offline-drill");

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

// The region card to tap and the series to open: the first region (in the picker's order) with a
// series that needs a map, and its first such series. With no map anywhere, the first series.
// `packs` is null when the build lists no needs (a build from before packs).
export function drillPick(build, regionsIndex) {
  const needs = build.needs ?? null;
  const ids = Object.keys(regionsIndex.index);
  const mapOf = (id) => needs?.[id]?.find((p) => p.startsWith("map:")) ?? null;
  const pick = (series) => {
    const r = regionsIndex.regions.find((x) => x.id === regionsIndex.index[series]);
    return { region: r.id, slug: r.slug, path: r.path ?? r.slug, series, packs: needs?.[series] ?? null, map: mapOf(series) };
  };
  for (const r of regionsIndex.regions) {
    const series = ids.find((id) => regionsIndex.index[id] === r.id && mapOf(id));
    if (series) return pick(series);
  }
  const first = regionsIndex.regions.map((r) => ids.find((id) => regionsIndex.index[id] === r.id)).find(Boolean);
  if (!first) throw new Error("data/regions.json lists no series");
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
export function drillReport({ title = "Offline drill", maps, steps, install = null, installError = null, notes = [] }) {
  const failed = steps.filter((s) => !s.ok);
  const headline = failed.length
    ? `**${failed.length} of ${steps.length} steps failed.**`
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
