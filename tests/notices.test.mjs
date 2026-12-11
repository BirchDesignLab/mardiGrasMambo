import { test } from "node:test";
import assert from "node:assert/strict";
import { noticeEvents, eventsWithoutNotice } from "../lib/notices.mjs";
import { series, notice } from "./fixtures/build.mjs";

const events = [
  series({ id: "a", place: "Mobile" }),
  series({ id: "b", place: "Mobile" }),
  series({ id: "c", place: "Fairhope" }),
  series({ id: "d", place: "Mobile", region: "other" }),
];

test("noticeEvents: the named series and every series in a named place of the notice's region", () => {
  assert.deepEqual(noticeEvents(notice({ events: ["c"] }), events), ["c"]);
  assert.deepEqual(noticeEvents(notice({ events: undefined, places: ["Mobile"] }), events), ["a", "b"]);
  assert.deepEqual(noticeEvents(notice({ events: ["a"], places: ["Mobile"] }), events), ["a", "b"]);
  assert.deepEqual(noticeEvents(notice({ events: undefined }), events), []);
  assert.deepEqual(noticeEvents(notice({ events: undefined, region: "other", places: ["Mobile"] }), events), ["d"]);
  assert.deepEqual(noticeEvents(null, events), []);
});

test("eventsWithoutNotice: the series no closure, bus or tow notice covers for the season", () => {
  const list = [series({ id: "a" }), series({ id: "b" }), series({ id: "c" })];
  const data = {
    events: list,
    notices: [
      notice({ id: "n1", season: "2027", kind: "closure", events: ["a"] }),
      notice({ id: "n2", season: "2026", kind: "tow", events: ["b", "c"], time: undefined }),
      notice({ id: "n3", season: "2027", kind: "rule", events: ["b"], time: undefined }),
    ],
  };
  assert.deepEqual(eventsWithoutNotice(data, "2027").map((e) => e.id), ["b", "c"]);
  assert.deepEqual(eventsWithoutNotice(data, "2026").map((e) => e.id), ["a"]);
  assert.deepEqual(eventsWithoutNotice({ events: list }, "2027").map((e) => e.id), ["a", "b", "c"]);
  const byPlace = { events: list, notices: [notice({ kind: "tow", time: undefined, events: undefined, places: ["Town"] })] };
  assert.deepEqual(eventsWithoutNotice(byPlace, "2027"), []);
});
