import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLAG_NAME, deviceKey, readFlagList, resolveFlags, flagMode, effectiveFlags, makeOn, readDeviceFlags } from "../lib/flags.mjs";

const store = (value, key = "mambo-flags") => ({ getItem: (k) => (k === key ? value : null) });

test("FLAG_NAME: lower case, starts with a letter, 2 to 40 characters", () => {
  for (const ok of ["preview-note", "ab", "a1-b2", "a".repeat(40)]) assert.ok(FLAG_NAME.test(ok), ok);
  for (const bad of ["a", "Preview", "1abc", "-ab", "a_b", "a b", "a".repeat(41), ""]) assert.ok(!FLAG_NAME.test(bad), bad);
});

test("deviceKey: the edition's storage prefix, then flags; today's prefix keeps the saved key", () => {
  assert.equal(deviceKey("mambo-"), "mambo-flags");
  assert.equal(deviceKey("other-"), "other-flags");
});

test("readFlagList: the names, in file order; throws on a bad name or an empty sentence", () => {
  assert.deepEqual(readFlagList({ flags: { "b-two": "Does b.", "a-one": "Does a." } }), ["b-two", "a-one"]);
  assert.deepEqual(readFlagList({ flags: {} }), []);
  assert.throws(() => readFlagList({ flags: { Bad: "Does it." } }), /Bad/);
  assert.throws(() => readFlagList({ flags: { "ok-name": "  " } }), /ok-name/);
  assert.throws(() => readFlagList({ flags: { "ok-name": 3 } }), /ok-name/);
  assert.throws(() => readFlagList({}), /flags/);
  assert.throws(() => readFlagList(null), /flags/);
  assert.throws(() => readFlagList({ flags: ["a-b"] }), /flags/);
});

test("data/flags.json is valid and holds preview-note and events", () => {
  const json = JSON.parse(readFileSync(new URL("../data/flags.json", import.meta.url), "utf8"));
  const names = readFlagList(json);
  assert.ok(names.includes("preview-note"));
  assert.equal(json.flags.events, "Shows kinds other than parades and the civil calendar.");
  assert.ok(!("flags" in JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8"))));
});

test("resolveFlags: none, all, and a list; an unknown name throws", () => {
  const names = ["a-one", "b-two", "c-three"];
  assert.deepEqual(resolveFlags(names, "none"), { "a-one": false, "b-two": false, "c-three": false });
  assert.deepEqual(resolveFlags(names, "all"), { "a-one": true, "b-two": true, "c-three": true });
  assert.deepEqual(resolveFlags(names, "a-one,c-three"), { "a-one": true, "b-two": false, "c-three": true });
  assert.deepEqual(resolveFlags(names, " b-two "), { "a-one": false, "b-two": true, "c-three": false });
  assert.throws(() => resolveFlags(names, "a-one,nope"), /nope/);
  assert.throws(() => resolveFlags(names, ""), /flags/);
});

test("flagMode: the --flags value, else MAMBO_FLAGS, else none", () => {
  assert.equal(flagMode(undefined, {}), "none");
  assert.equal(flagMode(undefined, { MAMBO_FLAGS: "all" }), "all");
  assert.equal(flagMode(undefined, { MAMBO_FLAGS: "" }), "none");
  assert.equal(flagMode("a-one", { MAMBO_FLAGS: "all" }), "a-one");
});

test("effectiveFlags: the built value, or true from the device, only for names the build knows", () => {
  const built = { "a-one": false, "b-two": true, "c-three": false };
  assert.deepEqual(effectiveFlags(built, { "a-one": true, "b-two": false, extra: true }), { "a-one": true, "b-two": true, "c-three": false });
  assert.deepEqual(effectiveFlags(built, {}), built);
  assert.deepEqual(effectiveFlags(built, { "c-three": "yes" }), built);
});

test("makeOn: true or false for a known name; any other name throws, naming it", () => {
  const on = makeOn({ "a-one": true, "b-two": false });
  assert.equal(on("a-one"), true);
  assert.equal(on("b-two"), false);
  assert.throws(() => on("a-onee"), /a-onee/);
  assert.throws(() => on("toString"), /toString/);
});

test("readDeviceFlags: the device copy, safely", () => {
  assert.deepEqual(readDeviceFlags(store(JSON.stringify({ "a-one": true, "b-two": false, c: "x" })), "mambo-"), { "a-one": true });
  assert.deepEqual(readDeviceFlags(store(null), "mambo-"), {});
  assert.deepEqual(readDeviceFlags(store("{not json"), "mambo-"), {});
  assert.deepEqual(readDeviceFlags(store("[true]"), "mambo-"), {});
  assert.deepEqual(readDeviceFlags(store("null"), "mambo-"), {});
  assert.deepEqual(readDeviceFlags(null, "mambo-"), {});
  assert.deepEqual(readDeviceFlags({ getItem() { throw new Error("blocked"); } }, "mambo-"), {});
});

test("readDeviceFlags reads <prefix>flags for the prefix given, and no other key", () => {
  const saved = JSON.stringify({ "a-one": true });
  assert.deepEqual(readDeviceFlags(store(saved, "other-flags"), "other-"), { "a-one": true });
  assert.deepEqual(readDeviceFlags(store(saved, "other-flags"), "mambo-"), {});
  assert.deepEqual(readDeviceFlags(store(saved, "mambo-flags"), "other-"), {});
});
