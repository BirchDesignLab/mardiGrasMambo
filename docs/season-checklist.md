# Season checklist

The yearly pass over the data, in the order it is done. About 20 hours a season by hand; the bot does the rest. Add a step here whenever a feature adds a yearly check.

Region ids used below: `ms-coast`, `al-mobile`, `la-nola`, `la-bayou`, `la-capital`, `la-acadiana`, `la-southwest`, `la-north` (the folders under `data/regions/`).

## Each year, by month

| Month | Chore | Hand work |
|---|---|---|
| February, after Fat Tuesday | Season report card and dataset release. Close the season's issues. Put the bot back to weekly. | 30 min |
| March to August | Nothing by hand. The bot stays quiet; the source watcher keeps its issue. Read the "Season data: source health" issue once a month. | 10 min a month |
| September | Check that each finder's index page still reads; fix a finder if a publisher redesigned its site. | 0 to 1 h |
| October to November | Street files and map cuts only if a route failed or a region changed (the build says so). Reread this checklist. | 0 to 3 h |
| December | The date pass, within 48 hours of each region's lists coming out. The Northshore's list comes out in mid-December. | about 3.5 h |
| January | Notices by region; the New Orleans council order in late January; town pages; bot pull requests within a day. | about 8 h |
| February, to Fat Tuesday | Bot pull requests within a day; moves and rain-outs as statuses on the run. | about 2 h plus the day-of scan |

The Season data workflow (`.github/workflows/season-data.yml`) runs on the schedule in that file: more often in season, weekly the rest of the year. Putting it back to weekly is the first chore after Fat Tuesday.

## Dates (late December)

Start once the coast-wide lists and the city pages for the season are out.

