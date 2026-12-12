import { test } from "node:test";
import assert from "node:assert/strict";
import { healthOf, inSeason, loud, healthMarkdown, readHealthSnapshot, writeHealthSnapshot, findHealthIssue, keepHealthIssue, HEALTH_START, HEALTH_END } from "../lib/source-health.mjs";

const cand = (date) => ({ name: "Krewe of Test parade", date, time: null, place: null, note: null });
const result = (id, state, candidates = [], why = null) => ({ id, state, why, candidates });
const snapshot = (rows) => ({ version: 1, at: "2026-12-03", rows });
const prev = (id, candidates, newestSeason = "2027", extra = {}) => ({ id, state: "read", candidates, newestSeason, flags: [], ...extra });

test("healthOf: one row per result, in input order, with counts, newest season, last run and why", () => {
  const results = [
    result("b-list", "read", [cand("2027-02-01"), cand("2026-12-05"), cand(null)]),
    result("a-list", "failed", [], "HTTP 500"),
    result("c-list", "not read", [], "no parser yet"),
  ];
  const rows = healthOf(results, { year: "2027", previous: snapshot([prev("b-list", 3)]) });
  assert.deepEqual(rows.map((r) => r.id), ["b-list", "a-list", "c-list"]);
  assert.deepEqual(rows[0], { id: "b-list", state: "read", candidates: 3, newestSeason: "2027", was: 3, why: null, flags: [] });
  assert.deepEqual(rows[1], { id: "a-list", state: "failed", candidates: 0, newestSeason: null, was: null, why: "HTTP 500", flags: ["failed"] });
  assert.deepEqual(rows[2], { id: "c-list", state: "not read", candidates: 0, newestSeason: null, was: null, why: "no parser yet", flags: ["not-read"] });
});

test("healthOf: the newest season is the carnival season of the newest dated candidate", () => {
  const [row] = healthOf([result("s", "read", [cand("2026-02-10"), cand("2026-12-02")])], { year: "2027", previous: null });
  assert.equal(row.newestSeason, "2027");
});

test("healthOf: a read source with no candidates reads nothing", () => {
  const [row] = healthOf([result("s", "read", [])], { year: "2027", previous: null });
  assert.deepEqual(row.flags, ["reads-nothing"]);
  assert.equal(row.newestSeason, null);
});

test("healthOf: only last season's dates, or no dated candidate, is only-last-season", () => {
  const rows = healthOf([result("old", "read", [cand("2026-02-10")]), result("undated", "read", [cand(null)])], { year: "2027", previous: null });
  assert.deepEqual(rows[0].flags, ["only-last-season"]);
  assert.equal(rows[0].newestSeason, "2026");
  assert.deepEqual(rows[1].flags, ["only-last-season"]);
  assert.equal(rows[1].newestSeason, null);
});

test("healthOf: dropped when the count fell by more than 30 percent since the last run", () => {
  const seven = Array.from({ length: 7 }, () => cand("2027-02-01"));
  const six = seven.slice(1);
  assert.deepEqual(healthOf([result("s", "read", seven)], { year: "2027", previous: snapshot([prev("s", 10)]) })[0].flags, []);
  assert.deepEqual(healthOf([result("s", "read", six)], { year: "2027", previous: snapshot([prev("s", 10)]) })[0].flags, ["dropped"]);
  assert.deepEqual(healthOf([result("s", "read", six)], { year: "2027", previous: null })[0].flags, []);
});

test("healthOf: flags come in order when several apply", () => {
  const [failed] = healthOf([result("s", "failed", [], "timed out")], { year: "2027", previous: snapshot([prev("s", 10)]) });
  assert.deepEqual(failed.flags, ["failed"], "a source not read this run says so once, not dropped too");
  assert.equal(failed.was, 10);
  const [unread] = healthOf([result("s", "not read", [])], { year: "2027", previous: snapshot([prev("s", 10)]) });
  assert.deepEqual(unread.flags, ["not-read"]);
  const [nothing] = healthOf([result("s", "read", [])], { year: "2027", previous: snapshot([prev("s", 4)]) });
  assert.deepEqual(nothing.flags, ["reads-nothing", "dropped"]);
  const [old] = healthOf([result("s", "read", [cand("2026-02-10")])], { year: "2027", previous: snapshot([prev("s", 5, "2026")]) });
  assert.deepEqual(old.flags, ["only-last-season", "dropped"]);
});

