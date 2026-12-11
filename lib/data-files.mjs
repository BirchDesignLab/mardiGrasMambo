// The one reader and writer of the data files (Node only). A model:
//   { edition, regions: { <id>: { region, events, notices, sources, submitted } },
//     publishers, organisers, ids, texts: { <path>: text } }
// Each value is what its file holds, without `version`; `submitted` and `ids` are null when their
// file is absent. Paths are relative to `root`, the folder that holds `data/`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { formatJson } from "./format-data.mjs";
import { toModel, ledgerFor, byKindThenId } from "../scripts/migrations/2026-12-events-with-runs.lib.mjs";

const TABLE_URL = new URL("../scripts/migrations/2026-12-events-with-runs.publishers.json", import.meta.url);
const REGION_FILES = ["region", "events", "notices", "sources", "submitted"];
const GLOBAL_FILES = ["publishers", "organisers", "ids"];

// Git may check a file out with CRLF line ends on Windows; the layout is judged on LF.
const lf = (text) => text.replaceAll("\r\n", "\n");

export const readPublisherTable = () => JSON.parse(readFileSync(TABLE_URL, "utf8"));

function regionDirs(root) {
  const dir = join(root, "data", "regions");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

// The model files that exist under root, in the order writeModel writes them.
export function modelFiles(root) {
  const paths = ["data/edition.json"];
  for (const id of regionDirs(root)) for (const f of REGION_FILES) paths.push(`data/regions/${id}/${f}.json`);
  for (const f of GLOBAL_FILES) paths.push(`data/${f}.json`);
  return paths.filter((p) => existsSync(join(root, p)));
}

function parseModel(read, regionIds) {
  const texts = {};
  const json = (path, required = true) => {
    const raw = read(path);
    if (raw == null) {
      if (required) throw new Error(`${path} is missing`);
      return null;
    }
    texts[path] = lf(raw);
    return JSON.parse(texts[path]);
  };
  const wrapped = (path, required = true) => {
    const v = json(path, required);
    if (v != null && v.version !== 1) throw new Error(`${path} is version ${v.version}; this reader knows version 1`);
    return v;
  };
  const edition = json("data/edition.json");
  const regions = {};
  for (const id of [...regionIds].sort()) {
    const at = (f) => `data/regions/${id}/${f}.json`;
    const submitted = wrapped(at("submitted"), false);
    regions[id] = {
      region: json(at("region")),
      events: wrapped(at("events")).events,
      notices: wrapped(at("notices")).notices,
      sources: wrapped(at("sources")).sources,
      submitted: submitted && { kreweCards: submitted.kreweCards, openDuring: submitted.openDuring },
    };
  }
  return {
    edition,
    regions,
    publishers: wrapped("data/publishers.json").publishers,
    organisers: wrapped("data/organisers.json").organisers,
    ids: wrapped("data/ids.json", false)?.ids ?? null,
    texts,
  };
}

export function readModel(root) {
  return parseModel((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null), regionDirs(root));
}

function filesOf(model) {
  const out = [["data/edition.json", model.edition]];
  for (const id of Object.keys(model.regions).sort()) {
    const r = model.regions[id];
    const at = (f) => `data/regions/${id}/${f}.json`;
    out.push([at("region"), r.region]);
    out.push([at("events"), { version: 1, events: r.events }]);
    out.push([at("notices"), { version: 1, notices: r.notices }]);
    out.push([at("sources"), { version: 1, sources: r.sources }]);
    if (r.submitted) out.push([at("submitted"), { version: 1, kreweCards: r.submitted.kreweCards, openDuring: r.submitted.openDuring }]);
  }
  out.push(["data/publishers.json", { version: 1, publishers: model.publishers }]);
  out.push(["data/organisers.json", { version: 1, organisers: model.organisers }]);
  if (model.ids) out.push(["data/ids.json", { version: 1, ids: model.ids }]);
  return out;
}

// Writes every file through formatJson; returns the paths whose text changed.
export function writeModel(root, model) {
  const changed = [];
  for (const [path, value] of filesOf(model)) {
    const text = formatJson(value);
    const full = join(root, path);
    if (existsSync(full) && lf(readFileSync(full, "utf8")) === text) continue;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
    changed.push(path);
  }
  return changed;
}

// One flat view of some regions (all by default), in the edition's region order, each region's lists in file order.
export function flat(model, regionIds = Object.keys(model.regions)) {
  const out = {
    edition: model.edition, regions: {}, events: [], notices: [], sources: {},
    publishers: model.publishers, organisers: model.organisers, kreweCards: [], openDuring: [],
  };
  // The edition's region order is the order the page lists regions in; ids it does not list come after, sorted.
  const order = Array.isArray(model.edition?.regions) ? model.edition.regions : [];
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  for (const id of [...regionIds].sort().sort((a, b) => rank(a) - rank(b))) {
    const r = model.regions[id];
    if (!r) throw new Error(`unknown region ${id}`);
    out.regions[id] = r.region;
    out.events.push(...r.events);
    out.notices.push(...r.notices);
    Object.assign(out.sources, r.sources);
    out.kreweCards.push(...(r.submitted?.kreweCards ?? []));
    out.openDuring.push(...(r.submitted?.openDuring ?? []));
  }
  return out;
}

function regionFor(model, id) {
  const r = model.regions[id];
  if (!r) throw new Error(`unknown region ${id}`);
  return r;
}

export function addSource(model, regionId, id, source) {
  const r = regionFor(model, regionId);
  for (const [rid, other] of Object.entries(model.regions)) {
    if (Object.hasOwn(other.sources, id)) throw new Error(`source ${id} is already in ${rid}`);
  }
  r.sources[id] = source;
  return model;
}

export function addEvent(model, series) {
  const r = regionFor(model, series.region);
  for (const [rid, other] of Object.entries(model.regions)) {
    if (other.events.some((e) => e.id === series.id)) throw new Error(`series ${series.id} is already in ${rid}`);
  }
  r.events.push(series);
  return model;
}

// Adds each { kind, id } the ledger lacks, appeared `date`; never removes. Returns the added entries.
export function appendIds(model, entries, date) {
  model.ids ??= [];
  const have = new Set(model.ids.map((e) => `${e.kind} ${e.id}`));
  const added = [];
  for (const { kind, id } of entries) {
    const key = `${kind} ${id}`;
    if (have.has(key)) continue;
    have.add(key);
    const e = { kind, id, appeared: date };
    model.ids.push(e);
    added.push(e);
  }
  model.ids.sort(byKindThenId);
  return added;
}

const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

function showAt(root, sha, path) {
  if (!git(root, ["ls-tree", "--name-only", sha, "--", path]).trim()) return null;
  return git(root, ["show", `${sha}:${path}`]);
}

const commitOf = (ref, root) => git(root, ["rev-parse", "--verify", `${ref}^{commit}`]).trim();

// Every version of data/parades.json up to sha, oldest first: [{ sha, date, data }].
export function legacyHistory(sha, root) {
  return git(root, ["log", "--reverse", "--format=%H %as", sha, "--", "data/parades.json"])
    .split("\n").filter(Boolean).map((line) => {
      const [commit, date] = line.split(" ");
      const text = showAt(root, commit, "data/parades.json");
      return { sha: commit, date, data: text == null ? {} : JSON.parse(text) };
    });
}

// The legacy files at a ref, converted. With `ledger`, the ids ledger comes from the history of
// data/parades.json; an id no commit held gets the ref's date. `omitted` lists the group ids no
// longer there, which the ledger leaves out.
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

// The model at a git ref; a ref with only the legacy files is converted (texts then empty).
export function readModelAtRef(ref, root) {
  const sha = commitOf(ref, root);
  if (showAt(root, sha, "data/edition.json") == null) return { ...convertAtRef(sha, root).model, texts: {} };
  const regionIds = git(root, ["ls-tree", "-d", "--name-only", sha, "data/regions/"])
    .split("\n").filter(Boolean).map((p) => p.slice("data/regions/".length));
  return parseModel((p) => showAt(root, sha, p), regionIds);
}
