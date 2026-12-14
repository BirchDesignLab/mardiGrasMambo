// The tour: the flows on a phone that no other browser job drives, one step each, on the phone viewport.
// phone.mjs runs it on a second address of this machine (127.0.0.1), so what it saves reaches nothing
// the no-signal walk uses. Each step returns what went wrong, as words; none means it passed.
//
// Steps already driven elsewhere are not repeated; the list of who covers what is COVERED_ELSEWHERE:
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sleep, tap } from "./chrome.mjs";
import { regionHash } from "../../lib/links.mjs";

export const COVERED_ELSEWHERE = [
  ["Theme switch: tap, data-theme flips, a reload keeps it", "phone.mjs, tools: the light and dark switch"],
  ["Parked spot: save, walk away, the page points back with a distance", "phone.mjs, tools: Where I parked (a faked walk of about 1,800 feet)"],
  ["Update bar appears on a newer version and Switch now takes over", "live.mjs (the update bar on a newer build.json) and offline-drill.mjs (The update)"],
  ["Saving a region for no signal, and the ready check", "phone.mjs, no signal; offline-drill.mjs"],
];

const text = (selector) => `document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() ?? ''`;
const LIST_ROWS = `document.querySelectorAll('ol.parades li').length`;
const FIRST_ROW = `(document.querySelector('ol.parades li')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;

// `ctx`: { chrome, emulate, device, origin (with a trailing slash), data, coastId, routed, routePoint, save }
export async function runTour(ctx) {
  const { chrome, emulate, device, origin, data, coastId, routed, routePoint } = ctx;
  const steps = [];
  const tab = await chrome.newTab();
  await emulate(tab, device);
  const go = async (hash, ready, ms = 15000) => {
    await tab.send("Page.navigate", { url: origin + hash });
    return tab.waitFor(ready, ms);
  };
  const step = async (label, fn) => {
    let problems;
    try { problems = (await fn()).filter(Boolean); } catch (e) { problems = [`threw: ${String(e.message ?? e).split("\n")[0]}`]; }
    steps.push({ label, problems });
    return problems.length === 0;
  };
  await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: origin.slice(0, -1) }).catch(() => {});
  await go("", `${LIST_ROWS} || document.querySelector('a.region-pick')`);
  await tab.eval(`localStorage.clear()`);

  const home = () => tab.eval(`localStorage.getItem('mambo-region')`);
  const other = Object.values(data.regions).find((r) => r.slug !== "coast" && data.events.some((e) => e.region === r.id));

  await step("Region switch: picker, Coast, New Orleans; the heading and first row change; home moves only on a pick", async () => {
    const out = [];
    if (!other) return ["no second region with parades to switch to"];
    const card = (slug) => `a.region-pick[href="${regionHash(slug)}"]`;
    const heading = () => tab.eval(text("main h1"));
    if (!(await go("#/regions", `!!document.querySelector(${JSON.stringify(card("coast"))})`))) return ["the picker did not show"];
    if (await home()) out.push("a home region was saved before any pick");
    await tap(tab, card("coast"), true);
    if (!(await tab.waitFor(LIST_ROWS, 15000))) return ["picking the Coast did not show its list"];
    const coast = { h1: await heading(), row: await tab.eval(FIRST_ROW) };
    if (!String(await home()).includes(coastId)) out.push("picking the Coast did not save it as home");
    await tap(tab, "[data-region-bar]", true);
    await tab.waitFor(`!!document.querySelector(${JSON.stringify(card(other.slug))})`, 8000);
    await tap(tab, card(other.slug), true);
    const changed = await tab.waitFor(`${LIST_ROWS} && ${FIRST_ROW} !== ${JSON.stringify(coast.row)}`, 15000);
    const nola = { h1: await heading(), row: await tab.eval(FIRST_ROW) };
    if (!changed) out.push(`the first row did not change after switching to ${other.name}`);
    if (nola.h1 === coast.h1) out.push(`the list heading did not change (${nola.h1})`);
    if (!String(await home()).includes(other.id)) out.push(`picking ${other.name} did not save it as home`);
    // A region reached by a link changes nothing that is saved (contracts, section 7).
    await go(regionHash("coast"), `${LIST_ROWS} && ${FIRST_ROW} === ${JSON.stringify(coast.row)}`);
    if (!String(await home()).includes(other.id)) out.push("a region reached by a link changed the saved home");
    if (!(await tab.eval(`!!document.querySelector('[data-action="keep-region"]')`))) out.push("a region reached by a link did not offer to keep it");
    return out;
  });

  await step("Filter toggle: open the control, pick a tag, the row count drops, clear it, the count returns", async () => {
    if (!(await go(regionHash("coast"), LIST_ROWS))) return ["the Coast list did not show"];
    const before = await tab.eval(LIST_ROWS);
    await tap(tab, "details.filter-box summary", true);
    if (!(await tab.waitFor(`document.querySelector('details.filter-box')?.open`, 4000))) return ["the filter control did not open"];
    const tags = await tab.eval(`[...document.querySelectorAll('.filters input[name="tag"]')].map((el) => el.value)`);
    const out = [];
    for (const tag of tags) {
      const box = `.filters input[name="tag"][value=${JSON.stringify(tag)}]`;
      await tap(tab, box, true);
      await tab.waitFor(`document.querySelector(${JSON.stringify(box)})?.checked`, 3000);
      const after = await tab.eval(LIST_ROWS);
      const isOn = await tab.eval(`/\\b1 on\\b/.test(document.querySelector('details.filter-box summary')?.textContent ?? '')`);
      if (after < before) {
        if (!isOn) out.push("the filter did not say it was on");
        await tap(tab, box, true);
        const back = await tab.waitFor(`${LIST_ROWS} === ${before}`, 4000);
        if (!back) out.push(`clearing the tag left ${await tab.eval(LIST_ROWS)} rows, not ${before}`);
        return out;
      }
      await tap(tab, box, true);
      await tab.waitFor(`${LIST_ROWS} === ${before}`, 4000);
    }
    return [`no tag of ${tags.length} dropped the row count from ${before}`];
  });

  await step("How far along: a faked position on the route says how far along the route", async () => {
    if (!routed) return ["no Coast parade with a route"];
    const [lon, lat] = routePoint;
    await tab.send("Emulation.setGeolocationOverride", { latitude: lat, longitude: lon, accuracy: 8 });
    if (!(await go(`#/p/${routed.id}`, `document.querySelector('[data-action="how-far"]')`))) return ["the parade page has no How far along button"];
    await tap(tab, `[data-action="how-far"]`, true);
    const said = await tab.waitFor(`(() => { const t = ${text("[data-along-note]")}; return /along the route|start of the route|end of the route/.test(t) && t; })()`, 8000);
    return [!said && "the page did not say where along the route the position is"];
  });

  await step("Calendar file: Add to calendar downloads a file that starts BEGIN:VCALENDAR and names the parade", async () => {
    if (!routed) return ["no Coast parade to add"];
    const dir = join(tmpdir(), "mambo-dl-sw-a");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    try {
      await tab.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, eventsEnabled: false });
      if (!(await go(`#/p/${routed.id}`, `document.querySelector('[data-action="calendar"]')`))) return ["the parade page has no Add to calendar button"];
      await tap(tab, `[data-action="calendar"]`, true);
      let file = null;
      for (const until = Date.now() + 8000; !file && Date.now() < until; await sleep(250)) file = readdirSync(dir).find((f) => f.endsWith(".ics")) ?? null;
      if (!file) return ["tapping Add to calendar saved no .ics file"];
      await sleep(300);
      const body = readFileSync(join(dir, file), "utf8").replace(/\r?\n[ \t]/g, "");
      return [!body.startsWith("BEGIN:VCALENDAR") && "the file does not start with BEGIN:VCALENDAR", !body.includes(routed.name) && `the file does not name ${routed.name}`];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await step("Window sign: the sign view shows the parade's name and a QR image", async () => {
    if (!routed) return ["no Coast parade with a route"];
    const [lon, lat] = routePoint;
    await tab.send("Emulation.setGeolocationOverride", { latitude: lat, longitude: lon, accuracy: 8 });
    if (!(await go(`#/p/${routed.id}`, `document.querySelector('[data-action="make-sign"]')`))) return ["the parade page has no window sign button"];
    await tap(tab, `[data-action="make-sign"]`, true);
    if (!(await tab.waitFor(`document.querySelector('section.sign .sign-sheet h1')`, 8000))) return ["tapping the window sign button did not open the sign"];
    return [
      (await tab.eval(text(".sign-sheet h1"))) !== routed.name && "the sign does not carry the parade's name",
      !(await tab.eval(`!!document.querySelector('.sign-code svg')`)) && "the sign has no QR image",
    ];
  });

  await step("A list that cannot load says so, with no blank page", async () => {
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      const get = window.fetch;
      window.fetch = (url, ...args) => /regions\.json/.test(String(url)) ? Promise.reject(new Error("no signal")) : get(url, ...args);
    ` });
    const said = await go("", `/Could not load the parade list/.test(document.querySelector('main')?.textContent ?? document.body.textContent)`, 10000);
    return [!said && "a list that failed to load left no words on the page"];
  });

  problemsFrom(tab, steps);
  await tab.close();
  return steps;
}

function problemsFrom(tab, steps) {
  const errors = tab.errors.filter((e) => !/Failed to load resource/.test(e));
  if (errors.length) steps.push({ label: "No console errors during the tour", problems: errors.map((e) => `console: ${e}`) });
}
