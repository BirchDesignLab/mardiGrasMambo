// One-off, 12-09-26.
// 1. Second Liners: the krewe's 2027 poster (on its parade page) shows the same loop the route
//    definition already holds (Howard Avenue, Dr. Martin Luther King Jr. Boulevard, Reynoir Street,
//    back on Howard Avenue). The route's map year moves to 2027 and the 2027 note no longer says the
//    route is new. The "new route" wording on the page is against years before 2025.
// 2. Adds the Krewe of Shoe-Be-Boozie shoebox float parade, Gulfport (developer, 12-09-26: add it).
//    2027 from the krewe's site and Coastal Mississippi's event page; 2026 from a WXXV report.
// Edits the text in place so hand-formatted parts keep their layout.
// Run: node scripts/data-fixes/2026-12-09-second-liners-shoebox.mjs
// Then: node scripts/trace-routes.mjs && node scripts/build-boxed-in.mjs && node scripts/build-lots.mjs
//       && node scripts/build-worker-data.mjs && npm run check
// (the map year is part of the route definition, so the retrace drops the lots until build-lots runs)
import { readFileSync, writeFileSync } from "node:fs";

const checked = "2026-12-09";

function edit(rel, fn) {
  const file = new URL(rel, import.meta.url);
  const raw = readFileSync(file, "utf8");
  const crlf = raw.includes("\r\n");
  const out = fn(raw.replace(/\r\n/g, "\n"));
  JSON.parse(out);
  writeFileSync(file, crlf ? out.replace(/\n/g, "\r\n") : out);
}

const indent = (obj, n) => JSON.stringify(obj, null, 2).split("\n").join("\n" + " ".repeat(n));

// Span of the object that holds `"id": "<id>"` (or the key `"<id>": {`), from its "{" to its "}".
function objectSpan(text, marker, from = 0) {
  const at = text.indexOf(marker, from);
  if (at < 0) throw new Error(`not found: ${marker}`);
  let open = marker.endsWith("{") ? at + marker.length - 1 : text.lastIndexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return [open, i];
  }
  throw new Error(`unclosed: ${marker}`);
}

const sources = {
  shoebeboozie: { name: "Krewe of Shoe-Be-Boozie site", kind: "organiser", url: "https://shoebeboozie.com/" },
  "cm-shoe-2027": {
    name: "Coastal Mississippi Shoe-Be-Boozie event page",
    kind: "tourism",
    url: "https://www.coastalmississippi.com/events/shoe-be-boozie-shoebox-float-parade/",
  },
  "wxxv-shoe-2026": {
    name: "WXXV 2026 Shoe-Be-Boozie report",
    kind: "news",
    url: "https://www.wxxv25.com/krewe-of-shoe-be-boozie-box-parade-rolling-in-gulfport/",
  },
};

const shoebox = {
  id: "shoe-be-boozie",
  name: "Krewe of Shoe-Be-Boozie shoebox float parade",
  region: "ms-coast",
  city: "Gulfport",
  counties: ["Harrison"],
  organiser: "Krewe of Shoe-Be-Boozie",
  tags: ["day", "walking"],
  slot: { type: "offset", days: -17 },
  usualTime: "14:00",
  follows: null,
  route: {
    status: "none",
    group: null,
    note: "No route published. It rolls through downtown Gulfport from Chandeleur Brewery, 2711 14th Street. Float entrants must be 21 or older; watching is open to all.",
  },
  years: {
    2026: {
      date: "2026-02-07",
      time: "15:00",
      status: "reported",
      sources: ["wxxv-shoe-2026"],
      checked,
      slotException: "Rolled 10 days before Mardi Gras in 2026 and 17 days before in 2027; the slot follows 2027.",
    },
    2027: { date: "2027-01-23", time: "14:00", status: "confirmed", sources: ["shoebeboozie", "cm-shoe-2027"], checked },
  },
};

edit("../../data/parades.json", (text) => {
  if (text.includes('"shoe-be-boozie"')) throw new Error("already run");

  // Sources, at the end of the sources object.
  const srcEnd = text.indexOf('\n  },\n  "parades"');
  const add = Object.entries(sources).map(([id, s]) => `,\n    "${id}": ${indent(s, 4)}`).join("");
  text = text.slice(0, srcEnd) + add + text.slice(srcEnd);

  // Second Liners 2027 note.
  const [pOpen, pClose] = objectSpan(text, '"id": "second-liners"');
  const [yOpen, yClose] = objectSpan(text, '"2027": {', pOpen);
  const e = JSON.parse(text.slice(yOpen, yClose + 1));
  if (yClose > pClose) throw new Error("second-liners 2027 not found inside the parade");
  e.note = "Lineup at 10 am at the Gruich Community Center. The 2027 poster shows the same route as 2026.";
  text = text.slice(0, yOpen) + indent(e, 8) + text.slice(yClose + 1);

  // The new parade, right after Krewe Unique (same day).
  const [, kClose] = objectSpan(text, '"id": "krewe-unique"');
  text = text.slice(0, kClose + 1) + `,\n    ${indent(shoebox, 4)}` + text.slice(kClose + 1);
  return text;
});

edit("../../data/route-defs.json", (text) => {
  const [open, close] = objectSpan(text, '"second-liners": {');
  const body = text.slice(open, close + 1);
  if (!body.includes('"year": 2026')) throw new Error("second-liners year is not 2026");
  return text.slice(0, open) + body.replace('"year": 2026', '"year": 2027') + text.slice(close + 1);
});

console.log("second-liners map year 2027; shoe-be-boozie added");
