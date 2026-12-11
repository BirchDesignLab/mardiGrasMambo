// Usage: node scripts/preview-routes.mjs
// Writes out/route-preview.html from data/routes/*.geojson and the series that use each route.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { previewHtml } from "../lib/preview.mjs";

const root = new URL("../", import.meta.url);
const dir = new URL("data/routes/", root);
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort() : [];
const routes = files.map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")));
// One entry per series and route group it uses: its own, and any a season gives it for itself.
const parades = flat(readModel(fileURLToPath(root))).events.flatMap((e) => {
  const groups = new Set([e.route, ...Object.values(e.seasons).map((s) => s.route)].map((route) => route?.group).filter(Boolean));
  return [...groups].map((group) => ({ id: e.id, name: e.name, route: { group } }));
});

mkdirSync(new URL("out/", root), { recursive: true });
writeFileSync(new URL("out/route-preview.html", root), previewHtml({ routes, parades }));
console.log(`wrote out/route-preview.html with ${routes.length} routes`);
