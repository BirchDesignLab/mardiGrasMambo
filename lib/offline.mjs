// Offline helpers. Pure and browser-safe: the caller passes in what it read from the browser.

// Other browsers and in-app browsers on an iPhone name themselves in the user agent; only Safari
// itself can add a page to the Home Screen the way the hint describes.
const NOT_SAFARI = /\b(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|FBAN|FBAV|Instagram|Line)\b/;

// "ios" for Safari on an iPhone or iPad in a tab (not the home screen), otherwise null.
// A recent iPad calls itself a Macintosh, so it is told apart by having a touch screen:
// `touchPoints` is navigator.maxTouchPoints.
export function installHint({ userAgent, standalone, touchPoints = 0 }) {
  if (standalone) return null;
  const ua = userAgent ?? "";
  const iDevice = /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && touchPoints > 1);
  if (!iDevice || !/\bSafari\//.test(ua) || NOT_SAFARI.test(ua)) return null;
  return "ios";
}

// True when both versions are known and differ.
export function needsReload({ currentVersion, fetchedVersion }) {
  return Boolean(currentVersion) && Boolean(fetchedVersion) && currentVersion !== fetchedVersion;
}
