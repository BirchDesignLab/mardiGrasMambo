import { readdirSync } from "node:fs";

export async function featureTours(build) {
  const flags = Object.values(build?.flags ?? {});
  if (!flags.length || !flags.every(Boolean)) return;
  const dir = new URL("./tours/", import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".mjs")).sort()) {
    const tour = await import(new URL(file, dir));
    await tour.run(build);
    console.log("Passed", file);
  }
}
