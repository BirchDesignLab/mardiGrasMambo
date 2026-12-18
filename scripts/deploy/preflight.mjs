// Before a deploy: checks that dist/ is a production build of this commit. Fails unless
// dist/build.json has that commit, every flag off and no preview, and, with --maps required (the
// default), every region in data/map-files.json has at least one map pack. With --maps optional a
// region without one is a notice only. Every map pack that build.json lists must be in dist/ with its
// listed hash in both modes.
//
// Usage: node scripts/deploy/preflight.mjs --commit <sha> [--dist dist] [--maps required|optional]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkManifest, drawnRegions, sha256 } from "../../lib/map-files.mjs";
import { flat, readModel } from "../../lib/data-files.mjs";

export function parseArgs(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : argv[i + 1];
  };
  const commit = arg("--commit");
  if (!commit) throw new Error("--commit <sha> is needed");
  const maps = arg("--maps") ?? "required";
  if (!["required", "optional"].includes(maps)) throw new Error("--maps: required or optional");
  return { commit, dist: arg("--dist") ?? "dist", maps };
}

// Returns the exit code.
// drawn: the regions the build draws (a map each); omitted means every band in the manifest.
export function runPreflight({ dist, manifest, commit, maps = "required", drawn, log = console.log }) {
  const errors = [];
  const notices = [];
  const buildFile = join(dist, "build.json");
  if (!existsSync(buildFile)) {
    log(`error: ${buildFile} is missing: build first`);
    return 1;
  }
  const build = JSON.parse(readFileSync(buildFile, "utf8"));
  if (build.commit !== commit) errors.push(`build.json commit is ${build.commit ?? "missing"}, not ${commit}`);
  const flags = build.flags;
  if (flags === null || typeof flags !== "object" || Array.isArray(flags)) errors.push("build.json has no flags");
  else for (const [name, on] of Object.entries(flags)) if (on !== false) errors.push(`flag ${name} is on: a production build has every flag off`);
  if ("preview" in build) errors.push("build.json is a preview build");
  const packs = build.packs ?? {};
  for (const [id, pack] of Object.entries(packs)) {
    if (!id.startsWith("map:")) continue;
    for (const [path, hash] of pack.files) {
      const file = join(dist, path);
      if (!existsSync(file)) errors.push(`${id}: ${path} is not in ${dist}`);
      else if (sha256(readFileSync(file)).slice(0, 32) !== hash) errors.push(`${id}: ${path}: SHA-256 differs from build.json (${hash})`);
    }
  }
  const mapped = new Set();
  // build.json lists needs per division: { <region>: ["map:<group>", ..., "mapcode"] } (lib/packs.mjs needsFor).
  for (const [region, needed] of Object.entries(build.needs ?? {})) {
    if (needed.some((p) => p.startsWith("map:") && Object.hasOwn(packs, p))) mapped.add(region);
  }
  for (const id of Object.keys(checkManifest(manifest).bands)) {
    if (drawn && !drawn.includes(id)) continue;
    if (!mapped.has(id)) (maps === "required" ? errors : notices).push(`no map pack for ${id} in ${join(dist, "build.json")}`);
  }
  for (const n of notices) log(`notice: ${n}`);
  for (const e of errors) log(`error: ${e}`);
  if (errors.length === 0) log(`preflight passed for ${commit}`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  try {
    const { commit, dist, maps } = parseArgs(process.argv.slice(2));
    const manifest = JSON.parse(readFileSync(join(root, "data", "map-files.json"), "utf8"));
    const data = flat(readModel(root));
    const groups = readdirSync(join(root, "data", "routes")).filter((f) => f.endsWith(".geojson")).map((f) => f.replace(/\.geojson$/, ""));
    process.exitCode = runPreflight({ dist: resolve(dist), manifest, commit, maps, drawn: drawnRegions(data, groups) });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