test("healthOf: new-season when this season first shows, never on a first run", () => {
  const now = [result("s", "read", [cand("2027-02-01")])];
  assert.deepEqual(healthOf(now, { year: "2027", previous: snapshot([prev("s", 1, "2026")]) })[0].flags, ["new-season"]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: snapshot([prev("s", 1, null)]) })[0].flags, ["new-season"]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: snapshot([prev("other", 1)]) })[0].flags, ["new-season"]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: snapshot([prev("s", 1, "2027")]) })[0].flags, []);
  assert.deepEqual(healthOf(now, { year: "2027", previous: null })[0].flags, []);
});

test("inSeason: from December 1 through Fat Tuesday", () => {
  assert.equal(inSeason("2026-11-30"), false);
  assert.equal(inSeason("2026-12-01"), true);
  assert.equal(inSeason("2027-02-09"), true);
  assert.equal(inSeason("2027-02-10"), false);
  assert.equal(inSeason("2027-06-01"), false);
});

test("loud: rows that fail or read nothing, in season only", () => {
  const rows = healthOf(
    [result("ok", "read", [cand("2027-02-01")]), result("empty", "read", []), result("down", "failed", [], "HTTP 404"), result("off", "not read", [], "no parser"), result("old", "read", [cand("2026-02-10")])],
    { year: "2027", previous: null },
  );
  assert.deepEqual(loud(rows, "2026-12-10").map((r) => r.id), ["empty", "down"]);
  assert.deepEqual(loud(rows, "2027-03-01"), []);
});

test("healthMarkdown: heading, the loud line, then the table; no em dash", () => {
  const rows = healthOf(
    [result("ok", "read", [cand("2027-02-01")]), result("empty", "read", []), result("down", "failed", [], "HTTP 404")],
    { year: "2027", previous: snapshot([prev("ok", 1)]) },
  );
  const md = healthMarkdown(rows, { today: "2026-12-10", loud: loud(rows, "2026-12-10") });
  const lines = md.split("\n");
  assert.equal(lines[0], "## Source health");
  assert.ok(md.includes("In season and 2 sources read nothing: empty, down."));
  assert.ok(md.includes("| Source | State | Read | Newest season | Last run | Flags |"));
  assert.ok(md.includes("| ok | read | 1 | 2027 | 1 | none |"));
  assert.ok(md.includes("| empty | read | 0 | none | none | reads-nothing |"));
  assert.ok(md.includes("| down | failed | 0 | none | none | failed: HTTP 404 |"));
  assert.ok(!md.includes(String.fromCharCode(0x2014)));
});

test("healthMarkdown: one loud source reads nothing; none loud prints no loud line", () => {
  const rows = healthOf([result("empty", "read", [])], { year: "2027", previous: null });
  assert.ok(healthMarkdown(rows, { today: "2026-12-10", loud: rows }).includes("In season and 1 source reads nothing: empty."));
  assert.ok(!healthMarkdown(rows, { today: "2027-03-01", loud: [] }).includes("In season"));
});

test("healthMarkdown: a pipe or line break in a why does not break the table", () => {
  const rows = healthOf([result("down", "failed", [], "bad | page\nagain")], { year: "2027", previous: null });
  const row = healthMarkdown(rows, { today: "2027-03-01", loud: [] }).split("\n").find((l) => l.startsWith("| down"));
  assert.equal(row, "| down | failed | 0 | none | none | failed: bad \\| page again |");
});

test("the health snapshot round-trips through a hidden comment", () => {
  const rows = healthOf([result("ok", "read", [cand("2027-02-01")]), result("down", "failed", [], "HTTP 404")], { year: "2027", previous: null });
  const comment = writeHealthSnapshot(rows, "2026-12-10");
  assert.ok(comment.startsWith(HEALTH_START));
  assert.ok(comment.endsWith(HEALTH_END));
  const back = readHealthSnapshot(`## Source health\n\nsome text\n${comment}\n`);
  assert.equal(back.version, 1);
  assert.equal(back.at, "2026-12-10");
  assert.deepEqual(back.rows, rows.map(({ id, state, candidates, newestSeason, flags }) => ({ id, state, candidates, newestSeason, flags })));
});

