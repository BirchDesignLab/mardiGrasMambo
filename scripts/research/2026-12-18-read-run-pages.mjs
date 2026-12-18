// The December 18 date check (runs the season recheck could not confirm): for each series id given,
// prints what its cited pages say near the parade's name, so a person can judge the date by hand.
// Reads each page once and keeps the text in .cache/date-check/ (never committed). Prints facts for
// reading only; nothing is written to the data.
// Usage:
//   node scripts/research/2026-12-18-read-run-pages.mjs <series-id>... [--season 2027] [--width 350]
//   node scripts/research/2026-12-18-read-run-pages.mjs --url <address> --find "<words>" [--width 350]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { flat, readModel } from "../../lib/data-files.mjs";
import { readPage } from "../../lib/read-watch-page.mjs";
import { paradeKeys } from "../../lib/source-watch.mjs";
import { writtenRuns } from "../../lib/occurrences.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { season: { type: "string", default: "2027" }, width: { type: "string", default: "130" }, url: { type: "string" }, find: { type: "string" }, refresh: { type: "boolean" }, dates: { type: "boolean" } } });
const root = fileURLToPath(new URL("../../", import.meta.url));
const cache = join(root, ".cache", "date-check");
mkdirSync(cache, { recursive: true });
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const width = Number(values.width);

async function page(url) {
  const file = join(cache, createHash("sha1").update(url).digest("hex").slice(0, 12) + ".json");
  if (!values.refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const p = await readPage(url, AGENT);
  writeFileSync(file, JSON.stringify(p));
  return p;
}

function around(text, words, limit = 6) {
  const low = text.toLowerCase();
  const spans = [];
  for (const w of words) {
    let from = 0;
    for (let i; (i = low.indexOf(w.toLowerCase(), from)) >= 0; from = i + w.length) spans.push([Math.max(0, i - width), Math.min(text.length, i + w.length + width)]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const s of spans) (merged.at(-1) && s[0] <= merged.at(-1)[1] ? (merged.at(-1)[1] = Math.max(merged.at(-1)[1], s[1])) : merged.push([...s]));
  return merged.slice(0, limit).map(([a, b]) => "  ..." + text.slice(a, b) + "...");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function dateWords(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const M = MONTHS[m - 1];
  return [`${M} ${d}`, `${M.slice(0, 3)} ${d}`, `${M.slice(0, 3)}. ${d}`, `${m}/${d}/${y}`, `${m}/${d}/${y % 100}`, `${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}/${y}`, `${m}/${d}`, iso, `${d} ${M}`];
}

if (values.url) {
  const p = await page(values.url);
  if (!p.ok) console.log(`NOT READ: ${p.error}`);
  else if (p.kind !== "text") console.log("a file, not text");
  else {
    console.log(`(${p.text.length} chars)`);
    console.log(values.find ? around(p.text, values.find.split("|")).join("\n\n") || "no match" : p.text.slice(0, 4000));
  }
  process.exit(0);
}

const model = readModel(root);
const data = flat(model);
for (const id of positionals) {
  const s = data.events.find((e) => e.id === id);
  if (!s) { console.log(`## ${id}: unknown`); continue; }
  const runs = writtenRuns(s, values.season);
  console.log(`\n## ${id} (${s.name}) ${runs.map((r) => `${r.date} ${r.time ?? ""} ${r.evidence} checked ${r.checked} [${r.sources.join(", ")}]${r.note ? " note: " + r.note : ""}`).join(" | ")}`);
  const keys = paradeKeys({ name: s.name, organiser: data.organisers?.[s.organiser]?.name ?? null });
  for (const r of runs) for (const sid of r.sources) {
    const src = data.sources[sid];
    console.log(`-- ${sid} (${src?.kind}, ${src?.publisher}) ${src?.url}`);
    if (!src?.url) continue;
    const p = await page(src.url);
    if (!p.ok) { console.log(`   NOT READ: ${p.error}`); continue; }
    if (p.kind !== "text") { console.log("   a file, not text"); continue; }
    const hits = around(p.text, keys, 2);
    if (!values.dates) console.log(hits.length ? hits.join("\n") : `   name not found (keys: ${keys.join(", ")}); page is ${p.text.length} chars`);
    if (r.date) {
      const dh = around(p.text, dateWords(r.date), 2);
      console.log(dh.length ? "   [our date]\n" + dh.join("\n") : `   our date ${r.date} not found in any form`);
    }
  }
}
