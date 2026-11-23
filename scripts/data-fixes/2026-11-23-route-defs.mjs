// One-off, run 11-23-26: completes data/route-defs.json after the route run stopped part way
// (the public street-data service stopped answering). Adds the routes that can be written with
// street corners alone, and lists the rest as pending with the reason. Readings are the
// session's, from the published 2026 maps; every route stays "unreviewed".
// Run: node scripts/data-fixes/2026-11-23-route-defs.mjs
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("../../data/route-defs.json", import.meta.url);
const defs = JSON.parse(readFileSync(path, "utf8"));

const base = { year: 2026, review: "unreviewed" };
const biloxi = { town: "Biloxi", bbox: [30.38, -88.93, 30.42, -88.86] };
const gulfport = { town: "Gulfport", bbox: [30.35, -89.12, 30.40, -89.06] };

Object.assign(defs.routes, {
  "biloxi-main": {
    ...biloxi, ...base, directionKnown: true,
    start: { street: "Main Street", cross: "Esters Boulevard" },
    legs: [
      { along: "Main Street", to: "Beach Boulevard" },
      { along: "Beach Boulevard", to: "Lameuse Street" },
      { along: "Lameuse Street", to: "Dr. Martin Luther King Jr. Boulevard" },
      { along: "Dr. Martin Luther King Jr. Boulevard", to: "Reynoir Street" },
      { along: "Reynoir Street", to: "Howard Avenue" },
      { along: "Howard Avenue", to: "Porter Avenue" },
      { along: "Porter Avenue", to: "Beach Boulevard" },
    ],
    "read from": ["wlox-2026", "biloxi-2026", "cta-maps-2026"],
    note: "Shared by two parades; the city map says they follow the same route.",
  },
  "second-liners": {
    ...biloxi, ...base, directionKnown: false,
    start: { street: "Howard Avenue", cross: "Bellman Street" },
    legs: [
      { along: "Howard Avenue", to: "Reynoir Street" },
      { along: "Reynoir Street", to: "Dr. Martin Luther King Jr. Boulevard" },
      { along: "Dr. Martin Luther King Jr. Boulevard", to: "Howard Avenue" },
      { along: "Howard Avenue", to: "Bellman Street" },
    ],
    "read from": ["wlox-2026", "biloxi-2026"],
    note: "The city says it begins and ends on Bellman Street. Which way round is not shown.",
  },
  gemini: {
    ...gulfport, ...base, directionKnown: false,
    start: { street: "25th Avenue", cross: "19th Street" },
    legs: [
      { along: "25th Avenue", to: "14th Street" },
      { along: "14th Street", to: "27th Avenue" },
      { along: "27th Avenue", to: "13th Street" },
      { along: "13th Street", to: "24th Avenue" },
      { along: "24th Avenue", to: "14th Street" },
      { along: "14th Street", to: "22nd Avenue" },
      { along: "22nd Avenue", to: "15th Street" },
      { along: "15th Street", to: "24th Avenue" },
      { along: "24th Avenue", to: "14th Street" },
      { along: "14th Street", to: "25th Avenue" },
      { along: "25th Avenue", to: "19th Street" },
    ],
    "read from": ["wlox-2026", "cta-maps-2026"],
    note: "Low confidence. The map shows two loops off 14th Street; the order round them is a guess.",
  },
});

const needsPoint = "Needs a start or end point that is not a street corner; waits on street data.";
defs.pending = {
  "long-beach": needsPoint,
  "pine-island": needsPoint,
  nereids: needsPoint,
  diamondhead: `${needsPoint} One street on the map is unnamed.`,
  seahorse: needsPoint,
  pawseidon: needsPoint,
  "north-bay": needsPoint,
  "second-street": needsPoint,
  "biloxi-childrens": "Start corner is uncertain; waits on the developer or street data.",
};

writeFileSync(path, `${JSON.stringify(defs, null, 2)}\n`);
console.log(`${Object.keys(defs.routes).length} routes defined, ${Object.keys(defs.pending).length} pending`);
