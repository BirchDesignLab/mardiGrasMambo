// The backend's bundled rules file, rebuilt from the data wherever the data changes, so it never goes stale.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildWorkerRules } from "./worker-data.mjs";

export const RULES_FILE = "worker/src/rules.json";

// Each data/routes/<group>.geojson under `root`, by group name.
export function readRouteFiles(root) {
  const dir = join(root, "data", "routes");
  if (!existsSync(dir)) return {};
  const names = readdirSync(dir).filter((n) => n.endsWith(".geojson")).sort();
  return Object.fromEntries(names.map((n) => [n.slice(0, -".geojson".length), JSON.parse(readFileSync(join(dir, n), "utf8"))]));
}

// `data` is the flat model (lib/data-files.mjs `flat`); the routes are read from `root`.
export function rulesText(root, data) {
  return `${JSON.stringify(buildWorkerRules(data, readRouteFiles(root)), null, 2)}\n`;
}

// Line ends do not count: a Windows checkout may hold CRLF where the writers write LF.
export function rulesStale(dir, text) {
  const path = join(dir, RULES_FILE);
  return !existsSync(path) || readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== text;
}

export function writeRules(dir, text) {
  const path = join(dir, RULES_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

// Rewrites the file under `root` when the data changed it; true when it did.
export function updateRules(root, data) {
  const text = rulesText(root, data);
  if (!rulesStale(root, text)) return false;
  writeRules(root, text);
  return true;
}
