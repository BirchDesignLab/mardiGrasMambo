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

// What runs off the right edge. The body and every element are measured, fixed ones too (the tab bar
// and the status line are where large text overflows first). Only an element inside a box that scrolls
// on purpose (overflow-x auto or scroll) is excused: content cut off by a hidden or clipped box is lost
// to the reader (WCAG 1.4.10), so it counts.
// `width` is the screen's width as asked for, not innerWidth: a phone-sized window widens itself to fit what
// overflows, so innerWidth would move out of the way of the thing it is meant to catch.
export const overflowScript = (width) => `(() => {
  const limit = ${width} + 1;
  const out = [];
  const body = document.body.scrollWidth;
  if (body > limit) out.push('body is ' + body + 'px wide on a ${width}px screen');
  const short = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : '');
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.checkVisibility?.({ visibilityProperty: true })) continue;
    if (el.ownerSVGElement) continue; // a drawing is its frame: what is drawn past the frame's edge is the art's own crop
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= limit) continue;
    let excused = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === 'auto' || s.overflowX === 'scroll') { excused = true; break; }
    }
    if (!excused) out.push(short(el) + ' ends at ' + Math.round(r.right) + 'px: ' + (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30));
  }
  // The page is wider than the screen but no element's box says so (text or a decoration spilling out):
  // name the elements that, hidden, bring it back.
  if (body > limit && out.length === 1) {
    const widens = [];
    for (const el of document.body.querySelectorAll('*')) {
      const shown = el.style.display;
      el.style.display = 'none';
      if (document.body.scrollWidth <= limit) widens.push(el);
      el.style.display = shown;
    }
    // The innermost ones: a box that holds one of these is not itself the cause.
    for (const el of widens.filter((e) => !widens.some((o) => o !== e && e.contains(o))).slice(0, 3)) {
      out.push(short(el) + ' makes the page wider: ' + (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30));
    }
  }
  return out;
})()`;

