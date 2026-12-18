// Exports of the phone's shared modules that no phone file imports. The build drops their `export`
// before minifying, so the minifier's tree shaking can leave out code only Node scripts and tests use.
// Pure; no file access. A module read whole (`import * as`, `import()`) keeps every export.
import { posix } from "node:path";

const NAMED = /\b(import|export)\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
const WHOLE = /\bimport\s*\*\s*as\s+[A-Za-z0-9_$]+\s*from\s*["']([^"']+)["']|\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
const DECLARED = /^export\s+((?:async\s+)?function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm;

const resolve = (from, spec) => (spec.startsWith(".") ? posix.normalize(posix.join(posix.dirname(from), spec)) : null);

// `files`: path -> text of every JavaScript file the phone gets. `shaken`: the paths whose exports may go.
// Returns path -> [names] for each such module with exports nothing imports.
export function unusedExports(files, shaken) {
  const used = new Map();
  const whole = new Set();
  for (const [from, text] of files) {
    for (const m of text.matchAll(NAMED)) {
      const target = resolve(from, m[3]);
      if (!target) continue;
      const names = m[2].split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
      if (!used.has(target)) used.set(target, new Set());
      for (const n of names) used.get(target).add(n);
    }
    for (const m of text.matchAll(WHOLE)) {
      const target = resolve(from, m[1] ?? m[2]);
      if (target) whole.add(target);
    }
  }
  const out = new Map();
  for (const path of shaken) {
    if (whole.has(path) || !files.has(path)) continue;
    const names = [...files.get(path).matchAll(DECLARED)].map((m) => m[2]).filter((n) => !used.get(path)?.has(n));
    if (names.length) out.set(path, names);
  }
  return out;
}

// The text with `export` dropped from each named top-level declaration.
export function dropExports(text, names) {
  const drop = new Set(names);
  return text.replace(DECLARED, (line, kind, name) => (drop.has(name) ? line.slice("export ".length).replace(/^\s+/, "") : line));
}

// A static import or re-export: `import x from`, `import {a} from`, `import * as x from`, `export * from`, `import "x"`.
// A dynamic `import("x")` has a parenthesis and is not matched.
const STATIC = /\b(?:import|export)\b[^"'`;(]*?\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']/g;

// Static imports a core file makes of a file in another pack (it would not be saved with the core).
// `files`: path -> text of every JavaScript file the phone gets. `packOf(path)`: the pack id of a path.
// Returns [{ from, imports, pack }] in file and source order.
export function coreImportsOutside(files, packOf) {
  const out = [];
  for (const [from, text] of files) {
    if (packOf(from) !== "core") continue;
    for (const m of text.matchAll(STATIC)) {
      const target = resolve(from, m[1] ?? m[2]);
      if (target && packOf(target) !== "core") out.push({ from, imports: target, pack: packOf(target) });
    }
  }
  return out;
}

// Exports of a core module that only map or admin files import and the module itself does not use:
// code a phone saves with the core that only the map or the admin screen runs. Returns path -> [names].
// A core file that reads a module whole, or imports the name, keeps it out of the list.
export function strandedExports(files, packOf) {
  const users = new Map();
  const add = (target, name, from) => {
    if (!users.has(target)) users.set(target, new Map());
    const byName = users.get(target);
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name).add(packOf(from));
  };
  const wholeUsers = new Map();
  for (const [from, text] of files) {
    for (const m of text.matchAll(NAMED)) {
      const target = resolve(from, m[3]);
      if (!target) continue;
      for (const n of m[2].split(",").map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean)) add(target, n, from);
    }
    for (const m of text.matchAll(WHOLE)) {
      const target = resolve(from, m[1] ?? m[2]);
      if (target) (wholeUsers.get(target) ?? wholeUsers.set(target, new Set()).get(target)).add(packOf(from));
    }
  }
  const out = new Map();
  for (const [path, text] of files) {
    if (packOf(path) !== "core") continue;
    const names = [...text.matchAll(DECLARED)].map((m) => m[2]).filter((n) => {
      const packs = new Set([...(users.get(path)?.get(n) ?? []), ...(wholeUsers.get(path) ?? [])]);
      if (packs.size === 0 || ![...packs].every((p) => p === "mapcode" || p === "admin")) return false;
      return (text.match(new RegExp(`(?<![A-Za-z0-9_$])${n.replace(/\$/g, "\$")}(?![A-Za-z0-9_$])`, "g")) ?? []).length < 2;
    });
    if (names.length) out.set(path, names);
  }
  return out;
}
