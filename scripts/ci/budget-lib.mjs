// The budget check's pure parts. A build is measured from build.json's packs; a build from before
// packs is read the old way, from the lists in sw.js, for the first line only.
export const CORE_BUDGET_KB = 160; // line 1: the core and the largest region, gzipped; down from a temporary 200, proposed, for the developer to rule on
export const PARADE_BUDGET_BYTES = 5 * 1024 * 1024; // line 2: one parade with its map, transfer bytes

// Already compressed, so the wire carries them as they are.
const COMPRESSED = /\.(pmtiles|pbf|woff2|png)$/;
export const transferBytes = (path, size) => (COMPRESSED.test(path) ? size.raw : size.gz);

// `sizeOf(path)` gives { raw, gz }, or null for a file that is not there.
function sized(sizeOf, path) {
  const s = sizeOf(path);
  if (!s) throw new Error(`the build lists ${path}, which is not in the folder`);
  return { path, raw: s.raw, gz: s.gz, transfer: transferBytes(path, s) };
}
const sum = (files, k) => files.reduce((n, f) => n + f[k], 0);

// The largest pack by `key` among those whose id starts with `prefix` (ties: the first by id).
function largest(packs, prefix, key, sizeOf) {
  const all = Object.keys(packs)
    .filter((id) => id.startsWith(prefix))
    .sort()
    .map((id) => ({ id, files: packs[id].files.map(([p]) => sized(sizeOf, p)) }));
  return all.sort((a, b) => sum(b.files, key) - sum(a.files, key))[0] ?? null;
}

const line1 = (core) => ({ core, raw: sum(core, "raw"), gz: sum(core, "gz"), ok: sum(core, "gz") / 1024 <= CORE_BUDGET_KB });

// What the phone also holds, outside every line: the manifest and the worker, gzipped.
const HELD = ["build.json", "sw.js"];
// One read of each held file (sizeOf reads and gzips).
const heldFiles = (sizeOf) => HELD.flatMap((p) => { const size = sizeOf(p); return size ? [{ path: p, raw: size.raw, gz: size.gz, transfer: transferBytes(p, size) }] : []; });

// What a measure of `{ build, sw, sizeOf, all }` gives: { mode, core, raw, gz, ok, coreOk, region, extra, held, every, parade }.
// coreOk is line 1 alone; ok is line 1 and, when `all` is measured, the every-flag line (a line that
// could not be measured does not fail it).
// parade: { none: true, reason, ok: true } or { none: false, files, bytes, map, ok }.
// held: build.json and sw.js, not counted in line 1.
// `all` is a second build, every flag on: every is { gz, raw, ok, region, only } for its line 1, `only` the
// files it has and this build's line 1 lacks; null without `all`. Only its core and largest region are
// measured. Over the budget it fails `ok`, as line 1 does. A second build that cannot be read or measured gives
// every = { error } and the primary result stands (`all` may itself be { error } from a failed load).
export function measureBuild({ build, sw, sizeOf, all }) {
  const m = measureOne({ build, sw, sizeOf });
  const every = all ? measureEvery(all, m) : null;
  return { ...m, coreOk: m.ok, ok: m.ok && every?.ok !== false, held: heldFiles(sizeOf), every };
}

function measureEvery(all, m) {
  if (all.error) return { error: String(all.error) };
  try {
    const every = measureOne({ build: all.build, sw: all.sw, sizeOf: all.sizeOf, linesOnly: true });
    const have = new Set(m.core.map((f) => f.path));
    return { gz: every.gz, raw: every.raw, ok: every.ok, region: every.region, only: every.core.map((f) => f.path).filter((p) => !have.has(p)).sort() };
  } catch (e) {
    return { error: e.message };
  }
}

function measureOne({ build, sw, sizeOf, linesOnly }) {
  if (build?.packs) return measurePacks(build.packs, sizeOf, linesOnly);
  if (!sw) throw new Error("the build has no packs and no sw.js to read");
  return measureOld(sw, sizeOf);
}

function measurePacks(packs, sizeOf, linesOnly) {
  const core = (packs.core?.files ?? []).map(([p]) => sized(sizeOf, p));
  const region = largest(packs, "region:", "gz", sizeOf);
  const m = { mode: "packs", region: region?.id ?? null, extra: [], ...line1([...core, ...(region?.files ?? [])]) };
  if (linesOnly) return m;
  const maps = Object.keys(packs).some((id) => id.startsWith("map:"));
  if (!maps) return { ...m, parade: { none: true, reason: "the build has no map packs", ok: true } };
  const regionT = largest(packs, "region:", "transfer", sizeOf);
  const map = largest(packs, "map:", "transfer", sizeOf);
  const mapcode = (packs.mapcode?.files ?? []).map(([p]) => sized(sizeOf, p));
  const files = [...core, ...(regionT?.files ?? []), ...mapcode, ...map.files];
  const bytes = sum(files, "transfer");
  return { ...m, parade: { none: false, files, bytes, map: map.id, region: regionT?.id ?? null, ok: bytes <= PARADE_BUDGET_BYTES } };
}

function measureOld(sw, sizeOf) {
  const list = (marker) => JSON.parse(sw.match(new RegExp(`const ${marker} = (\\[.*?\\]);`, "s"))[1]);
  const pre = list("PRECACHE"); // "./" is index.html, so it is counted once
  const regionMatch = sw.match(/const REGIONS = (\{.*?\});\r?\n/s);
  const regions = regionMatch ? JSON.parse(regionMatch[1]) : {};
  const have = (p) => sizeOf(p) !== null;
  const data = Object.values(regions).map((files) => files.map(([p]) => p).filter((p) => p.startsWith("data/") && have(p)).map((p) => sized(sizeOf, p)));
  const biggest = data.sort((x, y) => sum(y, "gz") - sum(x, "gz"))[0] ?? [];
  const names = pre.filter((p) => !(p === "index.html" && pre.includes("./"))).map((p) => (p === "./" ? "index.html" : p));
  const extra = list("EXTRA").map(([p]) => p).filter(have).map((p) => sized(sizeOf, p));
  return {
    mode: "sw",
    region: null,
    extra,
    ...line1([...names.map((p) => sized(sizeOf, p)), ...biggest]),
    parade: { none: true, reason: "the build lists no packs, so its parade-with-map line cannot be measured", ok: true },
  };
}

// How `now` differs from `base`, per line, in bytes (negative is smaller); a line a build cannot
// measure is null. Null when there is no base.
export function compareBuilds(now, base) {
  if (!base) return null;
  const both = !now.parade.none && !base.parade.none;
  return { core: now.gz - base.gz, parade: both ? now.parade.bytes - base.parade.bytes : null };
}
