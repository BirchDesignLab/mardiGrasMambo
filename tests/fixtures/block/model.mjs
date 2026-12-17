export const routes = {
  main: {
    properties: {
      review: "unreviewed",
      directionKnown: false,
      lengthMiles: 0.5,
      legs: [{ along: "Main Street", to: "Oak Street", lengthMiles: 0.5 }],
      boxedIn: { streets: [[[-90, 30.0002], [-89.99, 30.0002]]], review: "unreviewed" },
    },
    geometry: { type: "MultiLineString", coordinates: [
      [[-90, 30], [-89.99, 30]],
      [[-90, 30.01], [-89.99, 30.01]],
    ] },
  },
  second: {
    properties: { review: "unreviewed", directionKnown: false, lengthMiles: 0.4, legs: [], boxedIn: null },
    geometry: { type: "LineString", coordinates: [[-90, 30.02], [-89.99, 30.02]] },
  },
  nearby: {
    properties: { review: "unreviewed", directionKnown: false, lengthMiles: 0.2, legs: [], boxedIn: null },
    geometry: { type: "LineString", coordinates: [[-90, 30.0036], [-89.99, 30.0036]] },
  },
};

export const events = [
  {
    id: "route-one", name: "Route One", region: "coast", place: "Bay Town", usualTime: "16:30",
    route: { group: "missing" },
    seasons: { "2027": { route: { group: "main" }, runs: [
      { date: "2027-02-05", time: "16:30", evidence: "confirmed", state: "scheduled", sources: ["city"], checked: "2026-12-01" },
      { date: "2027-02-12", time: null, evidence: "reported", state: "cancelled", sources: ["news"], checked: "2026-12-02" },
      { date: "2027-02-19", time: "17:00", evidence: "confirmed", state: "moved", movedFrom: "2027-02-18", sources: ["city"], checked: "2026-12-03" },
      { date: null, time: null, evidence: "reported", state: "postponed", movedFrom: "2027-02-20", sources: ["news"], checked: "2026-12-04" },
      { date: null, time: null, evidence: "reported", state: "not-held", sources: ["news"], checked: "2026-12-04" },
    ] } },
  },
  { id: "route-two", name: "Route Two", region: "coast", place: "Bay Town", route: { group: "missing" }, seasons: { "2027": { runs: [{ date: "2027-02-06", evidence: "expected", state: "scheduled", sources: [], checked: null }] } } },
  { id: "route-three", name: "Route Three", region: "coast", place: "Other Town", route: { group: "nearby" }, seasons: { "2027": { runs: [{ date: "2027-02-07", evidence: "confirmed", state: "scheduled", sources: ["city"], checked: "2026-12-05" }] } } },
];

export const noticesFor = () => ({
  year: "2027",
  groups: [
    { kind: "closure", items: [{ timeText: "4:30 pm", text: "Main Street closes.", lastSeasonYear: null, reported: false, sourceLinks: [{ name: "City", url: "https://example.invalid/source" }], checkedText: "Dec 1, 2026" }] },
    { kind: "tow", items: [{ timeText: null, text: "Cars must move.", lastSeasonYear: 2026, reported: true, sourceLinks: [{ name: "News", url: "https://example.invalid/tow" }], checkedText: "Dec 1, 2026" }] },
  ],
});

export const regions = [
  { id: "coast", slug: "coast", name: "Coast", box: [-90.1, 29.9, -89.8, 30.1] },
  { id: "mobile", slug: "mobile", name: "Mobile", box: [-89.7, 30, -89.5, 30.2] },
];
