// Draws the preview pictures (lib/previews.mjs jobs) with the repo's headless Chrome, from file://,
// within a budget, and keeps what it drew in .cache/previews so an unchanged picture is copied.
// MAMBO_PREVIEWS: auto (default; no Chrome means no pictures, said plainly), off, required (no Chrome,
// a failed job or a picture over budget fails the build).
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findChrome, launch } from "./ci/chrome.mjs";
import { FONT_CSS, FONT_FILES } from "../lib/build-site.mjs";

export const BUDGET = { perPicture: 200 * 1024, total: 25 * 1024 * 1024, seconds: 120 };
export const MODES = ["auto", "off", "required"];
const SIZE = { width: 1200, height: 630 };
const EXT = "png";
const defaultCache = fileURLToPath(new URL("../.cache/previews/", import.meta.url));

export const previewMode = (value) => {
  const mode = value || "auto";
  if (!MODES.includes(mode)) throw new Error(`MAMBO_PREVIEWS is ${JSON.stringify(mode)}: use auto, off or required`);
  return mode;
};

// The same picture needs the same html and the same bytes of everything it is drawn with (the stylesheet,
// the fonts, the frame size, the format), and nothing else.
export const cacheKey = (html, cssBytes) =>
  createHash("sha256").update(String(html.length)).update(":").update(html).update(cssBytes).digest("hex");

// `sizes` is path -> bytes; returns one sentence per problem.
export function checkBudget(sizes, seconds = 0) {
  const problems = [];
  let total = 0;
  for (const [path, size] of Object.entries(sizes)) {
    total += size;
    if (size > BUDGET.perPicture) problems.push(`${path} is ${Math.round(size / 1024)} KB, over the ${BUDGET.perPicture / 1024} KB limit for one picture`);
  }
  if (total > BUDGET.total) problems.push(`the pictures together are ${(total / 1048576).toFixed(1)} MB, over the ${BUDGET.total / 1048576} MB limit`);
  if (seconds > BUDGET.seconds) problems.push(`drawing took ${seconds.toFixed(0)} s, over the ${BUDGET.seconds} s limit`);
  return problems;
}

const LINK = /<link rel="stylesheet" href="[^"]*">/;
const LOCAL_LINK = '<link rel="stylesheet" href="app.css">';

// The job's html with its stylesheet link pointed at the copy beside it. A page that does not have the
// link (lib/previews.mjs changed its frame) would draw with some other stylesheet: that is a failed job.
function localize(html) {
  if (!LINK.test(html)) throw new Error("the page has no stylesheet link to point at the copied app.css");
  return html.replace(LINK, LOCAL_LINK);
}

// jobs: [{ path, html }]. Returns path -> bytes, and marks `job.cached` on those copied from the cache.
export async function drawPreviews(jobs, { mode, cssFile, fontDir, cacheDir = defaultCache, chrome = { find: findChrome, launch }, log = console.log }) {
  mode = previewMode(mode);
  if (mode === "off") return {};
  const fail = (message) => { throw new Error(message); };
  const exe = chrome.find();
  if (!exe) {
    if (mode === "required") fail("MAMBO_PREVIEWS=required but no Chrome was found; set CHROME to its path");
    log("previews: no Chrome found, built without pictures (pages use the site picture, or none)");
    return {};
  }
  const work = mkdtempSync(join(tmpdir(), "mambo-previews-"));
  try {
    // The stylesheet as the built site will have it: the app's rules, then the two fonts when both are there.
    const fontFile = (p) => join(fontDir ?? "", p.slice("fonts/".length));
    const hasFonts = Boolean(fontDir) && FONT_FILES.every((p) => existsSync(fontFile(p)));
    let css = readFileSync(cssFile);
    // What a picture depends on besides its html: the stylesheet, the font files, the frame size and the format.
    const keyed = [Buffer.from(JSON.stringify([SIZE, EXT, hasFonts]))];
    if (hasFonts) {
      mkdirSync(join(work, "fonts"));
      for (const p of FONT_FILES) {
        copyFileSync(fontFile(p), join(work, p));
        keyed.push(readFileSync(fontFile(p)));
      }
      css = Buffer.from(css.toString().replace(/\n*$/, "\n") + FONT_CSS);
    }
    writeFileSync(join(work, "app.css"), css);
    mkdirSync(cacheDir, { recursive: true });

    const started = Date.now();
    const out = {};
    const failed = [];
    let tab, browser, startError;
    // Starting the browser is its own step: a failure here is the browser's, a failure in draw() is one picture's.
    const start = async () => {
      browser = await chrome.launch();
      tab = await browser.newTab();
      await tab.send("Emulation.setDeviceMetricsOverride", { ...SIZE, deviceScaleFactor: 1, mobile: false });
    };
    const draw = async (html, file) => {
      writeFileSync(file, html);
      const nav = await tab.send("Page.navigate", { url: pathToFileURL(file).href });
      if (nav?.errorText) fail(`the page did not open: ${nav.errorText}`);
      // The previous job's page is also complete, so ask about this job's own file.
      const mine = `location.pathname.endsWith(${JSON.stringify("/" + basename(file))}) && document.readyState === 'complete'`;
      if (!(await tab.waitFor(mine, 20000))) fail("the page did not finish loading");
      await tab.eval("document.fonts.ready.then(() => true)");
      return tab.screenshot({ format: EXT });
    };
    try {
      for (const [i, job] of jobs.entries()) {
        let html;
        try {
          html = localize(job.html);
        } catch (error) {
          failed.push(`${job.path}: ${error.message}`);
          continue;
        }
        const cached = join(cacheDir, `${cacheKey(html, Buffer.concat([css, ...keyed]))}.${EXT}`);
        if (existsSync(cached)) {
          out[job.path] = readFileSync(cached);
          job.cached = true;
          continue;
        }
        if (startError) continue;
        if (!tab) {
          try {
            await start();
          } catch (error) {
            // A browser that will not start fails the whole run once, not once per picture.
            startError = error;
            continue;
          }
        }
        try {
          const bytes = await draw(html, join(work, `job-${i}.html`));
          writeFileSync(cached, bytes);
          out[job.path] = bytes;
        } catch (error) {
          failed.push(`${job.path}: ${error.message}`);
        }
      }
    } finally {
      await tab?.close();
      await browser?.close();
    }
    const seconds = (Date.now() - started) / 1000;
    if (startError) {
      if (mode === "required") fail(`the browser would not start: ${startError.message}`);
      log(`previews: the browser would not start (${startError.message}), pictures not drawn`);
    }
    if (failed.length) {
      if (mode === "required") fail(`previews failed (${failed.length}): ${failed.join("; ")}`);
      for (const f of failed) log(`previews: not drawn, ${f}`);
    }
    const sizes = Object.fromEntries(Object.entries(out).map(([p, b]) => [p, b.length]));
    const over = checkBudget(sizes, jobs.some((j) => !j.cached) ? seconds : 0);
    if (over.length) {
      if (mode === "required") fail(`previews over budget: ${over.join("; ")}`);
      for (const o of over) log(`previews: warning, ${o}`);
    }
    const names = Object.keys(sizes);
    if (names.length) {
      const total = names.reduce((n, p) => n + sizes[p], 0);
      const largest = names.reduce((a, b) => (sizes[b] > sizes[a] ? b : a));
      log(`preview pictures: ${names.length}, ${(total / 1048576).toFixed(1)} MB, largest ${largest} ${Math.round(sizes[largest] / 1024)} KB, drawn in ${seconds.toFixed(1)} s`);
    }
    return out;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
