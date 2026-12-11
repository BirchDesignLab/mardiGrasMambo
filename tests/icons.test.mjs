import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const url = (p) => new URL(`../${p}`, import.meta.url);
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNGS = [
  ["site/icons/icon-192.png", 192],
  ["site/icons/icon-512.png", 512],
  ["site/icons/icon-maskable-512.png", 512],
  ["site/icons/apple-touch-icon-180.png", 180],
];

for (const [path, size] of PNGS) {
  test(`${path} is a ${size} pixel PNG`, () => {
    const bytes = readFileSync(url(path));
    assert.deepEqual(bytes.subarray(0, 8), SIGNATURE);
    assert.equal(bytes.readUInt32BE(16), size, "width");
    assert.equal(bytes.readUInt32BE(20), size, "height");
  });
}

const manifest = JSON.parse(readFileSync(url("site/manifest.webmanifest"), "utf8"));
const html = readFileSync(url("site/index.html"), "utf8");
const css = readFileSync(url("site/app.css"), "utf8");
const paper = css.match(/--paper:\s*(#[0-9a-f]{6})/i)[1];

test("the manifest is installable", () => {
  assert.equal(manifest.id, "./");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, paper);
  assert.equal(manifest.theme_color, paper);
  assert.equal(html.match(/name="theme-color" content="([^"]+)"/)[1], paper);
});

test("the manifest lists the PNG and SVG icons", () => {
  const has = (src, sizes, type, purpose) =>
    manifest.icons.some((i) => i.src === src && i.sizes === sizes && i.type === type && i.purpose === purpose);
  assert.ok(has("icons/icon-192.png", "192x192", "image/png", "any"));
  assert.ok(has("icons/icon-512.png", "512x512", "image/png", "any"));
  assert.ok(has("icons/icon-maskable-512.png", "512x512", "image/png", "maskable"));
  assert.ok(has("icon.svg", "any", "image/svg+xml", "any"));
});

test("the page links the Apple touch icon", () => {
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon-180\.png">/);
});
