// The repository's social preview: the picture a shared link to the repo shows. It is the site's own
// preview picture (lib/previews.mjs), drawn by the same code at build and turned into a PNG by
// scripts/build-social-preview.mjs. It carries no date, so it does not go stale between seasons; only
// a new name, pitch or look asks for a new picture.
import { previewPath } from "./previews.mjs";

// GitHub recommends 1280 by 640 for a repository's social preview; the pictures for pages stay 1200 by 630.
export const SOCIAL_SIZE = { width: 1280, height: 640 };

// `jobs` is previewJobs' list.
export function socialPreviewJob(jobs) {
  const site = jobs.find((job) => job.path === previewPath("site"));
  if (!site) throw new Error("no site picture job to use as the social preview");
  // The page picture sets its own frame in its style; the social picture takes GitHub's.
  const frame = (s) => `${s.width}px; height: ${s.height}px`;
  const html = site.html.replace(frame({ width: 1200, height: 630 }), frame(SOCIAL_SIZE));
  if (html === site.html) throw new Error("the site picture has no 1200 by 630 frame to resize");
  return { ...site, html };
}
