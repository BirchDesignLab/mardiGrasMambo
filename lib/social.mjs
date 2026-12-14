// The repository's social preview: the picture a shared link to the repo shows. 1280 by 640, in
// the page's look (purple band, a strand of beads, gold for the route). Pure; drawn as SVG here and
// turned into a PNG by scripts/build-social-preview.mjs. It carries no date, so it does not go
// stale between seasons; only a new name, pitch or route asks for a new picture.
import { esc } from "./views.mjs";
import { projector } from "./card.mjs";
import { previewPath } from "./previews.mjs";

export const SOCIAL_W = 1280;
export const SOCIAL_H = 640;
const PAD = 80; // GitHub crops close to the edges on some cards; everything that matters sits inside
const C = { brand: "#4b2a7b", deep: "#3a1f62", onBrand: "#fdfcff", onBrandMuted: "#ddd0f0",
  route: "#ffd23f", halo: "#241140", start: "#4cc27f", end: "#ff6b6b" };
const BEADS = ["#a67cf0", "#4cc27f", "#f5c842"];

function beadRow(y, r = 7, step = 22) {
  const out = [];
  for (let i = 0, x = r; x < SOCIAL_W; i++, x += step) out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${BEADS[i % 3]}"/>`);
  return out.join("");
}

// Breaks `text` into lines of at most `max` characters, at spaces.
export function wrap(text, max) {
  const lines = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && (last + " " + word).length <= max) lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  return lines;
}

// `name` and `pitch` are words; `feature` is one traced route (GeoJSON LineString) drawn on the right.
export function socialPreviewSvg({ name, pitch, feature }) {
  const box = { x: 915, y: 165, w: 270, h: 270 };
  const pts = feature.geometry.coordinates.map(projector(feature.geometry.coordinates, box));
  const line = pts.map((q) => q.join(",")).join(" ");
  const [s, e] = [pts[0], pts.at(-1)];
  const loop = Math.hypot(e[0] - s[0], e[1] - s[1]) < 10;
  const pitchLines = wrap(pitch, 34);
  // The beads, name and pitch sit as one block, centred on the height above the strand.
  const top = Math.round((SOCIAL_H - 40 - (190 + pitchLines.length * 50 - 12)) / 2) + 12;
  const nameSize = name.length > 16 ? Math.floor(76 * 16 / name.length) : 76;
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SOCIAL_W} ${SOCIAL_H}" width="${SOCIAL_W}" height="${SOCIAL_H}" role="img" aria-label="${esc(`${name}. ${pitch}`)}">`,
    `<rect width="${SOCIAL_W}" height="${SOCIAL_H}" fill="${C.brand}"/>`,
    `<circle cx="${box.x + box.w / 2}" cy="${box.y + box.h / 2}" r="215" fill="${C.deep}"/>`,
    `<polyline points="${line}" fill="none" stroke="${C.halo}" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<polyline points="${line}" fill="none" stroke="${C.route}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<circle cx="${s[0]}" cy="${s[1]}" r="14" fill="${C.start}" stroke="${C.halo}" stroke-width="5"/>`,
    loop ? "" : `<rect x="${e[0] - 12}" y="${e[1] - 12}" width="24" height="24" fill="${C.end}" stroke="${C.halo}" stroke-width="5"/>`,
    `<g font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">`,
    `<g transform="translate(${PAD},${top})"><circle cx="12" cy="0" r="12" fill="${BEADS[0]}"/><circle cx="44" cy="0" r="12" fill="${BEADS[1]}"/><circle cx="76" cy="0" r="12" fill="${BEADS[2]}"/></g>`,
    `<text x="${PAD}" y="${top + 40 + nameSize * 0.8}" font-size="${nameSize}" font-weight="800" letter-spacing="-2" fill="${C.onBrand}">${esc(name)}</text>`,
    ...pitchLines.map((t, i) => `<text x="${PAD}" y="${top + 190 + i * 50}" font-size="38" fill="${C.onBrandMuted}">${esc(t)}</text>`),
    `</g>`,
    `<g>${beadRow(SOCIAL_H - 28)}</g>`,
    `</svg>`,
  ];
  return out.filter(Boolean).join("\n") + "\n";
}

// The repo's social preview is the site's own preview picture (lib/previews.mjs), drawn by the same
// code at build, so a shared link to the repo and to the site match. `jobs` is previewJobs' list.
export function socialPreviewJob(jobs) {
  const site = jobs.find((job) => job.path === previewPath("site"));
  if (!site) throw new Error("no site picture job to use as the social preview");
  return site;
}
