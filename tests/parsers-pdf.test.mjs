// lib/pdf-text.mjs and the Visit Mobile parser, on tiny PDFs built here (no saved copies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { pdfText, readObjects } from "../lib/pdf-text.mjs";
import { parseVisitMobile, parseMobileLines } from "../lib/parsers/visit-mobile.mjs";

// A PDF from a list of object bodies (object n is bodies[n - 1]). A body is a string, or
// { dict, stream } for a stream, which is deflated and gets /Filter /FlateDecode and /Length.
function makePdf(bodies) {
  const parts = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets = [];
  let size = parts[0].length;
  bodies.forEach((body, i) => {
    offsets.push(size);
    let chunk;
    if (typeof body === "string") chunk = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1");
    else {
      const data = deflateSync(Buffer.from(body.stream, "latin1"));
      chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< ${body.dict} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream\nendobj\n", "latin1")]);
    }
    parts.push(chunk);
    size += chunk.length;
  });
  const xref = [`xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`, "latin1"));
  return new Uint8Array(Buffer.concat(parts));
}

const widths = `/FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(500).join(" ")}]`;

function onePage(content, extra = []) {
  return makePdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /X1 8 0 R >> >> /Contents 4 0 R >>",
    { dict: "", stream: content },
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [1 /T /h /e /fl] >> ${widths} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Subset /ToUnicode 7 0 R ${widths} >>`,
    {
      dict: "",
      stream: "/CIDInit /ProcSet findresource begin\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n2 beginbfchar\n<41> <0052>\n<42> <006F>\nendbfchar\n1 beginbfrange\n<43> <45> <0075>\nendbfrange\nendcmap\n",
    },
    { dict: "/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >>", stream: "BT /F1 10 Tf 1 0 0 1 72 600 Tm (Inside a form) Tj ET" },
    ...extra,
  ]);
}

test("pdfText reads Tj, TJ, ' and T* lines in order, with spacing from positions", () => {
  const content = [
    "BT /F1 12 Tf 72 700 Td (Hello) Tj ( world) Tj ET",
    "BT /F1 12 Tf 14 TL 72 680 Td [(Kern)-50(ed)-400(gap)] TJ T* (Next line) Tj (Third) ' ET",
    "q 1 0 0 1 300 0 cm BT /F1 12 Tf 0 700 Td (Right column) Tj ET Q",
  ].join("\n");
  const { pages } = pdfText(onePage(content));
  assert.equal(pages.length, 1);
  const texts = pages[0].lines.map((l) => l.text);
  assert.deepEqual(texts.slice(0, 4), ["Hello world Right column", "Kerned gap", "Next line", "Third"]);
  // The far-right piece is its own cell.
  assert.deepEqual(pages[0].lines[0].cells, ["Hello world", "Right column"]);
  const hello = pages[0].items.find((i) => i.str === "Hello");
  assert.equal(hello.x, 72);
  assert.equal(hello.y, 700);
});

test("pdfText decodes Differences, ToUnicode maps and form XObjects", () => {
  const content = ["BT /F1 10 Tf 72 500 Td <01020304> Tj ET", "BT /F2 10 Tf 72 480 Td (ABCDE) Tj ET", "/X1 Do"].join("\n");
  const texts = pdfText(onePage(content)).pages[0].lines.map((l) => l.text);
  assert.ok(texts.includes("Thefl"), texts.join("|"));
  assert.ok(texts.includes("Rouvw"), texts.join("|"));
  assert.ok(texts.includes("Inside a form"), texts.join("|"));
});

test("pdfText counts text drawn twice in one place once, and reads escapes in strings", () => {
  const content = "BT /F1 10 Tf 72 400 Td (Twice) Tj ET BT /F1 10 Tf 72 400 Td (Twice) Tj ET BT /F1 10 Tf 72 380 Td (a \\(b\\) \\101) Tj ET";
  const texts = pdfText(onePage(content)).pages[0].lines.map((l) => l.text);
  assert.deepEqual(texts, ["Twice", "a (b) A"]);
});

test("readObjects finds stream bytes even when /Length is an indirect reference", () => {
  const pdf = makePdf(["<< /Type /Catalog >>", "<< /Length 9 0 R >>\nstream\nBT ET\nendstream"]);
  const objs = readObjects(pdf);
  assert.equal(Buffer.from(objs.get(2).stream).toString("latin1"), "BT ET");
});

// ---------------------------------------------------------------- Visit Mobile

const mobileContent = (lines, mapLabels = []) => {
  const out = ["BT /F1 9 Tf"];
  let y = 740;
  for (const l of lines) {
    out.push(`1 0 0 1 60 ${y} Tm (${l.replace(/[()\\]/g, "\\$&")}) Tj`);
    y -= 10;
  }
  for (const [label, ly] of mapLabels) out.push(`1 0 0 1 470 ${ly} Tm (${label}) Tj`);
  out.push("ET");
  return out.join("\n");
};

test("parseVisitMobile reads days, times, default and named routes, and leaves the map labels out", () => {
  const lines = [
    "MOBILE MARDI GRAS 2027",
    "All downtown parades roll on Route A except where noted.",
    "FRIDAY, JANUARY 22",
    "6:30 pm .......... Krewe of Example Parade",
    "SATURDAY, JANUARY 23",
    "12:00 noon .......... Order of Sample Parade (Route G)",
    "6:00 p m .......... Mystic Testers (Texas St.)",
    "SUNDAY, FEBRUARY 7 (Example Day)",
    "2:00 pm .......... Example Marchers",
  ];
  const pdf = onePage(mobileContent(lines, [["Parade Route B", 720], ["Parade Route C", 690]]));
  const c = parseVisitMobile(pdf);
  assert.deepEqual(
    c.map((x) => [x.date, x.time, x.route, x.name, x.note]),
    [
      ["2027-01-22", "18:30", "A", "Krewe of Example Parade", null],
      ["2027-01-23", "12:00", "G", "Order of Sample Parade", null],
      ["2027-01-23", "18:00", "Texas St", "Mystic Testers", null],
      ["2027-02-07", "14:00", "A", "Example Marchers", "Example Day"],
    ],
  );
  assert.ok(c.every((x) => x.source === "visit-mobile" && x.region === "al-mobile" && x.place === "Mobile"));
});

test("parseMobileLines refuses a weekday that does not fit and says why", () => {
  const c = parseMobileLines(["MARDI GRAS 2027", "THURSDAY, JANUARY 22", "6:30 pm ..... Krewe of Example"]);
  assert.equal(c[0].date, null);
  assert.match(c[0].note, /says thu but 2027-01-22 is a fri/);
  assert.equal(c[0].asWritten, "THURSDAY, JANUARY 22");
});

test("parseMobileLines takes the year passed in over none on the page, and joins a wrapped name", () => {
  const c = parseMobileLines(["SATURDAY, JANUARY 23", "2:00 pm ..... Krewe of a Very Long", "Example Name Parade"], { year: 2027, read: "2026-12-09" });
  assert.equal(c[0].name, "Krewe of a Very Long Example Name Parade");
  assert.equal(c[0].date, "2027-01-23");
  assert.equal(c[0].read, "2026-12-09");
});
