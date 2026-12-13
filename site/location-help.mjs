// The help panel for a position the phone will not give, for the pages that have no view of their
// own for it (the how-far note, the sighting and report buttons, the map's locate). The wording is
// lib/location-help.mjs, the same panel the parked page draws. Ask again by the button, or by
// itself when the person comes back from settings. Nothing here leaves the phone.
import { locationHelp, platformOf } from "./lib/location-help.mjs";

let retry = null;
const host = () => document.querySelector("[data-loc-help-host]");

export const thisPlatform = () => platformOf(navigator.userAgent, navigator.maxTouchPoints ?? 0);

export function clearLocationHelp() {
  host()?.remove();
  retry = null;
}

// again: what to run to ask for the position once more.
export function showLocationHelp(again, { canPin = false, slow = false } = {}) {
  clearLocationHelp();
  const el = document.createElement("div");
  el.dataset.locHelpHost = "";
  el.innerHTML = locationHelp({ platform: thisPlatform(), canPin, slow });
  el.addEventListener("click", (e) => {
    if (!e.target.closest?.("[data-action='locate-retry']")) return;
    e.stopPropagation();
    clearLocationHelp();
    again();
  });
  document.getElementById("app").prepend(el);
  retry = again;
  el.scrollIntoView?.({ block: "nearest" });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !retry || !host()?.isConnected) return;
  const again = retry;
  clearLocationHelp();
  again();
});
