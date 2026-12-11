// What the migration files create, read from their text (no SQLite needed: they are only
// CREATE ... IF NOT EXISTS and ALTER TABLE ... ADD statements).

const CONSTRAINT = /^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i;
const unquote = (name) => name.replace(/^["`[]|["`\]]$/g, "");
const firstWord = (text) => unquote(text.trim().split(/\s+/)[0]);

// Splits on commas outside parentheses and quotes.
function topLevelParts(body) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) { parts.push(body.slice(start, i)); start = i + 1; }
  }
  parts.push(body.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const NAME = String.raw`("[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|\w+)`;
const TABLE = new RegExp(String.raw`^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s*\(([\s\S]*)\)$`, "i");
const INDEX = new RegExp(String.raw`^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s+ON\s+${NAME}\s*\(([\s\S]*)\)$`, "i");
const ADD = new RegExp(String.raw`^ALTER\s+TABLE\s+${NAME}\s+ADD\s+(?:COLUMN\s+)?${NAME}`, "i");

// sqlTexts: the migration files' text, in order. Returns { tables: { name: [columns] }, indexes: { name: { table, columns } } }.
export function expectedSchema(sqlTexts) {
  const tables = {};
  const indexes = {};
  const statements = sqlTexts.flatMap((t) => t.replace(/--[^\n]*/g, "").split(";")).map((s) => s.trim()).filter(Boolean);
  for (const s of statements) {
    let m;
    if ((m = TABLE.exec(s))) {
      tables[unquote(m[1])] = topLevelParts(m[2]).filter((p) => !CONSTRAINT.test(p)).map(firstWord);
    } else if ((m = INDEX.exec(s))) {
      indexes[unquote(m[1])] = { table: unquote(m[2]), columns: topLevelParts(m[3]).map(firstWord) };
    } else if ((m = ADD.exec(s)) && tables[unquote(m[1])]) {
      tables[unquote(m[1])].push(unquote(m[2]));
    } else if (/^(CREATE|ALTER|DROP)\b/i.test(s)) {
      throw new Error(`cannot read: ${s.split("\n")[0]}`);
    }
  }
  return { tables, indexes };
}
