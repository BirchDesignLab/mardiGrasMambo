// One-off: #320 map reads. Links parades to routes read from published maps and fuller pages,
// adds the sources they were read from, and reserves the new route group ids.
// Route lines themselves are in data/route-defs.json (traced with scripts/trace-routes.mjs).
// Usage: node scripts/data-fixes/2026-12-17-route-map-reads.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";

// New sources: [region, id, source]
const newSources = [];

// Parades linked to a route group: [series id, group, note]
const links = [
  ...["krewe-of-hercules", "krewe-of-aquarius", "krewe-of-titans-houma", "krewe-of-aphrodite",
    "krewe-of-cleopatra-houma", "krewe-of-houmas", "krewe-of-kajuns"]
    .map((id) => [id, "houma-bayou-gardens", "West Houma route. Explore Houma's 2024 route map shows the same streets."]),
];

// New route groups to reserve in the id ledger (their lines are in route-defs.json).
const newGroups = [];

const model = readModel(root);
const { events, sources } = flat(model);
for (const [region, id, source] of newSources) {
  if (sources[id]) continue;
  addSource(model, region, id, source);
  appendIds(model, [{ kind: "source", id }], checked);
}
appendIds(model, newGroups.map((id) => ({ kind: "group", id })), checked);
for (const [id, group, note] of links) {
  const series = events.find((e) => e.id === id);
  if (!series) throw new Error(`no series ${id}`);
  if (series.route.status !== "none") { console.log(`${id}: already ${series.route.status} ${series.route.group}`); continue; }
  series.route = { status: "text", group, note };
  console.log(`${id}: ${group}`);
}
if (!dry) writeModel(root, model);
