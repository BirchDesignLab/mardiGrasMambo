// One-off, 12-09-26. First look for the 2027 season.
// Adds what organisers and the tourism season list publish so far, and bumps the
// checked date on the 2027 entries whose pages were read again.
// Edits the text in place so the hand-formatted notices keep their layout.
// Run: node scripts/data-fixes/2026-12-09-season-2027-first-pass.mjs
// Then: npm run check
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/parades.json", import.meta.url);
const raw = readFileSync(file, "utf8");
const crlf = raw.includes("\r\n");
let text = raw.replace(/\r\n/g, "\n");
const checked = "2026-12-09";
const cmt = "cmt-2027-season";

const source = {
  name: "Coastal Mississippi Tourism 2027 season list, carried by Breaking Travel News",
  kind: "tourism",
  url: "https://www.breakingtravelnews.com/news/article/coastal-mississippi-rolls-out-its-2027-mardi-gras-season-with-parades-krewe/",
};

const added = {
  "jeep-a-gras": { date: "2027-01-09", time: null, status: "reported", sources: [cmt], checked },
  "os-elks": { date: "2027-01-23", time: null, status: "reported", sources: [cmt], checked },
  "krewe-unique": { date: "2027-01-23", time: null, status: "reported", sources: [cmt], checked },
  "second-liners": {
    date: "2027-02-06",
    time: "12:00",
    status: "confirmed",
    sources: ["second-liners-site", cmt],
    checked,
    note: "Lineup at 10 am. The krewe announces a new route for 2027, posted only as a map image; the route shown is the earlier one until that map is read.",
  },
  "st-pauls": { date: "2027-02-07", time: null, status: "reported", sources: [cmt], checked },
  seahorse: { date: "2027-02-08", time: null, status: "reported", sources: [cmt], checked },
  "real-people": { date: "2027-02-09", time: null, status: "reported", sources: [cmt], checked },
};

const updated = {
  "long-beach": {},
  nereids: {},
  gemini: {},
  diamondhead: {},
  gcca: {},
  neptune: {
    sources: ["neptune-site", cmt],
    note: "The krewe's site marks this date and the tourism list calls it a night parade. No time is stated.",
  },
  pawseidon: {
    sources: ["gcw-pawseidon-2026", cmt],
    note: "A news recap and the tourism list give this date.",
  },
};

function block(obj, indent) {
  const pad = " ".repeat(indent);
  return JSON.stringify(obj, null, 2).split("\n").join("\n" + pad);
}

// Span of a parade's "years" object: [start of "{", index of its closing "}"].
function yearsSpan(id) {
  const at = text.indexOf(`"id": "${id}"`);
  if (at < 0) throw new Error(`no parade ${id}`);
  const open = text.indexOf('"years": {', at) + '"years": '.length;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return [open, i];
  }
  throw new Error(`unclosed years for ${id}`);
}

// Source.
if (text.includes(`"${cmt}"`)) throw new Error("already run");
const srcEnd = text.indexOf('\n  },\n  "parades"');
text = text.slice(0, srcEnd) + `,\n    "${cmt}": ${block(source, 4)}` + text.slice(srcEnd);

// New seasons.
for (const [id, entry] of Object.entries(added)) {
  const [open, close] = yearsSpan(id);
  const body = text.slice(open, close);
  if (body.includes('"2027"')) throw new Error(`${id} already has 2027`);
  const lastBrace = text.lastIndexOf("}", close - 1);
  text = text.slice(0, lastBrace + 1) + `,\n        "2027": ${block(entry, 8)}` + text.slice(lastBrace + 1);
}

// Existing seasons: re-serialise the 2027 entry with the changes.
for (const [id, change] of Object.entries(updated)) {
  const [open, close] = yearsSpan(id);
  const years = JSON.parse(text.slice(open, close + 1));
  if (!years["2027"]) throw new Error(`${id} has no 2027`);
  years["2027"] = { ...years["2027"], ...change, checked };
  text = text.slice(0, open) + block(years, 6) + text.slice(close + 1);
}

JSON.parse(text);
writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
console.log(`added ${Object.keys(added).length} seasons, updated ${Object.keys(updated).length}`);