test("readHealthSnapshot: null for a missing, broken or foreign comment", () => {
  assert.equal(readHealthSnapshot(undefined), null);
  assert.equal(readHealthSnapshot("no comment here"), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {not json ${HEALTH_END}`), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {"version":1,"rows":[]`), null);
  assert.equal(readHealthSnapshot(`<!-- source-watch-snapshot {"sources":{}} -->`), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {"version":2,"rows":[]} ${HEALTH_END}`), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {"version":1} ${HEALTH_END}`), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {"version":1,"rows":[null]} ${HEALTH_END}`), null);
  assert.equal(readHealthSnapshot(`${HEALTH_START} {"version":1,"rows":[{"state":"read"}]} ${HEALTH_END}`), null);
});

test("findHealthIssue: the oldest open labelled issue and its snapshot", async () => {
  const body = `## Source health\n${writeHealthSnapshot([], "2026-12-03")}\n`;
  const gh = async () => [{ number: 9, body: "" }, { number: 4, body }, { number: 2, pull_request: {}, body: "" }];
  const found = await findHealthIssue(gh, { label: "season-data", warn: () => assert.fail("no warning") });
  assert.equal(found.ok, true);
  assert.equal(found.issue.number, 4);
  assert.equal(found.previous.at, "2026-12-03");
});

test("findHealthIssue: with a title, a labelled issue under another title is left alone", async () => {
  const filed = { number: 3, title: "Something a person filed", body: "" };
  const gh = async () => [filed, { number: 7, title: "Season data: source health", body: "" }];
  const found = await findHealthIssue(gh, { label: "season-data", title: "Season data: source health", warn: () => assert.fail("no warning") });
  assert.equal(found.issue.number, 7);
  const none = await findHealthIssue(async () => [filed], { label: "season-data", title: "Season data: source health", warn: () => {} });
  assert.equal(none.issue, null);
});

test("findHealthIssue: a failing issues API warns once and gives no issue and no previous", async () => {
  const warned = [];
  const gh = async () => {
    throw new Error("GitHub GET /issues: HTTP 410 issues are off");
  };
  const found = await findHealthIssue(gh, { label: "season-data", warn: (l) => warned.push(l) });
  assert.deepEqual(found, { ok: false, issue: null, previous: null });
  assert.equal(warned.length, 1);
  assert.ok(warned[0].includes("HTTP 410"));
});

test("keepHealthIssue: patches the kept issue, or creates the label and the issue", async () => {
  const calls = [];
  const gh = async (path, opts = {}) => (calls.push(`${opts.method ?? "GET"} ${path}`), null);
  assert.equal(await keepHealthIssue(gh, { issue: { number: 4 }, body: "b", label: "season-data", title: "t", warn: () => {} }), true);
  assert.equal(await keepHealthIssue(gh, { issue: null, body: "b", label: "season-data", title: "t", warn: () => {} }), true);
  assert.deepEqual(calls, ["PATCH /issues/4", "GET /labels/season-data", "POST /labels", "POST /issues"]);
});

test("keepHealthIssue: a failing issues API warns once and does not throw", async () => {
  for (const issue of [{ number: 4 }, null]) {
    const warned = [];
    const gh = async () => {
      throw new Error("GitHub POST /labels: HTTP 422");
    };
    assert.equal(await keepHealthIssue(gh, { issue, body: "b", label: "season-data", title: "t", warn: (l) => warned.push(l) }), false);
    assert.equal(warned.length, 1);
    assert.ok(warned[0].includes("HTTP 422"));
  }
});

test("healthOf: an echo gets the flag and its counts; the markdown cell says them", () => {
  const rows = healthOf([result("t", "read", [cand("2027-02-01")]), result("u", "read", [cand("2027-02-01")])], { year: "2027", previous: null, echoes: [{ id: "t", rows: 46, same: 46, share: 1 }] });
  assert.deepEqual(rows[0].flags, ["echo"]);
  assert.deepEqual(rows[0].echo, { same: 46, rows: 46 });
  assert.equal("echo" in rows[1], false);
  assert.ok(healthMarkdown(rows, { today: "2027-03-01", loud: [] }).includes("| t | read | 1 | 2027 | none | echo, 46 of 46 on the computed date |"));
});

