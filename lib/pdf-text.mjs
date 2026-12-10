// Text out of a simple PDF, with no dependencies: enough to read a printed parade schedule.
// Reads the objects, inflates FlateDecode streams (node:zlib), walks the pages, runs the text
// operators (Tj, TJ, ', ") with the text and graphics matrices, and decodes strings through the
// font's ToUnicode map, or its simple encoding (WinAnsi, Standard, Differences) when it has none.
// Returns positioned pieces of text and the lines rebuilt from them.
//
// Out of scope: encryption, images (no OCR), Type3 glyph procedures, vertical writing.
import { inflateSync } from "node:zlib";

// ---------------------------------------------------------------- tokens and objects

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...("()<>[]{}/%")].map((c) => c.charCodeAt(0)));

class Ref {
  constructor(num, gen) {
    this.num = num;
    this.gen = gen;
  }
}
class Name {
  constructor(name) {
    this.name = name;
  }
}
class Op {
  constructor(op) {
    this.op = op;
  }
}

// A reader over bytes. `next()` returns one value: number, string (as a byte string, one char per
// byte), Name, array, dict (plain object with a `__dict` mark), Ref, Op, true, false or null.
class Lexer {
  constructor(bytes, pos = 0) {
    this.b = bytes;
    this.pos = pos;
  }
  skip() {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (WS.has(c)) this.pos++;
      else if (c === 37) while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      else break;
    }
  }
  word() {
    const start = this.pos;
    while (this.pos < this.b.length && !WS.has(this.b[this.pos]) && !DELIM.has(this.b[this.pos])) this.pos++;
    return latin1(this.b, start, this.pos);
  }
  literal() {
    const b = this.b;
    let depth = 1;
    let out = "";
    this.pos++;
    while (this.pos < b.length) {
      const c = b[this.pos++];
      if (c === 92) {
        const e = b[this.pos++];
        const map = { 110: "\n", 114: "\r", 116: "\t", 98: "\b", 102: "\f" };
        if (map[e]) out += map[e];
        else if (e >= 48 && e <= 55) {
          let oct = e - 48;
          for (let k = 0; k < 2 && b[this.pos] >= 48 && b[this.pos] <= 55; k++) oct = oct * 8 + (b[this.pos++] - 48);
          out += String.fromCharCode(oct & 255);
        } else if (e === 13) {
          if (b[this.pos] === 10) this.pos++;
        } else if (e !== 10) out += String.fromCharCode(e);
      } else if (c === 40) {
        depth++;
        out += "(";
      } else if (c === 41) {
        if (--depth === 0) break;
        out += ")";
      } else out += String.fromCharCode(c);
    }
    return out;
  }
  hex() {
    let hex = "";
    this.pos++;
    while (this.pos < this.b.length && this.b[this.pos] !== 62) {
      const ch = String.fromCharCode(this.b[this.pos++]);
      if (/[0-9a-f]/i.test(ch)) hex += ch;
    }
    this.pos++;
    if (hex.length % 2) hex += "0";
    let out = "";
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    return out;
  }
  next() {
    this.skip();
    const b = this.b;
    if (this.pos >= b.length) return undefined;
    const c = b[this.pos];
    if (c === 40) return this.literal();
    if (c === 60) {
      if (b[this.pos + 1] === 60) {
        this.pos += 2;
        const dict = { __dict: true };
        for (;;) {
          this.skip();
          if (b[this.pos] === 62 && b[this.pos + 1] === 62) {
            this.pos += 2;
            return dict;
          }
          const key = this.next();
          if (key === undefined) return dict;
          if (!(key instanceof Name)) continue;
          dict[key.name] = this.next();
        }
      }
      return this.hex();
    }
    if (c === 91) {
      this.pos++;
      const arr = [];
      for (;;) {
        this.skip();
        if (this.pos >= b.length) return arr;
        if (b[this.pos] === 93) {
          this.pos++;
          return arr;
        }
        arr.push(this.next());
      }
    }
    if (c === 47) {
      this.pos++;
      return new Name(this.word().replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === 41 || c === 62 || c === 93 || c === 123 || c === 125) {
      this.pos++;
      return this.next();
    }
    const w = this.word();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
      const n = Number(w);
      // "12 0 R" is a reference.
      if (Number.isInteger(n) && n >= 0) {
        const save = this.pos;
        const m = /^\s+(\d+)\s+R(?![^\s\/\[\]<>()%])/.exec(latin1(b, this.pos, Math.min(b.length, this.pos + 24)));
        if (m) {
          this.pos = save + m[0].length;
          return new Ref(n, Number(m[1]));
        }
      }
      return n;
    }
    if (w === "true") return true;
    if (w === "false") return false;
    if (w === "null") return null;
    if (w === "") {
      this.pos++;
      return this.next();
    }
    return new Op(w);
  }
}

