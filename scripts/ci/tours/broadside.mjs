// Broadside tour: the printed season sheets at /print/<state>/<region>/ under print media. Port 4212.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { launch } from "../chrome.mjs";
import { regionUrl } from "../../../lib/links.mjs";
import { qrSvg } from "../../../lib/qr.mjs";

const PORT = 4212;
const root = new URL("../../../", import.meta.url);
const outDir = new URL("ci-out/tours/", root);

function startServer() {
  const proc = spawn(process.execPath, ["scripts/serve-site.mjs", String(PORT)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    proc.stdout.on("data", (d) => { if (String(d).includes("serving")) resolve(proc); });
    proc.on("exit", (code) => reject(new Error(`server exited (${code})`)));
    setTimeout(() => reject(new Error("server did not start")), 5000);
  });
}

// A PDF's page count: one /Type /Page object per page (the page tree is /Pages).
const pagesIn = (pdf) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

export async function run(build) {
  if (build?.flags && !build.flags.broadside) throw new Error("broadside is off in this build");
  mkdirSync(outDir, { recursive: true });
  const edition = JSON.parse(readFileSync(new URL("dist/data/edition.json", root), "utf8"));
  const server = await startServer();
  const chrome = await launch();
  const counts = {};
  try {
    const tab = await chrome.newTab();
    await tab.send("Emulation.setEmulatedMedia", { media: "print" });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 816, height: 1056, deviceScaleFactor: 1, mobile: false });
    const open = async (hash) => {
      await tab.send("Page.navigate", { url: `http://localhost:${PORT}/print/mississippi/coast/${hash}` });
      if (!await tab.waitFor(`document.readyState === 'complete' && document.querySelectorAll('.sign-sheet').length > 0`)) throw new Error(`print page did not load at ${hash}`);
    };
    await open("");
    const keys = await tab.eval(`[...document.querySelectorAll('.sign-sheet')].map((s) => s.id)`);
    if (keys.length < 2) throw new Error(`expected several Coast towns, found ${keys.length}`);
    // No script runs on the page, so a markup-only check of the QR: the same drawing the build makes for the region address.
    const html = await tab.eval(`document.documentElement.outerHTML`);
    const code = qrSvg(regionUrl(edition, "mississippi/coast"), { size: 150, label: `Code that opens ${edition.name}` });
    const path = code.match(/<path[^>]*d="([^"]{60})/)?.[1];
    if (!path || !html.includes(path)) throw new Error("the sheet's QR is not the one for the region's address");
    for (const key of keys) {
      await open(`#${key}`);
      const shown = await tab.eval(`[...document.querySelectorAll('.sheet')].filter((s) => getComputedStyle(s).display !== 'none').map((s) => s.id)`);
      if (shown.length !== 1 || shown[0] !== key) throw new Error(`#${key}: expected only that sheet in print, saw ${JSON.stringify(shown)}`);
      const { data } = await tab.send("Page.printToPDF", { paperWidth: 8.5, paperHeight: 11, printBackground: true });
      counts[key] = pagesIn(Buffer.from(data, "base64"));
    }
    writeFileSync(new URL("broadside-pages.json", outDir), JSON.stringify(counts, null, 1) + "\n");
    writeFileSync(new URL("broadside-print.png", outDir), await tab.screenshot());
    console.log(`Broadside page counts (Coast, Letter): ${JSON.stringify(counts)}`);
    const over = Object.entries(counts).filter(([, n]) => n > 2);
    if (over.length) throw new Error(`towns past two pages: ${over.map(([k, n]) => `${k} ${n}`).join(", ")}`);
    const none = Object.entries(counts).filter(([, n]) => n < 1);
    if (none.length) throw new Error(`no page counted for ${none.map(([k]) => k).join(", ")}`);
  } finally {
    await chrome.close();
    server.kill();
  }
}
