export const isPublicOnly = (path) => /^(p|og|feed)\//.test(path)
  || ["sitemap.xml", "robots.txt", "_redirects"].includes(path)
  || /^(?!(?:admin|data|lib|map|vendor|fonts|icons|card|embed)\/)[a-z][a-z0-9-]*\/index\.html$/.test(path);

export function pageFiles({ data, config, routes, previews, built, flags }) {
  return {};
}
