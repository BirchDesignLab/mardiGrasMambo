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
