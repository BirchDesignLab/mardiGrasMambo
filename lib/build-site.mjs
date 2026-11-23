// Builds the static site: plans the output files, writes them. Node side only.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { esc } from "./views.mjs";

export const BROWSER_LIBS = ["carnival.mjs", "season.mjs", "view-model.mjs", "links.mjs", "ics.mjs", "views.mjs", "offline.mjs"];

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

function checkImports(name, text) {
  for (const m of text.matchAll(SPECIFIER)) {
    const spec = m[1];
    const file = spec.startsWith("./") ? spec.slice(2) : null;
    if (file === null || !BROWSER_LIBS.includes(file)) {
      throw new Error(`lib/${name} imports ${spec}, which the browser does not get`);
    }
  }
}

export function planBuild({ siteFiles, libFiles, parades, routeFeatures, siteConfig, builtIso }) {
  const files = new Map();
  const html = siteFiles["index.html"]
    .replaceAll("{{name}}", esc(siteConfig.name))
    .replaceAll("{{tagline}}", esc(siteConfig.tagline));
  if (html.includes("{{")) throw new Error("index.html still holds a {{ placeholder");
  files.set("index.html", html);
  files.set("app.css", siteFiles["app.css"]);
  files.set("app.mjs", siteFiles["app.mjs"]);
  files.set("icon.svg", siteFiles["icon.svg"]);
  const manifest = { name: siteConfig.name, short_name: siteConfig.name, ...JSON.parse(siteFiles["manifest.webmanifest"]) };
  files.set("manifest.webmanifest", JSON.stringify(manifest, null, 2) + "\n");
  for (const name of BROWSER_LIBS) {
    checkImports(name, libFiles[name]);
    files.set(`lib/${name}`, libFiles[name]);
  }
  files.set("data/parades.json", JSON.stringify(parades));
  files.set("data/routes.json", JSON.stringify(routeFeatures));
  files.set("data/site.json", JSON.stringify(siteConfig, null, 2) + "\n");
  const hash = createHash("sha256");
  // The unfilled sw.js template is hashed too, so the version moves when the worker's code does.
  const hashed = new Map(files).set("sw.js", siteFiles["sw.js"]);
  for (const path of [...hashed.keys()].sort()) hash.update(path).update("\0").update(hashed.get(path)).update("\0");
  const version = hash.digest("hex").slice(0, 12);
  files.set("build.json", JSON.stringify({ version, built: builtIso }) + "\n");
  const precache = ["./", ...files.keys()];
  files.set("sw.js", siteFiles["sw.js"]
    .replace("/*VERSION*/", () => JSON.stringify(version))
    .replace("/*PRECACHE*/", () => JSON.stringify(precache)));
  return { files, version };
}

export function writeBuild(plan, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  for (const [path, text] of plan.files) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, "utf8");
  }
}
