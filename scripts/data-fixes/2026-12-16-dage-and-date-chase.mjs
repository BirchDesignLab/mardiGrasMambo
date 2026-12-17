// One-off, 12-16-26: D.A.G.E. added as a series (parade, St. John the Baptist Parish; the series entry went into
// data/regions/la-bayou/events.json and data/ids.json by hand), plus a retry on the open Louisiana date questions
// (issue 292). Every page below was opened and read on 12-16-26; only what a page states is written.
// Not written: Pointe Coupee, Addis, Iowa Chicken Run (no 2027 date on any page we could open; Visit Jeff Davis
// blocked automated reads). New Roads Lions Club listing is not a stated parade: left out.
// Usage: node scripts/data-fixes/2026-12-16-dage-and-date-chase.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const CHECKED = "2026-12-16";

if (!dry) {
  const path = join(root, "data", "publishers.json");
  const file = JSON.parse(readFileSync(path, "utf8"));
  if (!file.publishers["bogalusa-daily-news"]) file.publishers["bogalusa-daily-news"] = { name: "The Bogalusa Daily News", url: "https://bogalusadailynews.com" };
  writeFileSync(path, JSON.stringify(file, null, 2) + "\n");
  const idsPath = join(root, "data", "ids.json");
  const ids = JSON.parse(readFileSync(idsPath, "utf8"));
  if (!ids.ids.some((e) => e.kind === "publisher" && e.id === "bogalusa-daily-news")) ids.ids.push({ kind: "publisher", id: "bogalusa-daily-news", appeared: CHECKED });
  const kinds = [...new Set(ids.ids.map((e) => e.kind))];
  ids.ids.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.id.localeCompare(b.id));
  writeFileSync(idsPath, JSON.stringify(ids, null, 2) + "\n");
}

const run = (args) => {
  if (dry) args.push("--dry-run");
  console.log(execFileSync(process.execPath, ["scripts/add-run.mjs", ...args, "--checked", CHECKED], { cwd: root, encoding: "utf8" }).trim());
};

// D.A.G.E.: date and lineup place only; the minutes state no start time.
run(["--series", "dage", "--date", "2027-02-07", "--source", "sjb-council-minutes-2026-11-10",
  "--note", "The parish permit gives the date and says the parade route begins lineup at the St. John Community Center and ends at Fairway Drive and Belle Terre Blvd. No start time is written. The minutes name no town; the Community Center is in LaPlace per a WBRZ report of Jul 31, 2020 (https://www.wbrz.com/news/covid-19-testing-available-at-st-john-parish-community-center). The parish site refused automated reads."]);

// MCCA: Bogalusa Daily News, Dec 9, 2026 story on the royalty announcement.
run(["--series", "krewe-of-mcca", "--date", "2027-02-06", "--time", "13:00", "--source", "bogalusa-daily-news-mcca-2027",
  "--new-source", "bogalusa-daily-news-mcca-2027|The Bogalusa Daily News, Krewe of MCCA royalty for the 47th carnival season (Dec 9, 2026)|news|bogalusa-daily-news|https://bogalusadailynews.com/2026/12/09/let-the-good-times-roll-krewe-of-mcca-unveils-royalty-for-47th-carnival-season/"]);

// Ascension Mambo: the Louisiana Record page (Oct 12, 2026 council meeting) states the permit as 3 to 5 pm,
// with the organizers asking for a 3 pm start so the city has cleanup time. The Ascension tourism page earlier
// cited for 3 pm could not be found (its event URL is a 404; the tourism listing has no 2027 date or time).
// The earlier "2 pm to 6 pm" note is not on the page as read today.
run(["--series", "krewe-of-ascension-mambo", "--date", "2027-01-30", "--time", "15:00", "--source", "louisiana-record-mambo-2027",
  "--note", "The Gonzales council record (as summarized by The Louisiana Record) approves the parade for 3 pm to 5 pm; organizers asked for a 3 pm start so the city has cleanup time. No tourism page listing a 2027 time could be found, so this time rests on that one news summary."]);

// Lebeau: the cited tourism page lists the festival (which includes the parade) at 1 pm to 8 pm; no separate parade time.
run(["--series", "lebeau-mardi-gras", "--date", "2027-01-16", "--time", "13:00", "--source", "st-landry-2027",
  "--note", "1 pm is the start of the whole Lebeau Mardi Gras Festival (1 pm to 8 pm on the cited page); the page gives no separate parade time."]);
