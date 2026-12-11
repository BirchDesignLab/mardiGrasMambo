// Builds the static site: plans the output files, writes them. Node side only.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { esc } from "./views.mjs";
import { cardFiles } from "./card.mjs";
import { reportAddress } from "./links.mjs";
import { slimRoutes } from "./slim-routes.mjs";
import { stripCommentLines } from "./strip-comments.mjs";
import { regionData, regionRoutes, regionDriveTimes, regionClosures, regionsIndex } from "./region-split.mjs";
import { newestSeason } from "./occurrences.mjs";
import { makeOn } from "./flags.mjs";

// The admin screen's modules: under admin/, saved with the extras, never in the core.
export const ADMIN_LIBS = ["admin.mjs", "admin-notes.mjs", "admin-views.mjs"];

export const BROWSER_LIBS = ["regions.mjs", "calendars/dates.mjs", "calendars/slots.mjs", "calendars/carnival.mjs", "calendars/civil.mjs", "occurrences.mjs", "notices.mjs", "season.mjs", "view-model.mjs", "links.mjs", "ics.mjs", "views.mjs", "offline.mjs", "map-data.mjs", "walk-rings.mjs", "boxed-in.mjs", "report.mjs", "tools.mjs", "sun.mjs", "along.mjs", "qr.mjs", "sightings.mjs", "parking-reports.mjs", "live.mjs", "flags.mjs", "clock.mjs", "status.mjs"];

// Quoted with ", ' or a backtick: a template literal must not slip past the guard.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'`]([^"'`]+)["'`]/g;

// Each specifier is read against the importing file's own folder, so lib/calendars/slots.mjs may
// import "./dates.mjs" and lib/occurrences.mjs "./calendars/dates.mjs".
function checkImports(name, text) {
  for (const m of text.matchAll(SPECIFIER)) {
    const spec = m[1];
    const file = /^\.\.?\//.test(spec) ? posix.normalize(posix.join(posix.dirname(name), spec)) : null;
    if (file === null || !BROWSER_LIBS.includes(file)) {
      throw new Error(`lib/${name} imports ${spec}, which the browser does not get`);
    }
  }
}

// Paths the page can live without (the map and the outside code that draws it). The service
// worker saves them one by one after the core files, so a weak signal cannot stop the core install.
export const isExtra = (path) => path.startsWith("vendor/") || path.startsWith("map/") || path.startsWith("admin/");

// Paths that belong to one region: its data and its map. The phone saves a region's files only once
// that region is picked (see sw.js), so a phone on the Coast never stores New Orleans.
export const regionOf = (path) => {
  const d = /^data\/r\/([a-z0-9-]+)\//.exec(path);
  if (d) return d[1];
  const m = /^map\/region-([a-z0-9-]+)\.pmtiles$/.exec(path);
  return m ? m[1] : null;
};

// The two web fonts of the design, kept in site/fonts/ (site/fonts/README.md). The build uses them only
// when both are given; the page then falls back to system fonts. The licence files travel with them.
export const FONT_FILES = ["fonts/hepta-slab-900.woff2", "fonts/archivo-condensed-800.woff2"];
export const FONT_LICENCES = ["fonts/OFL-hepta-slab.txt", "fonts/OFL-archivo.txt"];
export const FONT_CSS = [
  '@font-face { font-family: "Hepta Slab"; font-weight: 900; font-style: normal; font-display: swap; src: url("fonts/hepta-slab-900.woff2") format("woff2"); }',
  '@font-face { font-family: "Archivo Mambo Condensed"; font-weight: 800; font-style: normal; font-display: swap; src: url("fonts/archivo-condensed-800.woff2") format("woff2"); }',
].join("\n") + "\n";

// Paths the phone never saves: route cards, which are for other sites to show, and the font licences.
export const isUncached = (path) => path.startsWith("card/") || FONT_LICENCES.includes(path);

