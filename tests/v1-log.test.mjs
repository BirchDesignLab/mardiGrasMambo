import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { logFailure } from "../worker/src/v1/log.mjs";

function capture(run) {
  const spy = mock.method(console, "error", () => {});
  try {
    run();
    return spy.mock.calls.map((c) => c.arguments);
  } finally {
    spy.mock.restore();
  }
}

test("logFailure writes one console.error line: route, code, name, message", () => {
  const lines = capture(() => logFailure({ route: "/v1/live", code: "store", error: new Error("database is gone") }));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].length, 1);
  assert.deepEqual(JSON.parse(lines[0][0]), { route: "/v1/live", code: "store", name: "Error", message: "database is gone" });
});

test("a message holding addresses never reaches the line: IPv4, IPv6, mapped and loopback shapes", () => {
  const messages = [
    "fetch failed for 203.0.113.7 twice",
    "peer 2001:db8::1 refused",
    "peer 2001:0db8:85a3:0000:0000:8a2e:0370:7334 refused",
    "peer ::ffff:203.0.113.7 refused",
    "peer ::1 refused",
    "from 203.0.113.7 and 2001:db8::1 both",
  ];
  for (const message of messages) {
    const [[line]] = capture(() => logFailure({ route: "/v1/live", code: "store", error: new Error(message) }));
    assert.doesNotMatch(line, /203\.0\.113|2001|db8|8a2e|::1|0370/, message);
    assert.match(JSON.parse(line).message, /\[addr\]/, message);
  }
});

test("a message is cut to 160 characters, and an address is replaced before the cut", () => {
  const [[long]] = capture(() => logFailure({ route: "/v1/live", code: "store", error: new Error("x".repeat(500)) }));
  assert.equal(JSON.parse(long).message.length, 160);
  const [[edge]] = capture(() => logFailure({ route: "/v1/live", code: "store", error: new Error(`${"x".repeat(150)} 203.0.113.7`) }));
  assert.doesNotMatch(edge, /203|\.0\.1/);
});

test("only the four fields are written: a query string, a request, a body or headers never are", () => {
  const body = '{"o":"night-krewe@2027-02-06","miles":1.2}';
  const request = new Request("https://x.example.test/v1/live", { method: "POST", body });
  const [[line]] = capture(() => logFailure({
    route: "/v1/live?o=night-krewe@2027-02-06", code: "store", error: new Error("boom"), request, body, headers: { authorization: "Bearer secret" },
  }));
  assert.deepEqual(Object.keys(JSON.parse(line)), ["route", "code", "name", "message"]);
  assert.equal(JSON.parse(line).route, "/v1/live");
  assert.doesNotMatch(line, /night-krewe|miles|secret|Bearer/);
});

test("a thrown value that is not an Error is still one line", () => {
  const [[line]] = capture(() => logFailure({ route: "/v1/health", code: "store", error: "plain text" }));
  assert.deepEqual(JSON.parse(line), { route: "/v1/health", code: "store", name: "string", message: "plain text" });
  const [[none]] = capture(() => logFailure({ route: "/v1/health", code: "store" }));
  assert.equal(JSON.parse(none).message, "");
});
