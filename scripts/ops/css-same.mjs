// Probe: does the built (minified) stylesheet hold exactly the rules of site/app.css plus the font rules?
// Chrome parses both and serializes every rule; the two lists must match. Run after a build:
//   node scripts/ops/css-same.mjs
import { readFileSync } from "node:fs";
import { launch } from "../ci/chrome.mjs";
import { builtCss } from "../../lib/build-site.mjs";

const source = builtCss(readFileSync(new URL("../../site/app.css", import.meta.url), "utf8"), true);
const built = readFileSync(new URL("../../dist/app.css", import.meta.url), "utf8");
const browser = await launch();
try {
  const tab = await browser.newTab();
  const rules = (css) => tab.eval(`(() => { const s = new CSSStyleSheet(); s.replaceSync(${JSON.stringify(css)}); return [...s.cssRules].map((r) => r.cssText); })()`);
  const [a, b] = [await rules(source), await rules(built)];
  // Values holding var() keep their raw tokens, so a space after a comma is the one allowed difference.
  const norm = (r) => r?.replace(/, /g, ",");
  const diff = a.map((r, i) => (norm(r) === norm(b[i]) ? null : { i, source: r, built: b[i] })).filter(Boolean);
  console.log(`${a.length} rules from the source, ${b.length} built; ${diff.length} differ`);
  for (const d of diff.slice(0, 10)) console.log(JSON.stringify(d));
  process.exitCode = a.length === b.length && diff.length === 0 ? 0 : 1;
} finally {
  await browser.close();
}
