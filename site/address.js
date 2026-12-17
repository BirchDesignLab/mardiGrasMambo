// A previous worker can still serve a hash-only app. Translate the path before any module runs.
(() => {
  const { pathname, hash, search } = location;
  if (pathname === "/" && !search) return;
  let target = hash;
  if (pathname !== "/" && !hash.startsWith("#/")) {
    const page = /^\/p\/([a-z0-9-]+)\/?$/.exec(pathname);
    // One segment is a state (/mississippi/), two a region (/mississippi/coast/).
    const state = /^\/([a-z][a-z0-9-]*)\/?$/.exec(pathname);
    const region = /^\/([a-z][a-z0-9-]*\/[a-z][a-z0-9-]*)\/?$/.exec(pathname);
    target = region && !page ? "#/r/" + region[1] : state ? "#/s/" + state[1] : "#/";
    if (state?.[1] === "near") target = "#/near/" + hash.slice(1);
    if (page) {
      target = "#/p/" + page[1];
      const spot = /^#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(hash);
      if (spot && Math.abs(spot[1]) <= 90 && Math.abs(spot[2]) <= 180) {
        const round = (n) => Number(Number(n).toFixed(4));
        target += "/at/" + round(spot[1]) + "," + round(spot[2]);
      }
      const seen = /^#seen=(front|end)\/(\d+\.\d\d)\/(\d{1,9})$/.exec(hash);
      if (seen) target += "/seen/" + seen[1] + "/" + Number(seen[2]).toFixed(2) + "/" + Number(seen[3]);
    }
  }
  history.replaceState(null, "", "/" + target);
})();
