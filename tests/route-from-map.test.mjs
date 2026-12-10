// lib/route-from-map.mjs (reading a route off a vector map), the stroke reading it needs from
// lib/pdf-text.mjs, joinCorners in lib/osm-pbf.mjs, and the page line for a map-checked route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import * as M from "../lib/route-from-map.mjs";
import { pdfText } from "../lib/pdf-text.mjs";
import { joinCorners } from "../lib/osm-pbf.mjs";
import { routeInfo } from "../lib/view-model.mjs";

const ORIGIN = [-88, 30.7];
const flat = M.frame(ORIGIN);

// A grid of streets in metres, 150 m apart: east-west First to Fifth Street (y = 0, 150 ... 600),
// north-south Oak and Elm Avenue (x = 0, 150 ... 900) cut into North and South halves at Third Street.
function city() {
  const ways = [];
  let id = 1;
  const node = ([x, y]) => Math.round(x) * 100000 + Math.round(y);
  const way = (name, ptsM) => ways.push({ id: id++, name, nodes: ptsM.map(node), geometry: ptsM.map(flat.toLonLat) });
  const xs = [0, 150, 300, 450, 600, 750, 900];
  ["First", "Second", "Third", "Fourth", "Fifth"].forEach((n, j) => way(`${n} Street`, xs.map((x) => [x, j * 150])));
  [["Oak", 150], ["Elm", 450], ["Ash", 750]].forEach(([n, x]) => {
    way(`South ${n} Avenue`, [0, 150, 300].map((y) => [x, y]));
    way(`North ${n} Avenue`, [300, 450, 600].map((y) => [x, y]));
  });
  return ways;
}

// A page drawn from the ground by a known placement: page = inverse(t)(metres).
const T = { a: 3 * Math.cos(0.03), b: 3 * Math.sin(0.03), tx: -120, ty: 40 };
const toPage = ([x, y]) => {
  const [dx, dy] = [x - T.tx, y - T.ty];
  const s2 = T.a * T.a + T.b * T.b;
  return [(T.a * dx + T.b * dy) / s2, (-T.b * dx + T.a * dy) / s2];
};
const turn = Math.atan2(-T.b, T.a);
function labels() {
  const out = [];
  for (const [n, j] of [["FIRST ST", 0], ["SECOND ST", 1], ["THIRD ST", 2], ["FOURTH ST", 3], ["FIFTH ST", 4]]) {
    for (const x of [75, 525]) out.push({ text: n, centre: toPage([x, j * 150]), angle: turn, size: 6 });
  }
  for (const [n, x] of [["OAK", 150], ["ELM", 450], ["ASH", 750]]) {
    out.push({ text: `S ${n} AVE`, centre: toPage([x, 75]), angle: turn + Math.PI / 2, size: 6 });
    out.push({ text: `N ${n} AVE`, centre: toPage([x, 525]), angle: turn + Math.PI / 2, size: 6 });
  }
  out.push({ text: "SPANISH PLAZA", centre: [10, 10], angle: 0, size: 6 });
  return out;
}

test("fitSimilarity recovers scale, turn and shift from matched points", () => {
  const pts = [[0, 0], [100, 0], [0, 80], [55, 33]];
  const t = M.fitSimilarity(pts.map((p) => ({ p, q: M.apply(T, p) })));
  assert.ok(Math.abs(t.a - T.a) < 1e-9 && Math.abs(t.b - T.b) < 1e-9 && Math.abs(t.tx - T.tx) < 1e-6 && Math.abs(t.ty - T.ty) < 1e-6);
  assert.ok(Math.abs(M.turnOf(t) - 0.03 * (180 / Math.PI)) < 1e-6);
});

test("labelsOf joins turned glyphs into one label, with spaces at wide gaps", () => {
  const a = Math.PI / 6;
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  const glyphs = [];
  let at = 0;
  for (const ch of "S ROYAL") {
    if (ch === " ") {
      at += 3;
      continue;
    }
    glyphs.push({ str: ch, x: 100 + dx * at, y: 50 + dy * at, size: 6, width: 4, angle: a });
    at += 4;
  }
  glyphs.push({ str: "X", x: 300, y: 300, size: 6, width: 4, angle: 0 });
  const out = M.labelsOf(glyphs);
  assert.deepEqual(out.map((l) => l.text), ["S ROYAL", "X"]);
  assert.ok(Math.abs(out[0].angle - a) < 1e-9);
});

test("placeMap puts the page on the ground from crossing labels, and the labels land on their streets", () => {
  const index = M.streetIndex(city(), flat.toM);
  const placed = M.placeMap(labels(), index);
  assert.ok(!placed.problem, placed.problem);
  assert.ok(Math.abs(M.scaleOf(placed.transform) - 3) < 0.05);
  assert.ok(Math.abs(M.turnOf(placed.transform) - 0.03 * (180 / Math.PI)) < 0.5);
  const on = M.labelsOnStreets(labels(), index, placed.transform);
  assert.equal(on.of, 16);
  assert.equal(on.near, 16);
});

test("placeMap says so when too few labels name streets in the data", () => {
  const index = M.streetIndex(city(), flat.toM);
  const r = M.placeMap([{ text: "NOWHERE ST", centre: [0, 0], angle: 0, size: 6 }], index);
  assert.match(r.problem, /label crossings/);
});

