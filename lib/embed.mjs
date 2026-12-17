import { embedAddress } from "./links.mjs";
import { regionPath } from "./regions.mjs";
import { esc } from "./views.mjs";

// The frame ships as one import-free module. Test the same functions it runs.
export { weekendOf, weekendRows } from "../site/embed.mjs";

function page(title, css, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${esc(title)}</title>
<link rel="stylesheet" href="${css}"></head>
<body><main id="app"><article><header class="band"><h1>${esc(title)}</h1></header>
${body}</article></main></body></html>`;
}

const heading = region => `Parades this weekend in ${region.name}`;

export function embedPage({ region, config }) {
  const back = `href="/${esc(regionPath(region))}/" target="_blank" rel="noopener"`;
  const up = "../".repeat(regionPath(region).split("/").length + 1);
  const fallback = `<a ${back}>See the ${esc(region.name)} schedule</a>`;
  return page(heading(region), `${up}../app.css`, `<p>Check the source on the day.</p>
<noscript><p>${fallback}</p></noscript>
<p id="fallback" hidden>Weekend list unavailable. ${fallback}</p>
<ul id="weekend" data-feed="/feed/v1/${esc(region.id)}/events.json" data-zone="${esc(config.timeZone)}"></ul>
<p><a ${back}>Full list, routes and parking: ${esc(config.name)}</a></p>
<p class="note" id="credit">${esc(config.name)}, ${esc(config.origin)}. Route lines and drawn closures (c) OpenStreetMap contributors.</p>
<p class="note">Made by Birch Design Lab</p>
<script type="module" src="${up}weekend.mjs"></script>`);
}

export function embedFiles({ regions, edition }) {
  const files = {};
  const snippets = [];
  for (const region of Object.values(regions ?? {})) {
    files[`embed/${regionPath(region)}/weekend/index.html`] = embedPage({ region, config: edition });
    const src = embedAddress(edition, regionPath(region));
    const code = `<iframe src="${esc(src)}" title="${esc(heading(region))}" width="100%" height="420" loading="lazy"></iframe>`;
    snippets.push(`<h2><a href="${esc(regionPath(region))}/weekend/">${esc(region.name)}</a></h2>
<p><textarea class="card-code" readonly rows="5" aria-label="Code for ${esc(region.name)}">${esc(code)}</textarea></p>`);
  }
  files["embed/index.html"] = page("Weekend parade lists", "../app.css",
    `<p>Copy the code for your region into the HTML of an HTTPS page. The list shows Friday through Sunday in local time.</p>${snippets.join("")}`);
  return files;
}