function latin1(b, start, end) {
  let s = "";
  for (let i = start; i < end; i++) s += String.fromCharCode(b[i]);
  return s;
}

const isDict = (v) => v && typeof v === "object" && v.__dict === true;
const nameOf = (v) => (v instanceof Name ? v.name : null);

// Every object in the file, by number. A later definition wins (incremental updates).
// Each entry is { value, stream } where stream is the raw (still filtered) bytes or null.
export function readObjects(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const text = Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1");
  const objects = new Map();
  for (const m of text.matchAll(/(?<![0-9])(\d+)\s+(\d+)\s+obj\b/g)) {
    const lex = new Lexer(b, m.index + m[0].length);
    const value = lex.next();
    let stream = null;
    lex.skip();
    if (text.startsWith("stream", lex.pos)) {
      let start = lex.pos + 6;
      if (b[start] === 13) start++;
      if (b[start] === 10) start++;
      let len = isDict(value) && typeof value.Length === "number" ? value.Length : null;
      let end = len !== null ? start + len : -1;
      if (len === null || !text.startsWith("endstream", skipWs(b, end))) {
        // Length missing, indirect or wrong: fall back to the endstream keyword.
        end = text.indexOf("endstream", start);
        if (end < 0) end = b.length;
        while (end > start && (b[end - 1] === 10 || b[end - 1] === 13)) end--;
      }
      stream = b.subarray(start, end);
    }
    objects.set(Number(m[1]), { value, stream });
  }
  // Objects packed inside object streams.
  for (const [, obj] of [...objects]) {
    if (!isDict(obj.value) || nameOf(obj.value.Type) !== "ObjStm" || !obj.stream) continue;
    let data;
    try {
      data = decodeStream(obj.value, obj.stream);
    } catch {
      continue;
    }
    const n = obj.value.N;
    const first = obj.value.First;
    const head = new Lexer(data, 0);
    const pairs = [];
    for (let i = 0; i < n; i++) pairs.push([head.next(), head.next()]);
    for (const [num, off] of pairs) {
      if (objects.has(num) && !objects.get(num).packed && objects.get(num).value !== undefined) continue;
      objects.set(num, { value: new Lexer(data, first + off).next(), stream: null, packed: true });
    }
  }
  return objects;
}

function skipWs(b, i) {
  while (i < b.length && WS.has(b[i])) i++;
  return i;
}

// Bytes of a stream with its filters undone. Only FlateDecode (with or without a PNG predictor
// of type Up, which object streams use) is supported; anything else is returned as is.
export function decodeStream(dict, raw) {
  let filters = dict.Filter;
  if (!filters) return raw;
  if (!Array.isArray(filters)) filters = [filters];
  let parms = dict.DecodeParms;
  if (!Array.isArray(parms)) parms = [parms];
  let data = raw;
  filters.forEach((f, i) => {
    const name = nameOf(f);
    if (name === "FlateDecode" || name === "Fl") {
      try {
        data = inflateSync(data);
      } catch {
        data = inflateSync(data, { finishFlush: 2 }); // truncated tail: keep what inflates
      }
      const p = parms[i];
      if (isDict(p) && p.Predictor >= 10) data = unpredict(data, p.Columns ?? 1);
    } else throw new Error(`unsupported filter ${name}`);
  });
  return new Uint8Array(data);
}

function unpredict(data, columns) {
  const row = columns + 1;
  const out = new Uint8Array(Math.floor(data.length / row) * columns);
  const prev = new Uint8Array(columns);
  for (let r = 0; r * row < data.length - columns; r++) {
    const type = data[r * row];
    for (let c = 0; c < columns; c++) {
      let v = data[r * row + 1 + c];
      if (type === 2) v = (v + prev[c]) & 255;
      else if (type === 1 && c > 0) v = (v + out[r * columns + c - 1]) & 255;
      out[r * columns + c] = v;
      prev[c] = v;
    }
  }
  return out;
}

// ---------------------------------------------------------------- fonts