test("streetsAlong and streetsInOrder read the streets in order, joining halves and dropping brushes", () => {
  const index = M.streetIndex(city(), flat.toM);
  // Along Second Street from x=0 east to Elm, north on Elm through Third (South to North Elm),
  // drawn 20 m east of Elm, then east on Fifth to just past Ash, where it brushes Ash.
  const line = [[0, 150], [450, 150], [470, 160], [470, 590], [460, 600], [780, 600]];
  const runs = M.streetsAlong(line, index);
  const byBase = new Map();
  for (const w of city()) {
    const b = M.baseName(w.name);
    if (!byBase.has(b)) byBase.set(b, new Set());
    for (const nd of w.nodes) byBase.get(b).add(nd);
  }
  const meets = (a, b) => [...(byBase.get(a) ?? [])].some((nd) => byBase.get(b)?.has(nd));
  const streets = M.streetsInOrder(runs, meets).map((s) => s.street);
  assert.deepEqual(streets, ["Second Street", "Elm Avenue", "Fifth Street"]);
});

test("chain joins the route's pieces from the start mark, turning pieces round", () => {
  const line = M.chain([[[5, 0], [9, 0]], [[0, 0], [4, 0]], [[14, 0], [10, 0]]], [0, 1]);
  assert.deepEqual(line, [[0, 0], [4, 0], [5, 0], [9, 0], [10, 0], [14, 0]]);
});

test("compareLines finds where the traced line leaves the map's line", () => {
  const map = [[0, 0], [1000, 0]];
  const good = M.compareLines([map], [[0, 10], [1000, 10]]);
  assert.ok(good.mapToTrace <= 10.01 && good.traceToMap <= 10.01 && good.far.length === 0);
  const bad = M.compareLines([map], [[0, 0], [500, 0], [500, 200], [1000, 200]]);
  assert.ok(bad.mapToTrace > 150);
  assert.equal(bad.far.length, 1);
});

test("routeStrokes keeps the route colour and leaves out the legend's sample line", () => {
  const strokes = [
    { colour: [0.3, 0, 0.45], width: 3, subpaths: [[[10, 10], [100, 10]]] },
    { colour: [0.3, 0, 0.45], width: 3, subpaths: [[[480, 40], [500, 40]]] },
    { colour: [1, 1, 1], width: 3, subpaths: [[[0, 0], [50, 50]]] },
  ];
  assert.deepEqual(M.routeStrokes(strokes, [0.3, 0, 0.45], { away: [[515, 40]] }), [[[10, 10], [100, 10]]]);
});

// A one-page PDF with one content stream.
function onePage(content) {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    null,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(500).join(" ")}] >>`,
  ];
  const parts = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets = [];
  let size = parts[0].length;
  bodies.forEach((body, i) => {
    offsets.push(size);
    let chunk;
    if (body === null) {
      const data = deflateSync(Buffer.from(content, "latin1"));
      chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream\nendobj\n", "latin1")]);
    } else chunk = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1");
    parts.push(chunk);
    size += chunk.length;
  });
  const xref = [`xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`, "latin1"));
  return new Uint8Array(Buffer.concat(parts));
}

test("pdfText with strokes reads stroked lines with colour and width, and the turn of text", () => {
  const content = [
    "q 1 0 0 1 10 20 cm",
    "0.3 0 0.45 RG 3 w 0 0 m 100 0 l 100 50 l S",
    "q 1 G 2 w 5 5 m 6 6 l S Q",
    "0 0 1 rg 0 0 10 10 re f",
    "Q",
    "BT /F1 8 Tf 0 1 -1 0 200 300 Tm (UP) Tj ET",
  ].join("\n");
  const page = pdfText(onePage(content), { strokes: true }).pages[0];
  assert.equal(page.strokes.length, 2);
  assert.deepEqual(page.strokes[0], { colour: [0.3, 0, 0.45], width: 3, subpaths: [[[10, 20], [110, 20], [110, 70]]] });
  assert.deepEqual(page.strokes[1].colour, [1, 1, 1]);
  assert.ok(Math.abs(page.items[0].angle - Math.PI / 2) < 1e-9);
  // Without the option nothing changes for the schedule readers.
  const plain = pdfText(onePage(content)).pages[0];
  assert.equal(plain.strokes, undefined);
  assert.equal(plain.items[0].angle, undefined);
});

test("joinCorners joins two streets that meet only through an unnamed piece, and nothing else", () => {
  const at = (x, y) => flat.toLonLat([x, y]);
  const ways = [
    { id: 1, name: "Canal Street", nodes: [1, 2], geometry: [at(0, 0), at(100, 0)] },
    { id: 2, name: "Broad Street", nodes: [3, 4], geometry: [at(108, 0), at(108, 200)] },
    { id: 3, name: "Oak Street", nodes: [5, 6], geometry: [at(400, 0), at(500, 0)] },
    { id: 4, name: "Elm Street", nodes: [6, 7], geometry: [at(500, 0), at(500, 100)] },
  ];
  const out = joinCorners(ways, 30);
  const added = out.slice(ways.length);
  assert.equal(added.length, 1);
  assert.deepEqual(added[0].nodes, [2, 3]);
  assert.equal(added[0].name, "Canal Street");
  assert.equal(joinCorners(ways, 0), ways);
});

test("a route checked against a published map says so", () => {
  const feature = { properties: { year: 2027, review: "unreviewed", scriptChecked: "2026-12-10", scriptCheckedAgainst: "map", directionKnown: true, legs: [{ along: "Royal Street", to: "Church Street", lengthMiles: 0.2 }], lengthMiles: 0.2 } };
  const info = routeInfo({ routeStatus: "map-seen" }, feature, 2027);
  assert.ok(info.lines.includes("Traced from the 2027 published map."));
  assert.ok(info.lines.includes("A script checked the line against the published map."));
  const blocks = routeInfo({ routeStatus: "text" }, { properties: { ...feature.properties, scriptCheckedAgainst: undefined } }, 2027);
  assert.ok(blocks.lines.includes("A script checked the line against the blocks the source names."));
});
