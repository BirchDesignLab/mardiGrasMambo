// Compares two snapshot folders: JSON by deep equality with the path of each difference, any
// other file line by line, and files found on one side only. Pure apart from reading the folders.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export function filesIn(dir) {
  return readdirSync(dir, { recursive: true })
    .map((p) => String(p).replaceAll("\\", "/"))
    .filter((p) => statSync(join(dir, p)).isFile())
    .sort();
}

const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const step = (at, k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? (at ? `${at}.${k}` : k) : `${at}[${JSON.stringify(k)}]`);

function diffJson(a, b, at, out) {
  if (Object.is(a, b)) return;
  const kind = kindOf(a);
  if (kind !== kindOf(b) || (kind !== "array" && kind !== "object")) {
    out.push({ at: at || "(root)", before: a, after: b });
    return;
  }
  if (kind === "array") {
    for (let i = 0; i < Math.max(a.length, b.length); i++) diffJson(a[i], b[i], `${at}[${i}]`, out);
    return;
  }
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const k of keys) diffJson(Object.hasOwn(a, k) ? a[k] : undefined, Object.hasOwn(b, k) ? b[k] : undefined, step(at, k), out);
}

function diffLines(a, b) {
  const x = a.split("\n");
  const y = b.split("\n");
  const out = [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) out.push({ at: `line ${i + 1}`, before: x[i], after: y[i] });
  }
  return out;
}

// Each difference: { file, at, before, after }. A file on one side only: { file, at: null, side }.
export function compareDirs(before, after) {
  const a = new Set(filesIn(before));
  const b = new Set(filesIn(after));
  const out = [];
  for (const file of [...new Set([...a, ...b])].sort()) {
    if (!b.has(file)) { out.push({ file, at: null, side: "before" }); continue; }
    if (!a.has(file)) { out.push({ file, at: null, side: "after" }); continue; }
    const x = readFileSync(join(before, file), "utf8");
    const y = readFileSync(join(after, file), "utf8");
    if (x === y) continue;
    const found = [];
    if (file.endsWith(".json")) diffJson(JSON.parse(x), JSON.parse(y), "", found);
    else found.push(...diffLines(x, y));
    for (const d of found) out.push({ file, ...d });
  }
  return out;
}

export const formatDiff = (d) => `${d.file}: ${d.at ?? `only in ${d.side}`}`;

// `*` and `?` stay inside one folder; `**` crosses folders.
function globRegex(glob) {
  const body = glob.split(/(\*\*|\*|\?)/).map((part) => {
    if (part === "**") return ".*";
    if (part === "*") return "[^/]*";
    if (part === "?") return "[^/]";
    return part.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }).join("");
  return new RegExp(`^${body}$`);
}

// `explained`: [{ path: "<glob>", reason: "<sentence>" }]. A difference is explained by the first
// entry whose glob matches its file. Groups keep the order of the list.
export function explain(diffs, explained) {
  const rules = explained.map((e) => ({ ...e, re: globRegex(e.path) }));
  const groups = new Map();
  const unexplained = [];
  for (const d of diffs) {
    const rule = rules.find((r) => r.re.test(d.file));
    if (!rule) { unexplained.push(d); continue; }
    if (!groups.has(rule.reason)) groups.set(rule.reason, []);
    groups.get(rule.reason).push(d);
  }
  const order = [...new Set(rules.map((r) => r.reason))].filter((r) => groups.has(r));
  return { explained: order.map((reason) => ({ reason, diffs: groups.get(reason) })), unexplained };
}

const fileCount = (diffs) => new Set(diffs.map((d) => d.file)).size;

export function summaryLine(compared, diffs, explanation) {
  const k = fileCount(explanation.explained.flatMap((g) => g.diffs));
  const u = fileCount(explanation.unexplained);
  return `${compared} files compared, ${fileCount(diffs)} differ (${k} explained, ${u} unexplained)`;
}

const shown = (v, all) => {
  const text = v === undefined ? "(none)" : JSON.stringify(v);
  return all || text.length <= 200 ? text : `${text.slice(0, 200)}...`;
};

// The report's lines: each difference (five per file unless `all`), grouped by reason, then the summary.
export function reportLines(compared, diffs, explanation, { all = false } = {}) {
  const lines = [];
  const list = (ds) => {
    const byFile = new Map();
    for (const d of ds) {
      if (!byFile.has(d.file)) byFile.set(d.file, []);
      byFile.get(d.file).push(d);
    }
    for (const [file, mine] of byFile) {
      for (const d of all ? mine : mine.slice(0, 5)) {
        lines.push(`  ${formatDiff(d)}`);
        if (d.at !== null) lines.push(`    before: ${shown(d.before, all)}`, `    after:  ${shown(d.after, all)}`);
      }
      if (!all && mine.length > 5) lines.push(`  ${file}: ${mine.length - 5} more (--all shows them)`);
    }
  };
  for (const g of explanation.explained) {
    lines.push(`Explained: ${g.reason}`);
    list(g.diffs);
  }
  if (explanation.unexplained.length > 0) {
    lines.push("Unexplained:");
    list(explanation.unexplained);
  }
  lines.push(summaryLine(compared, diffs, explanation));
  return lines;
}
