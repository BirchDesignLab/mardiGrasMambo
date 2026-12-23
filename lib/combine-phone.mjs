// The phone's core modules go out as one file, app.mjs, made with the existing pinned minifier: fewer trips
// on a slow signal, and one file compresses better than fifty. The source stays in modules; only the build
// joins them, and a build without the minifier serves them as they are. The price is an update: any change
// to the page's code sends the whole file again, in the background, while the copy in use keeps working. A
// change to dates, routes or notices sends only data.
// A switched-off feature never goes into that file. It keeps its own pack, saved only by a phone that turned
// the feature on for itself, and takes what it shares with the page from app.mjs, so there is one copy of
// every shared module and of its state.
import { posix } from "node:path";
import { FEATURE_PACKS, packOf } from "./packs.mjs";

// Keep both shared admin imports at their original URLs. Neither app gets its own copy.
// Map and admin entry points still load on demand, even in a build without maps.
const separate = new Set(["admin/app.mjs", "map.mjs", "lib/flags.mjs", "lib/report.mjs"]);

const NAMED = /\b(import|export)\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
const ANY = /\b(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g;
const resolve = (from, spec) => posix.join(posix.dirname(from), spec);
const namesIn = (list) => list.split(",").map((n) => n.trim()).filter(Boolean).map((n) => {
  const [name, as = name] = n.split(/\s+as\s+/);
  return { name, as };
});

export async function combinePhone(esbuild, { flags, siteFiles, libFiles }) {
  if (!esbuild) return null;
  const read = (path) => (path.startsWith("lib/") ? libFiles[path.slice(4)] : siteFiles[path]);
  const inCore = (path) => !separate.has(path) && packOf(path, flags) === "core";
  const off = Object.entries(FEATURE_PACKS).filter(([name]) => flags[name] !== true).flatMap(([, paths]) => paths)
    .filter((path) => typeof read(path) === "string");

  // What switched-off features take from the core, each under one short name that app.mjs exports.
  const shared = new Map(); // module -> Map(its export -> the name in app.mjs)
  let count = 0;
  for (const path of off) {
    for (const [, , names, spec] of read(path).matchAll(NAMED)) {
      const from = resolve(path, spec);
      if (!inCore(from)) continue;
      if (!shared.has(from)) shared.set(from, new Map());
      for (const { name } of namesIn(names)) if (!shared.get(from).has(name)) shared.get(from).set(name, `m${count++}`);
    }
  }
  const lent = [...shared].map(([path, names]) => `export { ${[...names].map(([name, as]) => `${name} as ${as}`).join(", ")} } from "./${path}";`).join("\n");

  const modules = new Set();
  const result = await esbuild.build({
    entryPoints: ["app.mjs"], write: false, bundle: true, format: "esm", charset: "utf8",
    minify: true, legalComments: "none",
    plugins: [{
      name: "phone",
      setup(build) {
        // Read exactly the input snapshot used for the ordinary module build.
        build.onResolve({ filter: /.*/ }, ({ path, importer, kind }) => {
          const file = posix.join(posix.dirname(importer), path);
          if (separate.has(file) || (kind === "dynamic-import" && off.includes(file))) return { path: "./" + file, external: true };
          if (!inCore(file)) throw new Error("Unexpected phone import: " + file);
          return { path: file, namespace: "phone" };
        });
        build.onLoad({ filter: /.*/, namespace: "phone" }, ({ path }) => {
          const contents = read(path);
          if (typeof contents !== "string") throw new Error("Missing phone module: " + path);
          modules.add(path);
          return { contents: path === "app.mjs" && lent ? `${contents}\n${lent}` : contents, loader: "js" };
        });
      },
    }],
  });

  // A switched-off feature's text with its core imports taken from app.mjs. An import this cannot
  // redirect (a whole module, or import() of one) would ask for a file that is not there: it stops the build.
  const redirect = (path, text) => {
    const app = (path.includes("/") ? "../" : "./") + "app.mjs";
    const out = text.replace(NAMED, (all, verb, names, spec) => {
      const lentNames = shared.get(resolve(path, spec));
      if (!lentNames) return all;
      return `${verb} { ${namesIn(names).map(({ name, as }) => `${lentNames.get(name)} as ${as}`).join(", ")} } from "${app}"`;
    });
    for (const [, spec] of out.matchAll(ANY)) {
      const target = resolve(path, spec);
      if (target !== "app.mjs" && modules.has(target)) throw new Error(`${path} imports ${target} in a way the combined build cannot redirect`);
    }
    return out;
  };
  return { modules, code: result.outputFiles[0].text, off, redirect };
}
