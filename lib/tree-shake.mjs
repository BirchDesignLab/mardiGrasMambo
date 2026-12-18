// Exports of the phone's shared modules that no phone file imports. The build drops their `export`
// before minifying, so the minifier's tree shaking can leave out code only Node scripts and tests use.
// Pure; no file access. A module read whole (`import * as`, `import()`) keeps every export.
import { posix } from "node:path";

const NAMED = /\b(import|export)\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
const WHOLE = /\bimport\s*\*\s*as\s+[A-Za-z0-9_$]+\s*from\s*["']([^"']+)["']|\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
const DECLARED = /^export\s+((?:async\s+)?function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm;

// The site path a module specifier asks for: relative to the importer, or from the site root; a query or
// fragment is dropped. Bare names, protocol-relative and absolute URLs are not site files (null).
const resolve = (from, spec) => {
  const path = spec.replace(/[?#].*$/s, "");
  if (path.startsWith("//")) return null;
  if (path.startsWith("/")) return posix.normalize(path.slice(1));
  return path.startsWith(".") ? posix.normalize(posix.join(posix.dirname(from), path)) : null;
};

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


// The words after which a `/` starts a regular expression, not a division.
const BEFORE_REGEX = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await", "instanceof"]);
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const NUMBER = /[0-9][0-9A-Za-z_.]*/y;

// The code's tokens, without comments: { t: "id" | "num" | "str" | "p", v }. A string or a template with
// no `${}` is "str" and carries its text; a template with one is "tpl" (its `${}` code follows as tokens).
function tokenize(text) {
  const tokens = [];
  let i = 0;
  const code = (stopAtBrace) => {
    let depth = 0;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
      if (c === "/" && text[i + 1] === "*") { const end = text.indexOf("*/", i + 2); i = end < 0 ? text.length : end + 2; continue; }
      const prev = tokens[tokens.length - 1];
      if (c === '"' || c === "'") {
        let v = "";
        for (i++; i < text.length && text[i] !== c && text[i] !== "\n"; i++) v += text[i] === "\\" ? text[++i] ?? "" : text[i];
        i++;
        tokens.push({ t: "str", v });
      } else if (c === "`") {
        let v = "", plain = true;
        for (i++; i < text.length && text[i] !== "`";) {
          if (text[i] === "\\") { v += text[i + 1] ?? ""; i += 2; }
          else if (text[i] === "$" && text[i + 1] === "{") { plain = false; i += 2; tokens.push({ t: "tpl", v: null }); code(true); }
          else v += text[i++];
        }
        i++;
        if (plain) tokens.push({ t: "str", v });
      } else if (c === "/" && (!prev || (prev.t === "p" && ![")", "]", "}"].includes(prev.v)) || (prev.t === "id" && BEFORE_REGEX.has(prev.v)))) {
        let inClass = false;
        for (i++; i < text.length && (inClass || text[i] !== "/") && text[i] !== "\n"; i++) {
          if (text[i] === "\\") i++;
          else if (text[i] === "[") inClass = true;
          else if (text[i] === "]") inClass = false;
        }
        i++;
        WORD.lastIndex = i;
        if (WORD.test(text)) i = WORD.lastIndex;
        tokens.push({ t: "re", v: null });
      } else if (WORD.test((WORD.lastIndex = i, text))) {
        tokens.push({ t: "id", v: text.slice(i, WORD.lastIndex) });
        i = WORD.lastIndex;
      } else if (c >= "0" && c <= "9") {
        NUMBER.lastIndex = i;
        NUMBER.test(text);
        i = NUMBER.lastIndex;
        tokens.push({ t: "num", v: null });
      } else {
        const op = text.startsWith("...", i) ? "..." : text.startsWith("?.", i) && !/[0-9]/.test(text[i + 2] ?? "") ? "?." : c;
        i += op.length;
        if (stopAtBrace && op === "{") depth++;
        if (stopAtBrace && op === "}" && depth-- === 0) return;
        tokens.push({ t: "p", v: op });
      }
    }
  };
  code(false);
  return tokens;
}

// What a file's module syntax says, read from its code (comments and the insides of strings never count):
// `refs`: one per import, re-export or `import("x")`: { spec, names (as the other module calls them),
// whole (the whole module is read: `* as`, `export *`, `import()`), dynamic }, in source order.
// `exports`: { name (as importers call it), local (the binding it exports) } for each named export
// declared here. `uses`: local binding -> times the code reads it (a declaration, an import or export
// list entry, a property name or an object key is not a read).
function readModule(text) {
  const toks = tokenize(text);
  const is = (k, v) => (toks[k]?.t === "id" || toks[k]?.t === "p") && toks[k].v === v;
  const refs = [], exports = [], skip = new Set();
  // `{ a, b as c }` from the `{` at k: [{ imported, local, at }] and the index after the `}`.
  const list = (k) => {
    const entries = [];
    let j = k + 1;
    for (; j < toks.length && !is(j, "}"); j++) {
      if (toks[j].t !== "id") continue;
      const entry = { imported: toks[j].v, local: toks[j].v, at: j };
      if (is(j + 1, "as") && toks[j + 2]) { entry.local = toks[j + 2].v; j += 2; }
      entries.push(entry);
    }
    return { entries, next: j + 1 };
  };
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== "id" || is(k - 1, ".") || is(k - 1, "?.") || is(k - 1, "#")) continue;
    const word = toks[k].v;
    if (word === "import" && is(k + 1, "(")) {
      if (toks[k + 2]?.t === "str" && (is(k + 3, ")") || is(k + 3, ","))) refs.push({ spec: toks[k + 2].v, names: [], whole: true, dynamic: true });
    } else if (word === "import" || (word === "export" && (is(k + 1, "*") || is(k + 1, "{")))) {
      if (word === "import" && toks[k + 1]?.t === "str") { refs.push({ spec: toks[k + 1].v, names: [], whole: false }); skip.add(k + 1); continue; }
      if (word === "import" && is(k + 1, ".")) continue;
      const names = [];
      let whole = false, j = k + 1;
      while (j < toks.length && !(is(j, "from") && toks[j + 1]?.t === "str") && !is(j, ";")) {
        if (is(j, "*")) whole = true;
        if (is(j, "{")) { const l = list(j); names.push(...l.entries.map((e) => e.imported)); if (word === "export" && !is(l.next, "from")) { for (const e of l.entries) exports.push({ name: e.local, local: e.imported }); } j = l.next; } else j++;
      }
      if (is(j, "from") && toks[j + 1]?.t === "str") {
        refs.push({ spec: toks[j + 1].v, names, whole });
        for (let q = k; q <= j + 1; q++) skip.add(q);
      } else for (let q = k; q < j; q++) skip.add(q);
      k = j;
    } else if (word === "export") {
      let j = k + 1;
      if (is(j, "async")) j++;
      if (is(j, "function") && is(j + 1, "*")) j++;
      if (["const", "let", "var", "function", "class"].includes(toks[j]?.v) && toks[j + 1]?.t === "id") exports.push({ name: toks[j + 1].v, local: toks[j + 1].v });
    }
  }
  const uses = new Map();
  toks.forEach((t, k) => {
    if (t.t !== "id" || skip.has(k)) return;
    const before = toks[k - 1];
    if (before && (["const", "let", "var", "function", "class"].includes(before.v) && before.t === "id" || (before.t === "p" && [".", "?.", "#"].includes(before.v)))) return;
    if (before?.v === "*" && is(k - 2, "function")) return;
    if (before?.t === "p" && (before.v === "{" || before.v === ",") && is(k + 1, ":")) return;
    uses.set(t.v, (uses.get(t.v) ?? 0) + 1);
  });
  return { refs, exports, uses };
}

