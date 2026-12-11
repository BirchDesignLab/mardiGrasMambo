// Fetches the map files into the local cache, each checked by hash against data/map-files.json:
// each region's map file and the glyphs from the GitHub release named there, the map library
// tarballs from the npm registry, and the tool that cuts a map pack (go-pmtiles, this platform's
// archive from its own release, unpacked to <cache>/tool/). Unpacks the tarballs with the system tar and writes
// <cache>/vendor/ as scripts/build-map-assets.mjs does. Anything already there with the right hash
// is kept. A local map file or glyph with a different hash (a fresh cut not yet released) is moved
// aside to <file>.replaced-<date>-<time>, never deleted.
//
// Usage: node scripts/fetch-map.mjs [--cache <dir>] [--optional]
//   --cache     default .cache/map at the repository root
//   --optional  a failed download prints a notice and exits 0 (a hash that does not match still fails)
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkManifest, digest, downloadPlan, manifestItems, platformKey, toolItem } from "../lib/map-files.mjs";
import { vendorCopies } from "../lib/map-vendor.mjs";

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const under = (p, dir) => p === dir || p.startsWith(dir + sep);
const sameBytes = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b));

// Unpacks with paths relative to the tarball's folder: GNU tar reads "C:" in a path as a remote host.
// A zip needs the Windows system tar (bsdtar); the tar a shell may put first cannot read one.
export function tarUnpack(file, dir) {
  mkdirSync(dir, { recursive: true });
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const tar = file.endsWith(".zip") && process.platform === "win32" && existsSync(system) ? system : "tar";
  const r = spawnSync(tar, ["-xf", basename(file), "-C", relative(dirname(file), dir) || "."], { cwd: dirname(file), encoding: "utf8" });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`tar exited ${r.status}: ${r.stderr.trim()}`);
}

