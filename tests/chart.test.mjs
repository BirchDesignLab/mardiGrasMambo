import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chartSvg, fit, inView, keepNear, layerOf, nudge, place, unplace, zoomAt } from "../lib/chart.mjs";
import { routeSteps, toWorld, traced } from "../lib/passes.mjs";
import { hashFor, meetHash, parseHash, routeHash, slug, townHash } from "../lib/links.mjs";

const read = (group) => JSON.parse(readFileSync(new URL(`../data/routes/${group}.geojson`, import.meta.url)));
const liners = read("second-liners");
const steps = routeSteps({ rolling: true }, liners, "2027");
const size = { w: 390, h: 200 };
const cam = fit(traced(liners).points, size);
const draw = (more = {}) => chartSvg({ cam, size, feature: liners, steps, ...more });
const count = (html, re) => (html.match(re) ?? []).length;

test("fit shows every point of the route, inside the frame", () => {
  for (const p of traced(liners).points) assert.ok(inView(cam, size, p, 20));
});

test("the camera: place and unplace undo each other, a zoom holds the point under the fingers, a nudge moves by pixels", () => {
  const at = [100, 60];
  const world = unplace(cam, size, at);
  assert.ok(place(cam, size, world).every((v, i) => Math.abs(v - at[i]) < 1e-6));
  assert.ok(place(zoomAt(cam, size, 1.5, at), size, world).every((v, i) => Math.abs(v - at[i]) < 1e-3));
  assert.ok(Math.abs(place(nudge(cam, 30, 0), size, world)[0] - 130) < 1e-3);
  assert.equal(zoomAt(cam, size, 50).z, 18);
  assert.equal(zoomAt(cam, size, -50).z, 9);
  assert.deepEqual(keepNear({ x: 5, y: -5, z: 12 }, [0, 0, 1, 1]), { x: 1, y: 0, z: 12 });
});

test("arrows only when the direction is published, and no start or finish is claimed without it", () => {
  assert.ok(count(draw(), /c-arrow/g) > 2);
  assert.equal(count(draw(), /class="c-end"/g), 1, "a loop has one mark");
  const unknown = routeSteps({ rolling: true }, { ...liners, properties: { ...liners.properties, directionKnown: false } }, "2027");
  const html = draw({ steps: unknown });
  assert.equal(count(html, /c-arrow|c-end/g), 0);
});

test("a street driven both ways is drawn as two lanes, and only then", () => {
  assert.equal(count(draw(), /c-line c-lane/g), 2);
  assert.equal(count(draw({ steps: { ...steps, twice: null } }), /c-lane/g), 0);
  assert.match(draw({ selected: 4 }), /c-line c-lane c-lit/);
});

test("person, car, corner, shared spot and sighting each have a shape and a word", () => {
  const at = [-88.885, 30.3965];
  const html = draw({ me: { at, metres: 12 }, marks: [["car", "Car"], ["meet", "Meet"], ["spot", "Shared spot"], ["sight", "Front"]].map(([kind, words]) => ({ kind, at, words })) });
  const shapes = ["me", "car", "meet", "spot", "sight"].map((k) => new RegExp(`<g class="c-${k}"[^>]*>(.*?)<text`).exec(html)?.[1]);
  assert.ok(shapes.every(Boolean));
  assert.equal(new Set(shapes).size, 5);
  for (const word of ["You", "Car", "Meet", "Shared spot", "Front"]) assert.ok(html.includes(`>${word}</text>`));
  assert.match(draw({ me: { at, metres: 12, old: true } }), /c-me c-old.*Last position/);
});

test("words on the map are escaped", () => {
  assert.ok(draw({ marks: [{ kind: "spot", at: [-88.885, 30.3965], words: '<b>"' }] }).includes("&lt;b&gt;&quot;"));
});

