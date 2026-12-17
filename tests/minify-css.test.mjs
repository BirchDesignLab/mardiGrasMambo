import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { minifyCss } from "../lib/minify-css.mjs";

test("minifyCss: drops comments and spare whitespace", () => {
  assert.equal(minifyCss("/* a */\n.a ,\n.b > .c {\n  color : red;\n  margin: 0 auto ;\n}\n"), ".a,.b>.c{color :red;margin:0 auto}");
  assert.equal(minifyCss("@media (width > 40em) { .a { x: 1 } }  /* end */"), "@media (width>40em){.a{x:1}}");
});

test("minifyCss: keeps what changes meaning", () => {
  assert.equal(minifyCss(".a :hover { width: calc(1px + 2px - 1em) }"), ".a :hover{width:calc(1px + 2px - 1em)}");
  assert.equal(minifyCss('.a::before { content: "  a ; b } /* c */ " }'), '.a::before{content:"  a ; b } /* c */ "}');
  assert.equal(minifyCss(".a { mask: url('x y.svg') center / contain }"), ".a{mask:url('x y.svg') center / contain}");
});

test("minifyCss: refuses broken input instead of guessing", () => {
  assert.throws(() => minifyCss(".a { } /* open"), /never closes/);
  assert.throws(() => minifyCss('.a { content: "x }'), /string/);
});

test("minifyCss: the site's stylesheet keeps every rule and string", () => {
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  const out = minifyCss(css);
  const count = (s, ch) => s.split(ch).length - 1;
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const ch of ["{", "}", '"']) assert.equal(count(out, ch), count(bare, ch), ch);
  assert.ok(out.length < css.length * 0.85);
});
