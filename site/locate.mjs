// One position reading for every map on the page. Asked for only by a tap, watched only while the page is in
// front and something on it wants it, kept in memory only, never sent anywhere.
import { isRefusal, isSlow } from "./lib/location-help.mjs";

export const fix = { state: "off", here: null }; // off, asking, ok, denied, slow, unavailable
const heard = new Set();
let watch = null;
let wanted = false;

export const onFix = (fn) => { heard.add(fn); return () => heard.delete(fn); };
function set(state, here = fix.here) {
  Object.assign(fix, { state, here });
  for (const fn of [...heard]) fn(fix);
}

let found = false; // there has been a position since the last refusal, so Location is on for this page
export const readHere = (pos) => {
  found = true;
  return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, at: pos.timestamp || Date.now() };
};
// Code 2 is a phone with Location off, or one that lost its position for a moment. After a position it is the
// second: no one is sent to their settings for it.
const problem = (err) => {
  if (err?.code === 1) found = false;
  return isSlow(err) ? "slow" : isRefusal(err) && !found ? "denied" : "unavailable";
};

function begin() {
  if (watch !== null || document.visibilityState === "hidden") return;
  watch = navigator.geolocation.watchPosition((pos) => set("ok", readHere(pos)), (err) => set(problem(err)), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
function pause() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
}

// Start, or ask again after a refusal.
export function locate() {
  if (!navigator.geolocation) { set("unavailable"); return; }
  wanted = true;
  pause();
  if (fix.state !== "ok") set("asking");
  begin();
}

// Nothing on the page needs it, or the person chose to hide it.
export function stopLocating() {
  wanted = false;
  pause();
  if (fix.state !== "off") set("off", null);
}

// A single reading for one deliberate act (save the car, share a spot, make a sign). Resolves to a reading, or
// rejects with the state that says why not. It moves the dot on the maps too.
export function askOnce({ fresh = true } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject("unavailable"); return; }
    navigator.geolocation.getCurrentPosition((pos) => {
      const here = readHere(pos);
      if (wanted) set("ok", here);
      resolve(here);
    }, (err) => reject(problem(err)), { enableHighAccuracy: true, maximumAge: fresh ? 0 : 30000, timeout: fresh ? 30000 : 15000 });
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") pause();
  else if (wanted) {
    if (fix.state !== "ok") pause(); // refused before: back from the phone's settings, ask again
    begin();
  }
});