// Glyph names a subset font's Differences array commonly uses, to their characters.
const GLYPHS = {
  space: " ", exclam: "!", quotedbl: '"', numbersign: "#", dollar: "$", percent: "%", ampersand: "&", quotesingle: "'", quoteright: "'", quoteleft: "'",
  parenleft: "(", parenright: ")", asterisk: "*", plus: "+", comma: ",", hyphen: "-", period: ".", slash: "/", colon: ":", semicolon: ";",
  less: "<", equal: "=", greater: ">", question: "?", at: "@", bracketleft: "[", backslash: "\\", bracketright: "]", underscore: "_",
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  endash: "-", emdash: "-", quotedblleft: '"', quotedblright: '"', bullet: " ", ellipsis: "...", fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", ffl: "ffl",
  eacute: "e", Eacute: "E", egrave: "e", agrave: "a", ntilde: "n", nbspace: " ", periodcentered: " ", registered: "(R)", trademark: "(TM)", copyright: "(C)",
};
function glyphChar(name) {
  if (/^[A-Za-z]$/.test(name)) return name;
  if (GLYPHS[name] !== undefined) return GLYPHS[name];
  const u = /^uni([0-9A-F]{4})/i.exec(name) ?? /^u([0-9A-F]{4,6})$/i.exec(name);
  if (u) return String.fromCodePoint(parseInt(u[1], 16));
  const base = name.split(/[._]/)[0];
  if (base !== name && base) return glyphChar(base);
  return "";
}

// WinAnsi's codes 128 to 159; the rest of the byte range reads as Latin-1, which is close enough
// for both WinAnsi and Standard encoding in a schedule (letters, digits, punctuation).
const WIN = { 128: "EUR", 130: ",", 132: '"', 133: "...", 145: "'", 146: "'", 147: '"', 148: '"', 149: " ", 150: "-", 151: "-", 153: "(TM)", 160: " " };
const STD = { 39: "'", 96: "'", 170: '"', 177: "-", 186: '"', 208: "-", 225: "AE" };

function parseCMap(text) {
  const map = new Map();
  let bytes = 1;
  const cs = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(text);
  if (cs) bytes = Math.max(1, cs[1].length / 2);
  const uni = (hex) => {
    let s = "";
    for (let i = 0; i + 4 <= hex.length; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    return s;
  };
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(m[1], 16), uni(m[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<[0-9a-f]*>|\[[^\]]*\])/gi)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      if (hi - lo > 65535) continue;
      if (m[3][0] === "[") {
        const list = [...m[3].matchAll(/<([0-9a-f]*)>/gi)].map((x) => uni(x[1]));
        for (let c = lo; c <= hi && c - lo < list.length; c++) map.set(c, list[c - lo]);
      } else {
        const hex = m[3].slice(1, -1);
        const head = hex.slice(0, -4);
        const last = parseInt(hex.slice(-4), 16);
        for (let c = lo; c <= hi; c++) map.set(c, uni(head) + String.fromCharCode(last + c - lo));
      }
    }
  }
  return { map, bytes };
}

// A font as the text runner needs it: how many bytes a code takes, each code's text and width.
function makeFont(dict, get) {
  const font = { bytes: 1, toText: null, widths: new Map(), defaultWidth: 500, spaceCode: 32 };
  if (!isDict(dict)) return font;
  const sub = nameOf(dict.Subtype);
  const tu = get(dict.ToUnicode);
  if (tu && tu.stream) {
    try {
      const cmap = parseCMap(latin1(tu.data, 0, tu.data.length));
      font.toText = cmap.map;
      // A simple font's codes are one byte whatever its map's code space says.
      if (sub === "Type0") font.bytes = cmap.bytes;
    } catch {
      /* fall back to the encoding */
    }
  }
  if (sub === "Type0") {
    if (!font.toText) font.bytes = 2;
    const desc = get(Array.isArray(dict.DescendantFonts) ? dict.DescendantFonts[0] : null)?.value;
    if (isDict(desc)) {
      font.defaultWidth = desc.DW ?? 1000;
      const w = get(desc.W)?.value ?? desc.W;
      if (Array.isArray(w)) {
        for (let i = 0; i < w.length; ) {
          const a = w[i];
          if (Array.isArray(w[i + 1])) {
            w[i + 1].forEach((v, k) => font.widths.set(a + k, v));
            i += 2;
          } else {
            for (let c = a; c <= w[i + 1]; c++) font.widths.set(c, w[i + 2]);
            i += 3;
          }
        }
      }
    }
    return font;
  }
  const first = dict.FirstChar ?? 0;
  const widths = get(dict.Widths)?.value ?? dict.Widths;
  if (Array.isArray(widths)) widths.forEach((w, i) => font.widths.set(first + i, w));
  const desc = get(dict.FontDescriptor)?.value;
  if (isDict(desc) && typeof desc.MissingWidth === "number") font.defaultWidth = desc.MissingWidth;
  const enc = get(dict.Encoding)?.value ?? dict.Encoding;
  const base = nameOf(enc) ?? (isDict(enc) ? nameOf(enc.BaseEncoding) : null);
  const table = base === "StandardEncoding" ? STD : WIN;
  font.encoding = new Map();
  for (let c = 0; c < 256; c++) font.encoding.set(c, table[c] ?? (c >= 32 ? String.fromCharCode(c) : ""));
  if (isDict(enc) && Array.isArray(enc.Differences)) {
    let code = 0;
    for (const d of enc.Differences) {
      if (typeof d === "number") code = d;
      else if (d instanceof Name) font.encoding.set(code++, glyphChar(d.name));
    }
  }
  return font;
}

