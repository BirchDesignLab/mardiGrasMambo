import { test } from "node:test";
import assert from "node:assert/strict";
import points from "./fixtures/weather/points.json" with { type: "json" };
import hourly from "./fixtures/weather/hourly.json" with { type: "json" };
import { cornerOf, pointsUrl, forecastUrlFrom, cellOf, periodAt, rollTime, weatherText } from "../lib/weather.mjs";

test("only the first line's start and secure hourly service are used", () => {
  const line = [[-88.8856, 30.3956], [-89, 30]];
  for (const geometry of [{ type: "LineString", coordinates: line }, { type: "MultiLineString", coordinates: [line] }]) {
    assert.equal(pointsUrl(cornerOf({ geometry })), "https://api.weather.gov/points/30.396,-88.886");
  }
  assert.equal(cornerOf(points), null);
  assert.equal(cornerOf(null), null);
  assert.equal(cellOf(points), "LIX/112,110");
  assert.equal(forecastUrlFrom(points), points.properties.forecastHourly);
  for (const forecastHourly of ["http://api.weather.gov/", "https://api.weather.gov.example/", "invalid"]) {
    assert.equal(forecastUrlFrom({ properties: { forecastHourly } }), null);
  }
});

test("the local roll minute belongs to a half-open hour", () => {
  const period = (time, zone = "America/Chicago") => periodAt(hourly, "2026-12-16", time, zone);
  assert.equal(period("19:59").number, 1);
  assert.equal(period("20:00").number, 2);
  assert.equal(period("20:00", "America/New_York").number, 1);
  assert.equal(period("18:59"), null);
});

test("published, usual and historical times agree with the season page", () => {
  const series = { usualTime: "18:30" };
  assert.equal(rollTime({ time: "15:00" }, series).timeWord, "the published time");
  assert.equal(rollTime({ computed: true, time: "18:30" }, series).timeWord, "the usual time");
  assert.equal(rollTime({ evidence: "confirmed" }, series).timeWord, "the usual time");
  assert.equal(rollTime({ evidence: "reported" }, series).timeWord, "the time it historically rolled");
  assert.equal(rollTime({}, {}), null);
});

test("forecast wording includes zero rain, drops missing fields and ages after three hours", () => {
  const fetchedAt = Date.parse("2026-12-16T14:14:00-06:00");
  const text = (hours, fields) => weatherText({ fetchedAt, timeWord: "the usual time", ...fields },
    { timeText: "6:30 pm", timeZone: "America/Chicago", now: fetchedAt + hours * 3600000 });
  assert.equal(text(3, { shortForecast: "Chance Showers", rainChance: 40, temperature: 58, unit: "F", windDirection: "N", windSpeed: "10 mph" }),
    "Forecast for 6:30 pm (the usual time) at the start: Chance Showers, 40% chance of rain, 58°F, wind N 10 mph. National Weather Service, fetched 2:14 pm.");
  assert.match(text(4, { rainChance: 0 }), /start: 0% chance of rain\. National Weather Service, fetched 2:14 pm, 4 hours ago\.$/);
});
