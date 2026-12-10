// Writes changes into data/parades.json by replacing only the parts that changed, so the hand
// layout of the rest of the file (one-line boxes, one-line closure corners) survives. Used by
// scripts/agree-sources.mjs. The result is parsed back and compared with the intended data; any
// difference throws instead of writing a wrong file.
import { isDeepStrictEqual } from "node:util";

// From the "{" that opens the value after `marker` to its matching "}". Strings are skipped so a
// brace inside a note does not count.
function objectSpan(text, marker, from = 0, opener = "{", closer = "}") {
  const at = text.indexOf(marker, from);
  if (at < 0) throw new Error(`not found: ${marker}`);
  const open = text.indexOf(opener, at + marker.length - 1);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      for (i++; text[i] !== '"'; i++) if (text[i] === "\\") i++;
    } else if (ch === opener) depth++;
    else if (ch === closer && --depth === 0) return [open, i];
  }
  throw new Error(`unclosed: ${marker}`);
}

const indentOf = (text, at) => text.slice(text.lastIndexOf("\n", at) + 1, at).match(/^ */)[0].length;
const pretty = (value, n) => JSON.stringify(value, null, 2).split("\n").join("\n" + " ".repeat(n));

// `text` is the file (LF line ends), `next` the full intended data. `paradeIds` names the parades
// whose `years` changed; `sourceIds` the sources that are new; `newNoticeIds` the notices added at
// the end of the list.
export function editData(text, next, { paradeIds = [], sourceIds = [], newParadeIds = [], routeParadeIds = [], wholeParadeIds = [], newNoticeIds = [] } = {}) {
  let out = text;
  // Parades rewritten whole: from the "{" before their id to its matching "}".
  for (const id of wholeParadeIds) {
    const parade = next.parades.find((p) => p.id === id);
    const idAt = out.indexOf(`"id": ${JSON.stringify(id)}`);
    if (idAt < 0) throw new Error(`parade not found: ${id}`);
    const open = out.lastIndexOf("{", idAt);
    const [, close] = objectSpan(out, "{", open);
    out = out.slice(0, open) + pretty(parade, indentOf(out, open)) + out.slice(close + 1);
  }
  if (newParadeIds.length) {
    const [, close] = objectSpan(out, '\n  "parades": [', 0, "[", "]");
    const inner = indentOf(out, close) + 2;
    const add = newParadeIds.map((id) => " ".repeat(inner) + pretty(next.parades.find((p) => p.id === id), inner)).join(",\n");
    out = `${out.slice(0, close).replace(/\s*$/, "")},\n${add}\n${" ".repeat(inner - 2)}${out.slice(close)}`;
  }
  for (const id of routeParadeIds) {
    const parade = next.parades.find((p) => p.id === id);
    const idAt = out.indexOf(`"id": ${JSON.stringify(id)}`);
    if (idAt < 0) throw new Error(`parade not found: ${id}`);
    const [open, close] = objectSpan(out, '"route": {', idAt);
    out = out.slice(0, open) + pretty(parade.route, indentOf(out, out.lastIndexOf('"route"', open))) + out.slice(close + 1);
  }
  for (const id of paradeIds) {
    if (newParadeIds.includes(id)) continue;
    const parade = next.parades.find((p) => p.id === id);
    const idAt = out.indexOf(`"id": ${JSON.stringify(id)}`);
    if (idAt < 0) throw new Error(`parade not found: ${id}`);
    const [open, close] = objectSpan(out, '"years": {', idAt);
    out = out.slice(0, open) + pretty(parade.years, indentOf(out, out.lastIndexOf('"years"', open))) + out.slice(close + 1);
  }
  if (newNoticeIds.length) {
    const [, close] = objectSpan(out, '\n  "notices": [', 0, "[", "]");
    const inner = indentOf(out, close) + 2;
    const add = newNoticeIds.map((id) => " ".repeat(inner) + pretty(next.notices.find((n) => n.id === id), inner)).join(",\n");
    out = `${out.slice(0, close).replace(/\s*$/, "")},\n${add}\n${" ".repeat(inner - 2)}${out.slice(close)}`;
  }
  if (sourceIds.length) {
    const [, close] = objectSpan(out, '\n  "sources": {');
    const inner = indentOf(out, close) + 2;
    const add = sourceIds.map((id) => `${" ".repeat(inner)}${JSON.stringify(id)}: ${pretty(next.sources[id], inner)}`).join(",\n");
    out = `${out.slice(0, close).replace(/\s*$/, "")},\n${add}\n${" ".repeat(inner - 2)}${out.slice(close)}`;
  }
  if (!isDeepStrictEqual(JSON.parse(out), next)) throw new Error("the edited file does not match the intended data; nothing written");
  return out;
}
