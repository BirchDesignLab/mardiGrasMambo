// Takes the pictures the root README shows, from the built site in headless Chrome:
// the list, a parade's map, the busiest day, and a parade in dark mode.
// Run after `npm run build` (with the map files in place, or the map picture shows words only).
// Rerun when the screens change enough that the pictures look wrong.
//
// Usage: node scripts/readme-shots.mjs [parade id]
// Writes .github/readme/*.png.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./ci/chrome.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { currentSeason } from "../lib/occurrences.mjs";
import { seasonRows } from "../lib/season.mjs";
import { dayHash } from "../lib/links.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}.github/readme/`;
const PORT = 4198;
const BASE = `http://localhost:${PORT}/`;
const paradeId = process.argv[2] ?? "gcca";

const data = flat(readModel(root));
const today = new Date().toISOString().slice(0, 10);
const rows = seasonRows(data, currentSeason(data.events, today));
const perDay = Object.groupBy(rows, (r) => r.date);
const busiestDay = Object.keys(perDay).sort((a, b) => perDay[b].length - perDay[a].length || (a < b ? -1 : 1))[0];

const server = spawn(process.execPath, ["scripts/serve-site.mjs", String(PORT)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve, reject) => {
  server.stdout.once("data", resolve);
  server.on("exit", (code) => reject(new Error(`server exited (${code})`)));
});

const browser = await launch();
mkdirSync(out, { recursive: true });
try {
  const tab = await browser.newTab();
  const size = (dark) => Promise.all([
    tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }),
    tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }),
  ]);
  const go = async (hash, ready) => {
    await tab.eval(`location.hash = ${JSON.stringify(hash)}`);
    for (let i = 0; i < 50 && !(await tab.eval(`!!(${ready})`)); i++) await sleep(100);
    await tab.eval(`scrollTo(0, 0)`);
  };
  const save = async (name) => writeFileSync(`${out}${name}.png`, await tab.screenshot());

  await size(false);
  await tab.send("Page.navigate", { url: BASE });
  // the Coast's list; a phone with no region picked yet would show the region picker
  await go("#/r/mississippi/coast", `document.querySelector('main a[href^="#/p/"]')`);
  await sleep(300);
  await save("list");

  await go(`#/p/${paradeId}`, `document.querySelector('article.parade h1')`);
  // The map: wait for it to draw, then put it near the top of the screen.
  for (let i = 0; i < 80 && !(await tab.eval(`!!document.querySelector('[data-map] canvas')`)); i++) await sleep(100);
  await sleep(2500);
  await tab.eval(`(() => { const el = document.querySelector('[data-map-block]'); if (el) scrollTo(0, el.getBoundingClientRect().top + scrollY - 70); })()`);
  await sleep(800);
  await save("map");

  await go(dayHash(busiestDay), `document.querySelector('main h1')`);
  await sleep(300);
  await save("day");

  await size(true);
  await go(`#/p/${paradeId}`, `document.querySelector('article.parade h1')`);
  await sleep(1500);
  await save("parade-dark");
  console.log(`4 pictures written to .github/readme/ (parade: ${paradeId}, day: ${busiestDay})`);
} finally {
  await browser.close();
  server.kill();
}
