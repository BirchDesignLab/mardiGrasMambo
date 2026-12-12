// Makes a device key on this machine, for the first key (later keys can be made on the screen by a
// key that may). Writes three files to a folder outside the repo: key.txt (the key), key-qr.svg (a
// QR that puts the key on a phone when scanned from the PC's screen) and add-key.txt (the inputs
// for the "Add admin key" workflow, which stores only the key's hash). Nothing is sent anywhere
// and no database is touched; the key is never printed.
//
// Usage: node scripts/admin/new-key.mjs --name "<device>" --preset owner|status|qa
//          [--label organiser|city|volunteer] --expires YYYY-MM-DD --out <folder outside the repo>
//   The name is a device name, never a person's: it shows in the public run log.
//   Then start the "Add admin key" workflow from the Actions tab and paste the printed inputs.
//   Keep the folder out of chats, notes and commits.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CAPABILITIES, EXPIRES_MAX_DAYS, PRESETS, keyHash, newId, newKey, validateNewKey } from "../../lib/admin.mjs";
import { qrSvg } from "../../lib/qr.mjs";

const DAY_MS = 86_400_000;
const FILES = ["key.txt", "key-qr.svg", "add-key.txt"];
const PURPOSE = "Scan to put this key on a device";
const WORKFLOW = "Start Actions, Add admin key, Run workflow, and paste these. They show in the public run log; the hash is safe to show.";

// The files and the words to print for one key; nothing is written. A key made here has no scope.
export async function planKey({ name, preset, label, expires }, { now = Date.now(), origin, random } = {}) {
  const errors = {};
  const known = typeof preset === "string" && Object.hasOwn(PRESETS, preset);
  if (!known) errors.preset = `One of: ${Object.keys(PRESETS).join(", ")}.`;
  // The maker here is the machine's owner: every capability, no scope, as long a life as a key may have.
  const maker = { capabilities: Object.keys(CAPABILITIES), scope: {}, expires: now + (EXPIRES_MAX_DAYS + 1) * DAY_MS };
  const v = validateNewKey({ name, label, capabilities: known ? PRESETS[preset] : [], scope: null, expires: typeof expires === "string" ? expires : "" }, maker, now);
  Object.assign(errors, v.errors);
  if (!known) delete errors.capabilities;
  if (typeof origin !== "string" || !origin.startsWith("https://")) errors.origin = "data/edition.json needs an https origin for the QR link.";
  if (Object.keys(errors).length) return { ok: false, errors };

  const key = newKey(random);
  const id = newId(random);
  const inputs = [
    ["hash", await keyHash(key)], ["id", id], ["name", v.value.name], ["label", v.value.label],
    ["capabilities", v.value.capabilities.join(",")], ["scope", JSON.stringify(v.value.scope)], ["expires", expires],
  ].map(([k, value]) => `${k}: ${value}`).join("\n");
  const svg = qrSvg(`${origin.replace(/\/+$/, "")}/#/admin/key/${key}`, { size: 320, label: PURPOSE });
  if (svg === "") return { ok: false, errors: { origin: "The origin is too long for a QR." } };
  const shown = [
    "The name is a device name, never a person's.",
    `Key id: ${id}`,
    `Files written: ${FILES.join(", ")}`,
    "",
    inputs,
    "",
    WORKFLOW,
    "",
  ].join("\n");
  return { ok: true, id, files: { "key.txt": `${key}\n`, "key-qr.svg": svg, "add-key.txt": `${inputs}\n` }, shown };
}

// True when `path` is one of `roots` or inside one.
export const insideAny = (path, roots) => roots.some((root) => {
  const rel = relative(resolve(root), resolve(path));
  return rel === "" || !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
});

const git = (dir, args) => {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

// The repo's own roots (this checkout, the folder git reports, the main checkout a worktree hangs from),
// plus any git folder an existing parent of `out` belongs to.
function repoRoots(repo, out) {
  const roots = [repo];
  const top = git(repo, ["rev-parse", "--show-toplevel"]);
  if (top) roots.push(top);
  const common = git(repo, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common) roots.push(dirname(common));
  let parent = resolve(out);
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  const around = git(parent, ["rev-parse", "--show-toplevel"]);
  if (around) roots.push(around);
  return roots;
}

async function main() {
  const usage = 'usage: node scripts/admin/new-key.mjs --name "<device>" --preset owner|status|qa [--label organiser|city|volunteer] --expires YYYY-MM-DD --out <folder outside the repo>';
  let values;
  try {
    ({ values } = parseArgs({ options: { name: { type: "string" }, preset: { type: "string" }, label: { type: "string" }, expires: { type: "string" }, out: { type: "string" } } }));
  } catch (e) {
    console.error(`${e.message}\n${usage}`);
    process.exit(1);
  }
  const repo = fileURLToPath(new URL("../../", import.meta.url));
  if (!values.out) {
    console.error(`Give --out, a folder outside the repo.\n${usage}`);
    process.exit(1);
  }
  const out = resolve(values.out);
  if (insideAny(out, repoRoots(repo, out))) {
    console.error("Refused: --out is inside the repo or a git folder. Pick a folder outside it, so the key can never be committed.");
    process.exit(1);
  }
  const origin = JSON.parse(readFileSync(resolve(repo, "data/edition.json"), "utf8")).origin;
  const plan = await planKey({ ...values, label: values.label ?? "volunteer" }, { origin });
  if (!plan.ok) {
    console.error(`${Object.values(plan.errors).join("\n")}\n${usage}`);
    process.exit(1);
  }
  if (FILES.some((f) => existsSync(resolve(out, f)))) {
    console.error(`Refused: ${out} already holds key files. Pick a new folder.`);
    process.exit(1);
  }
  mkdirSync(out, { recursive: true });
  for (const [file, text] of Object.entries(plan.files)) writeFileSync(resolve(out, file), text, { flag: "wx" });
  console.log(plan.shown);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main();
