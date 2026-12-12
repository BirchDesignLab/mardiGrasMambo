// Writes worker/src/rules.json: the small slice of the data the backend worker bundles (time zone,
// the box around the routes, route lengths, former ids, and each series' slot and written runs).
// Run after the events or the routes change:
//   node scripts/build-worker-data.mjs
// `npm run check` reports the file when it is stale.
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { RULES_FILE, rulesText, writeRules } from "../lib/rules-file.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
writeRules(root, rulesText(root, flat(readModel(root))));
console.log(`wrote ${RULES_FILE}`);
