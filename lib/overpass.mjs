// Asks the OpenStreetMap map services (Overpass) one question, trying a few public servers in turn.
// Authoring time only. Only the question (a box and some tags) is sent. Map data: (c) OpenStreetMap
// contributors, Open Database License.
export const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function overpass(query, { rounds = 10, log = () => {}, timeoutMs = 100000 } = {}) {
  for (let round = 1; round <= rounds; round++) {
    for (const url of SERVERS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "mardi-gras-route-review/0.1" },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) return await res.json();
        log(`${new URL(url).host} answered ${res.status}`);
      } catch (e) {
        log(`${new URL(url).host}: ${e.name}`);
      }
    }
    await sleep(Math.min(6000 * round, 30000));
  }
  throw new Error("no map service would answer");
}
