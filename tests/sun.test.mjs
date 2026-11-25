import { test } from "node:test";
import assert from "node:assert/strict";
import { sunPosition, centralMoment, legAxes, sunSide, sunInfo } from "../lib/sun.mjs";
import { routeInfo } from "../lib/view-model.mjs";
import { paradeView } from "../lib/views.mjs";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} not within ${tol} of ${b}`);

test("centralMoment: standard time is UTC-6, daylight time UTC-5", () => {
  assert.equal(centralMoment("2027-02-09", "13:00").toISOString(), "2027-02-09T19:00:00.000Z");
  assert.equal(centralMoment("2027-03-13", "12:00").toISOString(), "2027-03-13T18:00:00.000Z");
  assert.equal(centralMoment("2027-03-14", "12:00").toISOString(), "2027-03-14T17:00:00.000Z"); // second Sunday
  assert.equal(centralMoment("2026-11-01", "12:00").toISOString(), "2026-11-01T18:00:00.000Z"); // first Sunday
});

test("sunPosition: Biloxi in February, midday and after sunset", () => {
  const noon = sunPosition(centralMoment("2027-02-09", "12:00"), 30.4, -88.9);
  near(noon.altitude, 45, 1.5, "midday altitude");
  near(noon.azimuth, 177, 3, "midday azimuth");
  assert.ok(sunPosition(centralMoment("2027-02-09", "18:00"), 30.4, -88.9).altitude < 0, "down by 6 pm");
  const morning = sunPosition(centralMoment("2027-02-09", "09:00"), 30.4, -88.9);
  assert.ok(morning.azimuth > 100 && morning.azimuth < 160, "morning sun in the south-east");
});

test("legAxes: straight legs, either way round; a bend; legs cut by length share", () => {
  const eastWest = [[-88.9, 30.4], [-88.89, 30.4], [-88.88, 30.4]];
  near(legAxes(eastWest)[0].axis, 90, 0.5, "east-west");
  near(legAxes([...eastWest].reverse())[0].axis, 90, 0.5, "west-east");
  near(legAxes(eastWest)[0].straightness, 1, 1e-9, "straight");
  const corner = [[-88.9, 30.4], [-88.89, 30.4], [-88.89, 30.40862]]; // half east, half north
  assert.ok(legAxes(corner)[0].straightness < 0.6, "a leg that turns a corner reads as bending");
  const back = [[-88.9, 30.4], [-88.89, 30.4], [-88.9, 30.40001]];
  assert.ok(legAxes(back)[0].straightness > 0.9, "out and back on one line is still one line");
  const ell = [[-88.9, 30.4], [-88.89, 30.4], [-88.89, 30.41]];
  const [a, b] = legAxes(ell, [{ lengthMiles: 0.6 }, { lengthMiles: 0.69 }]);
  near(a.axis, 90, 1, "first leg east-west");
  near(b.axis % 180, 0, 1, "second leg north-south");
});

test("sunSide: same answer whichever way the floats run; none when the sun is along the street", () => {
  assert.equal(sunSide(90, 180), "south");
  assert.equal(sunSide(0, 225), "west");
  assert.equal(sunSide(0, 135), "east");
  assert.equal(sunSide(0, 185), null);
  assert.equal(sunSide(45, 180), "south-east");
});

const feature = (coords, legs) => ({ geometry: { coordinates: coords }, properties: { legs } });
const street = feature([[-88.9, 30.4], [-88.88, 30.4]], [{ along: "Main Street", to: "Oak Street", lengthMiles: 1.2 }]);

test("sunInfo: a daytime parade on an east-west street", () => {
  const info = sunInfo({ date: "2027-02-06", time: "13:00" }, street);
  assert.equal(info.heading, "Sun at your back");
  assert.match(info.lines[0], /^An estimate, if the sun is out/);
  assert.match(info.lines[0], /two hours after/);
  assert.deepEqual(info.legs, [{ label: "Along Main Street to Oak Street", text: "The south side." }]);
  assert.match(info.note, /Buildings and trees/);
});

test("sunInfo: none for night, no time, no line; late-day parades say the sun gets low", () => {
  assert.equal(sunInfo({ date: "2027-02-06", time: "18:30" }, street), null);
  assert.equal(sunInfo({ date: "2027-02-06", time: null }, street), null);
  assert.equal(sunInfo({ date: "2027-02-06", time: "13:00" }, null), null);
  assert.equal(sunInfo({}, street), null);
  const late = sunInfo({ date: "2027-02-06", time: "16:30" }, street);
  assert.match(late.lines[0], /sun gets low|sets soon after/);
});

test("sunInfo: a north-south street at midday moves from neither side to the west side", () => {
  const ns = feature([[-88.9, 30.4], [-88.9, 30.42]], [{ along: "Lameuse Street", to: "Howard Avenue", lengthMiles: 1.4 }]);
  assert.equal(sunInfo({ date: "2027-02-06", time: "12:00" }, ns).legs[0].text, "The west side.");
  const morning = sunInfo({ date: "2027-02-06", time: "09:00" }, ns).legs[0].text;
  assert.equal(morning, "The east side.");
});

test("sunInfo: a usual roll time is said so", () => {
  const info = sunInfo({ date: "2027-02-06", time: "13:00", timeIsUsual: true }, street);
  assert.match(info.lines[1], /usual one, not yet published/);
});

test("parade page: the sun block sits in the route section", () => {
  const row = { id: "x", name: "X", city: "Biloxi", tags: [], date: "2027-02-06", time: "13:00", dateText: "Sat", timeText: "1:00 pm", status: "confirmed", statusLabel: "Confirmed", statusMeaning: "", sourceLinks: [], checkedText: null, followedBy: [] };
  const f = { ...street, properties: { ...street.properties, year: 2026, review: "developer-reviewed", lengthMiles: 1.2 } };
  const info = routeInfo(row, f, 2027);
  assert.ok(info.sun);
  const html = paradeView({ row, routeInfo: info, config: {}, parking: null, rules: null });
  assert.match(html, /<h3>Sun at your back<\/h3>/);
  assert.match(html, /<li>Along Main Street to Oak Street: The south side\.<\/li>/);
  assert.equal(routeInfo({ ...row, time: "19:00" }, f, 2027).sun, null);
  assert.equal(routeInfo(row, undefined, 2027).sun, null);
});
