// Renders site/icon.svg into the PNG icons Android and the iPhone Home Screen need (site/icons/).
// Rerun when the icon art changes; the art itself is the design track's.
//   node scripts/build-icons.mjs           (CHROME=path to pick the browser)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch } from "./ci/chrome.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const svg = readFileSync(`${root}site/icon.svg`, "utf8");
const BACKGROUND = svg.match(/<rect[^>]*fill="(#[0-9a-f]{6})"/i)[1]; // the art's own paper, so the maskable edge matches
const MASKABLE_SCALE = 0.8; // the beads stay inside the safe zone when a launcher crops to a circle

const ICONS = [
  { file: "icon-192.png", size: 192, scale: 1 },
  { file: "icon-512.png", size: 512, scale: 1 },
  { file: "icon-maskable-512.png", size: 512, scale: MASKABLE_SCALE },
  { file: "apple-touch-icon-180.png", size: 180, scale: 1 },
];

const page = ({ size, scale }) => {
  const art = Math.round(size * scale);
  const inset = (size - art) / 2;
  return `<body style="margin:0;width:${size}px;height:${size}px;background:${BACKGROUND};overflow:hidden">`
    + `<div style="position:absolute;left:${inset}px;top:${inset}px;width:${art}px;height:${art}px">${svg.replace("<svg ", `<svg width="${art}" height="${art}" `)}</div></body>`;
};

mkdirSync(`${root}site/icons`, { recursive: true });
const chrome = await launch();
try {
  for (const icon of ICONS) {
    const tab = await chrome.newTab();
    await tab.send("Emulation.setDeviceMetricsOverride", { width: icon.size, height: icon.size, deviceScaleFactor: 1, mobile: false });
    await tab.eval(`document.documentElement.innerHTML = ${JSON.stringify(page(icon))}; true`);
    writeFileSync(`${root}site/icons/${icon.file}`, await tab.screenshot());
    await tab.close();
  }
} finally {
  await chrome.close();
}
console.log(`wrote ${ICONS.length} icons to site/icons/`);
