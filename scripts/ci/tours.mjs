// Feature tours: each .mjs file in tours/ exports `async function run(build)` and throws on failure.
// They run only on a build with every flag on. Each comes back as a step of the phone check's tour,
// a thrown error as that step's problem, and the next tour still runs.
import { existsSync, readdirSync } from "node:fs";

export async function featureTours(build) {
  const flags = Object.values(build?.flags ?? {});
  if (!flags.length || !flags.every(Boolean)) return [];
  const dir = new URL("./tours/", import.meta.url);
  if (!existsSync(dir)) return [];
  const steps = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".mjs")).sort()) {
    let problems = [];
    try {
      const tour = await import(new URL(file, dir));
      await tour.run(build);
    } catch (e) {
      problems = [`threw: ${String(e?.message ?? e).split("\n")[0]}`];
    }
    steps.push({ label: `Feature tour: ${file.replace(/\.mjs$/, "")}`, problems });
  }
  return steps;
}
