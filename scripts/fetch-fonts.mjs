// Fetches the two web fonts of the design into .cache/fonts/ (git ignores it). Authoring time only.
//
//   Hepta Slab, weight 900                     -> hepta-slab-900.woff2
//   Archivo, width 62 (condensed), weight 800  -> archivo-condensed-800.woff2
//   each family's SIL Open Font License text   -> OFL-hepta-slab.txt, OFL-archivo.txt
//
// Latin subset only, woff2, one static instance each. The font files come from the Google Fonts CSS
// API (fonts.googleapis.com, files on fonts.gstatic.com); the licence texts from the google/fonts
// repository on GitHub.
//
// Why they are not committed: the licence text names individuals, and this repository names no one.
// `npm run build` copies the files, licence text included, into dist/fonts/ when they are present, so
// the published site still carries the licence. Without them the build still works and the page uses
// system fonts.
//
// This downloads from the network: it needs the owner's yes the first time.
//
// Usage: node scripts/fetch-fonts.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// A modern desktop Chrome, so the CSS API answers with woff2 files.
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const FONTS = [
  { css: "https://fonts.googleapis.com/css2?family=Hepta+Slab:wght@900&display=swap", file: "hepta-slab-900.woff2" },
  { css: "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62,800&display=swap", file: "archivo-condensed-800.woff2" },
];

export const LICENCES = [
  { url: "https://raw.githubusercontent.com/google/fonts/main/ofl/heptaslab/OFL.txt", file: "OFL-hepta-slab.txt" },
  { url: "https://raw.githubusercontent.com/google/fonts/main/ofl/archivo/OFL.txt", file: "OFL-archivo.txt" },
];

// The woff2 address in the "latin" @font-face block of a Google Fonts CSS answer, or null. The API
// sends one block per subset, each after a comment naming it (/* latin */, /* latin-ext */, ...);
// only the plain latin one is wanted. The address must be on fonts.gstatic.com.
export function latinWoff2Url(cssText) {
  const block = /\/\*\s*latin\s*\*\/\s*@font-face\s*\{([^}]*)\}/.exec(cssText);
  if (!block) return null;
  const src = /url\(\s*(['"]?)(https:\/\/fonts\.gstatic\.com\/[^'")\s]+\.woff2)\1\s*\)/.exec(block[1]);
  return src ? src[2] : null;
}

async function get(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

async function main() {
  const dir = join(fileURLToPath(new URL("..", import.meta.url)), ".cache", "fonts");
  mkdirSync(dir, { recursive: true });
  const report = (file, bytes) => console.log(`${file}  ${(bytes / 1024).toFixed(1)} KB`);

  for (const { css, file } of FONTS) {
    const url = latinWoff2Url(await (await get(css, { "User-Agent": USER_AGENT })).text());
    if (!url) throw new Error(`${css}: no latin woff2 block in the answer`);
    const bytes = Buffer.from(await (await get(url)).arrayBuffer());
    if (bytes.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error(`${url}: not a woff2 file`);
    writeFileSync(join(dir, file), bytes);
    report(file, bytes.length);
  }
  for (const { url, file } of LICENCES) {
    const bytes = Buffer.from(await (await get(url)).arrayBuffer());
    writeFileSync(join(dir, file), bytes);
    report(file, bytes.length);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
