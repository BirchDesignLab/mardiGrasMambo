import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheKey, previewMode, checkBudget, BUDGET, drawPreviews } from "../scripts/draw-previews.mjs";

const noChrome = { find: () => undefined };
const quiet = { log: () => {} };
const L = `<link rel="stylesheet" href="file:///site/dist/app.css">`;

test("the cache key changes with the html or the stylesheet and not otherwise", () => {
  const a = cacheKey("<p>a</p>", Buffer.from("css"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(cacheKey("<p>a</p>", Buffer.from("css")), a);
  assert.notEqual(cacheKey("<p>b</p>", Buffer.from("css")), a);
  assert.notEqual(cacheKey("<p>a</p>", Buffer.from("css2")), a);
  assert.notEqual(cacheKey("<p>a</p", Buffer.from(">css")), a);
});

test("the mode comes from MAMBO_PREVIEWS: auto by default, and a typo stops the build", () => {
  assert.equal(previewMode(undefined), "auto");
  assert.equal(previewMode(""), "auto");
  for (const m of ["auto", "off", "required"]) assert.equal(previewMode(m), m);
  assert.throws(() => previewMode("always"), /MAMBO_PREVIEWS/);
});

test("required with no Chrome throws", async () => {
  await assert.rejects(drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "required", cssFile: "none", chrome: noChrome, ...quiet }), /Chrome/);
});

test("auto with no Chrome returns nothing, and says so", async () => {
  const lines = [];
  const out = await drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "auto", cssFile: "none", chrome: noChrome, log: (l) => lines.push(l) });
  assert.deepEqual(out, {});
  assert.match(lines.join("\n"), /no Chrome/i);
});

test("off draws nothing and does not look for Chrome", async () => {
  const chrome = { find: () => assert.fail("looked for Chrome") };
  assert.deepEqual(await drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "off", cssFile: "none", chrome, ...quiet }), {});
});

