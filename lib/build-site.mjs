// Builds the static site: plans the output files, writes them. Node side only.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { esc } from "./views.mjs";
import { cardFiles } from "./card.mjs";

export const BROWSER_LIBS = ["carnival.mjs", "season.mjs", "view-model.mjs", "links.mjs", "ics.mjs", "views.mjs", "offline.mjs", "map-data.mjs", "walk-rings.mjs", "boxed-in.mjs", "report.mjs", "tools.mjs", "sun.mjs", "along.mjs", "qr.mjs"];

// Quoted with ", ' or a backtick: a template literal must not slip past the guard.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'`]([^"'`]+)["'`]/g;

function checkImports(name, text) {
  if (typeof text !== "string") throw new Error(`lib/${name} is missing from libFiles`);
  for (const m of text.matchAll(SPECIFIER)) {
    const spec = m[1];
    const file = spec.startsWith("./") ? spec.slice(2) : null;
    if (file === null || !BROWSER_LIBS.includes(file)) {
      throw new Error(`lib/${name} imports ${spec}, which the browser does not get`);
    }
  }
}

// Paths the page can live without (the map and the outside code that draws it). The service
// worker saves them one by one after the core files, so a weak signal cannot stop the core install.
export const isExtra = (path) => path.startsWith("vendor/") || path.startsWith("map/");

// Paths the phone never saves: route cards, which are for other sites to show.
export const isUncached = (path) => path.startsWith("card/");

// `extraFiles` is an optional map of output path to text or bytes, copied as they are: the map
// library, the map style layers and the map file. Every path must pass isExtra.
export function planBuild({ siteFiles, libFiles, parades, routeFeatures, siteConfig, builtIso, extraFiles = {}, driveTimes, closures }) {
  const files = new Map();
  const html = siteFiles["index.html"]
    .replaceAll("{{name}}", esc(siteConfig.name))
    .replaceAll("{{tagline}}", esc(siteConfig.tagline));
  if (html.includes("{{")) throw new Error("index.html still holds a {{ placeholder");
  files.set("index.html", html);
  files.set("app.css", siteFiles["app.css"]);
  files.set("app.mjs", siteFiles["app.mjs"]);
  if (siteFiles["map.mjs"] !== undefined) files.set("map.mjs", siteFiles["map.mjs"]);
  files.set("icon.svg", siteFiles["icon.svg"]);
  // The site config names the page; a name left in the base file must not override it.
  const manifest = { ...JSON.parse(siteFiles["manifest.webmanifest"]), name: siteConfig.name, short_name: siteConfig.shortName ?? siteConfig.name };
  files.set("manifest.webmanifest", JSON.stringify(manifest, null, 2) + "\n");
  for (const name of BROWSER_LIBS) {
    checkImports(name, libFiles[name]);
    files.set(`lib/${name}`, libFiles[name]);
  }
  files.set("data/parades.json", JSON.stringify(parades));
  // The phone's copy: positions to 5 decimals (about a metre), and no defHash (a build-side key).
  files.set("data/routes.json", JSON.stringify(routeFeatures, (k, v) =>
    k === "defHash" ? undefined : typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v));
  if (driveTimes !== undefined) files.set("data/drive-times.json", JSON.stringify(driveTimes));
  // Drawn closures: positions are already 5 decimals; the build-side defHash is left off.
  if (closures !== undefined) files.set("data/closures.json", JSON.stringify(closures, (k, v) => (k === "defHash" ? undefined : v)));
  files.set("data/site.json", JSON.stringify(siteConfig, null, 2) + "\n");
  for (const [path, svg] of Object.entries(cardFiles({ parades, routeFeatures, siteName: siteConfig.name }))) files.set(path, svg);
  for (const path of Object.keys(extraFiles).sort()) {
    if (!isExtra(path)) throw new Error(`extra file ${path} must be under vendor/ or map/`);
    files.set(path, extraFiles[path]);
  }
  const hash = createHash("sha256");
  // The unfilled sw.js template is hashed too, so the version moves when the worker's code does.
  const hashed = new Map(files).set("sw.js", siteFiles["sw.js"]);
  for (const path of [...hashed.keys()].sort()) hash.update(path).update("\0").update(hashed.get(path)).update("\0");
  const version = hash.digest("hex").slice(0, 12);
  // `map` tells the page whether this build carries the map file, so it does not ask for one it lacks.
  files.set("build.json", JSON.stringify({ version, built: builtIso, map: files.has("map/band.pmtiles") }) + "\n");
  const precache = ["./", ...[...files.keys()].filter((p) => !isExtra(p) && !isUncached(p))];
  // Each extra with the SHA-256 of its bytes: the worker keeps an unchanged file across versions.
  const extra = [...files.keys()].filter(isExtra).map((p) => [p, createHash("sha256").update(files.get(p)).digest("hex")]);
  files.set("sw.js", siteFiles["sw.js"]
    .replace("/*VERSION*/", () => JSON.stringify(version))
    .replace("/*PRECACHE*/", () => JSON.stringify(precache))
    .replace("/*EXTRA*/", () => JSON.stringify(extra)));
  return { files, version };
}

export function writeBuild(plan, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  for (const [path, text] of plan.files) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text); // text is written as UTF-8, bytes as they are
  }
}