1. Find the season's lists. The finder's proposals are in the "Season data: source health" issue. Set each parser's address to the new page (`lib/parsers/index.mjs`; a source's `note` there says when its address changes).
2. Run the Season data workflow by hand: Actions, Season data, Run workflow. Read the pull request body for what it entered and what it held.
3. List what is still open: `node scripts/add-run.mjs --todo <region>`. Open the organizer and city pages it lists. Pages that refuse scripts are read by a person in a browser.
4. Add each date read from a page: `node scripts/add-run.mjs --series <id> --date YYYY-MM-DD --source <id>` (add `--new-source` for a page not yet in the region's sources, `--slot-exception "<reason>"` for a date off the usual slot). A date two separate readings agree on goes in; where they disagree, enter the organizer's or city's own page and record the other reading with `--note`.
5. Open a pull request. A maintainer reviews it.

## Notices (January)

Per region, read the official pages and enter what they post. At most three short notices per city.

- Kinds typed: `closure`, `bus`, `tow`. Rules and help are one link per city to its official rules page, not typed text. Read a rack card or flyer yourself before using it.
- Pages to read each year, by region:
  - Mississippi coast: Biloxi traffic and parade page (https://biloxi.ms.us/mardi-gras-safety-traffic-what-you-need-to-know/); Ocean Springs news page (https://oceansprings-ms.gov); Pascagoula, Gautier, Pass Christian and Long Beach city pages; Diamondhead (https://diamondhead.ms.gov); Coast Transit Authority detour maps (https://coasttransit.com).
  - New Orleans area: NOLA Ready Mardi Gras pages, covering what to bring, safety and first aid, and transportation (https://ready.nola.gov/mardi-gras/); New Orleans City Council parade order (https://council.nola.gov); RTA Mardi Gras guide (https://www.norta.com); Jefferson Parish and its towns, with JP Transit's Mardi Gras post (https://jptransit.org); Covington Police Department's parade route and safety page (https://www.covla.com); St. Bernard Parish Sheriff's Office parade deputies post (https://sbso.org); the Northshore towns' own pages.
  - Mobile and Baldwin County: City of Mobile safety tips and general information (https://www.cityofmobile.gov/mardi-gras-safety-tips/); Mobile County Mardi Gras page (https://www.mobilecountyal.gov/mardi-gras/); Gulf Shores (https://gulfshoresal.gov/1427/Mardi-Gras-Parade); Orange Beach (https://orangebeachal.gov/427/Mardi-Gras); Fairhope (https://fairhopemardigras.com); Daphne, Foley and Elberta city pages; Wave Transit.
  - Acadiana: Lafayette, LCG Mardi Gras information (https://www.lafayettela.gov/news/posts/2026-mardi-gras-information/, hub at https://www.lafayettela.gov/mardi-gras/); Scott (https://www.cityofscott.org/2026-scott-mardi-gras-parade); Youngsville (https://www.youngsville.us); Iberia Parish road closures (https://iberiaparishgovernment.com/mardi-gras-parade-road-closures/, last posted for 2025); Opelousas (https://www.cityofopelousas.com), New Iberia (https://cityofnewiberia.com), Jennings (https://www.cityofjennings.com) and Morgan City (https://www.cityofmc.com) had nothing posted yet.
  - Bayou: Thibodaux Police parade routes and safety tips (https://thibodauxpd.wordpress.com); Assumption Parish Sheriff's Office announcements for Napoleonville (https://www.assumptionsheriff.com); Town of Grand Isle events (https://townofgrandisle.com/events/); nothing posted yet at Terrebonne Parish for Houma (https://www.tpcg.org) and Explore Houma (https://explorehouma.com/do/mardi-gras/), Lafourche Parish for Golden Meadow (https://www.lafourchegov.org), or St. John the Baptist Parish for LaPlace (https://www.sjbparish.gov).
  - Capital area: Pointe Coupee Sheriff's Office closures for New Roads, as reported by WBRZ (https://www.wbrz.com/news/pointe-coupee-sheriff-s-office-announces-road-closures-during-new-roads-parades); Louisiana DOTD special-event closures (https://wwwapps.dotd.la.gov/administration/announcements/), which carried the Oshun parade in Baton Rouge; Town of Addis entry packet (https://www.addisla.org); nothing posted yet at the City of Baton Rouge (https://www.brla.gov), Spanish Town (https://mardigrasspanishtown.com), Zachary (https://www.cityofzachary.com) or Hammond (https://www.hammond.org).
  - North Louisiana: Shreveport Police Mardi Gras safety release (https://www.shreveportla.gov/DocumentCenter/View/29915/02032026mardigrad); Rapides Parish Journal for the Pineville Night of Lights closure (https://rapidesparishjournal.com/2026/02/06/road-closure-for-night-of-lights-mardi-gras-parade/); nothing posted yet at Alexandria (https://www.cityofalexandriala.com), Natchitoches (https://www.natchitochesla.gov) or West Monroe (https://www.cityofwestmonroe.com). Explore Alexandria-Pineville's 2026 guide (https://explorealexandriapineville.com) refused a plain request.
  - Southwest Louisiana: Lake Charles special event traffic plan, as printed by Calcasieu.info (https://calcasieu.info/lake-charles-outlines-2026-mardi-gras-traffic-plan-ryan-street-closures-and-parade-schedule/); the city's own site (https://www.cityoflakecharles.com) carried nothing on the home page.
  - Inland Mississippi: Hattiesburg news page (https://www.hattiesburgms.com/news-updates/), where the Caerus closures post last read 2019 and the 2026 season post listed no closures; Meridian (https://meridianms.org), Laurel (Jones County Sheriff's Office, https://www.jonesso.com/press-releases/) and Olive Branch (https://www.obms.us) had nothing posted yet.
  - Inland Alabama: Huntsville Police traffic adjustments for the Mardi Gras parade (https://www.huntsvilleal.gov/hpd-announces-downtown-traffic-adjustments-for-mardi-gras-parade/); City of Auburn Open Line (https://openline.auburnalabama.org/article/9538/); Prattville special events Mardi Gras page (https://prattvilleal.gov/departments/special-events/mardi-gras-celebration/) refused a plain request, so a person reads it in a browser; Cullman (https://www.cullmanal.gov), Gadsden (https://www.cityofgadsden.com, Alert Center), Decatur (https://www.decatur-al.gov), Hoover (https://www.hooveralabama.gov) had nothing posted yet; Cullman and Prattville city pages still need a browser read. No official page found for Millbrook, Wetumpka or Headland.
  - Any church or private lot's parking page.
- Enter each with `node scripts/add-notice.mjs --region <id> --kind <kind> --text "..." --season <yyyy> --source <id>` (text at most 240 characters; `--places` for whole towns, `--events` for named parades).
- A page with no date carries the season its dates fit, so it shows as last season's until a new one is posted. Add a new source and notice for each new season rather than editing the old.
- Only enter what is posted. When a page does not say who issued a rule, leave it out.

## Routes

- Compare each route's published map with `data/route-defs.json`. Routes barely change: retrace only what moved, with `node scripts/trace-routes.mjs`, then `node scripts/build-boxed-in.mjs`.
- New Orleans: from the council's parade order, `node scripts/routes-from-blocks.mjs --url <this year's page>` (report only), then with `--write`.
- Mobile: from the City's published maps, `node scripts/routes-from-maps.mjs` (the City keeps the same file ids each year), then with `--write`.
- Routes a script cannot trace stay as words. The build fails if a route leaves its map; the fix is to cut that region's map again (next section).
- Review the boxed-in lists once the season's closure notices are in.

## Redoing a region's street data

Only when a route fails to trace or a region changes.

1. `node scripts/build-street-extract.mjs <region>`: reads the state file (the top of the script says where to download it, saved under `.cache/osm/`).
2. When a street will not trace, `node scripts/find-streets.mjs --region <id> "<name>"` shows how the open data spells it.
3. `node scripts/build-map-extract.mjs <build> --region <id>` cuts the offline map band (the top of the script lists what it needs).
4. Retrace: `node scripts/trace-routes.mjs`, `node scripts/build-boxed-in.mjs`, `node scripts/build-sit-down.mjs`; `node scripts/build-drive-times.mjs` too when a parade moves to a new town.

## After the pass

- `npm run season` lists parades still with no closure, bus or tow notice.
- `npm test`, `npm run check`, the public-copy check with the word list, then a pull request.

## What not to use

A publisher marked `projected` in `data/publishers.json` lays dates out from each parade's usual day. Its dates are projections, never evidence; use it for route words only.
