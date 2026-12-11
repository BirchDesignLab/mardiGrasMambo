import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BROWSER_LIBS, planBuild, contentSecurityPolicy } from "../lib/build-site.mjs";
import { deploySteps, finalMessage, DEPLOY_COMMAND } from "../scripts/deploy-site.mjs";

// LF line endings, as on a checkout that does not turn them into CRLF (a Windows checkout does).
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const site = JSON.parse(read("data/site.json"));
const IMPORTMAP = `{"imports":{"fflate":"./map/no-fflate.mjs"}}`;

function build(config = site, headers = read("site/_headers")) {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = "${n}";\n`]));
  return planBuild({
    siteFiles: {
      "index.html": `<!doctype html><title>{{name}}</title><p>{{tagline}}</p><script type="importmap">${IMPORTMAP}</script><script type="module" src="app.mjs"></script>`,
      "app.css": "", "app.mjs": "", "sw.js": "const VERSION = /*VERSION*/;\nconst PRECACHE = /*PRECACHE*/;\nconst EXTRA = /*EXTRA*/;\n",
      "manifest.webmanifest": "{}", "icon.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>", "_headers": headers,
    },
    libFiles, parades: { parades: [] }, routeFeatures: {}, siteConfig: config, builtIso: "2026-11-30T00:00:00.000Z",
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

test("the policy follows data/site.json: live and corrections addresses", () => {
  const none = csp({ ...site, live: null, corrections: null });
  assert.equal(directive(none, "connect-src"), "connect-src 'self'");
  const both = csp({ ...site, live: "https://live.example.org", corrections: "https://fix.example.net/report" });
  assert.equal(directive(both, "connect-src"), "connect-src 'self' https://live.example.org https://fix.example.net");
});

test("the policy allows the inline import map by hash, and no unsafe script", () => {
  const p = csp(site);
  const hash = createHash("sha256").update(IMPORTMAP).digest("base64");
  assert.equal(directive(p, "script-src"), `script-src 'self' 'sha256-${hash}'`);
  assert.doesNotMatch(directive(p, "script-src"), /unsafe/);
});

test("the form's check is allowed only when it is turned on", () => {
  assert.doesNotMatch(csp({ ...site, corrections: null, turnstileSiteKey: null }), /challenges\.cloudflare\.com/);
  const on = csp({ ...site, corrections: "https://fix.example.net", turnstileSiteKey: "k" });
  assert.match(directive(on, "script-src"), /https:\/\/challenges\.cloudflare\.com/);
  assert.equal(directive(on, "frame-src"), "frame-src https://challenges.cloudflare.com");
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
  const text = read("site/_headers");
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
  assert.equal(json.assets.not_found_handling, "none");
  assert.deepEqual(json.routes, [{ pattern: new URL(JSON.parse(read("data/site.json")).origin).host, custom_domain: true }]);
  assert.doesNotMatch(text, /account_id|"id"\s*:/);
});

test("deploy-site runs the checks in order and only prints the command", () => {
  assert.deepEqual(deploySteps("words.txt").map(([label]) => label), ["tests", "data check", "build", "go-live check"]);
  assert.ok(deploySteps("w.txt").every(([, argv]) => !argv.includes("deploy")), "no step deploys");
  assert.ok(deploySteps("w.txt").every(([, argv]) => argv[0] === "node"), "every step is node, so no shell is needed");
  const odd = "C:/some dir/a&b words.txt";
  assert.deepEqual(deploySteps(odd).at(-1)[1], ["node", "scripts/check-dist.mjs", odd], "the word list stays one argument");
  assert.match(finalMessage({ hasMap: true }), new RegExp(`Nothing was deployed[\\s\\S]*${DEPLOY_COMMAND}`));
  assert.match(finalMessage({ hasMap: false }), /no map file/);
});

test("deploy workflow: main only, nothing deployed until DEPLOY_ENABLED is true, skips without secrets", () => {
  const y = read(".github/workflows/deploy.yml");
  assert.match(y, /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:/m);
  assert.doesNotMatch(y, /^\s+(pull_request|schedule):/m);
  assert.match(y, /if: vars\.DEPLOY_ENABLED == 'true' && \(github\.event_name == 'push' \|\| inputs\.action == 'deploy'\)/);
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
