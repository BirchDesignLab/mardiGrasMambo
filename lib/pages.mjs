import { formerIds } from "./ids-ledger.mjs";
import { pagePath, pageUrl } from "./links.mjs";
import { esc } from "./views.mjs";

export const isPublicOnly = (path) => /^(p|og|feed)\//.test(path)
  || ["sitemap.xml", "robots.txt", "_redirects"].includes(path)
  || /^(?!(?:admin|data|lib|map|vendor|fonts|icons|card|embed)\/)[a-z][a-z0-9-]*\/index\.html$/.test(path);

export function pageFiles({ data, config, routes, previews, built, flags }) {
  const files = {};
  const redirects = [];
  for (const [old, id] of Object.entries(formerIds(data))) {
    const from = pagePath(old);
    const to = "/" + pagePath(id);
    redirects.push(`/${from} ${to} 301`);
    files[from + "index.html"] = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Parade moved</title>
<link rel="canonical" href="${esc(pageUrl(config, id))}">
<meta http-equiv="refresh" content="0; url=${esc(to)}">
</head><body><a href="${esc(to)}">This parade moved to a new address</a></body></html>
`;
  }
  if (redirects.length) files._redirects = redirects.join("\n") + "\n";
  return files;
}