function decodeString(font, s) {
  const out = [];
  const step = font.bytes;
  for (let i = 0; i + step <= s.length; i += step) {
    let code = 0;
    for (let k = 0; k < step; k++) code = code * 256 + s.charCodeAt(i + k);
    let ch = font.toText?.get(code);
    if (ch === undefined) ch = font.encoding ? font.encoding.get(code) ?? "" : step === 1 ? String.fromCharCode(code) : "";
    out.push({ ch, width: font.widths.get(code) ?? font.defaultWidth, space: step === 1 && code === 32 });
  }
  return out;
}

// ---------------------------------------------------------------- pages and text operators

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const ID = [1, 0, 0, 1, 0, 0];

// Runs one content stream, pushing { x, y, size, str } for every shown string.
function runContent(data, resources, ctm0, ctx, depth = 0) {
  const lex = new Lexer(data, 0);
  const stack = [];
  const gstack = [];
  let ctm = ctm0;
  let tm = ID;
  let tlm = ID;
  let font = null;
  let fontSize = 1;
  let leading = 0;
  let charSpace = 0;
  let wordSpace = 0;
  let hScale = 1;
  let rise = 0;
  const fonts = isDict(resources) ? ctx.get(resources.Font)?.value ?? resources.Font : null;
  const xobjs = isDict(resources) ? ctx.get(resources.XObject)?.value ?? resources.XObject : null;
  const fontFor = (name) => {
    const ref = isDict(fonts) ? fonts[name] : null;
    const key = ref instanceof Ref ? `r${ref.num}` : null;
    if (key && ctx.fontCache.has(key)) return ctx.fontCache.get(key);
    const f = makeFont(ctx.get(ref)?.value ?? ref, ctx.get);
    if (key) ctx.fontCache.set(key, f);
    return f;
  };
  const show = (s) => {
    if (!font) return;
    const glyphs = decodeString(font, s);
    const trm = mul([fontSize * hScale, 0, 0, fontSize, 0, rise], mul(tm, ctm));
    const size = Math.hypot(trm[2], trm[3]) || fontSize;
    let text = "";
    let adv = 0;
    for (const g of glyphs) {
      text += g.ch;
      adv += ((g.width / 1000) * fontSize + charSpace + (g.space ? wordSpace : 0)) * hScale;
    }
    const item = { x: trm[4], y: trm[5], size, str: text, width: adv * Math.hypot(ctm[0], ctm[1]) * Math.hypot(tm[0], tm[1]) };
    // Which way the text runs, in radians (0 = left to right): street labels on a map are turned.
    if (ctx.strokes) item.angle = Math.atan2(trm[1], trm[0]);
    ctx.items.push(item);
    tm = mul([1, 0, 0, 1, adv, 0], tm);
  };
  const nextLine = (tx, ty) => {
    tlm = mul([1, 0, 0, 1, tx, ty], tlm);
    tm = tlm;
  };
  // Stroked lines (only when ctx.strokes is a list): colour as [r, g, b] from 0 to 1, width in
  // page points, and the points of each subpath in page points.
  let stroke = null;
  let lineWidth = 1;
  let subpaths = [];
  let current = null;
  const at = (x, y) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]];
  const colourOf = (nums) =>
    nums.length === 1 ? [nums[0], nums[0], nums[0]]
    : nums.length === 3 ? nums
    : nums.length === 4 ? nums.slice(0, 3).map((c) => (1 - c) * (1 - nums[3]))
    : null;
  const paint = (stroked) => {
    if (stroked && ctx.strokes && stroke) {
      const parts = subpaths.filter((p) => p.length > 1);
      const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
      if (parts.length) ctx.strokes.push({ colour: stroke, width: lineWidth * scale, subpaths: parts });
    }
    subpaths = [];
    current = null;
  };
  for (let tok = lex.next(); tok !== undefined; tok = lex.next()) {
    if (!(tok instanceof Op)) {
      stack.push(tok);
      continue;
    }
    const a = stack;
    const n = (i) => (typeof a[a.length - i] === "number" ? a[a.length - i] : 0);
    const nums = () => a.filter((v) => typeof v === "number");
    switch (tok.op) {
      case "q":
        gstack.push({ ctm, stroke, lineWidth });
        break;
      case "Q": {
        const g = gstack.pop();
        ctm = g?.ctm ?? ctm0;
        if (g) ({ stroke, lineWidth } = g);
        break;
      }
      case "w":
        lineWidth = n(1);
        break;
      case "RG":
      case "G":
      case "K":
      case "SC":
      case "SCN":
        stroke = colourOf(nums());
        break;
      case "m":
        current = [at(n(2), n(1))];
        subpaths.push(current);
        break;
      case "l":
        if (current) current.push(at(n(2), n(1)));
        break;
      case "c":
      case "v":
      case "y":
        // Curves are kept as their end points: enough for a route line.
        if (current) current.push(at(n(2), n(1)));
        break;
      case "h":
        if (current && current.length) current.push(current[0]);
        break;
      case "re": {
        const [x, y, w, h] = [n(4), n(3), n(2), n(1)];
        subpaths.push([at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h), at(x, y)]);
        current = null;
        break;
      }
      case "S":
      case "s":
      case "B":
      case "B*":
      case "b":
      case "b*":
        if (tok.op === "s" || tok.op === "b" || tok.op === "b*") if (current && current.length) current.push(current[0]);
        paint(true);
        break;
      case "f":
      case "F":
      case "f*":
      case "n":
        paint(false);
        break;
      case "cm":
        ctm = mul([n(6), n(5), n(4), n(3), n(2), n(1)], ctm);
        break;
      case "BT":
        tm = tlm = ID;
        break;
      case "Tf":
        font = fontFor(nameOf(a[a.length - 2]));
        fontSize = n(1);
        break;
      case "TL":
        leading = n(1);
        break;
      case "Tc":
        charSpace = n(1);
        break;
      case "Tw":
        wordSpace = n(1);
        break;
      case "Tz":
        hScale = n(1) / 100;
        break;
      case "Ts":
        rise = n(1);
        break;
      case "Td":
        nextLine(n(2), n(1));
        break;
      case "TD":
        leading = -n(1);
        nextLine(n(2), n(1));
        break;
      case "Tm":
        tm = tlm = [n(6), n(5), n(4), n(3), n(2), n(1)];
        break;
      case "T*":
        nextLine(0, -leading);
        break;
      case "Tj":
        if (typeof a[a.length - 1] === "string") show(a[a.length - 1]);
        break;
      case "'":
        nextLine(0, -leading);
        if (typeof a[a.length - 1] === "string") show(a[a.length - 1]);
        break;
      case '"':
        wordSpace = n(3);
        charSpace = n(2);
        nextLine(0, -leading);
        if (typeof a[a.length - 1] === "string") show(a[a.length - 1]);
        break;
      case "TJ": {
        const arr = a[a.length - 1];
        if (!Array.isArray(arr)) break;
        for (const el of arr) {
          if (typeof el === "string") show(el);
          else if (typeof el === "number") {
            const dx = (-el / 1000) * fontSize * hScale;
            // A wide negative kern is a word gap drawn as a move; mark it so lines keep the space.
            if (-el > 200 && ctx.items.length) ctx.items[ctx.items.length - 1].gapAfter = true;
            tm = mul([1, 0, 0, 1, dx, 0], tm);
          }
        }
        break;
      }
      case "Do": {
        const name = nameOf(a[a.length - 1]);
        const x = isDict(xobjs) ? ctx.get(xobjs[name]) : null;
        if (x && x.stream && isDict(x.value) && nameOf(x.value.Subtype) === "Form" && depth < 8) {
          const m = Array.isArray(x.value.Matrix) ? x.value.Matrix : ID;
          runContent(x.data, ctx.get(x.value.Resources)?.value ?? x.value.Resources ?? resources, mul(m, ctm), ctx, depth + 1);
        }
        break;
      }
      case "BI": {
        // Inline image: skip to EI.
        const t = latin1(data, lex.pos, data.length);
        const i = t.search(/\sEI(\s|$)/);
        lex.pos = i < 0 ? data.length : lex.pos + i + 3;
        break;
      }
      default:
        break;
    }
    stack.length = 0;
  }
}

