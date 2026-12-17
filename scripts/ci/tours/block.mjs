import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../../../lib/data-files.mjs";
import { currentSeason, runs, routeFor } from "../../../lib/occurrences.mjs";
import { launch, sleep, tap } from "../chrome.mjs";
import { regionHash } from "../../../lib/links.mjs";
import { decodeRoutes } from "../../../lib/route-code.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const PORT = 4211;
const origin = `http://localhost:${PORT}/`;

function startServer() {
  const proc = spawn(process.execPath, ["scripts/serve-site.mjs", String(PORT)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    proc.stdout.on("data", (data) => { if (String(data).includes("serving")) resolve(proc); });
    proc.once("exit", (code) => reject(new Error(`server exited (${code})`)));
    setTimeout(() => reject(new Error("server did not start")), 6000);
  });
}

export async function run(build) {
  const data = flat(readModel(root));
  const coast = Object.values(data.regions).find((region) => region.slug === "coast");
  if (!coast) throw new Error("the Coast region is missing");
  const day = new Date().toISOString().slice(0, 10);
  const season = currentSeason(data.events.filter((event) => event.region === coast.id), day);
  const routes = decodeRoutes(JSON.parse(readFileSync(join(root, "dist", "data", "r", coast.id, "routes.json"), "utf8")));
  const candidates = data.events.filter((event) => event.region === coast.id).flatMap((event) => {
    const group = routeFor(event, season)?.group;
    const feature = routes[group];
    const occurrences = runs(event, season);
    if (!feature?.geometry || !occurrences.some((run) => run.sources?.some((id) => data.sources?.[id]))) return [];
    const line = feature.geometry.type === "MultiLineString" ? feature.geometry.coordinates[0] : feature.geometry.coordinates;
    if (!line?.length) return [];
    return [{ event, line, occurrence: occurrences.find((run) => run.sources?.some((id) => data.sources?.[id])) }];
  });
  const chosen = candidates[0];
  if (!chosen) throw new Error("no Coast route has a sourced date for the tour");

  const server = await startServer();
  let chrome;
  const downloadDir = mkdtempSync(join(tmpdir(), "mambo-gn-a-calendar-"));
  try {
    chrome = await launch();
    const tab = await chrome.newTab();
    await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: origin.slice(0, -1) });
    await tab.send("Emulation.setGeolocationOverride", { latitude: chosen.line[0][1], longitude: chosen.line[0][0], accuracy: 8 });
    // A first visit shows the region picker everywhere; pick the Coast, then open the block screen.
    await tab.send("Page.navigate", { url: `${origin}#/regions` });
    if (!(await tab.waitFor(`!!document.querySelector('a.region-pick[href=${JSON.stringify(regionHash("mississippi/coast"))}]')`, 15000))) throw new Error("the Coast picker option did not appear");
    await tap(tab, `a.region-pick[href="${regionHash("mississippi/coast")}"]`, true);
    if (!(await tab.waitFor(`document.querySelectorAll('ol.parades li').length > 0`, 15000))) throw new Error("the Coast list did not appear");
    await tab.send("Page.navigate", { url: `${origin}#/block` });
    if (!(await tab.waitFor(`document.querySelector('main h1')?.textContent === "Your block's season"`, 12000))) throw new Error(`the block screen did not open; the page said: ${String(await tab.eval(`document.body.innerText.replace(/\\s+/g, " ")`)).slice(0, 300)}`);
    await tap(tab, "[data-save-position]", true);
    if (!(await tab.waitFor(`document.querySelector('[data-form="spot-name"] input[name="spotName"]')`, 10000))) throw new Error("the spot name form did not appear");
    await tab.eval(`document.querySelector('[data-form="spot-name"] input[name="spotName"]').value = "Tour home"`);
    await tap(tab, '[data-form="spot-name"] button[type="submit"]', true);
    if (!(await tab.waitFor(`JSON.parse(localStorage.getItem(${JSON.stringify(`${data.edition.storagePrefix}spots`)}))?.length === 1`, 10000))) throw new Error("the faked position was not saved");
    const before = await tab.eval(`({ rows: document.querySelectorAll('.block-row').length, sources: document.querySelectorAll('.block-row a[href^="http"]').length })`);
    if (before.rows < 1 || before.sources < 1) throw new Error("the saved spot shows no dated row with a source");

    await tab.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir, eventsEnabled: false });
    await tap(tab, "[data-calendar]", true);
    let calendar = null;
    for (const until = Date.now() + 8000; calendar === null && Date.now() < until; await sleep(200)) {
      const file = readdirSync(downloadDir).find((name) => name.endsWith(".ics"));
      const text = file ? readFileSync(join(downloadDir, file), "utf8") : "";
      if (text.includes("END:VCALENDAR")) calendar = text.replace(/\r?\n[ \t]/g, "");
    }
    if (!calendar?.startsWith("BEGIN:VCALENDAR")) throw new Error("the calendar download is not a VCALENDAR file");
    if ((calendar.match(/BEGIN:VEVENT/g) ?? []).length !== before.rows) throw new Error("the calendar event count does not match the listed dates");

    await tab.send("Page.navigate", { url: `${origin}#/block` });
    const after = await tab.waitFor(`document.querySelectorAll('.block-row').length === ${before.rows}`, 8000);
    if (!after) throw new Error("the rows did not return after reload from saved data");
    await tab.close();
    await chrome.close();
    chrome = null;
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
    await tabCleanup(downloadDir);
  }
}

async function tabCleanup(path) {
  rmSync(path, { recursive: true, force: true });
}
