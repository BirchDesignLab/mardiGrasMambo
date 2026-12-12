// Pulls the open notes from the ground off the backend, writes a report (and the photos) to a
// folder, and with --apply marks routes "developer-reviewed" where a "Whole route checked" note says
// the line matches. A photo is deleted from the backend only after it is saved here and read back at
// the length the backend sent. With --mark-used it then marks the pulled notes used, so the next pull
// starts where this one stopped. Nothing here commits or pushes: open a branch, run it, then
// `node scripts/trace-routes.mjs` (the review flag rides into the route files) and `npm run check`.
//
// Usage: MAMBO_ADMIN_KEY=<owner key> node scripts/admin/pull-notes.mjs --out <folder> [--apply] [--mark-used] [--api <address>]
//   The backend address defaults to `live` in data/edition.json. The key needs notes:read and
//   notes:write (a photo is deleted after saving, and --mark-used marks notes). Keep the folder out of the repo, or read the report before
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
  const res = await fetch(`${api}/v1/admin/${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} /v1/admin/${path}: ${res.status} ${await res.text()}`);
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
const extensions = new Map();
let deleted = 0;
let kept = 0;
for (const n of notes.filter((x) => x.photo)) {
  const res = await call("GET", `notes/${n.id}/photo`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  extensions.set(n.id, type === "image/webp" ? "webp" : "jpg");
  const file = join(out, "photos", `${n.id}.${extensions.get(n.id)}`);
  writeFileSync(file, bytes);
  if (bytes.length === 0 || readFileSync(file).length !== bytes.length) {
    console.error(`Photo ${n.id} did not save whole; it stays on the backend.`);
    continue;
  }
  try {
    await call("DELETE", `notes/${n.id}/photo`);
    deleted++;
  } catch (e) {
    kept++;
    console.error(`Photo ${n.id} could not be deleted from the backend and stays there: ${e.message}`);
  }
}
const report = buildReport(notes, { parades, routes, timeZone: edition.timeZone, today, photoPath: (id) => `photos/${id}.${extensions.get(id) ?? "jpg"}` });
const file = join(out, `notes-${today}.md`);
writeFileSync(file, report.markdown);
console.log(`${notes.length} note(s) written to ${file}`);
console.log(`${deleted} photo(s) deleted from the database after saving.`);
if (kept) console.log(`${kept} photo(s) could not be deleted and stay on the backend; they are saved here.`);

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
