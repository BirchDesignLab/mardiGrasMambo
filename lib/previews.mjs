import { projector } from "./card.mjs";
import { makeOn } from "./flags.mjs";
import { newestSeason, routeFor } from "./occurrences.mjs";
import { band, esc } from "./views.mjs";

export const previewPath = (kind, id) => kind === "site" ? "og/site.png" : `og/${kind === "region" ? "r" : "p"}/${id}.png`;

function frame(css, content) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="${esc(css)}">
<style>
body { width: 1200px; height: 630px; padding: 0; display: flex; flex-direction: column; }
.band { padding: 32px 5%; }
.band:only-child { flex: 1; display: flex; flex-direction: column; justify-content: center; }
.hero { zoom: 1.75; }
.region-list { margin: auto 5%; zoom: 1.1; display: grid; grid-template-columns: 1fr 1fr; gap: 14px 18px; list-style: none; padding: 0; }
svg { width: 100%; height: 100%; }
</style>
</head>
<body>
${content}
</body>
</html>`;
}

function routeLines(lines) {
  if (!lines.length) return "";
  const columns = Math.min(lines.length, Math.ceil(Math.sqrt(lines.length * 3)));
  const width = lines.length === 1 ? 1080 : 360;
  const box = { x: 18, y: 18, w: width - 36, h: 324 };
  const drawings = lines.map((coords) => {
    const points = coords.map(projector(coords, box));
    const [x, y] = points[0];
    const [endX, endY] = points.at(-1);
    // The start still shows inside the end square on a loop.
    return `<svg viewBox="0 0 ${width} 360">
<polyline points="${points.join(" ")}" fill="none" stroke="var(--m-route)" stroke-width="10" stroke-linejoin="round"/>
<rect x="${endX - 16}" y="${endY - 16}" width="32" height="32" fill="var(--m-end)" stroke="var(--m-halo)" stroke-width="2"/>
<circle cx="${x}" cy="${y}" r="12" fill="var(--m-start)" stroke="var(--m-halo)" stroke-width="2"/>
</svg>`;
  });
  return `<div style="flex: 1; min-height: 0; margin: 24px 5%; display: grid; grid-template-columns: repeat(${columns}, 1fr); grid-auto-rows: minmax(0, 1fr)">
${drawings.join("\n")}
</div>`;
}

const subline = (text) => `<p class="sub">${esc(text)}</p>`;

export function previewJobs({ data, config, routes, flags, cssUrl = new URL("../dist/app.css", import.meta.url) }) {
  const css = new URL(cssUrl);
  if (css.protocol !== "file:" || css.host) throw new Error("Preview styles must use a local file: URL");
  const on = makeOn(flags);
  const events = data.events.filter((e) => (e.kind === "parade" && e.calendar === "carnival") || on("events"));
  const season = newestSeason(events);
  const group = (e) => routeFor(e, season)?.group;
  // A route file that is not one plain line of numbers has no line here; it never fails the build.
  const coordinates = (id) => {
    const geometry = id == null ? undefined : routes[id]?.geometry;
    const line = geometry?.type === "LineString" ? geometry.coordinates : undefined;
    const ok = Array.isArray(line) && line.length >= 2 && line.every((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
    return ok ? line : undefined;
  };
  const regions = Object.values(data.regions);
  const site = band(config.name, { cls: "hero", sub: subline(config.tagline), beads: false });
  const names = regions.map((r) => `<li class="region-pick"><strong>${esc(r.name)}</strong></li>`);
  const jobs = [{ path: previewPath("site"), html: frame(css, `${site}\n<ul class="region-list">${names.join("\n")}</ul>`) }];
  for (const region of regions) {
    const local = events.filter((e) => e.region === region.id);
    if (!local.some((e) => e.kind === "parade")) continue;
    const groups = new Set(local.map(group));
    const lines = [...groups].map(coordinates).filter(Boolean);
    const title = band(region.title, { cls: "hero", sub: subline(config.name), beads: false });
    jobs.push({ path: previewPath("region", region.id), html: frame(css, title + routeLines(lines)) });
  }
  for (const e of events) {
    const sub = `<p class="where"><span>${esc(e.place)}</span></p>\n${subline(config.name)}`;
    const title = band(e.name, { cls: "p-hero", sub, beads: false });
    const coords = coordinates(group(e));
    jobs.push({ path: previewPath("parade", e.id), html: frame(css, title + routeLines(coords ? [coords] : [])) });
  }
  return jobs;
}
