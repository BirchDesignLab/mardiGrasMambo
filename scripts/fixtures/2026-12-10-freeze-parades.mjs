// One-off: copies data/parades.json to tests/fixtures/parades-2026-12-10.json, the frozen copy the
// tests read so the weekly data bot can change the real file without breaking them.
// Refuses to overwrite: the fixture is meant to stay as it was.
// Run: node scripts/fixtures/2026-12-10-freeze-parades.mjs
import { copyFileSync, existsSync } from "node:fs";

const from = new URL("../../data/parades.json", import.meta.url);
const to = new URL("../../tests/fixtures/parades-2026-12-10.json", import.meta.url);
if (existsSync(to)) {
  console.error("tests/fixtures/parades-2026-12-10.json already exists; not overwriting.");
  process.exit(1);
}
copyFileSync(from, to);
console.log("wrote tests/fixtures/parades-2026-12-10.json");
