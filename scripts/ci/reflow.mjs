// Reflow and focus, on the phone: every screen at 150 and 200 percent text on 320 and 390 px wide
// screens must fit with nothing cut off, and keyboard focus must always show, with a ring that
// reaches 3:1 (WCAG 1.4.10 and 1.4.11, 2.4.7). Run by phone.mjs after the tour; each step returns
// what went wrong, as words, and none means it passed.
//
// "Focus kept on a live list" (Send it by text keeps the focus through a refresh) is driven
// by live.mjs, step 11, so it is not repeated here.
import { sleep } from "./chrome.mjs";
import { dayHash, paradeHash, regionHash } from "../../lib/links.mjs";

export const SIZES = [150, 200];
export const WIDTHS = [320, 390];

// What runs off the right edge. `documentElement.scrollWidth` reads 0 under `overflow-x: clip`,
// so the body and every element are measured. An element inside a box that scrolls on purpose
// (overflow-x auto or scroll) is not at fault, and nor is one clipped inside a box that fits.
export const OVERFLOW = `(() => {
  const limit = innerWidth + 1;
  const out = [];
  const body = document.body.scrollWidth;
  if (body > limit) out.push('body is ' + body + 'px wide on a ' + innerWidth + 'px screen');
  const short = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : '');
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.checkVisibility?.({ visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= limit) continue;
    if (getComputedStyle(el).position === 'fixed') continue;
    let excused = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === 'auto' || s.overflowX === 'scroll') { excused = true; break; }
      if ((s.overflowX === 'hidden' || s.overflowX === 'clip') && a.getBoundingClientRect().right <= limit) { excused = true; break; }
    }
    if (!excused) out.push(short(el) + ' ends at ' + Math.round(r.right) + 'px: ' + (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30));
  }
  return out;
})()`;

// The focus ring of the element that has focus: an outline of 2 px or more, or a shadow, and its
// colour against what is under it (ancestor backgrounds blended down to the first solid one).
export const RING = `(() => {
  const rgba = (c) => { const m = c.match(/[0-9.]+/g); if (!m || m.length < 3) return null; const k = c.startsWith('color(') ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : +m[3]]; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const mix = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const surface = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } }
    return layers.reverse().reduce((base, l) => mix(l, base), [255, 255, 255]);
  };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  // An input made see-through over its label (a chip, a bingo cell) shows its ring on the label.
  const host = el.matches('input') ? (el.closest('label') ?? el) : el;
  const hs = getComputedStyle(host);
  const name = el.tagName.toLowerCase() + (el.dataset.action ? '[' + el.dataset.action + ']' : '') + ' "' + (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 24) + '"';
  const width = parseFloat(hs.outlineWidth);
  const outlined = hs.outlineStyle !== 'none' && width >= 2;
  const shadowed = hs.boxShadow !== 'none';
  if (!outlined && !shadowed) return { name, none: true };
  // The ring sits outside the control, on the surface behind it. A ring of two tones passes when one
  // of them reaches 3:1 on that surface.
  const behind = surface(host.parentElement ?? host);
  const tones = [];
  if (outlined) tones.push(mix(rgba(hs.outlineColor), behind));
  for (const c of hs.boxShadow.match(/rgba?\\([^)]*\\)|color\\([^)]*\\)/g) ?? []) tones.push(mix(rgba(c), behind));
  const best = Math.max(0, ...tones.map((c) => ratio(c, behind)));
  return { name, outline: outlined, shadow: shadowed, ratio: Math.round(best * 100) / 100 };
})()`;

// Press Tab through the page, from the top, until focus has left the page or comes back round.
export async function tabThrough(tab, limit = 80) {
  const seen = [];
  await tab.eval(`document.activeElement?.blur?.(); window.scrollTo(0, 0)`);
  for (let i = 0; i < limit; i++) {
    for (const type of ["rawKeyDown", "keyUp"]) {
      await tab.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    }
    await sleep(30);
    const ring = await tab.eval(RING);
    if (!ring) break;
    const id = await tab.eval(`(() => { const e = document.activeElement; if (!e) return ''; e.__tabbed = (e.__tabbed ?? 0) + 1; return e.__tabbed; })()`);
    if (id > 1) break;
    seen.push({ ...ring, i });
  }
  return seen;
}

