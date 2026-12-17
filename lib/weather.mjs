import { liveWindow, OPEN_BEFORE_MIN } from "./live.mjs";

export function cornerOf(feature) {
  const g = feature?.geometry;
  const line = g?.type === "MultiLineString" ? g.coordinates?.[0] : g?.type === "LineString" ? g.coordinates : null;
  if (!Array.isArray(line?.[0])) return null;
  const [lon, lat] = line[0];
  return Number.isFinite(lat) && Number.isFinite(lon) ? lat.toFixed(3) + "," + lon.toFixed(3) : null;
}

export const pointsUrl = corner => "https://api.weather.gov/points/" + corner;

export function forecastUrlFrom(points) {
  return hourlyUrl(points?.properties?.forecastHourly);
}

export function hourlyUrl(url) {
  try {
    const u = new URL(url);
    if (u.origin === "https://api.weather.gov" && !u.username && !u.password) return u.href;
  } catch {}
  return null;
}

export function cellOf(points) {
  const { gridId, gridX, gridY } = points?.properties ?? {};
  return /^[A-Z]{3}$/.test(gridId) && Number.isInteger(gridX) && Number.isInteger(gridY)
    ? gridId + "/" + gridX + "," + gridY : null;
}

export function rollMs(date, time, timeZone) {
  return liveWindow({ date, time }, timeZone).intakeFrom + OPEN_BEFORE_MIN * 60000;
}

export function periodAt(forecast, date, time, timeZone) {
  const at = rollMs(date, time, timeZone);
  const periods = forecast?.properties?.periods;
  if (!Array.isArray(periods)) return null;
  return periods.find(p => Date.parse(p.startTime) <= at && at < Date.parse(p.endTime)) ?? null;
}

export function rollTime(o, series) {
  const time = o.time ?? series.usualTime;
  if (!time) return null;
  const timeWord = o.computed || o.timeIsUsual ? "the usual time" : o.time ? "the published time"
    : o.evidence === "reported" || o.historicTimeText ? "the time it historically rolled" : "the usual time";
  return { time, timeWord };
}

export function weatherText(entry, { timeText, timeZone, now }) {
  const { fetchedAt, shortForecast, rainChance, temperature, unit, windDirection, windSpeed, timeWord } = entry;
  const parts = [shortForecast];
  if (rainChance != null) parts.push(rainChance + "% chance of rain");
  if (temperature != null && unit) parts.push(temperature + "°" + unit);
  if (windSpeed || windDirection) parts.push(["wind", windDirection, windSpeed].filter(Boolean).join(" "));
  if (!parts.some(Boolean)) return "";
  const fetched = new Date(fetchedAt).toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).toLowerCase();
  const hours = (now - fetchedAt) / 3600000;
  const age = hours > 3 ? ", " + Math.floor(hours) + " hours ago" : "";
  return `Forecast for ${timeText} (${timeWord}) at the start: ${parts.filter(Boolean).join(", ")}. National Weather Service, fetched ${fetched}${age}.`;
}
