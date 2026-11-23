// Offline helpers. Pure and browser-safe: the caller passes in what it read from the browser.

// "ios" for iPhone or iPad Safari in a tab (not the home screen), otherwise null.
export function installHint({ userAgent, standalone }) {
  if (standalone) return null;
  return /\b(iPhone|iPad|iPod)\b/.test(userAgent ?? "") ? "ios" : null;
}

// True when both versions are known and differ.
export function needsReload({ currentVersion, fetchedVersion }) {
  return Boolean(currentVersion) && Boolean(fetchedVersion) && currentVersion !== fetchedVersion;
}
