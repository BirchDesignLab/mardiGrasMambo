// Builds the static site: plans the output files, writes them. Node side only.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { esc } from "./views.mjs";
import { cardFiles } from "./card.mjs";
import { outsideHosts } from "./wire.mjs";
import { slimRoutes } from "./slim-routes.mjs";
import { encodeDrive, encodeEvents, encodeRoutes } from "./route-code.mjs";
import { stripCommentLines } from "./strip-comments.mjs";
import { minifyCss } from "./minify-css.mjs";
import { coreImportsOutside, dropExports, unusedExports } from "./tree-shake.mjs";
import { regionData, regionRoutes, regionDriveTimes, regionClosures, regionsIndex, paradeIndex, regionBoxes } from "./region-split.mjs";
import { newestSeason, routeGroups } from "./occurrences.mjs";
import { broadsideFiles } from "./broadside.mjs";
import { changesFiles } from "./changes.mjs";
import { embedFiles } from "./embed.mjs";
import { MAP_LIBS, mapPackName, needsFor, packOf, planPacks } from "./packs.mjs";
import { fill, isPublicOnly, pageFiles as buildPages, siteHead } from "./pages.mjs";
import { feedFiles as buildFeed } from "./feed.mjs";
import { makeOn } from "./flags.mjs";
import { pmtilesHeader } from "./map-cut.mjs";
import { facts, phoneFacts } from "./facts.mjs";

// The admin screen's modules: under admin/, in the admin pack, never in the core.
export const ADMIN_LIBS = ["admin.mjs", "admin-notes.mjs", "admin-views.mjs"];

export const FEATURE_FILES = ["block.mjs", "near.mjs", "display.mjs", "weather.mjs"];
// The modules only a flagged feature imports, page and lib alike (lib/packs.mjs FEATURE_PACKS).
const FEATURE_LIBS = [...FEATURE_FILES, "report-form.mjs", "ready.mjs", "ready-views.mjs"];
const FEATURE_PAGES = [...FEATURE_FILES, "report.mjs"];
export const BROWSER_LIBS = [...FEATURE_LIBS, "regions.mjs", "calendars/dates.mjs", "calendars/slots.mjs", "calendars/carnival.mjs", "calendars/civil.mjs", "occurrences.mjs", "notices.mjs", "season.mjs", "view-model.mjs", "links.mjs", "ics.mjs", "views.mjs", "offline.mjs", "map-legend.mjs", "map-data.mjs", "walk-rings.mjs", "boxed-in.mjs", "report.mjs", "tools.mjs", "distance-words.mjs", "location-help.mjs", "sun.mjs", "along.mjs", "qr.mjs", "sightings.mjs", "live-words.mjs", "live-fetch.mjs", "live-outbox.mjs", "live-poll.mjs", "route-geometry.mjs", "route-code.mjs", "parking-reports.mjs", "live.mjs", "live-views.mjs", "flags.mjs", "clock.mjs", "status.mjs", "wire.mjs", "stale.mjs", "passes.mjs", "chart.mjs", "art.mjs", "sign.mjs"];

// Quoted with ", ' or a backtick: a template literal must not slip past the guard.
// An inline block comment may sit before the literal: import(/* note */ "./x.mjs"). Each comment ends at
// its own first */, so a match cannot run on to a later import's comment and swallow what lies between.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*["'`]([^"'`]+)["'`]/g;

// Each specifier is read against the importing file's own folder, so lib/calendars/slots.mjs may
// import "./dates.mjs" and lib/occurrences.mjs "./calendars/dates.mjs".
function checkImports(name, text, allowed = BROWSER_LIBS) {
  for (const m of text.matchAll(SPECIFIER)) {
    const spec = m[1];
    const file = /^\.\.?\//.test(spec) ? posix.normalize(posix.join(posix.dirname(name), spec)) : null;
    if (file === null || !allowed.includes(file)) {
      throw new Error(`lib/${name} imports ${spec}, which the browser does not get`);
    }
  }
}

