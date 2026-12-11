// The January notices by hand: adds one closure, bus, tow, rule or help notice to a region
// (lib/data-entry.mjs). Writes the region files through the formatter, only when the data checker
// finds nothing new in the result.
// Usage:
//   node scripts/add-notice.mjs --region <id> --kind <kind> --text "..." --season <yyyy> --source <id>[,<id>]
//     [--new-source "<id>|<name>|<kind>|<publisher>|<url>"] [--places "A,B"] [--events a,b] [--time HH:MM]
//     [--checked YYYY-MM-DD] [--id <notice id>] [--dry-run] [--root <dir>]
// --id defaults to <region>-<kind>-<season>-<n>; --checked to today in the edition's time zone;
// --root to this checkout. A notice for whole places needs no --events.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { addNotice, addSource, newProblems, parseSourceSpec } from "../lib/data-entry.mjs";
import { addSource as putSource, appendIds, flat, readModel, writeModel } from "../lib/data-files.mjs";
import { today } from "../lib/occurrences.mjs";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      region: { type: "string" }, kind: { type: "string" }, text: { type: "string" }, season: { type: "string" },
      source: { type: "string" }, "new-source": { type: "string" }, places: { type: "string" }, events: { type: "string" },
      time: { type: "string" }, checked: { type: "string" }, id: { type: "string" }, "dry-run": { type: "boolean" }, root: { type: "string" },
    },
  }));
} catch (e) {
  fail(`${e.message}\nSee the top of scripts/add-notice.mjs for the usage.`);
}

const root = values.root ?? fileURLToPath(new URL("../", import.meta.url));
const model = readModel(root);
const region = values.region;
if (!region || !model.regions[region]) fail(`give --region, one of ${Object.keys(model.regions).join(", ")}`);
const list = (text) => (text === undefined ? undefined : text.split(",").map((s) => s.trim()).filter(Boolean));
const after = structuredClone(model);
const checked = values.checked ?? today(model.edition.timeZone);
const cited = list(values.source) ?? [];
try {
  if (values["new-source"] !== undefined) {
    const spec = parseSourceSpec(values["new-source"]);
    const out = addSource(flat(after).sources, spec);
    if (out.added) {
      putSource(after, region, out.id, out.sources[out.id]);
      appendIds(after, [{ kind: "source", id: out.id }], checked);
    } else console.log(`${spec.url} is already source ${out.id}; using it`);
    if (!cited.includes(out.id)) cited.push(out.id);
  }
  const out = addNotice(after.regions[region].notices, flat(after).sources, {
    id: values.id, kind: values.kind, region, season: values.season, events: list(values.events), places: list(values.places),
    time: values.time, text: values.text, sources: cited, checked,
  }, { ids: after.ids ?? [] });
  after.regions[region].notices = out.notices;
  appendIds(after, [{ kind: "notice", id: out.notice.id }], checked);
  const problems = newProblems(model, after);
  if (problems.length) fail(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
  if (values["dry-run"]) {
    console.log(`${out.change} (dry run: nothing written)`);
    process.exit(0);
  }
  const written = writeModel(root, after);
  console.log(out.change);
  console.log(`Wrote ${written.join(", ")}. Then: npm run check.`);
} catch (e) {
  fail(e.message);
}
