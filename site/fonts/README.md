# The fonts

The page's look uses two web fonts. They are part of the offline core, saved on the phone with the first visit, so they work with no signal. If they are ever missing, `npm run build` still works and the page uses the phone's own fonts.

## What they are

| What | File | License |
|---|---|---|
| Hepta Slab, weight 900, the heavy slab serif for headings | `hepta-slab-900.woff2` | SIL Open Font License 1.1, `OFL-hepta-slab.txt` |
| Archivo at width 62 (condensed), weight 800, the narrow sans for labels | `archivo-condensed-800.woff2` | SIL Open Font License 1.1, `OFL-archivo.txt` |

Each is one static instance in woff2, cut down to the characters the page sets (letters, digits, common punctuation, the accented letters of French, Spanish and German names, curly quotes and a few signs), with the kerning that can be seen and no hinting: about 7 KB and 6 KB. A letter outside that set falls back to the system font for that letter alone. They come from Google Fonts: the files from fonts.gstatic.com, found through the CSS API at fonts.googleapis.com, and the license texts from the google/fonts repository on GitHub (`ofl/heptaslab/OFL.txt`, `ofl/archivo/OFL.txt`). The license texts are kept exactly as published.

The build copies the files and both license texts into `dist/fonts/`, so the published site carries the license, and adds the two `@font-face` rules to the built `app.css` only (`site/app.css` holds none). The two font names the stylesheet asks for are `"Hepta Slab"` and `"Archivo Mambo Condensed"`, each with a system font behind it. The About page credits both projects and links each one's specimen page.

## Refresh them

`node scripts/fetch-fonts.mjs` downloads both again (originals under `.cache/fonts/`), cuts them down with `scripts/cut-font.py` (`pip install fonttools brotli`) and writes them here. It uses the network. Commit the result.

## Size

They count in the offline core and its budget (`scripts/ci/budget.mjs`), about 13 KB together.