// `ctx`: { chrome, emulate, origin, data, coastId, routed, perDay } as in tour.mjs.
export async function runReflow(ctx) {
  const { chrome, emulate, origin, data, coastId } = ctx;
  const steps = [];
  const tab = await chrome.newTab();
  const parade = ctx.routed ?? data.events.find((e) => e.region === coastId);
  const day = ctx.busiestDay;
  const regions = Object.values(data.regions).filter((r) => data.events.some((e) => e.region === r.id));
  const pages = [
    ...regions.map((r) => [`the ${r.slug} list`, regionHash(r.slug)]),
    parade && ["a parade page", paradeHash(parade.id)],
    day && ["a day page", dayHash(day)],
    ["Today", "#/today"],
    ["the region picker", "#/regions"],
    ["About", "#/about"],
  ].filter(Boolean);

  const open = async (hash, size, width) => {
    await emulate(tab, { w: width, h: 844, dpr: 1, touch: true });
    await tab.eval(`(document.querySelector('main h1') ?? {}).__old = true; document.documentElement.style.fontSize = ${JSON.stringify(size + "%")}`);
    await tab.send("Page.navigate", { url: origin + hash });
    const shown = await tab.waitFor(`(() => { const h = document.querySelector('main h1'); return !!h && !h.__old; })()`, 15000);
    await tab.eval(`document.documentElement.style.fontSize = ${JSON.stringify(size + "%")}`);
    await sleep(500);
    return shown;
  };

  for (const width of WIDTHS) {
    for (const size of SIZES) {
      await step(steps, `Reflow at ${size} percent text, ${width} px wide: no content runs off the screen`, async () => {
        const out = [];
        for (const [label, hash] of pages) {
          if (!(await open(hash, size, width))) { out.push(`${label} did not show`); continue; }
          const bad = await tab.eval(OVERFLOW);
          if (bad.length) out.push(`${label}: ${bad.slice(0, 3).join("; ")}${bad.length > 3 ? `; and ${bad.length - 3} more` : ""}`);
        }
        return out;
      });
    }
  }

  const focusPages = [["the list", regionHash("coast")], parade && ["a parade page", paradeHash(parade.id)], ["About", "#/about"]].filter(Boolean);
  for (const dark of [false, true]) {
    await step(steps, `Focus, ${dark ? "dark" : "light"}: Tab reaches every control and each shows a ring of 3:1 or more`, async () => {
      const out = [];
      await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
      for (const [label, hash] of focusPages) {
        if (!(await open(hash, 100, 390))) { out.push(`${label} did not show`); continue; }
        await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
        const seen = await tabThrough(tab);
        if (seen.length < 3) out.push(`${label}: Tab reached only ${seen.length} controls`);
        const none = seen.filter((s) => s.none);
        const low = seen.filter((s) => !s.none && s.ratio < 3);
        if (none.length) out.push(`${label}: no focus ring on ${none.length} (${none.slice(0, 3).map((s) => s.name).join(", ")})`);
        if (low.length) out.push(`${label}: ring under 3:1 on ${low.length} (${low.slice(0, 3).map((s) => `${s.name} at ${s.ratio}`).join(", ")})`);
      }
      return out;
    });
  }
  steps.push({ label: "Focus kept on a live list: driven by live.mjs, step 11 (Focus)", problems: [] });

  await tab.close();
  return steps;
}

async function step(steps, label, fn) {
  let problems;
  try { problems = (await fn()).filter(Boolean); } catch (e) { problems = [`threw: ${String(e.message ?? e).split("\n")[0]}`]; }
  steps.push({ label, problems });
}
