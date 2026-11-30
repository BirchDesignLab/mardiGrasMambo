// Text contrast on the built page, measured in the browser: every visible element with text of its
// own, its colour against the background actually under it (ancestor backgrounds blended down to
// the first solid one). WCAG 2 AA: 4.5:1, or 3:1 for large text (24px, or 18.66px bold).
// Hidden text, decoration (aria-hidden), disabled controls and the map's drawn labels are skipped.
// Used by scripts/ci/phone.mjs; evaluate CONTRAST in a page to get the list of failures.
export const CONTRAST = `(() => {
  // rgb()/rgba() give 0 to 255; color(srgb ...), which color-mix() computes to, gives 0 to 1.
  const rgba = (c) => {
    const m = c.match(/[0-9.]+/g);
    if (!m || m.length < 3) return null;
    const k = c.startsWith('color(') ? 255 : 1;
    return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : +m[3]];
  };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const mix = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const under = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    return layers.reverse().reduce((base, l) => mix(l, base), [255, 255, 255]);
  };
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) || el.closest('[aria-hidden=true], .sr, [disabled], script, style, noscript')) continue;
    const s = getComputedStyle(el);
    const bg = under(el);
    const fg = mix(rgba(s.color), bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(s.fontSize);
    const need = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need) out.push({ text: el.textContent.trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, need, color: s.color });
  }
  return out;
})()`;
