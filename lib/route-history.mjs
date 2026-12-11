// A route line replaced by a newer season's line is kept under data/routes/history/, so the
// map a visitor once saw can still be told. Node only; the caller writes the new line itself.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appendLedger, ledgerLine } from "./runs-edit.mjs";

const GROUP = /^[0-9A-Za-z][0-9A-Za-z-]*$/;

// Copies data/routes/<group>.geojson to data/routes/history/<group>.<its year>.geojson when
// `nextFeature` is a later season's line that differs. Returns the history path, or null when
// nothing needed keeping (no line yet, the same season, an older season, the same line).
// Throws, and copies nothing, when that history file already exists.
export function keepRouteVersion(root, group, nextFeature) {
  if (!GROUP.test(String(group))) throw new Error(`${JSON.stringify(group)} is not a route group`);
  const current = join(root, "data", "routes", `${group}.geojson`);
  if (!existsSync(current)) return null;
  const old = JSON.parse(readFileSync(current, "utf8"));
  const oldYear = old.properties?.year;
  const newYear = nextFeature.properties?.year;
  if (!Number.isInteger(oldYear) || !Number.isInteger(newYear) || newYear <= oldYear) return null;
  if (JSON.stringify(old.geometry) === JSON.stringify(nextFeature.geometry)) return null;
  const dir = join(root, "data", "routes", "history");
  const kept = join(dir, `${group}.${oldYear}.geojson`);
  if (existsSync(kept)) throw new Error(`data/routes/history/${group}.${oldYear}.geojson already exists; a kept line is never replaced`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(current, kept);
  return kept;
}

// A script's route line change gets one line in the new season's ledger (data/ledger/<year>.jsonl).
// `from` and `to` name each line by its season and the hash of the definition it was built from.
export function routeChangeLedger(root, group, earlier, next, sources, at) {
  const name = (p) => ({ year: p.year, defHash: p.defHash ?? null });
  const line = ledgerLine({ at, kind: "group", id: group, field: "line", from: name(earlier), to: name(next), sources, by: "trace-routes" });
  return appendLedger(root, String(next.year), [line]);
}