// The focus ring of the element that has focus. Only what focus adds counts: the control is blurred,
// its outline and shadows are read at rest, and it is focused again. A ring is an outline of 2 px or
// more that rest does not have, or a shadow that rest does not have; a hard shadow every control
// wears at rest is not a ring. Its color is measured against what is under it (ancestor backgrounds
// blended down to the first solid one).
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
  const split = (v) => { const out = []; let depth = 0, from = 0; for (let i = 0; i < v.length; i++) { if (v[i] === '(') depth++; else if (v[i] === ')') depth--; else if (v[i] === ',' && !depth) { out.push(v.slice(from, i).trim()); from = i + 1; } } out.push(v.slice(from).trim()); return out; };
  const look = (cs) => ({ off: parseFloat(cs.outlineOffset), ow: parseFloat(cs.outlineWidth), os: cs.outlineStyle, oc: cs.outlineColor, shadows: cs.boxShadow === 'none' ? [] : split(cs.boxShadow) });
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  // An input made see-through over its label (a chip, a bingo cell) shows its ring on the label.
  const host = el.matches('input') ? (el.closest('label') ?? el) : el;
  const name = el.tagName.toLowerCase() + (el.dataset.action ? '[' + el.dataset.action + ']' : '') + ' "' + (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 24) + '"';
  const focused = look(getComputedStyle(host));
  el.blur();
  const rest = look(getComputedStyle(host));
  el.focus({ preventScroll: true, focusVisible: true });
  const outlined = focused.os !== 'none' && focused.ow >= 2 && (rest.os === 'none' || rest.ow !== focused.ow || rest.oc !== focused.oc);
  const added = focused.shadows.filter((s) => !rest.shadows.includes(s));
  if (!outlined && !added.length) return { name, none: true };
  // The ring sits outside the control, on the surface behind it. A ring of two tones passes when one
  // of them reaches 3:1 on that surface.
  const behind = surface(host.parentElement ?? host);
  // The calendar's cells touch, so an outline drawn outside one lies over its neighbors, not over the parent: the surface under
  // it is read on each side, at the near edge, middle and far edge of the ring, and the worst counts.
  // A shadow of the control that spreads that far (the paper line) is the surface there instead.
  const spreads = added.map((sh) => { const c = sh.match(/rgba?\([^)]*\)|color\([^)]*\)/); const n = sh.replace(c ? c[0] : '', '').match(/-?[0-9.]+px/g) ?? []; return c && n.length >= 4 && parseFloat(n[0]) === 0 && parseFloat(n[1]) === 0 && parseFloat(n[2]) === 0 ? { c: rgba(c[0]), spread: parseFloat(n[3]) } : null; }).filter(Boolean);
  const unders = [behind];
  if (outlined && focused.off >= 0 && host.closest('.cal-grid')) {
    const r = host.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    for (const d of [focused.off + 0.5, focused.off + focused.ow / 2, focused.off + focused.ow - 0.5]) {
      for (const [x, y] of [[r.left - d, cy], [r.right + d, cy], [cx, r.top - d], [cx, r.bottom + d]]) {
        const u = document.elementFromPoint(x, y);
        if (!u || u === host || host.contains(u)) continue;
        const cover = spreads.find((s) => s.spread >= d);
        unders.push(cover ? mix(cover.c, surface(u)) : surface(u));
      }
    }
  }
  // Where the surface is read on each side, the outline alone is the ring; elsewhere a shadow tone may pass it.
  const best = Math.min(...unders.map((under) => {
    const tones = [];
    if (outlined) tones.push(mix(rgba(focused.oc), under));
    if (!outlined || unders.length === 1) for (const sh of added) { const c = sh.match(/rgba?\([^)]*\)|color\([^)]*\)/); if (c) tones.push(mix(rgba(c[0]), under)); }
    return Math.max(0, ...tones.map((c) => ratio(c, under)));
  }));
  return { name, outline: outlined, shadow: added.length > 0, ratio: Math.round(best * 100) / 100 };
})()`;

// Press Tab through the page, from the top, until focus has left the page or comes back round.
// `seen.truncated` is true when the press limit ended the walk, so a long page cannot go unchecked in silence.
export async function tabThrough(tab, limit = 150) {
  const seen = [];
  seen.truncated = false;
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
    if (i === limit - 1) seen.truncated = true;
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
    ...regions.map((r) => [`the ${r.slug} list`, regionHash(r.path)]),
    parade && ["a parade page", paradeHash(parade.id)],
    day && ["a day page", dayHash(day)],
    ["Today", "#/today"],
    ["the region picker", "#/regions"],
    ["About", "#/about"],
  ].filter(Boolean);

  const open = async (hash, size, width) => {
    // Not a mobile emulation: that widens the window to fit overflow and would hide it.
    await emulate(tab, { w: width, h: 844, dpr: 1, touch: false });
    await tab.eval(`(document.querySelector('main h1') ?? {}).__old = true; document.documentElement.style.fontSize = ${JSON.stringify(size + "%")}`);
    await tab.send("Page.navigate", { url: origin + hash });
    const shown = await tab.waitFor(`(() => { const h = document.querySelector('main h1'); return !!h && !h.__old; })()`, 15000);
    await tab.eval(`document.documentElement.style.fontSize = ${JSON.stringify(size + "%")}`);
    await tab.send("Page.bringToFront"); // a tab behind another draws no frames
    // Settled: fonts loaded, and two frames drawn, so a font swap cannot move widths after the measure.
    await tab.eval(`document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))`);
    return shown;
  };

  for (const width of WIDTHS) {
    for (const size of SIZES) {
      await step(steps, `Reflow at ${size} percent text, ${width} px wide: no content runs off the screen`, async () => {
        const out = [];
        for (const [label, hash] of pages) {
          if (!(await open(hash, size, width))) { out.push(`${label} did not show`); continue; }
          const bad = await tab.eval(overflowScript(width));
          if (bad.length) out.push(`${label}: ${bad.slice(0, 3).join("; ")}${bad.length > 3 ? `; and ${bad.length - 3} more` : ""}`);
        }
        return out;
      });
    }
  }

  const focusPages = [["the list", regionHash("mississippi/coast")], parade && ["a parade page", paradeHash(parade.id)], ["About", "#/about"]].filter(Boolean);
  for (const dark of [false, true]) {
    await step(steps, `Focus, ${dark ? "dark" : "light"}: Tab reaches every control and each shows a ring of 3:1 or more`, async () => {
      const out = [];
      await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
      for (const [label, hash] of focusPages) {
        if (!(await open(hash, 100, 390))) { out.push(`${label} did not show`); continue; }
        await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
        const seen = await tabThrough(tab);
        if (seen.length < 3) out.push(`${label}: Tab reached only ${seen.length} controls`);
        if (seen.truncated) out.push(`${label}: Tab was still moving after ${seen.length} presses, so later controls were not checked`);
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
