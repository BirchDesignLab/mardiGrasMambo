import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { launch, sleep, tap } from "../chrome.mjs";
import { flat, readModel } from "../../../lib/data-files.mjs";
import { seasonRows } from "../../../lib/season.mjs";
import { regionHash } from "../../../lib/links.mjs";
import { routeFor } from "../../../lib/occurrences.mjs";
import { decodeRoutes } from "../../../lib/route-code.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const PORT = 4214;
const ORIGIN = `http://127.0.0.1:${PORT}/`;
const report = (name) => {
  const dir = join(root, "ci-out", "tours");
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
};

function startServer() {
  const proc = spawn(process.execPath, ["scripts/serve-site.mjs", String(PORT)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("near tour server did not start")), 10000);
    proc.stdout.on("data", (data) => {
      if (String(data).includes("serving")) { clearTimeout(timer); resolve(proc); }
    });
    proc.once("exit", (code) => reject(new Error(`near tour server exited (${code})`)));
  });
}

// In parentheses: the caller puts it beside && and .includes, and ?? beside && is a syntax error.
const text = (selector) => `(document.querySelector(${JSON.stringify(selector)})?.textContent?.replace(/\\s+/g, ' ').trim() ?? '')`;

export async function run(build) {
  if (!Object.values(build?.flags ?? {}).every(Boolean)) throw new Error("the near tour needs every build flag on");
  const data = flat(readModel(root));
  const coast = Object.values(data.regions).find((r) => r.slug === "coast");
  const nola = Object.values(data.regions).find((r) => r.slug === "nola");
  if (!coast || !nola) throw new Error("the Coast or New Orleans region is missing");
  const events = data.events.filter((e) => e.region === nola.id);
  const season = seasonRows({ events }, "2027");
  const routeFiles = decodeRoutes(JSON.parse(readFileSync(join(root, "dist", "data", "r", nola.id, "routes.json"), "utf8")));
  const chosen = season.find((row) => {
    const event = events.find((e) => e.id === row.id);
    const route = event && routeFor(event, row.season);
    return route?.group && routeFiles[route.group]?.geometry?.coordinates?.length > 1;
  });
  if (!chosen) throw new Error("no New Orleans run with a drawn route is available");
  const event = events.find((e) => e.id === chosen.id);
  const route = routeFor(event, chosen.season);
  const coordinates = routeFiles[route.group].geometry.coordinates;
  const point = coordinates[0];
  const from = chosen.date;
  const url = `near/#at=${point[1].toFixed(4)},${point[0].toFixed(4)}&from=${from}&to=${from}&walk=10`;
  let server;
  let chrome;
  let tab;
  try {
    server = await startServer();
    chrome = await launch();
    tab = await chrome.newTab();
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await tab.send("Page.navigate", { url: `${ORIGIN}#/regions` });
    if (!(await tab.waitFor(`!!document.querySelector('a.region-pick[href=${JSON.stringify(regionHash("mississippi/coast"))}]')`, 15000))) throw new Error("the Coast picker option did not appear");
    await tap(tab, `a.region-pick[href="${regionHash("mississippi/coast")}"]`, true);
    if (!(await tab.waitFor(`document.querySelectorAll('ol.parades li').length > 0`, 15000))) throw new Error("the Coast list did not appear");
    const coastHome = await tab.eval(`localStorage.getItem('mambo-region')`);
    if (!String(coastHome).includes(coast.id)) throw new Error("picking the Coast did not save it as home");

    await tab.send("Page.navigate", { url: ORIGIN + url });
    const ready = await tab.waitFor(`document.querySelector('.near-list h1')?.textContent === 'Parades near here' && ${text(".near-list")}.includes(${JSON.stringify(chosen.name)})`, 20000);
    if (!ready) throw new Error(`the New Orleans near list did not show ${chosen.name}; the page said: ${(await tab.eval(`document.body.innerText.replace(/\\s+/g, " ")`)).slice(0, 300)}`);
    const near = await tab.eval(text(".near-list"));
    if (!near.includes("(straight line)") || !near.includes("Check the source on the day")) throw new Error("the New Orleans list is missing distance or source-day wording");
    const homeAfter = await tab.eval(`localStorage.getItem('mambo-region')`);
    if (homeAfter !== coastHome) throw new Error("opening a New Orleans link changed the saved Coast region");
    writeFileSync(report("near-new-orleans.png"), await tab.screenshot());

    await tab.send("Page.navigate", { url: ORIGIN });
    if (!(await tab.waitFor(`document.querySelector('[data-region-bar]')?.textContent?.includes('Mississippi') && document.querySelectorAll('ol.parades li').length > 0`, 15000))) throw new Error("returning to the bare address did not show the saved Coast list");
    if (await tab.eval(`localStorage.getItem('mambo-region')`) !== coastHome) throw new Error("returning to the bare address changed the saved region");

    const coastRoutes = decodeRoutes(JSON.parse(readFileSync(join(root, "dist", "data", "r", coast.id, "routes.json"), "utf8")));
    const coastEvent = data.events.find((e) => e.region === coast.id && e.route?.group && coastRoutes[e.route.group]?.geometry?.coordinates?.length > 1);
    const coastPoint = coastRoutes[coastEvent.route.group].geometry.coordinates[0];
    await tab.send("Emulation.setGeolocationOverride", { latitude: coastPoint[1], longitude: coastPoint[0], accuracy: 8 });
    await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: ORIGIN.slice(0, -1) }).catch(() => {});
    await tab.send("Page.navigate", { url: `${ORIGIN}#/near` });
    if (!(await tab.waitFor(`document.querySelector('[data-action="near-location"]')`, 10000))) throw new Error("the near maker did not open");
    await tap(tab, '[data-action="near-location"]', true);
    if (!(await tab.waitFor(`document.querySelector('.sign-sheet svg') && document.querySelector('[data-near-address]')?.href.includes('/near/#at=')`, 10000))) throw new Error("the maker did not show a QR code and near address");
    const makerAddress = await tab.eval(`document.querySelector('[data-near-address]').getAttribute('href')`);
    if (!makerAddress.includes("walk=10")) throw new Error("the maker address is missing its walking range");
    writeFileSync(report("near-maker.png"), await tab.screenshot());
    await sleep(100);
  } finally {
    await tab?.close().catch(() => {});
    await chrome?.close().catch(() => {});
    server?.kill();
  }
}