// Reads a PDF. Returns { pages: [{ items, lines }] }. Each item is { x, y, size, str, width } in
// page points (y grows upwards); each line is { y, text, items } read left to right.
// With { strokes: true } each page also has `strokes` (see runContent) and each item an `angle`.
export function pdfText(bytes, { strokes = false } = {}) {
  const objects = readObjects(bytes);
  const decoded = new Map();
  const get = (v) => {
    if (!(v instanceof Ref)) return v === undefined || v === null ? null : { value: v, stream: null, data: null };
    const o = objects.get(v.num);
    if (!o) return null;
    if (o.stream && !decoded.has(v.num)) {
      let data;
      try {
        data = decodeStream(o.value, o.stream);
      } catch {
        data = new Uint8Array(0);
      }
      decoded.set(v.num, data);
    }
    return { value: o.value, stream: o.stream, data: decoded.get(v.num) ?? null };
  };
  // Pages in order, from the catalog's page tree; inherited resources follow down the tree.
  let catalog = null;
  for (const [, o] of objects) if (isDict(o.value) && nameOf(o.value.Type) === "Catalog") catalog = o.value;
  const pages = [];
  const walk = (node, inherited, seen) => {
    const v = get(node)?.value;
    if (!isDict(v) || seen.has(v)) return;
    seen.add(v);
    const res = v.Resources !== undefined ? get(v.Resources)?.value ?? v.Resources : inherited;
    if (nameOf(v.Type) === "Pages" || Array.isArray(v.Kids)) {
      for (const kid of get(v.Kids)?.value ?? v.Kids ?? []) walk(kid, res, seen);
    } else pages.push({ dict: v, resources: res });
  };
  if (catalog) walk(catalog.Pages, null, new Set());
  if (!pages.length) for (const [, o] of objects) if (isDict(o.value) && nameOf(o.value.Type) === "Page") pages.push({ dict: o.value, resources: get(o.value.Resources)?.value ?? null });

  const fontCache = new Map();
  return {
    pages: pages.map(({ dict, resources }) => {
      const items = [];
      const ctx = { get, items, fontCache, strokes: strokes ? [] : null };
      let contents = get(dict.Contents);
      const parts = contents && Array.isArray(contents.value) ? contents.value.map(get) : [contents];
      // Several content streams form one stream, joined with a space.
      const chunks = parts.filter((p) => p && p.data).map((p) => p.data);
      const total = chunks.reduce((s, c) => s + c.length + 1, 0);
      const joined = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        joined.set(c, off);
        off += c.length;
        joined[off++] = 32;
      }
      runContent(joined, resources, ID, ctx);
      return { items, lines: buildLines(items), ...(strokes ? { strokes: ctx.strokes } : {}) };
    }),
  };
}

