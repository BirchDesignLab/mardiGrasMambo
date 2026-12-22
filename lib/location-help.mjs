// The one help panel for a refused or unavailable position, and the line on why we ask. Pure and
// browser-safe. A page cannot turn the phone's Location on and cannot make the phone ask again once
// the person has refused: only the person can, in settings. So the page says which steps to take on
// this phone, then asks again by itself when the person comes back (site/location-help.mjs).

export const LOCATION_WHY = "To save where you parked and point you back. Your position stays on this phone.";

// "ios", "android" or "other" (a desktop, or a phone that does not say: both lists are shown).
export function platformOf(userAgent = "", touchPoints = 0) {
  const ua = String(userAgent);
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

// A refusal is the person's "no" (code 1) or a phone with Location off (code 2): iPhone says the
// first, Android often the second, so both get one panel. A timeout (3) is the phone not answering
// yet: it gets the same panel with a "still looking" line, since Location may be off there too.
export const isRefusal = (err) => err?.code === 1 || err?.code === 2;
export const isSlow = (err) => err?.code === 3;
export const isNoFix = (err) => isRefusal(err) || isSlow(err);

const IOS = [
  "Open Settings, then Privacy &amp; Security, then Location Services, and turn Location Services on.",
  "In the same list, tap Safari Websites and choose While Using the App.",
  "Back in Safari, tap the aA button in the address bar, then Website Settings, then Location, then Allow.",
];
const ANDROID = [
  "Swipe down from the top of the screen and turn Location on.",
  "In Chrome, tap the lock icon in the address bar, then Permissions, then Location, then Allow.",
];

const list = (steps) => `<ol>${steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;

// canPin: the map can take a tapped spot (issue 250), so the car can still be saved without location.
export function locationHelp({ platform = "other", canPin = false, slow = false, bare = false } = {}) {
  const parts = bare ? [] : slow
    ? [`<h3>Still looking for your position</h3>`, `<p>Your phone has not answered yet. Try again in the open. If Location is off, only you can turn it on, in your phone's settings. ${LOCATION_WHY}</p>`]
    : [`<h3>Location is off for this page</h3>`, `<p>Only you can turn it on, in your phone's settings. ${LOCATION_WHY}</p>`];
  if (platform !== "android") parts.push(`${platform === "other" ? "<p>On an iPhone:</p>" : ""}${list(IOS)}`);
  if (platform !== "ios") parts.push(`${platform === "other" ? "<p>On an Android phone:</p>" : ""}${list(ANDROID)}`);
  if (bare) return parts.join("");
  parts.push(
    `<div class="actions"><button type="button" data-action="locate-retry">Try again</button></div>`,
    `<p class="credit">${canPin ? "You can still pin your car on the map by hand." : "The route and its streets still work without it."} This page tries again when you come back from settings.</p>`,
  );
  return `<div class="warn" role="alert" data-loc-help><div class="loc-help">${parts.join("")}</div></div>`;
}