test("layers come from the route's own data; one with nothing to show is null", () => {
  const main = read("biloxi-main");
  assert.ok(layerOf("parking", main).marks.length > 0);
  assert.ok(layerOf("seats", main).marks.some((m) => m.words === "Biloxi Town Green"));
  assert.equal(layerOf("wait", main).lines.length, 2);
  assert.equal(layerOf("wait", { ...main, properties: { ...main.properties, directionKnown: false } }), null);
  assert.equal(layerOf("shut", main, { shapes: [] }), null);
  assert.equal(layerOf("seats", { properties: {} }), null);
  const drawn = chartSvg({ cam: fit(traced(main).points, size), size, feature: main, layer: layerOf("shut", main, { shapes: [{ points: [main.geometry.coordinates[0]], lines: [main.geometry.coordinates.slice(0, 3)] }] }) });
  assert.ok(drawn.includes("c-closed") && drawn.includes("c-shut"));
});

test("the car's map draws with no route at all", () => {
  const here = [-88.885, 30.3965];
  const html = chartSvg({ cam: fit([toWorld(here)], size), size, marks: [{ kind: "car", at: here, words: "Car" }] });
  assert.ok(html.includes("c-car") && !html.includes("c-line"));
});

test("the guide's addresses parse and print back the same", () => {
  for (const h of ["#/r/mississippi/coast/towns", "#/r/mississippi/coast/in/biloxi", "#/p/second-liners/route", "#/p/second-liners/route/4", "#/p/a/map", "#/p/a/parking", "#/p/a/poster", "#/streets", "#/streets/howard-avenue", "#/meet", "#/meet/second-liners/4", "#/day/2027-02-06/print"]) assert.equal(hashFor(parseHash(h)), h);
  assert.equal(routeHash("a"), "#/p/a/route");
  assert.equal(meetHash("a", 2), "#/meet/a/2");
  assert.equal(townHash("mississippi/coast", slug("Bay St. Louis")), "#/r/mississippi/coast/in/bay-st-louis");
  assert.deepEqual(parseHash("#/p/a/route/0"), { view: "list" });
  assert.deepEqual(parseHash("#/meet/a/x"), { view: "list" });
  assert.deepEqual(parseHash("#/day/2027-02-31/print"), { view: "list" });
});

test("Fairhope: Section Street shows the selected direction, never its return on top", () => {
  const feature = read("fairhope-downtown");
  const route = routeSteps({ rolling: true }, feature, "2027");
  const cam = fit(traced(feature).points, size);
  const selected = (n) => chartSvg({ cam, size, feature, steps: route, selected: n });
  for (const [step, angle] of [[1, 90], [9, -90]]) {
    const svg = selected(step);
    const lit = /c-arrow c-lit" transform="translate\(([^)]+)\) rotate\(([-\d]+)\)/.exec(svg);
    assert.ok(lit && Math.abs(Number(lit[2]) - angle) < 5);
    assert.equal(svg.split("translate(" + lit[1] + ")").length - 1, 1);
  }
  assert.equal(layerOf("wait", feature), null);
  assert.ok(layerOf("wait", liners), "the two Howard stretches overlap only in part");
});

test("on a small map the selected arrow clears the street name", () => {
  const small = { w: 320, h: 166 };
  for (const [group, selected] of [["fairhope-downtown", 1], ["fairhope-downtown", 9], ["orange-grove", 2]]) {
    const feature = read(group);
    const steps = routeSteps({ rolling: true }, feature, "2027");
    const cam = fit(traced(feature).points, small);
    const svg = chartSvg({ cam, size: small, feature, steps, selected });
    const arrow = /c-arrow c-lit" transform="translate\(\S+ ([\d.]+)\)/.exec(svg);
    const label = /class="c-name" x="[^"]+" y="([-\d.]+)"/.exec(svg);
    assert.ok(arrow && label);
    const y = Number(label[1]);
    assert.ok(y >= 14 && y < small.h, "label is inside the map");
    assert.ok(y <= Number(arrow[1]) - 10 || y >= Number(arrow[1]) + 20, "label clears the arrow");
  }
});
