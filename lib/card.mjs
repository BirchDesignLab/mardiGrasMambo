// Route cards: a small picture of one parade's route that a krewe or city can put on its own site,
// linking back. Built with the site, one SVG per parade with a traced route. Pure; build side only.
// A card carries no date, so it cannot go stale between seasons.
import { esc } from "./views.mjs";
import { tracedFrom } from "./view-model.mjs";

export const CARD_W = 600;
export const CARD_H = 400;
const PAD = 24;
const TOP = 78; // under the title and town
const BOTTOM = 62; // over the footer lines
const LABEL_SHARE = 0.15; // a leg shorter than this share of the route gets no street label

const r1 = (n) => Math.round(n * 10) / 10;

// Fits [lon, lat] points into the box, north up, with longitude scaled for the latitude.
function projector(coords, box) {
  const lats = coords.map((c) => c[1]);
  const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
  const xs = coords.map((c) => c[0] * k);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...lats), Math.max(...lats)];
  const s = Math.min(box.w / Math.max(x1 - x0, 1e-9), box.h / Math.max(y1 - y0, 1e-9));
  const ox = box.x + (box.w - (x1 - x0) * s) / 2;
  const oy = box.y + (box.h - (y1 - y0) * s) / 2;
  return ([lon, lat]) => [r1(ox + (lon * k - x0) * s), r1(oy + (y1 - lat) * s)];
}

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// The point and direction (degrees, 0 is screen right) at a share of the way along screen points.
function along(pts, share) {
  const total = pts.slice(1).reduce((n, p, i) => n + dist(pts[i], p), 0);
  let left = total * share;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (d > 0 && left <= d) {
      const t = left / d;
      const p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      return { p, angle: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) * 180 / Math.PI };
    }
    left -= d;
  }
  return { p: pts.at(-1), angle: 0 };
}

// `status` is the parade's route.status: only "map-seen" may say the line came from a published map.
export function cardLines(feature, status) {
  const p = feature.properties;
  const out = [`${tracedFrom(status, p.year)} Not official.`];
  if (p.review === "unreviewed") out.push("Not yet checked by someone who knows the route.");
  return out;
}

// One parade's card. `name`, `town` and `status` (route.status) are the parade's; `siteName` is the page's.
export function routeCardSvg({ name, town, feature, siteName, status }) {
  const coords = feature.geometry.coordinates;
  const p = feature.properties;
  const proj = projector(coords, { x: PAD + 10, y: TOP + 10, w: CARD_W - 2 * PAD - 20, h: CARD_H - TOP - BOTTOM - 20 });
  const pts = coords.map(proj);
  const line = pts.map((q) => q.join(",")).join(" ");
  const loop = dist(pts[0], pts.at(-1)) < 6;
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_W} ${CARD_H}" width="${CARD_W}" height="${CARD_H}" role="img" aria-label="${esc(`Route of ${name}, ${town}`)}">`,
    `<title>${esc(`${name}, ${town}: the route`)}</title>`,
    `<rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${CARD_H - 1}" rx="10" fill="#fdfbf6" stroke="#5b2a86"/>`,
    `<g font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">`,
    `<text x="${PAD}" y="40" font-size="22" font-weight="700" fill="#2b1640">${esc(name)}</text>`,
    `<text x="${PAD}" y="62" font-size="15" fill="#4a4a4a">${esc(town)}</text>`,
    `<polyline points="${line}" fill="none" stroke="#fff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<polyline points="${line}" fill="none" stroke="#5b2a86" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`,
  ];
  if (p.directionKnown !== false) {
    for (const share of [0.2, 0.45, 0.7]) {
      const { p: q, angle } = along(pts, share);
      out.push(`<path d="M-6,-5 L5,0 L-6,5 Z" fill="#f2c230" stroke="#2b1640" stroke-width="1" transform="translate(${r1(q[0])},${r1(q[1])}) rotate(${r1(angle)})"/>`);
    }
  }
  // A label near the right edge is drawn to the left of its point, so it is not cut off.
  const label = (x, gap) => (x > CARD_W - 120 ? `x="${r1(x - gap)}" text-anchor="end"` : `x="${r1(x + gap)}"`);
  const total = (p.legs ?? []).reduce((n, l) => n + l.lengthMiles, 0);
  let run = 0;
  for (const l of p.legs ?? []) {
    const mid = (run + l.lengthMiles / 2) / (total || 1);
    run += l.lengthMiles;
    if (total === 0 || l.lengthMiles / total < LABEL_SHARE) continue;
    const { p: q } = along(pts, mid);
    out.push(`<text ${label(q[0], 8)} y="${r1(q[1] - 8)}" font-size="12" fill="#333" stroke="#fdfbf6" stroke-width="3" paint-order="stroke">${esc(l.along)}</text>`);
  }
  out.push(`<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="7" fill="#1e7a3c" stroke="#fff" stroke-width="2"/>`,
    `<text ${label(pts[0][0], 10)} y="${r1(pts[0][1] + 16)}" font-size="12" font-weight="700" fill="#1e7a3c" stroke="#fdfbf6" stroke-width="3" paint-order="stroke">${loop ? "Start and end" : "Start"}</text>`);
  if (!loop) {
    const e = pts.at(-1);
    out.push(`<rect x="${r1(e[0] - 6)}" y="${r1(e[1] - 6)}" width="12" height="12" fill="#b3261e" stroke="#fff" stroke-width="2"/>`,
      `<text ${label(e[0], 10)} y="${r1(e[1] + 16)}" font-size="12" font-weight="700" fill="#b3261e" stroke="#fdfbf6" stroke-width="3" paint-order="stroke">End</text>`);
  }
  const lines = cardLines(feature, status);
  let y = CARD_H - BOTTOM + 18;
  for (const t of lines) {
    out.push(`<text x="${PAD}" y="${y}" font-size="12" fill="#4a4a4a">${esc(t)}</text>`);
    y += 15;
  }
  out.push(`<text x="${PAD}" y="${CARD_H - 12}" font-size="12" fill="#5b2a86" font-weight="700">${esc(`Dates, closures and parking: ${siteName}`)}</text>`,
    `<text x="${CARD_W - PAD}" y="${CARD_H - 12}" font-size="10" fill="#666" text-anchor="end">Map data © OpenStreetMap contributors</text>`,
    `</g>`, `</svg>`);
  return out.join("\n") + "\n";
}

// Every card the build writes: card/<parade id>.svg for each parade whose route group has a line.
export function cardFiles({ parades, routeFeatures, siteName }) {
  const out = {};
  for (const p of parades.parades ?? []) {
    const f = routeFeatures[p.route?.group];
    if (!f) continue;
    out[`card/${p.id}.svg`] = routeCardSvg({ name: p.name, town: p.city, feature: f, siteName, status: p.route?.status });
  }
  return out;
}

export const cardPath = (id) => `card/${id}.svg`;
