# Deploying

Deployed 12-10-26: the page at mardigrasmambo.app, the backend at api.mardigrasmambo.app. Every step that touches Cloudflare needs the maintainer's account (the one that holds the mardigrasmambo.app domain); nothing in this repo holds an account id, token or resource id.

## The page

The page is plain files in `dist/`, served by Cloudflare Workers static assets (`wrangler.jsonc` at the root, project name `mardi-gras-mambo`).

1. `node scripts/deploy-site.mjs <word list file>` runs the tests, the data check, the build and the go-live check over `dist/`, then prints the one command to run and stops. It never deploys. The word list is a private file with one regular expression per line.
2. Make sure each region's map, `dist/map/region-<id>.pmtiles`, exists. The map files are not in the repo (`site/map/README.md` says how to fetch them). Without them the page still works and shows routes in words only, but deploying that replaces a site that has the map.
   The two web fonts are the same kind of file: `dist/fonts/` has them when `node scripts/fetch-fonts.mjs` was run (`site/fonts/README.md`). Without them the page falls back to system fonts, so check `dist/fonts/` before deploying over a site that has them.
3. Signed in to the account that owns the site, run `npx wrangler deploy` from the repo root.
4. The address, mardigrasmambo.app, is set in `wrangler.jsonc` `routes`. The domain has to be on the account you deploy with; wrangler then attaches it on deploy.

The build writes `dist/_headers` from `site/_headers`: no-cache on the front page, the service worker and `build.json`; five minutes on the other files; a Content-Security-Policy that allows only what the page uses, with the report and sightings addresses taken from `data/site.json`; no referrer; no content sniffing; position allowed for the page itself only. Change the addresses in `data/site.json` and rebuild, and the policy follows.

The manual workflow `.github/workflows/deploy.yml` does the same from GitHub, with the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. It cannot publish the map (not in the repo), so deploying from your own machine is the way until that changes. Without the secrets it builds, checks and skips the deploy.

## The backend

The report and sightings backend is its own project in `worker/`. `worker/README.md` has the go-live steps: the resources to create on the account, the ids and secrets to fill in, the deploy, and the two addresses to set in `data/site.json` (`corrections` and `live`). After setting them, rebuild and deploy the page again so the policy allows them.

## Order

1. Backend first, so its address is known: follow `worker/README.md`.
2. Set `corrections` and `live` in `data/site.json`.
3. Page: the steps above.
4. Open the public address once with a signal, then switch to airplane mode and reload to confirm it works with no signal.

## Each year

After the date pass, rebuild and redeploy the page. The worker's parade list is rebuilt and the worker redeployed too (`worker/README.md`).
