// Fetches the two web fonts of the design into site/fonts/, where they are committed. Run it only to
// refresh them; the repository already has them.
//
//   Hepta Slab, weight 900                     -> hepta-slab-900.woff2
//   Archivo, width 62 (condensed), weight 800  -> archivo-condensed-800.woff2
//   each family's SIL Open Font License text   -> OFL-hepta-slab.txt, OFL-archivo.txt
//
// The font files come from the Google Fonts CSS API (fonts.googleapis.com, files on fonts.gstatic.com);
// the licence texts from the google/fonts repository on GitHub. The downloads are kept under
// .cache/fonts/, then cut down with fontTools (Python: pip install fonttools brotli) so they fit the
// offline core (scripts/cut-font.py): Archivo is pinned to its one width (Google sends the width axis whole), both keep only
// the characters in UNICODES and the kerning that can be seen, and drop hinting. A letter outside UNICODES (a parade name in
// another script) falls back to the system font for that letter alone.
//
// `npm run build` copies the files, licence text included, into dist/fonts/, so the published site
// carries the licence too. The licence text is kept exactly as published.
//
// This downloads from the network and needs python with fonttools on the PATH.
//
// Usage: node scripts/fetch-fonts.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// A modern desktop Chrome, so the CSS API answers with woff2 files.
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const FONTS = [
  { css: "https://fonts.googleapis.com/css2?family=Hepta+Slab:wght@900&display=swap", file: "hepta-slab-900.woff2" },
  { css: "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62,800&display=swap", file: "archivo-condensed-800.woff2", pin: ["wdth=62"] },
];

// What the page sets in these faces: letters, digits and the punctuation of names and headings, the accented
// letters of French, Spanish and German names, curly quotes, the en dash, the ellipsis, the middle dot, the
// copyright sign and a no-break space.
export const UNICODES = [
  "U+0020-0021", "U+0025-0029", "U+002B-003B", "U+003F", "U+0041-005A", "U+0061-007A", "U+00A0", "U+00A9", "U+00B7",
  "U+00C0-00C2", "U+00C4", "U+00C7-00CB", "U+00CE-00CF", "U+00D1", "U+00D4", "U+00D6", "U+00D9-00DC", "U+00E0-00E2",
  "U+00E4", "U+00E7-00EB", "U+00EE-00EF", "U+00F1", "U+00F4", "U+00F6", "U+00F9-00FC", "U+2013", "U+2018-2019",
  "U+201C-201D", "U+2026",
].join(",");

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
  const root = fileURLToPath(new URL("..", import.meta.url));
  const dir = join(root, "site", "fonts");
  const raw = join(root, ".cache", "fonts");
  mkdirSync(dir, { recursive: true });
  mkdirSync(raw, { recursive: true });
  const py = (args) => execFileSync("python", args, { stdio: ["ignore", "ignore", "inherit"] });
  const report = (file, bytes) => console.log(`${file}  ${(bytes / 1024).toFixed(1)} KB`);

  for (const { css, file, pin } of FONTS) {
    const url = latinWoff2Url(await (await get(css, { "User-Agent": USER_AGENT })).text());
    if (!url) throw new Error(`${css}: no latin woff2 block in the answer`);
    const bytes = Buffer.from(await (await get(url)).arrayBuffer());
    if (bytes.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error(`${url}: not a woff2 file`);
    const download = join(raw, file);
    writeFileSync(download, bytes);
    let from = download;
    if (pin) {
      from = join(raw, file.replace(/\.woff2$/, ".pinned.ttf"));
      py(["-m", "fontTools.varLib.instancer", download, ...pin, "-o", from]);
    }
    const out = join(dir, file);
    py([join(root, "scripts", "cut-font.py"), from, out, UNICODES]);
    report(`${file} (downloaded ${(bytes.length / 1024).toFixed(1)} KB)`, readFileSync(out).length);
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
