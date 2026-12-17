// The phone's copy of the stylesheet: no comments, no spare whitespace. Node side only (the build);
// the repo's app.css keeps every comment and line. Strings are copied as they are.
//
// A run of whitespace becomes one space; then a space next to { } ; , > or after a colon goes, as
// does the last ; of a block. Spaces around + and - stay (calc needs them), and so does a space
// before a colon (".a :hover" is not ".a:hover").
const squeeze = (s) => s.replace(/ {2,}/g, " ").replace(/ ?([{};,>]) ?/g, "$1").replace(/: /g, ":").replace(/;}/g, "}");

export function minifyCss(css) {
  const parts = []; // [text, isString]
  let plain = "";
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) throw new Error("app.css: a comment never closes");
      i = end + 2;
      plain += " ";
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) {
        if (css[j] === "\n") throw new Error("app.css: a string runs past the end of its line");
        j += css[j] === "\\" ? 2 : 1;
      }
      if (j >= css.length) throw new Error("app.css: a string never closes");
      parts.push([plain, false], [css.slice(i, j + 1), true]);
      plain = "";
      i = j + 1;
      continue;
    }
    if (/\s/.test(c)) {
      while (i < css.length && /\s/.test(css[i])) i++;
      plain += " ";
      continue;
    }
    plain += c;
    i++;
  }
  parts.push([plain, false]);
  // Each piece outside a string is squeezed on its own; a string is never touched.
  return parts.map(([text, isString]) => (isString ? text : squeeze(text))).join("").trim();
}
