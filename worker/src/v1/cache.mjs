// The live read's edge cache. The worker passes caches.default (one data centre's cache, which
// honours the reply's max-age); tests and the local fake use ttlCache with the same three methods.

// Built from the host and the validated occurrence only, so no other part of a request can split
// one occurrence's answer into many cache entries.
export function liveCacheKey(request, o) {
  return `https://${new URL(request.url).host}/v1/live?o=${o}`;
}

const urlOf = (key) => (typeof key === "string" ? key : key.url);

// `now` gives ms. A response without a max-age is not kept, as on the edge.
export function ttlCache(now) {
  const held = new Map();
  return {
    async match(key) {
      const hit = held.get(urlOf(key));
      if (!hit) return undefined;
      if (hit.until <= now()) {
        held.delete(urlOf(key));
        return undefined;
      }
      return new Response(hit.body, { status: hit.status, headers: hit.headers });
    },
    async put(key, response) {
      const age = /max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1];
      if (!age) return;
      held.set(urlOf(key), { until: now() + Number(age) * 1000, status: response.status, headers: [...response.headers], body: await response.arrayBuffer() });
    },
    async delete(key) {
      return held.delete(urlOf(key));
    },
  };
}