// Hosting files are read by the host, never by the page: not saved on the phone, not counted in its budget.
export const isHosting = (path) => path === "_headers";

const originOf = (address) => (typeof address === "string" && address ? new URL(address).origin : null);

// The Content-Security-Policy for the built page: what the page uses and nothing else. The one inline
// script (the import map) is allowed by its hash. The send addresses come from the edition; the
// check script and frame are allowed only when the form's check is turned on.
export function contentSecurityPolicy({ html, config }) {
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  const check = config.turnstileSiteKey ? ["https://challenges.cloudflare.com"] : [];
  const send = [...new Set([originOf(config.live), originOf(reportAddress(config))].filter(Boolean))];
  return [
    "default-src 'self'",
    `script-src 'self' ${[...inline, ...check].join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'", // the page sets style attributes
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${["'self'", ...send].join(" ")}`,
    "worker-src 'self' blob:", // the map library runs in a worker made from a blob
    "child-src 'self' blob:", // the same, for browsers that predate worker-src (older Safari)
    `frame-src ${check.length ? check.join(" ") : "'none'"}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

// `extraFiles` is an optional map of output path to text or bytes, copied as they are: the map
// library, the map style layers and the map file. Every path must pass isExtra.
// `commit` is optional: { sha, dirty }, written into build.json only.
// `model` is the flat view of the data (lib/data-files.mjs flat); `edition` is data/edition.json.
// `flags` is name -> boolean (lib/flags.mjs resolveFlags): hashed with its keys sorted, so turning one on reaches phones
// as an update, and written into build.json for the page. With `events` off, only carnival parades
// reach the phone.
// `preview` is optional: { pr }. Forces every flag on, drops the send and check addresses, adds `X-Robots-Tag: noindex`.
// `fontFiles` is an optional map of output path (fonts/...) to bytes: the two woff2 files and their
// licence texts. Used only when both woff2 files are there; their rules are added to the built app.css.
export function planBuild({ siteFiles, libFiles, model, routeFeatures, edition, builtIso, extraFiles = {}, fontFiles = {}, driveTimes, closures, commit, flags: given = {}, preview }) {
  // Preview builds (contract C2): every flag on, and nothing that sends or checks leaves the page.
  const flags = Object.fromEntries(Object.keys(given).sort().map((k) => [k, preview ? true : given[k]]));
  if (preview) edition = { ...edition, live: null, corrections: null, turnstileSiteKey: null };
  const on = makeOn(flags);
  // Asked only for a series that is not a carnival parade, so data with none needs no such flag.
  const shown = (e) => (e.kind === "parade" && e.calendar === "carnival") || on("events");
  const data = { ...model, events: (model.events ?? []).filter(shown) };
  const files = new Map();
  const html = siteFiles["index.html"]
    .replaceAll("{{name}}", esc(edition.name))
    .replaceAll("{{tagline}}", esc(edition.tagline));
  if (html.includes("{{")) throw new Error("index.html still holds a {{ placeholder");
  files.set("index.html", html);
  const fonts = FONT_FILES.every((p) => fontFiles[p] !== undefined);
  files.set("app.css", fonts ? siteFiles["app.css"].replace(/\n*$/, "\n") + FONT_CSS : siteFiles["app.css"]);
  // Browser modules go out without their comment-only lines (lib/strip-comments.mjs); the repo keeps them.
  files.set("app.mjs", stripCommentLines(siteFiles["app.mjs"]));
  if (siteFiles["map.mjs"] !== undefined) files.set("map.mjs", stripCommentLines(siteFiles["map.mjs"]));
  if (siteFiles["status.mjs"] !== undefined) files.set("status.mjs", stripCommentLines(siteFiles["status.mjs"]));
  if (siteFiles["offline.mjs"] !== undefined) files.set("offline.mjs", stripCommentLines(siteFiles["offline.mjs"]));
  files.set("icon.svg", siteFiles["icon.svg"]);
  // Light or dark before the first paint: a few lines, loaded ahead of the stylesheet.
  if (siteFiles["theme.js"] !== undefined) files.set("theme.js", siteFiles["theme.js"]);
  // The edition names the page; a name left in the base file must not override it.
  const manifest = { ...JSON.parse(siteFiles["manifest.webmanifest"]), name: edition.name, short_name: edition.shortName ?? edition.name };
  files.set("manifest.webmanifest", JSON.stringify(manifest, null, 2) + "\n");
  // The guard reads what the browser gets, so a comment that reads like an import is no import.
  for (const name of BROWSER_LIBS) {
    if (typeof libFiles[name] !== "string") throw new Error(`lib/${name} is missing from libFiles`);
    const text = stripCommentLines(libFiles[name]);
    checkImports(name, text);
    files.set(`lib/${name}`, text);
  }
  // The admin screen: its glue and its own copies of the admin modules, all under admin/.
  if (siteFiles["admin.mjs"] !== undefined) {
    files.set("admin/app.mjs", stripCommentLines(siteFiles["admin.mjs"]));
    for (const name of ADMIN_LIBS) {
      if (typeof libFiles[name] !== "string") throw new Error(`lib/${name} is missing from libFiles`);
      for (const m of libFiles[name].matchAll(SPECIFIER)) {
        if (!ADMIN_LIBS.includes(m[1].replace(/^\.\//, ""))) throw new Error(`lib/${name} imports ${m[1]}, which the admin screen does not get`);
      }
      files.set(`admin/lib/${name}`, stripCommentLines(libFiles[name]));
    }
  }
  // One set of data files per region with any series (lib/region-split.mjs), and the list of regions.
  // A region's count is its rolling runs only, so a region whose runs are all cancelled still gets its files.
  // The latest season the data holds, so the output does not move with the build's clock.
  const season = newestSeason(data.events) ?? builtIso.slice(0, 4);
  const maps = Object.keys(extraFiles).map(regionOf).filter(Boolean);
  const index = regionsIndex(data, season, maps);
  files.set("data/regions.json", JSON.stringify(index));
  const slim = (k, v) => (k === "defHash" ? undefined : typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v);
  for (const r of index.regions.filter((x) => data.events.some((e) => e.region === x.id))) {
    const phone = regionData(data, r.id);
    const dir = `data/r/${r.id}`;
    files.set(`${dir}/events.json`, JSON.stringify(phone));
    // The phone's copy: lines thinned to within a metre (lib/slim-routes.mjs), positions to 5 decimals
    // (about a metre), and no defHash (a build-side key).
    files.set(`${dir}/routes.json`, JSON.stringify(slimRoutes(regionRoutes(routeFeatures, phone.events)), slim));
    const drive = regionDriveTimes(driveTimes, phone.events);
    if (drive !== undefined) files.set(`${dir}/drive-times.json`, JSON.stringify(drive));
    // Drawn closures: positions are already 5 decimals; the build-side defHash is left off.
    const drawn = regionClosures(closures, phone.notices);
    if (drawn !== undefined) files.set(`${dir}/closures.json`, JSON.stringify(drawn, (k, v) => (k === "defHash" ? undefined : v)));
    // A short address per region (/coast, /nola, /mobile): a page that sends the browser on. No
    // script, so the page's Content-Security-Policy needs no change.
    const to = `../#/r/${esc(r.slug)}`;
    files.set(`${r.slug}/index.html`, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${to}"><title>${esc(r.name)}</title><a href="${to}">${esc(r.name)}</a>\n`);
  }
  files.set("data/edition.json", JSON.stringify(edition, null, 2) + "\n");
  for (const [path, svg] of Object.entries(cardFiles({ events: data.events, routeFeatures, siteName: edition.name, season }))) files.set(path, svg);
  if (fonts) for (const path of [...FONT_FILES, ...FONT_LICENCES]) if (fontFiles[path] !== undefined) files.set(path, fontFiles[path]);
  for (const path of Object.keys(extraFiles).sort()) {
    if (!isExtra(path)) throw new Error(`extra file ${path} must be under vendor/ or map/`);
    if (path.startsWith("admin/")) throw new Error(`extra file ${path}: admin/ comes from the site files`);
    files.set(path, extraFiles[path]);
  }
  if (siteFiles["_headers"] !== undefined) {
    let headers = siteFiles["_headers"].replace("{{csp}}", () => contentSecurityPolicy({ html, config: edition }));
    // Inside the /* rule, after its last header line, so no preview address is indexed.
    if (preview) {
      headers = headers.replace(/^(\/\*(\r?\n)(?: {2}.*\r?\n)*)/m, (_, rule, nl) => `${rule}  X-Robots-Tag: noindex${nl}`);
      if ((headers.match(/^ {2}X-Robots-Tag: noindex\r?$/gm) ?? []).length !== 1) throw new Error("site/_headers: could not add X-Robots-Tag to the /* rule");
    }
    files.set("_headers", headers);
  }
  const hash = createHash("sha256");
  // The unfilled sw.js template is hashed too, so the version moves when the worker's code does.
  const hashed = new Map(files).set("sw.js", siteFiles["sw.js"]);
  for (const path of [...hashed.keys()].sort()) hash.update(path).update("\0").update(hashed.get(path)).update("\0");
  hash.update("flags").update("\0").update(JSON.stringify(flags));
  const version = hash.digest("hex").slice(0, 12);
  // `map` tells the page whether this build carries any map file, `maps` which regions have one, so
  // it does not ask for one it lacks.
  // `commit` is recorded after the version, never hashed: a docs-only merge must not make every phone fetch a new version.
  files.set("build.json", JSON.stringify({ version, built: builtIso, map: maps.length > 0, maps, commit: commit?.sha ?? null, dirty: commit?.dirty ?? null, flags, ...(preview ? { preview: { pr: preview.pr } } : {}) }) + "\n");
  const sha = (p) => createHash("sha256").update(files.get(p)).digest("hex");
  const precache = ["./", ...[...files.keys()].filter((p) => !isExtra(p) && !isUncached(p) && !isHosting(p) && !regionOf(p))];
  // Each extra with the SHA-256 of its bytes: the worker keeps an unchanged file across versions.
  const extra = [...files.keys()].filter((p) => isExtra(p) && !regionOf(p)).map((p) => [p, sha(p)]);
  // Each region's files, data first and its map last, saved once the page says that region is picked.
  const regionFiles = {};
  const mapLast = (a, b) => Number(a.startsWith("map/")) - Number(b.startsWith("map/"));
  for (const p of [...files.keys()].filter(regionOf).sort(mapLast)) (regionFiles[regionOf(p)] ??= []).push([p, sha(p)]);
  files.set("sw.js", siteFiles["sw.js"]
    .replace("/*VERSION*/", () => JSON.stringify(version))
    .replace("/*PRECACHE*/", () => JSON.stringify(precache))
    .replace("/*EXTRA*/", () => JSON.stringify(extra))
    .replace("/*REGIONS*/", () => JSON.stringify(regionFiles)));
  return { files, version };
}

// The commit a build came from: MAMBO_COMMIT, else GITHUB_SHA, else git HEAD (null when git is missing).
// `git(...args)` returns trimmed stdout or null. Only a sha read from git says whether tracked files differ.
export function resolveCommit({ env, git }) {
  const envSha = env.MAMBO_COMMIT || env.GITHUB_SHA || null;
  if (envSha) return { sha: envSha, dirty: false };
  const sha = git("rev-parse", "HEAD") || null;
  return { sha, dirty: sha ? git("status", "--porcelain", "--untracked-files=no") !== "" : false };
}

export function writeBuild(plan, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  for (const [path, text] of plan.files) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text); // text is written as UTF-8, bytes as they are
  }
}