// Pieces on the same baseline (within a third of the text size) form a line, read left to right.
// A space goes in where the gap between two pieces is wider than a fifth of the text size. A gap
// wider than three times the size starts a new cell, so side-by-side columns stay apart in `cells`.
// Text drawn twice in the same place (fill then outline) counts once.
export function buildLines(items) {
  const seen = new Set();
  const sorted = items
    .filter((it) => it.str.trim() || it.str === " ")
    .filter((it) => {
      const key = `${it.str}|${Math.round(it.x * 2)}|${Math.round(it.y * 2)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(1, Math.min(l.size, it.size) / 3));
    if (line) {
      line.items.push(it);
      line.size = Math.max(line.size, it.size);
    } else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    const cells = [""];
    let end = null;
    let gap = false;
    for (const it of l.items) {
      const space = end === null ? 0 : it.x - end;
      if (end !== null && space > l.size * 3) cells.push("");
      else if (end !== null && (gap || space > l.size * 0.2) && !cells.at(-1).endsWith(" ") && !it.str.startsWith(" ")) cells[cells.length - 1] += " ";
      cells[cells.length - 1] += it.str;
      end = it.x + (it.width ?? 0);
      gap = !!it.gapAfter;
    }
    l.cells = cells.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
    l.text = l.cells.join(" ");
  }
  return lines.sort((a, b) => b.y - a.y).map(({ y, text, cells, items: its }) => ({ y, text, cells, items: its }));
}
