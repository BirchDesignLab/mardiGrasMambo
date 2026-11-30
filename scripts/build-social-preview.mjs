// Draws the repository's social preview (issue 93) and saves it as .github/readme/social-preview.png.
// GitHub has no API for this picture: upload the PNG by hand under the repo's Settings, General,
// Social preview. Rerun after a new name, pitch or the drawn route changes.
//   node scripts/build-social-preview.mjs           (CHROME=path to pick the browser)
// Also writes the SVG beside it, so a change shows up in a diff.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch } from "./ci/chrome.mjs";
import { socialPreviewSvg, SOCIAL_W, SOCIAL_H } from "../lib/social.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const ROUTE = "diamondhead"; // a reviewed route, about as tall as it is wide, so it fills the circle
const site = JSON.parse(readFileSync(`${root}data/site.json`, "utf8"));
const feature = JSON.parse(readFileSync(`${root}data/routes/${ROUTE}.geojson`, "utf8"));
const pitch = "Every Mardi Gras parade on the Mississippi Gulf Coast, on one phone page. Works with no signal.";
const svg = socialPreviewSvg({ name: site.name, pitch, feature });
writeFileSync(`${root}.github/readme/social-preview.svg`, svg);

const chrome = await launch();
try {
  const tab = await chrome.newTab();
  await tab.send("Emulation.setDeviceMetricsOverride", { width: SOCIAL_W, height: SOCIAL_H, deviceScaleFactor: 1, mobile: false });
  await tab.eval(`document.documentElement.innerHTML = '<body style="margin:0">' + ${JSON.stringify(svg)} + '</body>'; document.fonts.ready.then(() => true)`);
  writeFileSync(`${root}.github/readme/social-preview.png`, await tab.screenshot());
  await tab.close();
} finally {
  await chrome.close();
}
console.log("wrote .github/readme/social-preview.png and .svg; upload the PNG in the repo's settings");
