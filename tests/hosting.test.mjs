import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BROWSER_LIBS, planBuild, contentSecurityPolicy } from "../lib/build-site.mjs";
import { outsideHosts } from "../lib/wire.mjs";

// LF line endings, as on a checkout that does not turn them into CRLF (a Windows checkout does).
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const site = JSON.parse(read("data/edition.json"));
const IMPORTMAP = `{"imports":{"fflate":"./map/no-fflate.mjs"}}`;

function build(config = site, preview) {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = "${n}";\n`]));
  return planBuild({
    siteFiles: {
      "index.html": `<!doctype html><title>{{name}}</title><p>{{tagline}}</p><script type="importmap">${IMPORTMAP}</script><script type="module" src="app.mjs"></script>`,
      "app.css": "", "app.mjs": "", "sw.js": "const VERSION = /*VERSION*/;\nconst PRECACHE = /*PRECACHE*/;\nconst EXTRA = /*EXTRA*/;\n",
      "manifest.webmanifest": "{}", "icon.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>", "_headers": read("site/_headers"),
    },
    libFiles, model: { regions: {}, events: [], notices: [], sources: {}, organisers: {} }, routeFeatures: {}, edition: config, builtIso: "2026-11-30T00:00:00.000Z", preview,
  });
}
const csp = (config) => build(config).files.get("_headers").match(/Content-Security-Policy: (.*)/)[1];
const directive = (policy, name) => policy.split("; ").find((d) => d.startsWith(`${name} `));

test("_headers is built, filled in, and never saved on the phone", () => {
  const { files } = build();
  const text = files.get("_headers");
  assert.ok(text && !text.includes("{{"));
  assert.ok(!files.get("sw.js").includes("_headers"), "the service worker must not list the hosting file");
});

test("the policy follows data/edition.json: the live address is the one origin the page may call", () => {
  const none = csp({ ...site, live: null, corrections: null });
  assert.equal(directive(none, "connect-src"), "connect-src 'self'");
  const live = csp({ ...site, live: "https://live.example.org", corrections: "https://fix.example.net/report" });
  assert.equal(directive(live, "connect-src"), "connect-src 'self' https://live.example.org", "the old corrections address is not allowed");
});

test("the policy allows the inline import map by hash, and no unsafe script", () => {
  const p = csp(site);
  const hash = createHash("sha256").update(IMPORTMAP).digest("base64");
  assert.equal(directive(p, "script-src"), `script-src 'self' 'sha256-${hash}'`);
  assert.doesNotMatch(directive(p, "script-src"), /unsafe/);
});

test("the form's check is allowed only when a site key is set", () => {
  const on = csp({ ...site, turnstileSiteKey: "k" });
  assert.match(directive(on, "script-src"), /https:\/\/challenges\.cloudflare\.com/);
  assert.equal(directive(on, "frame-src"), "frame-src https://challenges.cloudflare.com");
  assert.doesNotMatch(csp({ ...site, turnstileSiteKey: null }), /challenges\.cloudflare\.com/);
});

test("the hosts the policy lets the page call are the wire's, under its conditions", () => {
  const policy = csp({ ...site, live: "https://live.example.org", turnstileSiteKey: "k" });
  const hosts = [...policy.matchAll(/https:\/\/[a-z.]+/g)].map((m) => m[0]);
  assert.deepEqual([...new Set(hosts)].sort(), ["https://challenges.cloudflare.com", "https://live.example.org"]);
  assert.deepEqual(outsideHosts({ botCheck: true }), ["https://challenges.cloudflare.com"]);
  assert.deepEqual(outsideHosts({ botCheck: false }), []);
});

test("the map's blob worker and data images are allowed", () => {
  const p = csp(site);
  assert.match(directive(p, "worker-src"), /'self' blob:/);
  assert.match(directive(p, "img-src"), /data:/);
  assert.equal(directive(p, "object-src"), "object-src 'none'");
});

test("security and cache headers", () => {
  const text = build().files.get("_headers");
  assert.match(text, /Referrer-Policy: no-referrer/);
  assert.match(text, /X-Content-Type-Options: nosniff/);
  assert.match(text, /Permissions-Policy: geolocation=\(self\)\s*$/m);
  for (const path of ["/", "/index.html", "/sw.js", "/build.json"]) {
    assert.match(text, new RegExp(`^${path.replace(/[./]/g, "\\$&")}\\n  Cache-Control: no-cache$`, "m"), path);
  }
});

test("each path is named once, and the policy is set under one rule only", () => {
  const text = build().files.get("_headers");
  const rules = text.split("\n").filter((l) => l.startsWith("/"));
  assert.equal(new Set(rules).size, rules.length);
  assert.equal([...text.matchAll(/Content-Security-Policy/g)].length, 1);
});

test("with no inline script, scripts are 'self' only", () => {
  assert.equal(directive(contentSecurityPolicy({ html: "<script src=a.mjs></script>", config: {} }), "script-src"), "script-src 'self'");
});

test("wrangler.jsonc for the page: assets, the public address, no account", () => {
  const text = read("wrangler.jsonc");
  const json = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  assert.equal(json.name, "mardi-gras-mambo");
  assert.equal(json.assets.directory, "./dist");
  assert.equal(json.assets.not_found_handling, "404-page");
  assert.deepEqual(json.routes, [{ pattern: new URL(JSON.parse(read("data/edition.json")).origin).host, custom_domain: true }]);
  assert.doesNotMatch(text, /account_id|"id"\s*:/);
});

test("deploy workflow: main only, nothing deployed until DEPLOY_ENABLED is true, skips without secrets", () => {
  const y = read(".github/workflows/deploy.yml");
  assert.match(y, /^on:\n  workflow_run:\n    workflows: \[CI\]\n    types: \[completed\]\n    branches: \[main\]\n  workflow_dispatch:/m);
  assert.doesNotMatch(y, /^\s+(pull_request|schedule):/m);
  assert.match(y, /if: vars\.DEPLOY_ENABLED == 'true' && \(github\.event_name == 'workflow_run' \|\| inputs\.action == 'deploy'\)/);
  assert.match(y, /CLOUDFLARE_API_TOKEN/);
  assert.match(y, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(y, /steps\.secrets\.outputs\.ok == 'true'/);
  assert.doesNotMatch(y, /npx wrangler/);
});

test("wrangler.preview.jsonc: the preview Worker, workers.dev only, no account and no ids", () => {
  const text = read("wrangler.preview.jsonc");
  const json = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  assert.equal(json.name, "mardi-gras-mambo-preview");
  assert.equal(json.assets.directory, "./dist");
  assert.equal(json.workers_dev, true);
  assert.equal(json.preview_urls, true);
  assert.equal(json.routes, undefined);
  assert.equal(json.route, undefined);
  assert.doesNotMatch(text, /account_id|"id"\s*:|_id"\s*:/);
});

test("no tracked note still says the page or backend is not deployed", () => {
  const stale = /nothing here has been (deployed|done)|not been deployed|nothing is deployed|until it is, reports/i;
  for (const p of ["wrangler.jsonc", "worker/wrangler.jsonc", "worker/README.md", "SECURITY.md"]) {
    assert.doesNotMatch(read(p), stale, p);
  }
});

test("wrangler.jsonc for the page: no workers.dev address and no preview addresses (previews use their own Worker)", () => {
  const json = JSON.parse(read("wrangler.jsonc").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  assert.equal(json.workers_dev, false);
  assert.equal(json.preview_urls, false);
});

test("map packs are kept a year under their hashed names; the page's other unversioned files are asked about every time", () => {
  const text = build().files.get("_headers");
  const rule = (path) => new RegExp(`^${path.replace(/[./*]/g, "\\$&")}\\n  Cache-Control: (.*)$`, "m").exec(text)?.[1];
  assert.equal(rule("/map/g/*"), "public, max-age=31536000, immutable");
  const unversioned = ["/app.css", "/app.mjs", "/map.mjs", "/manifest.webmanifest", "/icon.svg", "/lib/*", "/data/*", "/vendor/*", "/icons/*", "/map/layers-light.json", "/map/layers-dark.json", "/map/no-fflate.mjs"];
  for (const path of unversioned) assert.equal(rule(path), "no-cache", path);
  // A path under two rules would get both Cache-Control values joined: the broad /map/* rule must be gone.
  assert.equal(rule("/map/*"), undefined);
});

test("every page module at the root is asked for fresh, so a phone never runs a stale copy beside a new app.mjs", () => {
  const headers = read("site/_headers");
  for (const name of ["app.mjs", "map.mjs", "offline.mjs", "live.mjs", "location-help.mjs", "report.mjs", "status.mjs"]) {
    assert.match(headers, new RegExp(`^/${name.replace(".", "\\.")}\\r?\\n  Cache-Control: no-cache`, "m"), name);
  }
});

test("the policy permits the root base on the page's own origin only", () => {
  assert.equal(directive(csp(site), "base-uri"), "base-uri 'self'");
});

test("public pages and feeds have one cache rule each and only previews carry noindex", () => {
  const paths = {
    "/p/x/": 300, "/mississippi/coast/": 300, "/louisiana/nola/": 300, "/alabama/mobile/": 300, "/alabama/": 300,
    "/og/p/x.png": 3600, "/feed/v1/regions.json": 900, "/sitemap.xml": 3600, "/robots.txt": 3600,
  };
  for (const preview of [undefined, { pr: 1 }]) {
    const text = build(site, preview).files.get("_headers");
    const rules = [...text.matchAll(/^(\/\S*)\n((?:  .*\n?)+)/gm)];
    assert.equal((text.match(/X-Robots-Tag/g) ?? []).length, preview ? 1 : 0);
    if (preview) assert.match(rules.find(([, rule]) => rule === "/*")[2], /^  X-Robots-Tag: noindex$/m);
    for (const [path, seconds] of Object.entries(paths)) {
      const headers = new Map();
      for (const [, rule, lines] of rules) {
        if (rule.endsWith("*") ? !path.startsWith(rule.slice(0, -1)) : path !== rule) continue;
        for (const [, name, value] of lines.matchAll(/^  ([^:]+): (.*)$/gm)) {
          assert.ok(!headers.has(name), `${path} repeats ${name}`);
          headers.set(name, value);
        }
      }
      assert.equal(headers.get("Cache-Control"), `public, max-age=${seconds}`, path);
      assert.equal(headers.get("Access-Control-Allow-Origin"), path.startsWith("/feed/") ? "*" : undefined, path);
    }
  }
});