// The two web fonts of the design, kept in site/fonts/ (site/fonts/README.md). The build uses them only
// when both are given; the page then falls back to system fonts. The licence files travel with them.
export const FONT_FILES = ["fonts/hepta-slab-900.woff2", "fonts/archivo-condensed-800.woff2"];
export const FONT_LICENCES = ["fonts/OFL-hepta-slab.txt", "fonts/OFL-archivo.txt"];
export const FONT_CSS = [
  '@font-face { font-family: "Hepta Slab"; font-weight: 900; font-style: normal; font-display: swap; src: url("fonts/hepta-slab-900.woff2") format("woff2"); }',
  '@font-face { font-family: "Archivo Mambo Condensed"; font-weight: 800; font-style: normal; font-display: swap; src: url("fonts/archivo-condensed-800.woff2") format("woff2"); }',
].join("\n") + "\n";

// The stylesheet as built: the site's own css, plus the font rules when both font files are there. The preview pictures draw with the same function.
export const builtCss = (css, withFonts) => (withFonts ? css.replace(/\n*$/, "\n") + FONT_CSS : css);

const originOf = (address) => (typeof address === "string" && address ? new URL(address).origin : null);

// The Content-Security-Policy for the built page: what the page uses and nothing else. The one inline
// script (the import map) is allowed by its hash. The page may call the live address from the
// edition and the outside hosts the wire lists (the bot check, only with its site key).
export function contentSecurityPolicy({ html, config }) {
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  const check = outsideHosts({ botCheck: Boolean(config.turnstileSiteKey) });
  const send = [originOf(config.live)].filter(Boolean);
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
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

// Preview jobs run before the build and must see the same series and redactions as the pages.
export function publicInputs({ model, edition, routeFeatures, flags: given = {}, preview }) {
  const flags = Object.fromEntries(Object.keys(given).sort().map((k) => [k, preview ? true : given[k]]));
  const config = preview ? { ...edition, live: null, corrections: null, turnstileSiteKey: null } : edition;
  const on = makeOn(flags);
  const shown = (e) => (e.kind === "parade" && e.calendar === "carnival") || on("events");
  const data = { ...model, edition: config, events: (model.events ?? []).filter(shown) };
  return { data, config, routes: routeFeatures, flags };
}

// `mapPacks` is an optional map of route group to the bytes of its map file, written at its hashed name
// (lib/packs.mjs mapPackName). `mapLibraryFiles` is an optional map of output path to text or bytes, copied as
// they are: the map library and the map style layers. They go out only when there is a map pack.
// `siteFiles` may also hold icons/<name>.png, written as they are.
// `commit` is optional: { sha, dirty }, written into build.json only.
// `model` is the flat view of the data (lib/data-files.mjs flat); `edition` is data/edition.json.
// `flags` is name -> boolean (lib/flags.mjs resolveFlags): hashed with its keys sorted, so turning one on reaches phones
// as an update, and written into build.json for the page. With `events` off, only carnival parades
// reach the phone.
// `preview` is optional: { pr }. Forces every flag on, drops the send and check addresses, adds `X-Robots-Tag: noindex`.
// `fontFiles` is an optional map of output path (fonts/...) to bytes: the two woff2 files and their
// licence texts. Used only when both woff2 files are there; their rules are added to the built app.css.
// `watch` is data/watch.json, the source watcher's notes; each region gets its own.
export function planBuild(inputs) {
  const { siteFiles, libFiles, builtIso, mapPacks = {}, mapLibraryFiles = {}, fontFiles = {}, driveTimes, closures, watch, commit, flagWords: words = {}, preview, minifyJs = null,
    previewFiles = {}, pageFiles = buildPages, feedFiles = buildFeed } = inputs;
  const shared = publicInputs(inputs);
  const { data, config: edition, routes: routeFeatures, flags } = shared;
  if (typeof edition.storagePrefix !== "string" || edition.storagePrefix === "") throw new Error("the edition has no storagePrefix");
  const files = new Map();
  // The shell keeps its {{head}} marker: the root page gets the site's own tags, each page its own (lib/pages.mjs).
  const shell = siteFiles["index.html"]
    .replaceAll("{{name}}", esc(edition.name))
    .replaceAll("{{tagline}}", esc(edition.tagline));
  const html = shell.replaceAll("{{head}}", () => siteHead(edition, previewFiles));
  if (html.includes("{{")) throw new Error("index.html still holds a {{ placeholder");
  files.set("index.html", html);
  const fonts = FONT_FILES.every((p) => fontFiles[p] !== undefined);
  // The phone gets the stylesheet minified (lib/minify-css.mjs); the repo keeps it readable.
  files.set("app.css", minifyCss(builtCss(siteFiles["app.css"], fonts)));
  // Browser modules go out without their comment-only lines (lib/strip-comments.mjs); the repo keeps them.
  files.set("app.mjs", stripCommentLines(siteFiles["app.mjs"]));
  // Like the map library, the map's code goes out only with a map pack.
  if (siteFiles["map.mjs"] !== undefined && Object.keys(mapPacks).length > 0) files.set("map.mjs", stripCommentLines(siteFiles["map.mjs"]));
  if (siteFiles["status.mjs"] !== undefined) files.set("status.mjs", stripCommentLines(siteFiles["status.mjs"]));
  if (siteFiles["offline.mjs"] !== undefined) files.set("offline.mjs", stripCommentLines(siteFiles["offline.mjs"]));
  for (const name of ["live.mjs", "location-help.mjs", "chart.mjs", "locate.mjs", "guide.mjs", "meet.mjs"]) {
    if (siteFiles[name] !== undefined) files.set(name, stripCommentLines(siteFiles[name]));
  }
  files.set("icon.svg", siteFiles["icon.svg"]);
  for (const name of Object.keys(siteFiles).filter((n) => /^icons\/[^/]+\.png$/.test(n)).sort()) files.set(name, siteFiles[name]);
  // Light or dark before the first paint: a few lines, loaded ahead of the stylesheet.
  if (siteFiles["address.js"] !== undefined) files.set("address.js", stripCommentLines(siteFiles["address.js"]));
  if (siteFiles["theme.js"] !== undefined) files.set("theme.js", siteFiles["theme.js"]);
  // The edition names the page; a name left in the base file must not override it.
  const manifest = { ...JSON.parse(siteFiles["manifest.webmanifest"]), name: edition.name, short_name: edition.shortName ?? edition.name, description: edition.tagline };
  files.set("manifest.webmanifest", JSON.stringify(manifest, null, 2) + "\n");
  // The guard reads what the browser gets, so a comment that reads like an import is no import.
  // A map lib is built only with a map pack, like map.mjs: without one it would be an orphan mapcode pack.
  for (const name of BROWSER_LIBS) {
    if (typeof libFiles[name] !== "string") throw new Error(`lib/${name} is missing from libFiles`);
    const text = stripCommentLines(libFiles[name]);
    checkImports(name, text);
    if (!MAP_LIBS.includes(name) || Object.keys(mapPacks).length > 0) files.set(`lib/${name}`, text);
  }
  const sharedModules = [...files.keys()].filter((p) => p.endsWith(".mjs") && packOf(p) === "core");
  // A shared module must not import a feature's own module: with its flag off that file is not saved offline.
  const coreLibs = BROWSER_LIBS.filter((n) => !FEATURE_LIBS.includes(n) && !MAP_LIBS.includes(n));
  for (const name of coreLibs) checkImports(name, stripCommentLines(libFiles[name]), coreLibs);
  for (const file of FEATURE_PAGES) {
    if (siteFiles[file] === undefined) continue;
    const page = stripCommentLines(siteFiles[file]);
    checkImports(file, page, [...sharedModules, ...FEATURE_LIBS]);
    files.set(file, page);
  }
  // The admin screen: its glue and its own copies of the admin modules, all under admin/.
  if (siteFiles["admin.mjs"] !== undefined) {
    files.set("admin/app.mjs", stripCommentLines(siteFiles["admin.mjs"]));
    if (siteFiles["admin.css"] !== undefined) files.set("admin/admin.css", minifyCss(siteFiles["admin.css"]));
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
  // A region has a map when one of its series uses a group that has a map pack.
  const mapRegions = [...new Set(data.events.filter((e) => routeGroups(e).some((g) => Object.hasOwn(mapPacks, g))).map((e) => e.region))];
  const index = regionsIndex(data, season, mapRegions, regionBoxes(data.events, routeFeatures));
  files.set("data/regions.json", JSON.stringify(index));
  files.set("data/index.json", JSON.stringify(paradeIndex(data)));
  const slim = (k, v) => (k === "defHash" ? undefined : typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v);
  for (const r of index.regions.filter((x) => data.events.some((e) => e.region === x.id))) {
    const phone = regionData(data, r.id, builtIso.slice(0, 10));
    const dir = `data/r/${r.id}`;
    // The page looks a notice up by its id only to find its drawn closure, so one with none goes without the id.
    const drawn = regionClosures(closures, phone.notices);
    const notices = phone.notices.map((n) => (Object.hasOwn(drawn?.closures ?? {}, n.id) ? n : { ...n, id: undefined }));
    // The region's name, box and pages are in regions.json; its own file only says which region it is.
    // A source's publisher, a run's slotException and a series' counties serve the repo's own checks and the
    // feeds; no page reads them.
    files.set(`${dir}/events.json`, JSON.stringify(encodeEvents({ ...phone, notices, region: { id: r.id } }), (k, v) => (k === "publisher" || k === "slotException" || k === "counties" ? undefined : v)));
    // The phone's copy: lines thinned to within a metre (lib/slim-routes.mjs), positions to 5 decimals
    // (about a metre), lines written as strings (lib/route-code.mjs), and no defHash (a build-side key).
    files.set(`${dir}/routes.json`, JSON.stringify(encodeRoutes(slimRoutes(regionRoutes(routeFeatures, phone.events))), slim));
    const drive = regionDriveTimes(driveTimes, phone.events);
    if (drive !== undefined) files.set(`${dir}/drive-times.json`, JSON.stringify(encodeDrive(drive)));
    // Drawn closures: positions are already 5 decimals; the build-side defHash is left off.
    if (drawn !== undefined) files.set(`${dir}/closures.json`, JSON.stringify(drawn, (k, v) => (k === "defHash" ? undefined : v)));
    // Always written, so a phone offline reads "no notes" from its saved copy rather than a failed fetch.
    const ids = new Set(phone.events.map((e) => e.id));
    files.set(`${dir}/watch.json`, JSON.stringify((watch?.notes ?? []).filter((n) => ids.has(n.key.slice(0, n.key.lastIndexOf("@"))))));
  }
  const addPublic = (output) => {
    for (const [path, body] of Object.entries(output)) {
      if (!isPublicOnly(path) || path.includes("\\") || posix.normalize(path) !== path) throw new Error(`${path} is not a public-only path`);
      files.set(path, body);
    }
  };
  addPublic(pageFiles({ ...shared, previews: previewFiles, built: builtIso, shell }));
  addPublic(feedFiles({ ...shared, closures, built: builtIso }));
  addPublic(previewFiles);
  const on = makeOn(flags);
  const enabled = (flag) => Object.hasOwn(flags, flag) && on(flag);
  const featureInput = { edition, regions: data.regions, events: data.events, notices: data.notices,
    sources: data.sources,
    routes: routeFeatures, history: inputs.history ?? {}, season, built: builtIso };
  if (enabled("broadside")) addPublic(broadsideFiles(featureInput));
  if (enabled("changes")) addPublic(changesFiles(featureInput));
  if (enabled("embed")) {
    addPublic(embedFiles(featureInput));
    const script = stripCommentLines(siteFiles["embed.mjs"] ?? "");
    checkImports("embed/weekend.mjs", script, []);
    files.set("embed/weekend.mjs", script);
  }
  if (enabled("near-here")) {
    const title = "Parades near this spot";
    addPublic({ "near/index.html": fill(shell, { title, description: title,
      head: '<meta name="robots" content="noindex">', body: "" }) });
  }
  // What only the build and the data check read stays out of the phone's copy; the states are in regions.json.
  const { states, oldPaths, kinds, calendars, ...forPhone } = edition;
  files.set("data/edition.json", JSON.stringify(forPhone) + "\n");
  // About selects its season on the phone. Keep the build clock out of the core version. The phone's copy is
  // { year: { region: [all, confirmed] } }: the names are in regions.json, and the rest are expected.
  const { bySeason } = facts({ data, routes: routeFeatures, today: `${season}-01-01` });
  files.set("facts.json", JSON.stringify(phoneFacts(bySeason)) + "\n");
  for (const [path, svg] of Object.entries(cardFiles({ events: data.events, routeFeatures, siteName: edition.name, origin: edition.origin, season }))) files.set(path, svg);
  if (fonts) for (const path of [...FONT_FILES, ...FONT_LICENCES]) if (fontFiles[path] !== undefined) files.set(path, fontFiles[path]);
  // No map without a map pack: the library is left out when there is none.
  const groups = Object.keys(mapPacks).sort();
  for (const group of groups) files.set(mapPackName(group, mapPacks[group]), mapPacks[group]);
  for (const path of groups.length ? Object.keys(mapLibraryFiles).sort() : []) {
    if (packOf(path) !== "mapcode") throw new Error(`map library file ${path} must be under vendor/ or map/`);
    files.set(path, mapLibraryFiles[path]);
  }
  if (siteFiles["_headers"] !== undefined) {
    const policy = contentSecurityPolicy({ html, config: edition });
    let headers = siteFiles["_headers"].replace("{{csp}}", () => policy);
    if (enabled("embed")) {
      const embed = policy.split("; ").filter((d) => !/^(worker|manifest)-src /.test(d))
        .map((d) => d.startsWith("frame-ancestors ") ? "frame-ancestors https:" : d).join("; ");
      headers += `\n/embed/*\n  ! Content-Security-Policy\n  Content-Security-Policy: ${embed}\n`;
    }
    // Each state's pages, and its regions' under it, are cached like a parade's page (data/edition.json states).
    for (const st of Array.isArray(edition.states) ? edition.states : []) headers += `\n/${st.slug}/*\n  Cache-Control: public, max-age=300\n`;
    // Inside the /* rule, after its last header line, so no preview address is indexed.
    if (preview) {
      headers = headers.replace(/^(\/\*(\r?\n)(?: {2}.*\r?\n)*)/m, (_, rule, nl) => `${rule}  X-Robots-Tag: noindex${nl}`);
      if ((headers.match(/^ {2}X-Robots-Tag: noindex\r?$/gm) ?? []).length !== 1) throw new Error("site/_headers: could not add X-Robots-Tag to the /* rule");
    }
    files.set("_headers", headers);
  }
  // A phone saves the core plus one division: a core file that imports a map or admin file (or a feature
  // module that is not core in this build) would break offline, so the build stops (lib/tree-shake.mjs).
  const phoneCode = new Map([...files].filter(([path, body]) => /\.m?js$/.test(path) && typeof body === "string" && !Object.hasOwn(mapLibraryFiles, path)));
  const outside = coreImportsOutside(phoneCode, (path) => packOf(path, flags));
  if (outside.length) throw new Error(outside.map((o) => `${o.from} imports ${o.imports}, which is in the ${o.pack} pack, not the core`).join("; "));
  // `minifyJs(text, path)` (scripts/build-site.mjs, esbuild) minifies the site's own browser code once
  // every guard has read it; the map library comes minified already, and the worker is minified last, once its version is filled in.
  // Before that, an export of a shared module that no phone file imports loses its `export`, so the
  // minifier's tree shaking can leave out what only Node scripts and tests use (lib/tree-shake.mjs).
  if (minifyJs) {
    const code = phoneCode;
    const shaken = [...code.keys()].filter((path) => /^(admin\/)?lib\/.+\.mjs$/.test(path));
    for (const [path, names] of unusedExports(code, shaken)) files.set(path, dropExports(files.get(path), names));
    // Check the original import boundaries above, then hash the actual shipped graph.
    if (inputs.combined) {
      for (const path of inputs.combined.modules) {
        if (!phoneCode.has(path) || packOf(path, flags) !== "core") throw new Error("Unknown core module: " + path);
        files.delete(path);
      }
      for (const path of inputs.combined.borrowers) if (files.has(path)) files.set(path, inputs.combined.redirect(path, files.get(path)));
    }
    for (const [path, body] of files) {
      if (/\.m?js$/.test(path) && !Object.hasOwn(mapLibraryFiles, path)) files.set(path, minifyJs(body, path));
    }
    if (inputs.combined) files.set("app.mjs", inputs.combined.code);
  }
  // The pack assignment is hashed too: the same bytes moved to another pack must send phones an update,
  // or they keep an old build.json packs and needs map.
  const { packs } = planPacks(files, flags);
  const hash = createHash("sha256");
  // The unfilled sw.js template is hashed too, so the version moves when the worker's code does.
  // Public-only files (pages, previews, feeds) are not on the phone, and the pages follow the build's date:
  // they stay out, so a new day alone does not send every phone an update.
  const hashed = new Map([...files].filter(([path]) => !isPublicOnly(path))).set("sw.js", siteFiles["sw.js"]);
  for (const path of [...hashed.keys()].sort()) hash.update(path).update("\0").update(hashed.get(path)).update("\0");
  hash.update("flags").update("\0").update(JSON.stringify(flags));
  hash.update("packs").update("\0").update(JSON.stringify(packs));
  const version = hash.digest("hex").slice(0, 12);
  // `commit` is recorded after the version, never hashed: a docs-only merge must not make every phone fetch a new version.
  const needs = needsFor({ series: data.events, packs });
  files.set("build.json", JSON.stringify({ version, built: builtIso, commit: commit?.sha ?? null, dirty: commit?.dirty ?? null, flags, flagWords: Object.fromEntries(Object.keys(flags).map((k) => [k, words[k] ?? ""])), minified: Boolean(minifyJs), packs, needs, ...(Object.keys(mapBoundsOf(mapPacks)).length ? { mapBounds: mapBoundsOf(mapPacks) } : {}), ...(preview ? { preview: { pr: preview.pr } } : {}) }) + "\n");
  // The markers are filled before minifying, which would drop them as comments.
  const worker = siteFiles["sw.js"]
    .replace("/*VERSION*/", () => JSON.stringify(version))
    .replace("/*PREFIX*/", () => JSON.stringify(edition.storagePrefix));
  files.set("sw.js", minifyJs ? minifyJs(worker, "sw.js") : worker);
  return { files, version };
}

// Each map pack's cut as [west, south, east, north], read from its PMTiles header: the phone checks it for a spot
// without opening the file. A file with no readable header is left out (the build already checks real cuts).
function mapBoundsOf(mapPacks) {
  const out = {};
  for (const group of Object.keys(mapPacks).sort()) {
    try { out[group] = pmtilesHeader(mapPacks[group].subarray(0, 127)).bounds.map((n) => Number(n.toFixed(5))); } catch { /* not a map file */ }
  }
  return out;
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