test("healthOf: echo-ended when the last run's row had echo and the source is not an echo now", () => {
  const now = [result("t", "read", [cand("2027-02-01")])];
  const last = snapshot([prev("t", 1, "2027", { flags: ["echo"] })]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: last, echoes: [] })[0].flags, ["echo-ended"]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: last })[0].flags, ["echo-ended"]);
  assert.deepEqual(healthOf(now, { year: "2027", previous: last, echoes: [{ id: "t", rows: 12, same: 12, share: 1 }] })[0].flags, ["echo"]);
});

test("healthOf: the snapshot keeps the echo flag so echo-ended works on the next run", () => {
  const echoes = [{ id: "t", rows: 12, same: 12, share: 1 }];
  const rows = healthOf([result("t", "read", [cand("2027-02-01")])], { year: "2027", previous: null, echoes });
  const back = readHealthSnapshot(writeHealthSnapshot(rows, "2026-12-03"));
  assert.deepEqual(back.rows[0].flags, ["echo"]);
  assert.deepEqual(healthOf([result("t", "read", [cand("2027-02-01")])], { year: "2027", previous: back, echoes: [] })[0].flags, ["echo-ended"]);
});

test("healthOf: echo -> failed -> differs keeps the echo memory and announces the end once the source reads", () => {
  const echoes = [{ id: "t", rows: 12, same: 12, share: 1 }];
  const run = (results, previous, e = []) => {
    const rows = healthOf(results, { year: "2027", previous, echoes: e });
    return { rows, back: readHealthSnapshot(writeHealthSnapshot(rows, "2026-12-03")) };
  };
  const first = run([result("t", "read", [cand("2027-02-01")])], null, echoes);
  assert.deepEqual(first.rows[0].flags, ["echo"]);
  const failed = run([result("t", "failed", [], "HTTP 500")], first.back);
  assert.ok(failed.rows[0].flags.includes("echo") && !failed.rows[0].flags.includes("echo-ended"), "not read: nothing ended, memory carried");
  const notRead = run([result("t", "not read", [], "no parser yet")], failed.back);
  assert.ok(notRead.rows[0].flags.includes("echo") && !notRead.rows[0].flags.includes("echo-ended"));
  const differs = healthOf([result("t", "read", [cand("2027-02-01")])], { year: "2027", previous: notRead.back, echoes: [] });
  assert.ok(differs[0].flags.includes("echo-ended"));
  assert.equal(differs[0].flags.includes("echo"), false);
});

test("healthOf: a finder that failed adds finder-failed, with its why in the cell; never loud", () => {
  const rows = healthOf([result("n", "read", [cand("2027-02-01")]), result("m", "read", [cand("2027-02-01")])], { year: "2027", previous: null, finders: { n: { failed: "HTTP 503" } } });
  assert.deepEqual(rows[0].flags, ["finder-failed"]);
  assert.deepEqual(rows[1].flags, []);
  assert.deepEqual(loud(rows, "2026-12-10"), []);
  assert.ok(healthMarkdown(rows, { today: "2026-12-10", loud: [] }).includes("| n | read | 1 | 2027 | none | finder-failed: HTTP 503 |"));
});

test("healthMarkdown: proposals are listed under the table; none prints no section", () => {
  const rows = healthOf([result("n", "read", [cand("2027-02-01")])], { year: "2027", previous: null });
  const md = healthMarkdown(rows, { today: "2026-12-10", loud: [], proposals: [{ id: "n", url: "https://news.example/2027-parade/" }] });
  const line = "New page found for n: https://news.example/2027-parade/. To use it, set `url` for `n` in `lib/parsers/index.mjs`, in a pull request.";
  assert.ok(md.indexOf("| n | read |") < md.indexOf("## New pages found"));
  assert.ok(md.indexOf("## New pages found") < md.indexOf(line));
  assert.ok(!md.includes(String.fromCharCode(0x2014)));
  for (const p of [undefined, []]) assert.ok(!healthMarkdown(rows, { today: "2026-12-10", loud: [], proposals: p }).includes("New page"));
});
