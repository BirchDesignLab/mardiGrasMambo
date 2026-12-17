import { currentPoll, fetchStatuses } from "./status.mjs";
import { cornerOf, rollMs, rollTime, weatherText } from "./lib/weather.mjs";
import { esc } from "./lib/views.mjs";
import { paradeHash } from "./lib/links.mjs";
import { addDays } from "./lib/calendars/dates.mjs";

export async function attach(ctx, rows) {
  const { region, today, config: { live, timeZone }, app } = ctx;
  const list = Array.isArray(rows);
  const targets = [];
  for (const row of list ? rows : [rows]) {
    if (!row.rolling || row.date < today || row.date > addDays(today, 7) || !(row.time || row.historicTimeText)) continue;
    const corner = cornerOf(ctx.routes[row.routeGroup]);
    if (!corner) continue;
    const slot = app.querySelector(list ? `.today a[href="${paradeHash(row.id)}"]` : "[data-weather]");
    if (slot) targets.push({ row, corner, slot });
  }
  if (!targets.length) return;
  const date = targets[0].row.date;
  const poll = date === today && currentPoll(region, date);
  const reply = globalThis.navigator?.onLine === false ? null
    : await (poll || (!list && fetchStatuses({ live, region, date, upcoming: true })));
  const saved = { ...ctx.load("weather") };
  let changed = false;
  for (const { row, corner, slot } of targets) {
    const { key, historicTimeText } = row;
    const fresh = reply?.weather?.at[key];
    const entry = fresh ?? (!reply?.statuses && saved[key]);
    let text = "No forecast yet.";
    if (entry) {
      const { time, timeWord } = rollTime(row, ctx.data.events.find(e => e.id === row.id));
      const offset = rollMs(date, time, timeZone) - Date.parse(entry.startTime);
      if (entry.timeWord === timeWord && offset >= 0 && offset < 3600000) {
        text = weatherText(entry, { timeText: historicTimeText ?? row.timeText, timeZone, now: Date.now() });
        if (!text) continue;
        if (fresh) {
          saved[key] = fresh;
          changed = true;
        }
      } else if (!reply?.statuses) continue;
    } else if (!reply?.statuses) continue;
    const [lat, lon] = corner.split(",");
    const link = `https://forecast.weather.gov/MapClick.php?lat=${lat}&amp;lon=${lon}`;
    const line = `<p class="note">${esc(text)} <a rel="noreferrer" href="${link}">Check the National Weather Service</a></p>`;
    if (list) slot.insertAdjacentHTML("afterend", line);
    else {
      slot.innerHTML = '<p class="fact-name">Weather</p>' + line;
      slot.hidden = false;
    }
  }
  if (changed) ctx.save("weather", Object.fromEntries(Object.entries(saved).filter(([key]) => key.slice(-10) >= today)));
}
