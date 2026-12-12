// The one place the backend writes a log line. It takes only the route, a code and the thrown value,
// so a request, its headers, its body, its query and a sender's address have no way in.

const MESSAGE_MAX = 160;
const SCAN_MAX = 1000; // bounds the work on a huge message; the cut to 160 comes after

// An IPv6 address (with an optional dotted tail) is replaced before an IPv4 one, so a mapped address goes whole.
const IPV6 = /(?:[0-9a-f]{0,4}:){2,7}(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]{0,4})/gi;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

const withoutAddresses = (text) => text.replace(IPV6, "[addr]").replace(IPV4, "[addr]");

export function logFailure({ route, code, error }) {
  const thrown = error !== null && typeof error === "object";
  const name = thrown ? error.name : typeof error;
  const message = thrown ? error.message : error;
  console.error(JSON.stringify({
    route: String(route).split("?")[0],
    code,
    name: String(name ?? "").slice(0, 60),
    message: withoutAddresses(String(message ?? "").slice(0, SCAN_MAX)).slice(0, MESSAGE_MAX),
  }));
}