// The two guards below (coreImportsOutside, strandedExports) read the JavaScript as text, not as a parse
// tree. Known limits, accepted 12-17-26 for a tripwire over the project's own code (issue 346 moves them to
// esbuild's import graph). Each needs unusual code to bite:
// - an import by site-root path or with a query that climbs out (/lib/../../map.mjs?v=1) can escape the
//   core guard;
// - strandedExports counts a name as text, so a shadowing parameter or an object method of the same name
//   can hide a stranded export;
// - an `export { x }` list with no semicolon can swallow the statements after it;
// - a regular expression after `if (...)` can be read as division, so import-like text inside the
//   pattern can count as an import.
// The budget line, the equivalence compare and the offline drills still catch a core file that reaches
// into map code.

// Static imports a core file makes of a file in another pack (it would not be saved with the core).
// `files`: path -> text of every JavaScript file the phone gets. `packOf(path)`: the pack id of a path.
// Returns [{ from, imports, pack }] in file and source order. A dynamic `import("x")` is not one.
export function coreImportsOutside(files, packOf) {
  const out = [];
  for (const [from, text] of files) {
    if (packOf(from) !== "core") continue;
    for (const ref of readModule(text).refs) {
      const target = ref.dynamic ? null : resolve(from, ref.spec);
      if (target && packOf(target) !== "core") out.push({ from, imports: target, pack: packOf(target) });
    }
  }
  return out;
}

// Exports of a core module that only map or admin files import and the module itself does not use:
// code a phone saves with the core that only the map or the admin screen runs. Returns path -> [names].
// A core file that reads a module whole (`import * as`, `export *`, `import()`) or imports or re-exports
// the name keeps it out of the list.
export function strandedExports(files, packOf) {
  const modules = new Map([...files].map(([path, text]) => [path, readModule(text)]));
  const named = new Map(), whole = new Map();
  const add = (map, key, pack) => (map.get(key) ?? map.set(key, new Set()).get(key)).add(pack);
  for (const [from, mod] of modules) {
    for (const ref of mod.refs) {
      const target = resolve(from, ref.spec);
      if (!target) continue;
      if (ref.whole) add(whole, target, packOf(from));
      for (const n of ref.names) add(named, target + "\0" + n, packOf(from));
    }
  }
  const out = new Map();
  for (const [path, mod] of modules) {
    if (packOf(path) !== "core") continue;
    const names = mod.exports.filter(({ name, local }) => {
      const packs = new Set([...(named.get(path + "\0" + name) ?? []), ...(whole.get(path) ?? [])]);
      return packs.size > 0 && [...packs].every((p) => p === "mapcode" || p === "admin") && !mod.uses.get(local);
    }).map((e) => e.name);
    if (names.length) out.set(path, names);
  }
  return out;
}
