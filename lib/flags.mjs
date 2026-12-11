// Feature flags. Unfinished work merges behind a flag that is off on the live page; previews turn
// every flag on; a device with an admin key may turn one on for itself. Pure and browser-safe.
// A feature ships by deleting its flag and the code that ran with it off.
export const FLAG_NAME = /^[a-z][a-z0-9-]{1,39}$/;

// Where a device keeps the flags it turned on for itself: { "<name>": true }, under the edition's
// storagePrefix ("mambo-" gives "mambo-flags").
export const deviceKey = (prefix) => `${prefix}flags`;

// Takes the parsed object of data/flags.json ({ "flags": { "<name>": "<one sentence>" } }); returns the names.
export function readFlagList(json) {
  const flags = json?.flags;
  if (flags === null || typeof flags !== "object" || Array.isArray(flags)) throw new Error("flags list: expected { \"flags\": { name: sentence } }");
  for (const [name, sentence] of Object.entries(flags)) {
    if (!FLAG_NAME.test(name)) throw new Error(`flags list: bad flag name ${JSON.stringify(name)}`);
    if (typeof sentence !== "string" || !sentence.trim()) throw new Error(`flags list: ${name} needs a sentence saying what it does`);
  }
  return Object.keys(flags);
}

// The mode a build runs with: the --flags value, else MAMBO_FLAGS, else none.
export const flagMode = (arg, env = {}) => arg ?? (env.MAMBO_FLAGS || "none");

// `mode` is "none", "all" or a comma list of names. Returns name -> boolean for every known name.
export function resolveFlags(names, mode) {
  const m = String(mode ?? "").trim();
  if (!m) throw new Error("flags: give none, all or a list of names");
  const wanted = m === "all" ? names : m === "none" ? [] : m.split(",").map((s) => s.trim()).filter(Boolean);
  for (const w of wanted) if (!names.includes(w)) throw new Error(`flags: unknown flag ${w}`);
  return Object.fromEntries(names.map((n) => [n, wanted.includes(n)]));
}

// What this device runs with: the build's value, or on when the device turned it on. Only names the build knows.
export function effectiveFlags(built, device) {
  return Object.fromEntries(Object.keys(built).map((n) => [n, built[n] === true || device?.[n] === true]));
}

// on(name): a typo throws instead of quietly hiding a feature.
export function makeOn(flags) {
  return (name) => {
    if (!Object.hasOwn(flags, name)) throw new Error(`unknown flag: ${name}`);
    return flags[name] === true;
  };
}

// The device copy from storage (localStorage). Blocked storage or bad JSON reads as none.
export function readDeviceFlags(storage, prefix) {
  try {
    const v = JSON.parse(storage?.getItem(deviceKey(prefix)) ?? "null");
    if (v === null || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([n, on]) => on === true && FLAG_NAME.test(n)));
  } catch {
    return {};
  }
}
