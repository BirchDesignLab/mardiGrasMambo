// Usage: node scripts/preview-routes.mjs
// Writes out/route-preview.html from data/routes/*.geojson and data/parades.json.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { previewHtml } from "../lib/preview.mjs";

const root = new URL("../", import.meta.url);
const dir = new URL("data/routes/", root);
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort() : [];
const routes = files.map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")));
const parades = JSON.parse(readFileSync(new URL("data/parades.json", root), "utf8")).parades;

mkdirSync(new URL("out/", root), { recursive: true });
writeFileSync(new URL("out/route-preview.html", root), previewHtml({ routes, parades }));
console.log(`wrote out/route-preview.html with ${routes.length} routes`);
