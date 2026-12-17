// Feature tour: display mode (flag "display"), on a faked parade day with the real backend code
// (scripts/serve-fake-backend.mjs) standing in for the live service. Page on 4216, backend on 8816.
// A TV-sized window opens #/display/mississippi/coast: the ticket, a crowd reading with its count and age, then
// the backend stops and the screen says "No signal since". Also checked: nothing saved (home
// unchanged), only the page's own host and the backend are asked, one live read away from roll time.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { runs } from "../../../lib/occurrences.mjs";
import { flat, readModel } from "../../../lib/data-files.mjs";
import { launch, sleep } from "../chrome.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const dist = resolve(root, "dist");
const PAGE_PORT = 4216;
const BACK_PORT = 8816;
const PARADE = "gcca";
const SLUG = "mississippi/coast";
const SEASON = "2027";
const MIN = 60000;
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".svg": "image/svg+xml" };

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export async function run(build) {
  const edition = JSON.parse(readFileSync(join(dist, "data", "edition.json"), "utf8"));
  const series = flat(readModel(root)).events.find((e) => e.id === PARADE);
  const occ = runs(series, SEASON)[0];
  const [h, m] = (occ.time ?? series.usualTime ?? "13:00").split(":").map(Number);
  const start = h * 60 + m;
  const live = `http://127.0.0.1:${BACK_PORT}`;
  const origin = `http://localhost:${PAGE_PORT}`;

  // The page server: dist/ as built, with "live" pointing at the stand-in backend.
  const page = createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch { res.writeHead(400).end(); return; }
    if (rel.endsWith("/")) rel += "index.html";
    const headers = (file) => ({ "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    if (rel === "/data/edition.json") { res.writeHead(200, headers(rel)).end(JSON.stringify({ ...edition, live })); return; }
    const file = resolve(join(dist, rel));
    if (!file.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
    try { res.writeHead(200, headers(file)).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  let backend = null;
  let chrome = null;
  try {
    await new Promise((ok, no) => { page.once("error", no); page.listen(PAGE_PORT, "127.0.0.1", ok); });
    backend = spawn(process.execPath, ["scripts/serve-fake-backend.mjs", String(BACK_PORT), origin], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise((ok, no) => {
      backend.stdout.on("data", (d) => { if (/fake backend on/.test(String(d))) ok(); });
      backend.on("exit", (code) => no(new Error(`backend exited (${code})`)));
      setTimeout(() => no(new Error("backend did not start")), 8000);
    });
    const back = async (path, body) => {
      const res = await fetch(`${live}${path}`, body ? { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) } : {});
      return { status: res.status, text: await res.text() };
    };

    chrome = await launch();
    const tab = await chrome.newTab();
    const asked = [];
    tab.on("Network.requestWillBeSent", (p) => asked.push({ at: Date.now(), url: p.request.url }));
    await tab.send("Network.enable");
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await tab.send("Network.setBypassServiceWorker", { bypass: true });
    // The page's clock, moved to the parade's date in Central time and still ticking.
    let clockScript = null;
    const setClock = async (local) => {
      const offset = Date.parse(`${local}:00-06:00`) - Date.now();
      if (clockScript) await tab.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScript });
      ({ identifier: clockScript } = await tab.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => { const R = Date; globalThis.__mamboClockOffset = ${offset};
          class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + globalThis.__mamboClockOffset); } static now() { return R.now() + globalThis.__mamboClockOffset; } }
          globalThis.Date = D; })();`,
      }));
      await back(`/day/${local}`);
    };
    const text = (sel) => tab.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`);
    const waitText = async (sel, re, ms = 12000) => {
      const got = await tab.waitFor(`(() => { const t = document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ') ?? ''; return ${re}.test(t) && t.trim(); })()`, ms);
      if (!got) throw new Error(`${sel}: expected ${re}, saw "${await text(sel)}"`);
      return got;
    };
    const liveReads = (from = 0) => asked.slice(from).filter((r) => r.url.startsWith(`${live}/v1/live?`));
    let loads = 0;
    const open = async () => {
      await tab.send("Page.navigate", { url: `${origin}/?load=${++loads}#/display/${SLUG}` });
      await waitText("[data-display] h1", /\S/, 20000);
    };

    // Away from roll time: three hours before the start, one live read per run on open and then none.
    await setClock(`${occ.date}T${hhmm(Math.max(0, start - 180))}`);
    const before = asked.length;
    await open();
    await sleep(3000);
    const away = liveReads(before);
    const perRun = away.reduce((n, r) => ({ ...n, [r.url]: (n[r.url] ?? 0) + 1 }), {});
    if (away.length === 0 || Object.values(perRun).some((n) => n !== 1)) throw new Error(`away from roll time: expected one live read per run, saw ${JSON.stringify(perRun)}`);

    // Near roll time: 30 minutes after the start, two agreeing reports 0.9 and 1.0 miles along.
    await setClock(`${occ.date}T${hhmm(start + 30)}`);
    for (const miles of [0.9, 1.0]) {
      const sent = await back("/v1/sighting", { o: occ.key, what: "front", miles });
      if (sent.status !== 201) throw new Error(`seeding a report: ${sent.status} ${sent.text}`);
    }
    const nearFrom = asked.length;
    await open();
    await waitText(`[data-run="${occ.key}"] h2`, /\S/);
    await waitText(`[data-run="${occ.key}"] [data-reading]`, /^Front about .* along, 2 reports, (.* ago|just now)\.$/);
    const poll = JSON.parse((await back(`/v1/live?o=${encodeURIComponent(occ.key)}`)).text).poll;
    const reading = await text(`[data-run="${occ.key}"] [data-reading]`);
    if (!/Check the source on the day\./.test(await text("[data-display]"))) throw new Error("the screen lost its check-the-source line");
    if (!(await tab.eval(`document.documentElement.classList.contains("display-mode")`))) throw new Error("display-mode is not on the page");
    if (await tab.eval(`document.querySelector("header, nav.tabs, #tabs") && getComputedStyle(document.querySelector("header, nav.tabs, #tabs")).display !== "none"`)) throw new Error("the header or tab bar still shows");
    mkdirSync(join(root, "ci-out", "tours"), { recursive: true });
    writeFileSync(join(root, "ci-out", "tours", "display.png"), Buffer.from((await tab.send("Page.captureScreenshot", { format: "png" })).data, "base64"));

    // A region reached by a link saves nothing: home is unchanged.
    const saved = await tab.eval(`Object.keys(localStorage).filter((k) => /region/.test(k))`);
    if (saved.length) throw new Error(`the display saved ${saved.join(", ")}`);
    // Only the page's own host and the backend were asked.
    const strangers = [...new Set(asked.slice(nearFrom).map((r) => new URL(r.url).origin))].filter((o) => o !== origin && o !== live && o !== "null" && !o.startsWith("data:"));
    if (strangers.length) throw new Error(`asked another host: ${strangers.join(", ")}`);

    // The backend stops; the next read fails and the screen says so, and keeps the last reading.
    backend.kill();
    await new Promise((r) => backend.once("exit", r));
    backend = null;
    await tab.eval(`globalThis.__mamboClockOffset += ${5 * MIN}; document.dispatchEvent(new Event("visibilitychange"))`);
    await waitText("[data-no-signal]", /^No signal since \d{1,2}:\d{2} (am|pm)\. Showing what was last read\.$/);
    await waitText(`[data-run="${occ.key}"] [data-reading]`, /^Front about .* along, 2 reports, /);
    // The refused connections are the stopped backend; anything else is a page error.
    const errors = tab.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e));
    if (errors.length) throw new Error(`console errors: ${errors.slice(0, 2).join(" | ")}`);
    const lock = await tab.eval(`"wakeLock" in navigator`);
    console.log(`display tour: away from roll time ${away.length} live read(s), one per run; near roll time the backend asked for ${poll} s between reads; reading "${reading}"; wake lock in this Chrome: ${lock}; build flags ${Object.keys(build?.flags ?? {}).length}`);
  } finally {
    await chrome?.close?.();
    backend?.kill();
    page.closeAllConnections?.();
    await new Promise((r) => page.close(r));
  }
}
