// The repository's social preview: the picture a shared link to the repo shows. It is the site's own
// preview picture (lib/previews.mjs), drawn by the same code at build and turned into a PNG by
// scripts/build-social-preview.mjs. It carries no date, so it does not go stale between seasons; only
// a new name, pitch or look asks for a new picture.
import { previewPath } from "./previews.mjs";

// `jobs` is previewJobs' list.
export function socialPreviewJob(jobs) {
  const site = jobs.find((job) => job.path === previewPath("site"));
  if (!site) throw new Error("no site picture job to use as the social preview");
  return site;
}
