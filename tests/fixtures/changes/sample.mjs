const line = (year, lengthMiles, along, corner) => ({
  type: "Feature",
  properties: { group: "loop", year, lengthMiles, review: "unreviewed",
    legs: [{ along: "Main Street", to: "Hidden Corner" }, { along }] },
  geometry: { type: "LineString", coordinates: [[-89, 30], corner, [-88.99, 30.01]] },
});
export const season = "2027";
export const routes = { loop: line(2027, 1.4, "Howard Avenue", [-89, 30.01]) };
export const history = { loop: { 2026: line(2026, 1.1, "Lameuse Street", [-88.99, 30]) } };
export const regions = { coast: { id: "coast", slug: "coast", name: "Coast" } };
export const sources = { town: { name: "Town & Port", url: "https://example.org/" } };
export const fact = { evidence: "reported", sources: ["town"], checked: "2026-12-02" };
export const series = (id, run, prior = true) => ({
  id, name: id, region: "coast", place: "Port", calendar: "civil", route: { group: "loop" },
  slot: { type: "date", month: 1, day: 2 },
  seasons: { ...(prior ? { 2026: { runs: [{ ...fact, date: "2026-01-02" }] } } : {}),
    2027: { runs: [{ ...fact, ...run }] } },
});
export const events = [series("first", { date: "2027-01-02" }, false),
  series("rest", { state: "not-held", date: null }), series("early", { date: "2027-01-01" })];
