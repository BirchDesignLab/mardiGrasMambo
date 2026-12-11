// Reads a git ref that still holds the old single-file layout and converts it to the model.
// Used by the migration, and by the season report while a pull request's base is such a ref.
import { commitOf, git, readModelAtRef, readPublisherTable, showAt } from "../../lib/data-files.mjs";
import { ledgerFor, toModel } from "./2026-12-events-with-runs.lib.mjs";

// Every version of the old parade file up to sha, oldest first: [{ sha, date, data }].
export function legacyHistory(sha, root) {
  return git(root, ["log", "--reverse", "--format=%H %as", sha, "--", "data/parades.json"])
    .split("\n").filter(Boolean).map((line) => {
      const [commit, date] = line.split(" ");
      const text = showAt(root, commit, "data/parades.json");
      return { sha: commit, date, data: text == null ? {} : JSON.parse(text) };
    });
}

// The old files at a ref, converted. With `ledger`, the ids ledger comes from the history of the old
// parade file; an id no commit held gets the ref's date. `omitted` lists the group ids no longer
// there, which the ledger leaves out.
export function convertAtRef(ref, root, { ledger = true } = {}) {
  const sha = commitOf(ref, root);
  const text = (path) => {
    const t = showAt(root, sha, path);
    if (t == null) throw new Error(`${ref} has no ${path}`);
    return JSON.parse(t);
  };
  const legacy = text("data/parades.json");
  const site = text("data/site.json");
  const defs = showAt(root, sha, "data/route-defs.json");
  const model = toModel(legacy, site, { table: readPublisherTable(), routeDefs: defs == null ? { routes: {} } : JSON.parse(defs) });
  const omitted = [];
  if (ledger) model.ids = ledgerFor(model, legacyHistory(sha, root), git(root, ["log", "-1", "--format=%as", sha]).trim(), omitted);
  return { sha, legacy, site, model, omitted };
}

// The model at a ref in either layout; a ref in the old layout is converted (texts then empty).
export function readModelAtAnyRef(ref, root) {
  const sha = commitOf(ref, root);
  if (showAt(root, sha, "data/edition.json") == null) return { ...convertAtRef(sha, root).model, texts: {} };
  return readModelAtRef(sha, root);
}
