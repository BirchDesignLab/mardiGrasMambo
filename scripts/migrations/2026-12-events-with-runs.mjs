// Turns the legacy parade file into the events-with-runs files (data/edition.json, data/regions/**,
// data/publishers.json, data/organisers.json, data/ids.json). It reads a git ref, never the working
// copy's legacy files, so it can be run again whenever main moves. Refuses to write unless the model
// gives back the legacy file exactly. A new source on a host the publisher table lacks stops it: add
// one row to 2026-12-events-with-runs.publishers.json and run again.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPublisherTable, writeModel } from "../../lib/data-files.mjs";
import { roundTripProblem, toModel } from "./2026-12-events-with-runs.lib.mjs";
import { convertAtRef } from "./2026-12-events-with-runs.ref.mjs";

const USAGE = `usage:
  node scripts/migrations/2026-12-events-with-runs.mjs --from-ref origin/main
      converts data/parades.json and data/site.json at the ref, with the ids ledger from the file's
      history, and writes the new files into this checkout
  node scripts/migrations/2026-12-events-with-runs.mjs --from-file <legacy.json> --site <site.json> --out <dir> --no-ledger
      converts a legacy file (sources placed with this checkout's data/route-defs.json) into <dir>/data/`;

const root = fileURLToPath(new URL("../../", import.meta.url));

function parseArgs(argv) {
  const opts = { ledger: true };
  const takes = { "--from-ref": "ref", "--from-file": "file", "--site": "site", "--out": "out" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--no-ledger") opts.ledger = false;
    else if (Object.hasOwn(takes, a) && argv[i + 1] !== undefined) opts[takes[a]] = argv[++i];
    else throw new Error(`unknown or incomplete argument: ${a}`);
  }
  if (opts.help) return opts;
  if (opts.ref && !opts.file && !opts.site && !opts.out) return opts;
  if (opts.file && opts.site && opts.out && !opts.ref) {
    if (opts.ledger) throw new Error("a file has no history to build the ledger from; pass --no-ledger");
    return opts;
  }
  throw new Error("pass either --from-ref <ref>, or --from-file, --site and --out");
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) return console.log(USAGE);
  const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
  let from, legacy, site, model, out, omitted = [];
  if (opts.ref) {
    ({ sha: from, legacy, site, model, omitted } = convertAtRef(opts.ref, root, { ledger: opts.ledger }));
    out = root;
  } else {
    legacy = readJson(opts.file);
    site = readJson(opts.site);
    model = toModel(legacy, site, { table: readPublisherTable(), routeDefs: readJson(join(root, "data", "route-defs.json")) });
    from = opts.file;
    out = opts.out;
  }
  const problem = roundTripProblem(legacy, site, model);
  if (problem) throw new Error(`the round trip is not exact, nothing written: ${problem}`);

  for (const [id, r] of Object.entries(model.regions)) {
    console.log(`${id}: ${r.events.length} series, ${r.notices.length} notices, ${Object.keys(r.sources).length} sources`);
  }
  console.log(`publishers: ${Object.keys(model.publishers).length}`);
  console.log(`organisers: ${Object.keys(model.organisers).length}`);
  if (model.ids) {
    const kinds = {};
    for (const e of model.ids) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
    console.log(`ledger: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(", ")}`);
    console.log(`ledger: groups no longer there, left out: ${omitted.length ? omitted.join(", ") : "none"}`);
  } else console.log("ledger: none");
  const changed = writeModel(out, model);
  console.log(changed.length ? `wrote ${changed.length} files:\n  ${changed.join("\n  ")}` : "no file changed");
  console.log(`migrated from ${from}`);
}

try {
  main();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
