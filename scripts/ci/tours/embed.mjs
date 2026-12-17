import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { launch } from "../chrome.mjs";

const root = new URL("../../../", import.meta.url);
const output = new URL("ci-out/tours/", root);
const port = 4215;
const url = `http://localhost:${port}/embed/mississippi/coast/weekend/`;

function ready(server) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Weekend server did not start")), 5000);
    server.once("error", reject);
    server.once("exit", code => reject(new Error(`Weekend server exited (${code})`)));
    server.stdout.on("data", data => {
      if (String(data).includes("serving")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

export async function run(build) {
  if (!build.flags.embed) throw new Error("Embed is off");
  mkdirSync(output, { recursive: true });
  const feed = JSON.parse(readFileSync(new URL("dist/feed/v1/ms-coast/events.json", root), "utf8"));
  const event = feed.events.find(e => e.kind === "parade" && e.occurrences.some(onWeekend));
  if (!event) throw new Error("No Coast weekend in the feed");
  const day = event.occurrences.find(onWeekend).date;
  const server = spawn(process.execPath, ["scripts/serve-site.mjs", String(port)],
    { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  let chrome;
  try {
    await ready(server);
    chrome = await launch();
    for (const fail of [false, true]) {
      const tab = await chrome.newTab();
      await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `Date.now = () => Date.parse("${day}T18:00:00Z")` });
      if (fail) {
        await tab.send("Network.enable");
        await tab.send("Network.setCacheDisabled", { cacheDisabled: true });
        await tab.send("Network.setBlockedURLs", { urls: ["*/feed/v1/*/events.json"] });
      }
      await tab.send("Page.navigate", { url });
      const selector = fail ? '#fallback:not([hidden]) a[href="/mississippi/coast/"]'
        : `#weekend li a[href="/p/${event.id}/"][target="_blank"][rel="noopener"]`;
      if (!await tab.waitFor(`document.querySelector(${JSON.stringify(selector)}) !== null`))
        throw new Error(`Weekend block missing ${selector}`);
      writeFileSync(new URL(fail ? "embed-fallback.png" : "embed.png", output), await tab.screenshot());
    }
  } finally {
    server.kill();
    await chrome?.close();
  }
}

function onWeekend(run) {
  return run.date && ["scheduled", "moved"].includes(run.state)
    && [5, 6, 0].includes(new Date(run.date).getUTCDay());
}
