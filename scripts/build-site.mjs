// Builds the site into dist/. Run: npm run build
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSER_LIBS, planBuild, writeBuild } from "../lib/build-site.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (...p) => readFileSync(join(root, ...p), "utf8");

const siteFiles = Object.fromEntries(["index.html", "app.css", "app.mjs", "sw.js", "manifest.webmanifest", "icon.svg"].map((n) => [n, read("site", n)]));
const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, read("lib", n)]));
const routeFeatures = {};
for (const f of readdirSync(join(root, "data", "routes")).filter((f) => f.endsWith(".geojson")).sort()) {
  routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read("data", "routes", f));
}
const plan = planBuild({
  siteFiles, libFiles, routeFeatures,
  parades: JSON.parse(read("data", "parades.json")),
  siteConfig: JSON.parse(read("data", "site.json")),
  builtIso: new Date().toISOString(),
});
writeBuild(plan, join(root, "dist"));
const bytes = [...plan.files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0);
console.log(`dist/: ${plan.files.size} files, ${bytes} bytes, version ${plan.version}`);