// Returns the exit code. `fetch(url)` and `unpack(file, dir)` are injected; `now()` gives the clock.
// `output(name, value)` gets complete=true|false (in Actions, a step output: the map cache is saved
// only when every file is in place).
export async function fetchMap({ manifest, cache, optional = false, platform = platformKey(), fetch, unpack, now = () => new Date(), log = console.log, output = () => {} }) {
  const items = manifestItems(checkManifest(manifest), { platform });
  if (manifest.tool && !toolItem(manifest, platform)) log(`notice: no go-pmtiles download for ${platform}: map packs are not cut here`);
  const have = {};
  for (const it of items) {
    const f = join(cache, it.path);
    if (existsSync(f)) have[it.path] = digest(it, readFileSync(f));
  }
  const todo = downloadPlan(manifest, have, { platform });
  const failed = []; // { path, message, download: a failed download (not a wrong hash) }
  const fetched = new Set();
  for (const it of items) if (!todo.some((t) => t.path === it.path)) log(`have ${it.path}`);

  for (const it of todo) {
    const target = join(cache, it.path);
    const temp = `${target}.download`;
    let bytes;
    try {
      const res = await fetch(it.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      failed.push({ path: it.path, download: true, message: `${it.path}: download failed from ${it.url}: ${e.message}` });
      continue;
    }
    const got = digest(it, bytes);
    if (got !== it.want) {
      failed.push({ path: it.path, message: `${it.path}: the download's ${it.algo} ${got} does not match data/map-files.json (${it.want})` });
      continue;
    }
    // Written under a temporary name and renamed only once whole, so no half file is left behind.
    try {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(temp, bytes);
      if (existsSync(target)) {
        const aside = `${target}.replaced-${stamp(now())}`;
        renameSync(target, aside);
        log(`moved ${it.path} aside to ${basename(aside)}: its hash differs from data/map-files.json`);
      }
      renameSync(temp, target);
    } catch (e) {
      rmSync(temp, { force: true });
      failed.push({ path: it.path, message: `${it.path}: could not write: ${e.message}` });
      continue;
    }
    fetched.add(it.path);
    log(`fetched ${it.path} (${bytes.length} bytes)`);
  }

  // The tarball is valid but its unpacked files were not just written, so they are trusted only once
  // they match the tarball: unpacked beside them into <dir>.verify, compared, and any that differ replaced.
  async function verifyUnpacked(it, dir, needed) {
    const check = `${dir}.verify`;
    rmSync(check, { recursive: true, force: true });
    try {
      await unpack(join(cache, it.path), check);
      for (const f of needed) {
        const good = join(check, relative(dir, f));
        if (!existsSync(good)) throw new Error(`${relative(dir, f)} is absent from the tarball ${it.path}, so it cannot be verified`);
        if (!sameBytes(good, f)) {
          copyFileSync(good, f);
          log(`replaced ${relative(cache, f)}: it differs from the tarball ${it.path}`);
        }
      }
    } finally {
      rmSync(check, { recursive: true, force: true });
    }
  }

  const failedPaths = new Set(failed.map((f) => f.path));
  const copies = vendorCopies(cache);
  const blocked = new Set(); // cache folders and files that could not be had
  for (const it of items.filter((i) => failedPaths.has(i.path))) blocked.add(join(cache, it.unpackTo ?? it.path));
  for (const it of items.filter((i) => i.kind === "npm" && !failedPaths.has(i.path))) {
    const dir = join(cache, it.unpackTo);
    const needed = copies.map(([from]) => from).filter((from) => under(from, dir));
    try {
      if (!fetched.has(it.path) && needed.every((f) => existsSync(f))) {
        await verifyUnpacked(it, dir, needed);
        continue;
      }
      await unpack(join(cache, it.path), dir);
      log(`unpacked ${it.path}`);
    } catch (e) {
      blocked.add(dir);
      failed.push({ path: it.unpackTo, message: `${it.path}: could not unpack: ${e.message}` });
    }
  }

  // The tool's archive is checked by hash; its binary is unpacked when the archive is new or the binary is gone,
  // and otherwise compared with the archive's copy (replaced if it differs), since the build runs it.
  for (const it of items.filter((i) => i.kind === "tool" && !failedPaths.has(i.path))) {
    const dir = join(cache, it.unpackTo);
    const binary = join(dir, it.binary);
    try {
      if (!fetched.has(it.path) && existsSync(binary)) {
        await verifyUnpacked(it, dir, [binary]);
        chmodSync(binary, 0o755);
      } else {
        await unpack(join(cache, it.path), dir);
        if (!existsSync(binary)) throw new Error(`${it.binary} is missing from ${it.path}`);
        chmodSync(binary, 0o755);
        log(`unpacked ${it.path}`);
      }
    } catch (e) {
      failed.push({ path: it.unpackTo, message: `${it.path}: could not unpack: ${e.message}` });
    }
  }

  for (const [from, to] of copies) {
    if ([...blocked].some((b) => under(from, b))) continue;
    if (!existsSync(from)) {
      failed.push({ path: relative(cache, from), message: `${relative(cache, from)} is missing, so vendor/ cannot be written` });
      continue;
    }
    if (sameBytes(from, to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }

  for (const f of failed) log(`${optional && f.download ? "notice" : "error"}: ${f.message}`);
  const fatal = failed.filter((f) => !(optional && f.download));
  output("complete", String(failed.length === 0));
  if (fatal.length === 0) log(failed.length ? `done, without ${failed.length} file(s): the build goes without them` : "done: every map file is in place");
  return fatal.length ? 1 : 0;
}

const githubOutput = (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const argv = process.argv.slice(2);
  const ci = argv.indexOf("--cache");
  if (ci >= 0 && !argv[ci + 1]) {
    console.error("--cache needs a folder");
    process.exit(1);
  }
  const cache = ci >= 0 ? resolve(argv[ci + 1]) : join(root, ".cache", "map");
  try {
    const manifest = JSON.parse(readFileSync(join(root, "data", "map-files.json"), "utf8"));
    process.exitCode = await fetchMap({ manifest, cache, optional: argv.includes("--optional"), fetch, unpack: tarUnpack, output: githubOutput });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
