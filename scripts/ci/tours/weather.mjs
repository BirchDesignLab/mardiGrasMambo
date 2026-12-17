import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runs } from "../../../lib/occurrences.mjs";
import { paradeHash } from "../../../lib/links.mjs";
import rules from "../../../worker/src/rules.json" with { type: "json" };
import { launch } from "../chrome.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const origin = "http://localhost:4213";
const live = "http://127.0.0.1:8813";

export async function run(build) {
  const children = new Set();
  function start(args, ready) {
    const child = spawn(process.execPath, args, { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
    children.add(child);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Server start timed out")), 8000);
      child.once("error", reject);
      child.once("exit", () => {
        clearTimeout(timer);
        children.delete(child);
        reject(new Error("Server exited before startup"));
      });
      child.stdout.on("data", data => {
        if (String(data).includes(ready)) {
          clearTimeout(timer);
          resolve(child);
        }
      });
    });
  }
  let chrome;
  try {
    await start(["scripts/serve-site.mjs", "4213"], "serving dist/");
    const backend = await start(["scripts/serve-fake-backend.mjs", "8813", origin], "fake backend on");
    const [run] = runs(rules.events.gcca, "2027");
    const local = run.date + "T08:00";
    await fetch(live + "/day/" + local);
    const now = Date.parse(local + ":00-06:00");
    const edition = JSON.parse(readFileSync(join(root, "dist/data/edition.json"), "utf8"));
    chrome = await launch();
    const tab = await chrome.newTab();
    const requests = [];
    tab.on("Network.requestWillBeSent", ({ request }) => requests.push(request.url));
    await tab.send("Network.enable");
    await tab.send("Network.setBypassServiceWorker", { bypass: true });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    tab.on("Fetch.requestPaused", ({ requestId }) => tab.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ ...edition, live })).toString("base64"),
    }));
    await tab.send("Fetch.enable", { patterns: [{ urlPattern: origin + "/data/edition.json*" }] });
    await tab.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `{
        const Real = Date, clock = ${now} + (location.search ? 14700000 : 0);
        globalThis.Date = class extends Real {
          constructor(...args) { super(...(args.length ? args : [clock])); }
          static now() { return clock; }
        };
      }`,
    });
    const url = suffix => origin + "/" + suffix + paradeHash(run.seriesId);
    await tab.send("Page.navigate", { url: url("") });
    if (!await tab.waitFor("document.querySelector('[data-weather]:not([hidden])')?.textContent.includes('National Weather Service, fetched')", 15000)) {
      throw new Error("No sourced forecast");
    }
    mkdirSync(join(root, "ci-out/tours"), { recursive: true });
    await tab.eval("document.querySelector('[data-weather]').scrollIntoView({block:'center'})");
    writeFileSync(join(root, "ci-out/tours/weather.png"), Buffer.from((await tab.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    const stopped = once(backend, "exit");
    backend.kill();
    await stopped;
    await tab.send("Page.navigate", { url: url("?reload=1") });
    if (!await tab.waitFor("document.querySelector('[data-weather]:not([hidden])')?.textContent.includes('4 hours ago')", 15000)) {
      throw new Error("Saved forecast or fetch age missing");
    }
    console.log("weather tour requests", requests);
    for (const address of requests) {
      const u = new URL(address);
      if (u.host && u.origin !== origin && u.origin !== live) throw new Error("Unexpected request to " + u.host);
    }
  } finally {
    for (const child of children) child.kill();
    await chrome?.close();
  }
}