test("the budget check flags a picture over the limit, and a total over the limit", () => {
  assert.equal(BUDGET.perPicture, 200 * 1024);
  assert.deepEqual(checkBudget({ "a.png": 1000 }), []);
  const over = checkBudget({ "a.png": 1000, "b.png": BUDGET.perPicture + 1 });
  assert.equal(over.length, 1);
  assert.match(over[0], /b\.png/);
  const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${i}.png`, 150 * 1024]));
  assert.match(checkBudget(many).join("\n"), /together/);
});

// A stand-in browser: "draws" the html as bytes, so cache hits and misses can be counted.
function fakeChrome(drawn) {
  return {
    find: () => "fake",
    launch: async () => ({
      newTab: async () => {
        let url = "";
        return {
          send: async (method, params) => { if (method === "Page.navigate") url = params.url; },
          waitFor: async () => true,
          eval: async () => true,
          screenshot: async () => { drawn.push(1); return Buffer.from(`png:${readFileSync(new URL(url), "utf8")}`); },
          close: async () => {},
        };
      },
      close: async () => {},
    }),
  };
}

test("an unchanged picture is copied from the cache, not drawn again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    const css = join(dir, "app.css");
    writeFileSync(css, "body{}");
    const cacheDir = join(dir, "cache");
    const drawn = [];
    const jobs = () => [{ path: "og/site.png", html: L + "<p>one</p>" }, { path: "og/p/x.png", html: L + "<p>two</p>" }];
    const first = jobs();
    const out = await drawPreviews(first, { mode: "auto", cssFile: css, cacheDir, chrome: fakeChrome(drawn), ...quiet });
    assert.deepEqual(Object.keys(out).sort(), ["og/p/x.png", "og/site.png"]);
    assert.equal(drawn.length, 2);
    assert.equal(readdirSync(cacheDir).length, 2);
    assert.ok(first.every((j) => !j.cached));
    const again = jobs();
    const out2 = await drawPreviews(again, { mode: "auto", cssFile: css, cacheDir, chrome: fakeChrome(drawn), ...quiet });
    assert.equal(drawn.length, 2, "nothing drawn on the second run");
    assert.ok(again.every((j) => j.cached));
    assert.deepEqual(out2["og/site.png"], out["og/site.png"]);
    writeFileSync(css, "body{color:red}");
    await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir, chrome: fakeChrome(drawn), ...quiet });
    assert.equal(drawn.length, 4, "a new stylesheet draws everything again");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a picture over budget is kept with a warning in auto and fails the build in required", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    const css = join(dir, "app.css");
    writeFileSync(css, "x");
    const big = { find: () => "fake", launch: async () => ({
      newTab: async () => ({ send: async () => {}, waitFor: async () => true, eval: async () => true, screenshot: async () => Buffer.alloc(BUDGET.perPicture + 1), close: async () => {} }),
      close: async () => {} }) };
    const lines = [];
    const out = await drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: big, log: (l) => lines.push(l) });
    assert.ok(out["og/site.png"]);
    assert.match(lines.join("\n"), /over/);
    await assert.rejects(drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: big, ...quiet }), /budget/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a failed job is left out in auto and fails the build in required", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    const css = join(dir, "app.css");
    writeFileSync(css, "x");
    const broken = { find: () => "fake", launch: async () => ({
      newTab: async () => ({ send: async () => {}, waitFor: async () => true, eval: async () => { throw new Error("boom"); }, screenshot: async () => Buffer.from("x"), close: async () => {} }),
      close: async () => {} }) };
    assert.deepEqual(await drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: broken, ...quiet }), {});
    await assert.rejects(drawPreviews([{ path: "og/site.png", html: L + "x" }], { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: broken, ...quiet }), /boom|failed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a browser that will not start is one failure for the whole run", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    const css = join(dir, "app.css");
    writeFileSync(css, "x");
    let launches = 0;
    const dead = { find: () => "fake", launch: async () => { launches++; throw new Error("no start"); } };
    const jobs = () => [{ path: "og/a.png", html: L + "a" }, { path: "og/b.png", html: L + "b" }];
    const lines = [];
    assert.deepEqual(await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: dead, log: (l) => lines.push(l) }), {});
    assert.equal(launches, 1);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /no start/);
    await assert.rejects(drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: dead, ...quiet }), /no start/);
    assert.equal(launches, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a page that fails on the first job is one missing picture, not a browser that would not start", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    const css = join(dir, "app.css");
    writeFileSync(css, "x");
    let launches = 0;
    let loads = 0;
    const flaky = { find: () => "fake", launch: async () => {
      launches++;
      return {
        newTab: async () => {
          let url = "";
          return {
            send: async (method, params) => { if (method === "Page.navigate") url = params.url; },
            waitFor: async () => ++loads > 1,
            eval: async () => true,
            screenshot: async () => Buffer.from(`png:${readFileSync(new URL(url), "utf8")}`),
            close: async () => {},
          };
        },
        close: async () => {},
      };
    } };
    const jobs = () => [{ path: "og/a.png", html: L + "a" }, { path: "og/b.png", html: L + "b" }, { path: "og/c.png", html: L + "c" }];
    const lines = [];
    const out = await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: flaky, log: (l) => lines.push(l) });
    assert.deepEqual(Object.keys(out).sort(), ["og/b.png", "og/c.png"]);
    assert.equal(launches, 1);
    const text = lines.join("\n");
    assert.doesNotMatch(text, /would not start/);
    assert.equal(lines.filter((l) => /not drawn, og\/a\.png/.test(l)).length, 1);
    assert.equal(lines.filter((l) => /not drawn/.test(l)).length, 1);
    loads = 0;
    await assert.rejects(drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: flaky, ...quiet }), /previews failed \(1\).*og\/a\.png/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the repo's social preview is the site's own picture job, in GitHub's 1280 by 640 frame", async () => {
  const { socialPreviewJob, SOCIAL_SIZE } = await import("../lib/social.mjs");
  assert.deepEqual(SOCIAL_SIZE, { width: 1280, height: 640 });
  const site = { path: "og/site.png", html: L + "<style>body { width: 1200px; height: 630px; }</style><p>site</p>" };
  const social = socialPreviewJob([{ path: "og/p/x.png", html: L + "x" }, site]);
  assert.equal(social.path, "og/site.png");
  assert.match(social.html, /width: 1280px; height: 640px/);
  assert.doesNotMatch(social.html, /1200px/);
  assert.throws(() => socialPreviewJob([{ path: "og/p/x.png", html: L + "x" }]), /site/);
  assert.throws(() => socialPreviewJob([{ path: "og/site.png", html: L + "no frame" }]), /frame/);
});

// One scratch folder with a stylesheet; `run` gets its paths.
async function withCss(run, css = "body{}") {
  const dir = mkdtempSync(join(tmpdir(), "mambo-prev-"));
  try {
    writeFileSync(join(dir, "app.css"), css);
    return await run({ dir, css: join(dir, "app.css") });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("a job whose html has no stylesheet link is a failed job, never an unstyled picture", async () => {
  await withCss(async ({ dir, css }) => {
    const drawn = [];
    const jobs = () => [{ path: "og/a.png", html: "<p>no link</p>" }, { path: "og/b.png", html: L + "<p>fine</p>" }];
    const lines = [];
    const out = await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: fakeChrome(drawn), log: (l) => lines.push(l) });
    assert.deepEqual(Object.keys(out), ["og/b.png"]);
    assert.match(lines.join("\n"), /og\/a\.png.*stylesheet/);
    assert.equal(readdirSync(join(dir, "c1")).length, 1);
    await assert.rejects(drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: fakeChrome(drawn), ...quiet }), /og\/a\.png.*stylesheet/);
  });
});

test("real preview jobs are drawn against the copied app.css, not the dist one", async () => {
  const { previewJobs } = await import("../lib/previews.mjs");
  const { flat } = await import("../lib/data-files.mjs");
  const { model, series } = await import("./fixtures/build.mjs");
  const data = flat(model({ events: [series()] }));
  const jobs = previewJobs({ data, config: data.edition, routes: {}, flags: { events: false } });
  await withCss(async ({ dir, css }) => {
    const seen = [];
    const chrome = fakeChrome([]);
    const launch = chrome.launch;
    chrome.launch = async () => {
      const browser = await launch();
      const newTab = browser.newTab;
      browser.newTab = async () => {
        const tab = await newTab();
        const send = tab.send;
        tab.send = async (method, params) => {
          if (method === "Page.navigate") seen.push(readFileSync(new URL(params.url), "utf8"));
          return send(method, params);
        };
        return tab;
      };
      return browser;
    };
    const out = await drawPreviews(jobs, { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome, ...quiet });
    assert.equal(Object.keys(out).length, jobs.length);
    assert.equal(seen.length, jobs.length);
    for (const html of seen) {
      assert.match(html, /<link rel="stylesheet" href="app\.css">/);
      assert.doesNotMatch(html, /dist\/app\.css/);
    }
  });
});

// A browser whose Page.navigate answers `navigated` and whose readiness check is `ready(expression)`.
function scriptedChrome({ navigated = () => ({ frameId: "f" }), ready = () => true, drawn = [] } = {}) {
  return { find: () => "fake", launch: async () => ({
    newTab: async () => ({
      send: async (method) => (method === "Page.navigate" ? navigated() : undefined),
      waitFor: async (expression) => ready(expression),
      eval: async () => true,
      screenshot: async () => { drawn.push(1); return Buffer.from("png"); },
      close: async () => {},
    }),
    close: async () => {},
  }) };
}

test("a navigation that reports an error is a failed job and nothing is cached", async () => {
  await withCss(async ({ dir, css }) => {
    const chrome = scriptedChrome({ navigated: () => ({ errorText: "net::ERR_FILE_NOT_FOUND" }) });
    const lines = [];
    const out = await drawPreviews([{ path: "og/a.png", html: L + "a" }], { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome, log: (l) => lines.push(l) });
    assert.deepEqual(out, {});
    assert.match(lines.join("\n"), /ERR_FILE_NOT_FOUND/);
    assert.deepEqual(readdirSync(join(dir, "c1")), []);
    await assert.rejects(drawPreviews([{ path: "og/a.png", html: L + "a" }], { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome, ...quiet }), /ERR_FILE_NOT_FOUND/);
  });
});

test("readiness is asked of this job's own page, so the last page staying up cannot pass", async () => {
  await withCss(async ({ dir, css }) => {
    const asked = [];
    const chrome = scriptedChrome({ ready: (expression) => { asked.push(expression); return true; } });
    await drawPreviews([{ path: "og/a.png", html: L + "a" }, { path: "og/b.png", html: L + "b" }], { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome, ...quiet });
    assert.equal(asked.length, 2);
    assert.match(asked[0], /job-0\.html/);
    assert.match(asked[1], /job-1\.html/);
    assert.match(asked[0], /readyState === 'complete'/);
  });
});

test("a changed font file, with the same stylesheet text, draws again", async () => {
  const { FONT_FILES } = await import("../lib/build-site.mjs");
  await withCss(async ({ dir, css }) => {
    const fontDir = join(dir, "fonts-in");
    mkdirSync(fontDir);
    const setFonts = (text) => { for (const p of FONT_FILES) writeFileSync(join(fontDir, p.slice("fonts/".length)), text); };
    const drawn = [];
    const run = (extra = {}) => drawPreviews([{ path: "og/a.png", html: L + "a" }], { mode: "required", cssFile: css, fontDir, cacheDir: join(dir, "c"), chrome: fakeChrome(drawn), ...quiet, ...extra });
    setFonts("one");
    await run();
    await run();
    assert.equal(drawn.length, 1, "the same fonts are a cache hit");
    setFonts("two");
    await run();
    assert.equal(drawn.length, 2, "new font bytes draw again");
    await run({ fontDir: undefined });
    assert.equal(drawn.length, 3, "no fonts at all is another picture");
  });
});

// A browser whose tabs come from `tabs`: each entry is { eval, ... } overrides of a working tab.
function hangingChrome({ tabs, launch = async () => {}, hangClose = false } = {}) {
  const opened = [];
  const never = new Promise(() => {});
  const chrome = { opened, find: () => "fake", launch: async () => {
    await launch();
    return {
      newTab: async () => {
        const make = tabs[Math.min(opened.length, tabs.length - 1)];
        opened.push(1);
        let url = "";
        return {
          send: async (method, params) => { if (method === "Page.navigate") url = params.url; },
          waitFor: async () => true,
          eval: async () => true,
          screenshot: async () => Buffer.from(`png:${readFileSync(new URL(url), "utf8")}`),
          close: async () => { if (hangClose) await never; },
          ...make,
        };
      },
      close: async () => { if (hangClose) await never; },
    };
  } };
  return chrome;
}
const stuck = { eval: () => new Promise(() => {}) };
const fast = { jobMs: 40, startMs: 40, closeMs: 40 };

test("a Chrome that never answers cannot hang the build: the job times out", async () => {
  await withCss(async ({ dir, css }) => {
    const lines = [];
    const jobs = () => [{ path: "og/a.png", html: L + "a" }];
    const out = await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: hangingChrome({ tabs: [stuck], hangClose: true }), timeouts: fast, log: (l) => lines.push(l) });
    assert.deepEqual(out, {});
    assert.match(lines.join("\n"), /og\/a\.png.*timed out/);
    assert.deepEqual(readdirSync(join(dir, "c1")), []);
    await assert.rejects(drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: hangingChrome({ tabs: [stuck], hangClose: true }), timeouts: fast, ...quiet }), /timed out/);
  });
});

test("a job that times out costs one picture: the next one gets a fresh tab", async () => {
  await withCss(async ({ dir, css }) => {
    const chrome = hangingChrome({ tabs: [stuck, {}] });
    const out = await drawPreviews([{ path: "og/a.png", html: L + "a" }, { path: "og/b.png", html: L + "b" }], { mode: "auto", cssFile: css, cacheDir: join(dir, "c"), chrome, timeouts: fast, ...quiet });
    assert.deepEqual(Object.keys(out), ["og/b.png"]);
    assert.equal(chrome.opened.length, 2);
  });
});

test("two timeouts in a row stop the run; the rest are not tried", async () => {
  await withCss(async ({ dir, css }) => {
    const chrome = hangingChrome({ tabs: [stuck] });
    const lines = [];
    const jobs = ["a", "b", "c", "d"].map((n) => ({ path: `og/${n}.png`, html: L + n }));
    const out = await drawPreviews(jobs, { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome, timeouts: fast, log: (l) => lines.push(l) });
    assert.deepEqual(out, {});
    assert.equal(chrome.opened.length, 2);
    assert.equal(lines.filter((l) => /not drawn, og\//.test(l)).length, 2);
    assert.match(lines.join("\n"), /stopped.*in a row/);
    await assert.rejects(drawPreviews(jobs, { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: hangingChrome({ tabs: [stuck] }), timeouts: fast, ...quiet }), /stopped.*in a row/);
  });
});

test("a browser that never starts times out once for the whole run", async () => {
  await withCss(async ({ dir, css }) => {
    let launches = 0;
    const chrome = hangingChrome({ tabs: [{}], launch: () => { launches++; return new Promise(() => {}); } });
    const lines = [];
    const out = await drawPreviews([{ path: "og/a.png", html: L + "a" }, { path: "og/b.png", html: L + "b" }], { mode: "auto", cssFile: css, cacheDir: join(dir, "c"), chrome, timeouts: fast, log: (l) => lines.push(l) });
    assert.deepEqual(out, {});
    assert.equal(launches, 1);
    assert.match(lines.join("\n"), /would not start.*timed out/);
  });
});

test("a cached picture is still served when the browser hangs", async () => {
  await withCss(async ({ dir, css }) => {
    const jobs = () => [{ path: "og/a.png", html: L + "a" }];
    await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome: fakeChrome([]), ...quiet });
    const out = await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome: hangingChrome({ tabs: [stuck] }), timeouts: fast, ...quiet });
    assert.deepEqual(Object.keys(out), ["og/a.png"]);
  });
});

// A clock that moves `step` ms each time it is read.
const clock = (step) => { let t = 1e12; return () => (t += step); };

test("the time limit: over 120 s is a problem, 120 s is not", () => {
  assert.equal(BUDGET.seconds, 120);
  assert.deepEqual(checkBudget({ "a.png": 1 }, 120), []);
  assert.match(checkBudget({ "a.png": 1 }, 120.5).join(), /took .* over the 120 s limit/);
});

test("a slow run is a warning in auto and a failure in required", async () => {
  await withCss(async ({ dir, css }) => {
    const jobs = () => [{ path: "og/a.png", html: L + "a" }];
    const lines = [];
    const out = await drawPreviews(jobs(), { mode: "auto", cssFile: css, cacheDir: join(dir, "c1"), chrome: fakeChrome([]), now: clock(100000), log: (l) => lines.push(l) });
    assert.ok(out["og/a.png"]);
    assert.match(lines.join("\n"), /warning, drawing took/);
    await assert.rejects(drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c2"), chrome: fakeChrome([]), now: clock(100000), ...quiet }), /over budget.*took/);
  });
});

test("a warm run is not judged on time, however slow the clock", async () => {
  await withCss(async ({ dir, css }) => {
    const jobs = () => [{ path: "og/a.png", html: L + "a" }];
    await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome: fakeChrome([]), ...quiet });
    const lines = [];
    await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome: fakeChrome([]), now: clock(500000), log: (l) => lines.push(l) });
    assert.doesNotMatch(lines.join("\n"), /took/);
  });
});

test("a run that passes the time limit stops drawing instead of running on", async () => {
  await withCss(async ({ dir, css }) => {
    const drawn = [];
    const lines = [];
    const jobs = ["a", "b", "c"].map((n) => ({ path: `og/${n}.png`, html: L + n }));
    const out = await drawPreviews(jobs, { mode: "auto", cssFile: css, cacheDir: join(dir, "c"), chrome: fakeChrome(drawn), now: clock(70000), log: (l) => lines.push(l) });
    assert.ok(drawn.length < 3);
    assert.equal(Object.keys(out).length, drawn.length);
    assert.match(lines.join("\n"), /stopped.*120 s/);
  });
});

test("the cache keeps what a run used and drops pictures not used for 30 days", async () => {
  const { utimesSync, existsSync } = await import("node:fs");
  await withCss(async ({ dir, css }) => {
    const cacheDir = join(dir, "c");
    const jobs = () => [{ path: "og/a.png", html: L + "a" }];
    await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir, chrome: fakeChrome([]), ...quiet });
    const [used] = readdirSync(cacheDir);
    const day = 86400000;
    const old = (name, age) => { writeFileSync(join(cacheDir, name), "x"); utimesSync(join(cacheDir, name), new Date(Date.now() - age), new Date(Date.now() - age)); };
    const stale = `${"a".repeat(64)}.png`;
    const recent = `${"b".repeat(64)}.png`;
    old(stale, 40 * day);
    old(recent, 5 * day);
    writeFileSync(join(cacheDir, "notes.txt"), "mine");
    old(used, 60 * day); // used today even though it was old: a hit counts as use
    const drawn = [];
    await drawPreviews(jobs(), { mode: "required", cssFile: css, cacheDir, chrome: fakeChrome(drawn), ...quiet });
    assert.equal(drawn.length, 0, "it was a hit");
    assert.ok(existsSync(join(cacheDir, used)), "a hit keeps its picture");
    assert.ok(existsSync(join(cacheDir, recent)));
    assert.ok(!existsSync(join(cacheDir, stale)));
    assert.ok(existsSync(join(cacheDir, "notes.txt")), "only picture files are touched");
  });
});

test("the scratch folder is named for the process", async () => {
  const { readdirSync: ls } = await import("node:fs");
  await withCss(async ({ dir, css }) => {
    let seen = "";
    const chrome = fakeChrome([]);
    const launch = chrome.launch;
    chrome.launch = async () => { seen = ls(tmpdir()).find((n) => n.startsWith(`mambo-previews-${process.pid}-`)) ?? ""; return launch(); };
    await drawPreviews([{ path: "og/a.png", html: L + "a" }], { mode: "required", cssFile: css, cacheDir: join(dir, "c"), chrome, ...quiet });
    assert.ok(seen);
  });
});
