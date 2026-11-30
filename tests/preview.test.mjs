import { test } from "node:test";
import assert from "node:assert/strict";
import { previewHtml } from "../lib/preview.mjs";

const route = (over = {}) => ({
  type: "Feature",
  properties: {
    group: "os-downtown",
    town: "Ocean Springs",
    year: 2026,
    review: "unreviewed",
    directionKnown: true,
    lengthMiles: 1.23,
    legs: [{ along: "Porter Avenue", to: "Washington Avenue", lengthMiles: 0.4 }],
    attribution: "\u00a9 OpenStreetMap contributors",
    ...over,
  },
  geometry: { type: "LineString", coordinates: [[-88.8, 30.4], [-88.79, 30.41]] },
});

const parades = [
  { id: "os-parade", name: "Ocean Springs Parade", route: { status: "map-seen", group: "os-downtown" } },
  { id: "other", name: "Other", route: { status: "none", group: null } },
];

test("every route's group, town and length appear, with its parades", () => {
  const html = previewHtml({
    routes: [route(), route({ group: "bay-front", town: "Bay St. Louis", lengthMiles: 2.5 })],
    parades,
  });
  for (const s of ["os-downtown", "Ocean Springs", "1.23", "bay-front", "Bay St. Louis", "2.5", "Ocean Springs Parade"]) {
    assert.ok(html.includes(s), `missing ${s}`);
  }
  assert.ok(html.includes("OpenStreetMap"));
  assert.ok(html.includes("leaflet"));
});

test("text is HTML-escaped", () => {
  const html = previewHtml({
    routes: [route({ town: "<script>alert(1)</script>", group: "a&b" })],
    parades: [{ id: "x", name: "<b>Bold</b>", route: { group: "a&b" } }],
  });
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("a&amp;b"));
  assert.ok(html.includes("&lt;b&gt;Bold&lt;/b&gt;"));
});

test("inlined data cannot close the script tag", () => {
  const html = previewHtml({ routes: [route({ town: "</script><i>" })], parades });
  assert.equal(html.split("</script>").length - 1, html.split("<script").length - 1);
});

test("a route with unknown direction says so plainly", () => {
  assert.ok(previewHtml({ routes: [route({ directionKnown: false })], parades }).includes("Direction not known"));
});

test("no em dash in the output", () => {
  const html = previewHtml({ routes: [route()], parades });
  assert.ok(!html.includes("\u2014"));
});

test("an empty route list still renders", () => {
  assert.ok(previewHtml({ routes: [], parades }).includes("<html"));
});

test("boxed-in streets are listed with their count and review, and drawn as thick lines", () => {
  const streets = [[[-88.8, 30.4], [-88.8, 30.41]], [[-88.79, 30.4], [-88.79, 30.41]]];
  const html = previewHtml({
    routes: [route({ boxedIn: { streets, metres: 400, review: "unreviewed" } }), route({ group: "plain" })],
    parades,
  });
  assert.ok(html.includes("Boxed in: 2 streets, unreviewed"));
  // The data the map draws from: the boxed-in route carries both streets, the plain one none.
  const drawn = JSON.parse(html.match(/const routes = (.*);$/m)[1]);
  assert.deepEqual(drawn[0].properties.boxedIn.streets, streets);
  assert.equal(drawn[1].properties.boxedIn, undefined);
  assert.equal(previewHtml({ routes: [route()], parades }).includes("Boxed in:"), false);
  assert.ok(previewHtml({ routes: [route({ boxedIn: { streets: [streets[0]], metres: 9, review: "unreviewed" } })], parades }).includes("Boxed in: 1 street, "));
});

test("boxed-in values are HTML-escaped", () => {
  const html = previewHtml({
    routes: [route({ boxedIn: { streets: [], metres: 1, review: '<i>"x"' } })],
    parades,
  });
  assert.equal(html.includes("<i>"), false);
});

test("parking lots are counted with their review and carried for the map", () => {
  const list = [{ id: 1, at: [-88.8, 30.4], name: "City Lot", fee: "", capacity: null, metres: 220 }];
  const html = previewHtml({ routes: [route({ lots: { list, review: "unreviewed" } }), route({ group: "plain" })], parades });
  assert.ok(html.includes("Lots: 1, unreviewed"));
  const drawn = JSON.parse(html.match(/const routes = (.*);$/m)[1]);
  assert.deepEqual(drawn[0].properties.lots.list, list);
  assert.equal(previewHtml({ routes: [route()], parades }).includes("Lots:"), false);
});
