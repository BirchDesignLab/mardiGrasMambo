export const previewPath = (kind, id) => kind === "site" ? "og/site.png" : `og/${kind === "region" ? "r" : "p"}/${id}.png`;

export function previewJobs({ data, config, routes, flags }) {
  return [];
}
