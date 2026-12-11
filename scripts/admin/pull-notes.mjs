// Pulls the open notes from the ground off the backend, writes a report (and the photos) to a
// folder, and with --apply marks routes "developer-reviewed" where a "Whole route checked" note says
// the line matches. With --mark-used it then marks the pulled notes used, so the next pull starts
// where this one stopped. Nothing here commits or pushes: open a branch, run it, then
// `node scripts/trace-routes.mjs` (the review flag rides into the route files) and `npm run check`.
//
// Usage: MAMBO_ADMIN_KEY=<owner key> node scripts/admin/pull-notes.mjs --out <folder> [--apply] [--mark-used] [--api <address>]
//   The backend address defaults to `live` in data/edition.json. The key needs notes:read-all; with
//   --mark-used, notes:update too. Keep the folder out of the repo, or read the report before
//   committing it: notes can hold anything typed on the ground.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../../lib/data-files.mjs";
import { currentSeason, routeFor } from "../../lib/occurrences.mjs";
import { buildReport } from "../../lib/admin-report.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const value = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const out = value("--out");
const key = process.env.MAMBO_ADMIN_KEY;
const repo = new URL("../../", import.meta.url);
const data = flat(readModel(fileURLToPath(repo)));
const { edition } = data;
const api = (value("--api") ?? edition.live ?? "").replace(/\/+$/, "");
if (!out || !key || !api) {
  console.error("usage: MAMBO_ADMIN_KEY=<key> node scripts/admin/pull-notes.mjs --out <folder> [--apply] [--mark-used] [--api <address>]");
  console.error(api ? "" : "No backend address: set `live` in data/edition.json or pass --api.");
  process.exit(1);
}

const call = async (method, path, body) => {
  const res = await fetch(`${api}/admin/${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} /admin/${path}: ${res.status} ${await res.text()}`);
  return res;
};

const { notes } = await (await call("GET", "notes?status=open&limit=500")).json();
if (notes.length === 0) { console.log("No open notes."); process.exit(0); }

const routes = {};
for (const f of readdirSync(new URL("data/routes/", repo))) {
  if (f.endsWith(".geojson")) routes[f.replace(/\.geojson$/, "")] = JSON.parse(readFileSync(new URL(`data/routes/${f}`, repo), "utf8"));
}
const today = new Date().toISOString().slice(0, 10);
const season = currentSeason(data.events, today);
const parades = data.events.map((e) => ({ id: e.id, name: e.name, city: e.place, route: routeFor(e, season) }));
mkdirSync(join(out, "photos"), { recursive: true });
for (const n of notes.filter((x) => x.photo)) {
  const res = await call("GET", `notes/${n.id}/photo`);
  writeFileSync(join(out, "photos", `${n.id}.jpg`), Buffer.from(await res.arrayBuffer()));
}
const report = buildReport(notes, { parades, routes, timeZone: edition.timeZone, today });
const file = join(out, `notes-${today}.md`);
writeFileSync(file, report.markdown);
console.log(`${notes.length} note(s) written to ${file}`);

if (flag("--apply") && report.reviewed.length) {
  const defsFile = new URL("data/route-defs.json", repo);
  const defs = JSON.parse(readFileSync(defsFile, "utf8"));
  for (const g of report.reviewed) if (defs.routes[g]) defs.routes[g].review = "developer-reviewed";
  writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
  console.log(`marked reviewed: ${report.reviewed.join(", ")}. Now run node scripts/trace-routes.mjs and npm run check.`);
}
if (flag("--mark-used")) {
  for (const id of report.used) await call("PATCH", `notes/${id}`, { status: "used" });
  console.log(`marked ${report.used.length} note(s) used`);
}
