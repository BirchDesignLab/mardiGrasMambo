# The fonts

The page's look uses two web fonts, both saved on the phone right after the first visit's core files (with the map), so they work with no signal. Without them, `npm run build` still works and the page uses the phone's own fonts, with no failed requests. Most changes do not need the fonts.

## What they are

| What | File | Licence |
|---|---|---|
| Hepta Slab, weight 900, the heavy slab serif for headings | `hepta-slab-900.woff2` | SIL Open Font License 1.1 |
| Archivo at width 62 (condensed), weight 800, the narrow sans for labels | `archivo-condensed-800.woff2` | SIL Open Font License 1.1 |

Each is one static instance, Latin letters only, in woff2, a few tens of KB each. They come from Google Fonts: the files from fonts.gstatic.com, found through the CSS API at fonts.googleapis.com, and the licence texts from the google/fonts repository on GitHub (`ofl/heptaslab/OFL.txt`, `ofl/archivo/OFL.txt`).

## What is not in the repo, and why

None of it: not the font files, not the licence text. The licence text names individuals, and this repository names no one. The build copies the files and both licence texts into `dist/fonts/`, so the published site still carries the licence, and adds the two `@font-face` rules to the built `app.css` only (`site/app.css` holds none). The two font names the stylesheet asks for are `"Hepta Slab"` and `"Archivo Mambo Condensed"`, each with a system font behind it.

## Get them on a fresh machine

Everything goes under `.cache/fonts/` at the repository root, which git ignores.

1. `node scripts/fetch-fonts.mjs`. It reads the two CSS answers, takes the Latin block of each, downloads the files and the two licence texts, and prints each file with its size. It uses the network, so it needs the owner's yes the first time.
2. `npm run build` now includes the fonts. Without them it says so and builds with system fonts.

## Without them

The page falls back to system fonts. Nothing asks for a font file the build does not have. CI builds without the fonts. The page reads fully without them, so the phone budget check counts them with the map, not in the 150 KB offline core (`scripts/ci/budget.mjs`).
