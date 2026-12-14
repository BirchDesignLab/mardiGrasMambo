// Draws the repository's social preview (issue 93) and saves it as .github/readme/social-preview.png.
// It is the site's own preview picture (lib/previews.mjs), drawn the same way the build draws it, so the two
// match. GitHub has no API for this picture: upload the PNG by hand under the repo's Settings, General,
// Social preview. Rerun after a new name, pitch or look.
//   node scripts/build-social-preview.mjs           (CHROME=path to pick the browser)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { publicInputs } from "../lib/build-site.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { previewJobs } from "../lib/previews.mjs";
import { socialPreviewJob, SOCIAL_SIZE } from "../lib/social.mjs";
import { drawPreviews } from "./draw-previews.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const inputs = readBuildInputs(root, { flags: {} });
const site = socialPreviewJob(previewJobs(publicInputs(inputs)));
const drawn = await drawPreviews([site], { mode: "required", cssFile: join(root, "site", "app.css"), fontDir: join(root, "site", "fonts"), size: SOCIAL_SIZE });
writeFileSync(join(root, ".github", "readme", "social-preview.png"), drawn[site.path]);
console.log("wrote .github/readme/social-preview.png; upload it in the repo's settings");
