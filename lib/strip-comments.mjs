// Drops comment-only lines from browser JavaScript for the phone's copy. Node side only (the build);
// the repo's files keep every comment.
//
// Only whole lines that are a // comment, or that sit wholly inside a /* */ comment, go. Code lines
// with a comment at the end stay as they are. Blank lines go, and so does the indent of every line
// that starts outside a string or template (a line break stays, so semicolon insertion is unchanged). A small scanner tracks strings, template literals
// (with ${} nesting), regex literals and block comments, so a line that starts with // inside a
// template or string is never touched.

// After these tokens a "/" starts a regex, not a division.
const REGEX_BEFORE = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
const REGEX_WORDS = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;

// For each line: is its start inside a string, template or block comment? (true = leave it alone)
function lineStates(src) {
  const states = [false];
  const stack = []; // "`" for a template, "{" for a ${ } inside one, "b" for a plain brace
  let i = 0, last = ""; // last significant character outside comments, for the regex test
  let lastWord = "";
  const push = (inside) => states.push(inside);
  while (i < src.length) {
    const c = src[i];
    const top = stack.at(-1);
    if (top === "`") {
      if (c === "\\") { if (src[i + 1] === "\n") push(true); i += 2; continue; }
      if (c === "`") { stack.pop(); last = "`"; i++; continue; }
      if (c === "$" && src[i + 1] === "{") { stack.push("{"); last = "{"; i += 2; continue; }
      if (c === "\n") push(true);
      i++;
      continue;
    }
    if (c === "\n") { push(false); i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") push(true); i++; }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c && src[i] !== "\n") i += src[i] === "\\" ? 2 : 1;
      i++; last = c; lastWord = "";
      continue;
    }
    if (c === "`") { stack.push("`"); i++; continue; }
    if (c === "/" && (REGEX_BEFORE.has(last) || REGEX_WORDS.test(lastWord))) {
      i++;
      let inClass = false;
      while (i < src.length && src[i] !== "\n") {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "[") inClass = true;
        else if (src[i] === "]") inClass = false;
        else if (src[i] === "/" && !inClass) break;
        i++;
      }
      i++;
      while (/[a-z]/i.test(src[i] ?? "")) i++;
      last = "/"; lastWord = "";
      continue;
    }
    if (c === "{") { stack.push("b"); last = c; lastWord = ""; i++; continue; }
    if (c === "}") {
      const t = stack.pop();
      if (t === "{") { last = "`"; i++; continue; } // back inside the template
      last = c; lastWord = ""; i++;
      continue;
    }
    if (/[\w$]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      lastWord = src.slice(i, j);
      last = "w";
      i = j;
      continue;
    }
    last = c; lastWord = "";
    i++;
  }
  if (stack.length > 0) throw new Error("unbalanced template or brace; not stripping");
  return states;
}

export function stripCommentLines(src) {
  const lines = src.split("\n");
  const inside = lineStates(src);
  if (inside.length !== lines.length) throw new Error("line count mismatch; not stripping");
  // A line wholly inside a block comment, or a /* line, also goes when the comment ends on it.
  const out = [];
  let inBlock = false;
  for (let n = 0; n < lines.length; n++) {
    const t = lines[n].trim();
    if (inBlock) {
      if (t.includes("*/")) {
        inBlock = false;
        if (!t.endsWith("*/")) out.push(lines[n]); // code after the comment: keep the line
      }
      continue;
    }
    if (inside[n]) { out.push(lines[n]); continue; }
    if ((t === "" && n < lines.length - 1) || t.startsWith("//")) continue;
    if (t.startsWith("/*") && !t.slice(2).includes("*/")) { inBlock = true; continue; }
    if (t.startsWith("/*") && t.endsWith("*/") && t.indexOf("*/") === t.length - 2) continue;
    out.push(lines[n].trimStart());
  }
  return out.join("\n");
}
