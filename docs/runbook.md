# Runbook

What to do when something on the live site needs a hand. [deploy.md](deploy.md) explains the pipeline; this page is the steps. Nothing here holds an account id, token or resource id: those live in the repository's `production` environment and on the maintainer's machine.

## At a glance

| Something is wrong | Do this | Needs | Phones see it |
|---|---|---|---|
| Bad live reports on one parade | [Pause live intake](#pause-live-intake), on the admin screen | a key with `live:hide` | on their next live read |
| A flood of reports, or a cost scare | `LIVE_PAUSED` to `true`, then run Deploy | the repository's settings | when the backend step finishes |
| The last deploy broke the site | [Roll back](#roll-back): Actions, Deploy, action `rollback` | Actions | backend at once, page on next open with a signal |
| A parade is delayed, moved or cancelled today | [Post a status](#post-a-status), on the admin screen | a key with `live:status` | within about a minute |
| A device key is lost | [Revoke a key](#revoke-a-key) | a key with `keys:manage` | on the key's next request |
| Data in the database was damaged | [Restore the database](#restore-the-database) | the maintainer's machine | at once |
| A check opened an issue | [When a check opens an issue](#when-a-check-opens-an-issue) | | |

How fast a change reaches phones, for every section below:

- **The backend** answers with the new version as soon as its deploy step finishes. Phones meet it on their next request.
- **The page** reaches a phone the next time it opens with a signal: the phone saves the new version beside the old one and says "A newer parade list is ready." The new version runs when the visitor taps Switch now, or at the next cold start of the page. A phone with no signal keeps the version it saved.
- **A Deploy run** builds, tests and runs the offline drill before it deploys anything. Its jobs have time limits of 15 minutes (build), 10 (drill) and 20 (deploy).

## Where things run

| What | Name | Address |
|---|---|---|
| Page Worker (static files from `dist/`) | `mardi-gras-mambo`, root `wrangler.jsonc` | mardigrasmambo.app |
| Backend Worker (sightings, parking, reports, admin) | `mardi-gras-mambo-backend`, `worker/wrangler.jsonc` | api.mardigrasmambo.app |
| Database (D1) | `mardi-gras-mambo`, binding `DB` | |
| Preview Worker (pull request previews) | `mardi-gras-mambo-preview`, `wrangler.preview.jsonc` | workers.dev only |

The backend answers only under `/v1`. Its readings are in the tables `sighting_reports` and `parking_reports`, device keys in `keys`, beside `counts`, `statuses`, `holds`, `reports`, `notes` and `note_photos`. The first backend's `sightings`, `parking` and `admin_keys` stay until the clean-up after the season; nothing reads them.

The Deploy workflow (`.github/workflows/deploy.yml`) deploys the database migrations, the backend and the page, in that order, when CI finishes green on a push to `main` (a red CI deploys nothing; run Deploy by hand for a rollback or hotfix), then smoke-tests both addresses. It deploys the commit CI checked; after the approval it skips, green, a commit that is no longer the head of `main` (the newer one deploys after its own CI) or one already live (a CI rerun). The Watch live workflow checks the live site every 30 minutes. Three labels each keep at most one open issue: `deploy-failed`, `drift` and `uptime` (see the last section).

The deploy tool is Wrangler, pinned in `tools/deploy/`. Every command below that names `scripts/deploy/` needs it installed once, from the repository root: `npm ci --prefix tools/deploy --ignore-scripts`. A command run from the maintainer's machine also needs a sign-in to the account: `node scripts/deploy/wrangler.mjs login`, or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment.

## Pause live intake

For one parade, or for every parade, with no deploy: on the admin screen (`#/admin`), Live section, pick the parade, then pause its live reports, or all of them, for a number of hours (`POST /v1/admin/hold`, a key with `live:hide`). The parade page says "Live reports are paused for this parade." and shows no readings; new ones are refused. Resume there too (`DELETE /v1/admin/hold/<occurrence or *>`), or let the hours run out. To delete one parade's readings, "Clear this parade's readings" in the same section (`POST /v1/admin/clear`).

Reaches phones: on their next live read, at most 20 seconds after the pause plus the page's own wait.

When everything has to stop for longer, or no key is at hand (a flood of bad reports, a cost scare):

1. Settings, Secrets and variables, Actions, Variables: set `LIVE_PAUSED` to `true`.
2. Actions, Deploy, Run workflow, branch `main`, action `deploy`.

The backend is deployed again with a daily cap of 0 for sightings and for parking reports (`LIVE_DAILY_CAP` 0). It refuses each new one as busy; the page says too many were sent just now (a sighting stays saved on the phone). Everything else works: the page, the crowd readings already stored, the admin screen. Every merge while `LIVE_PAUSED` is `true` stays paused.

Reaches phones: as soon as the Deploy run's backend step finishes.

Resume: set `LIVE_PAUSED` to `false` and run Deploy again the same way.

## Roll back

When a deploy went out and the live site is wrong:

1. Actions, Deploy, Run workflow, branch `main`, action `rollback`. Both the page and the backend go back to the deployment before the current one, then the smoke test runs and the result is noted on the `deploy-failed` issue.
2. Revert the bad commit by pull request, so the next merge does not ship it again.

A failed deploy rolls itself back: the Deploy run puts each Worker it changed back on the version it noted before it started and opens the `deploy-failed` issue.

By hand, only if Actions is down, or the automatic rollback or its smoke test failed, from the maintainer's machine. Roll back only the Workers the `deploy-failed` issue lists under Problems (`mardi-gras-mambo` is the page, `mardi-gras-mambo-backend` the backend). Use the version ids the Deploy run printed in its "Note the live versions" step (`Live: page <id>, backend <id>`), not `previous`: a Worker that already rolled back has the good version newest, so `previous` would return the bad one.

```sh
npm ci --prefix tools/deploy --ignore-scripts
node scripts/deploy/versions.mjs rollback --name <worker> --to <id from the run> --message "<why>"
```

This puts that version back without a prompt. If Actions is down and no run printed ids, `node scripts/deploy/versions.mjs previous --name <worker>` prints the version deployed before the current one; use it only for a Worker that has not been rolled back. Then revert the bad commit by pull request.

The database is never rolled back: migrations only add tables, columns and indexes, so the earlier versions still work with it.

Reaches phones: the backend at once; the page as at the top of this page. A phone that already took the bad page version gets the rolled-back one the next time it opens with a signal.

## Post a status

On the admin screen (`#/admin`), Live section: pick the parade, choose what happened (rolled, delayed, cancelled, moved, postponed, ended), add the source's own words for a delay and the source's name and link, and post it (`POST /v1/admin/status`, a key with `live:status`). The parade page shows it as a banner under the date with its source and age; the list and Today show it as a chip on the row. Clear it in the same section (`DELETE /v1/admin/status/<occurrence>`). A status is for that day only.

A cancellation, a move or a postponement also belongs in the dated record: `MAMBO_ADMIN_KEY=<key> node scripts/admin/pull-status.mjs`, then again with `--apply`, then `npm run check` and a pull request. The merge deploys it.

Reaches phones: the parade page on its next live read, the list and Today within about a minute and on their next status read (on open, on return to the tab, and every 10 minutes). Phones with no signal do not see it, so say the same thing wherever the parade's own source posts.

## Revoke a key

On the admin screen (`#/admin`), Device keys, Revoke next to the key (`POST /v1/admin/keys/<id>/revoke`, a key with `keys:manage` and no scope). A key cannot revoke itself. Any such key can revoke any other, an owner key included.

If the only owner key is lost:

1. On the maintainer's machine, make a new one: `node scripts/admin/new-key.mjs --name "<device name>" --preset owner --expires <YYYY-MM-DD> --out <a folder outside the repository>`. It writes the key, its QR code and the workflow's inputs to that folder and prints the inputs. The name shows in the public run log: a device's name, never a person's.
2. Add it with the "Add admin key" workflow: Actions, Add admin key, Run workflow, paste the seven inputs. Start it only when no Deploy run is running or waiting: the two share one queue, and a run waiting behind it can be dropped. When it has finished, check that the latest Deploy run on `main` ran; if it was cancelled, run Deploy with action `deploy`. The first time the workflow is used, read its database step's log (the `d1 execute`) and check that it added one row.
3. Show `key-qr.svg` on the machine's screen and scan it with the phone. `#/admin` says "Signed in on this device as <name>". Delete the folder.
4. On that phone's admin screen, Device keys: revoke the lost key.

Reaches phones: a revoked key is refused on its next request to the backend.

## Restore the database

**Not yet proven.** The restore command (step 2 below) is the one the rehearsal's restore drill runs (`scripts/deploy/rehearse.mjs`, step 8) on a scratch database, written here for the production one. On Dec 11, 2026 that step failed ([deploy.md](deploy.md#the-rehearsal)). Until it passes, treat a restore as untested. The export (step 1) and the health check (step 3) are not part of the rehearsal at all; each carries its own note, which stays when the rehearsal passes.

Time Travel keeps 7 days of the database on the free plan. Never restore or export during a parade: an export blocks the database's requests while it runs.

The commands use the backend's filled-in config, `worker/wrangler.local.jsonc` (not in the repository; `node scripts/deploy/worker-config.mjs` writes it from `CLOUDFLARE_D1_DATABASE_ID`).

1. Export first, to a file outside the repository. **Not yet run:** the rehearsal does not run this command; nothing has proved it yet.

   ```sh
   node scripts/deploy/wrangler.mjs d1 export DB --remote --config worker/wrangler.local.jsonc --output <file outside the repository>.sql
   ```

2. Restore to a minute before the damage. The restore returns before it applies: poll a count for up to 30 seconds before calling it failed. `d1 time-travel info DB --timestamp=<time>` shows the bookmark a time maps to (UTC, ISO 8601, for example `2027-02-06T19:30:00Z`):

   ```sh
   node scripts/deploy/wrangler.mjs d1 time-travel restore DB --timestamp=<time> --json --config worker/wrangler.local.jsonc
   ```

3. Check the backend's health (`/v1/health`) and one live read (`/v1/live`, the parade's occurrence today or the next one). **Not yet run after a restore:** the rehearsal runs the smoke test after its deploys (step 5), never after its restore drill.

   ```sh
   node scripts/deploy/smoke.mjs --page https://mardigrasmambo.app --api https://api.mardigrasmambo.app --commit "" --parade <a parade id from a region's events.json under data/regions/>
   ```

Reaches phones: at once. Rows written after the restore time are gone (they are in the export).

## When a check opens an issue

| Label | What it means | First thing to look at |
|---|---|---|
| `deploy-failed` | A Deploy run failed. The issue names the commit, the step that failed, the run, and whether the rollback and its smoke test passed. A hand rollback adds a comment. The next good deploy closes it. | The run linked in the issue. If the rollback or its smoke test failed, roll back by hand (above), only the Workers listed under Problems, with the ids from the run. |
| `drift` | Live is not running the commit at the head of `main`: the page's `/build.json` or the backend's `/v1/health` names another commit, and no CI run on that commit is under way and no Deploy run is under way or finished in the last 20 minutes. "Live was deployed by hand before the pipeline" means the page or the backend reports no commit at all. With deploys off, the issue says so. | The CI and Deploy runs on `main`. If the last deploy failed, see `deploy-failed`; if CI on the head of `main` is red, nothing deploys until it is fixed; if none ran, run Deploy with action `deploy`. |
| `uptime` | The page, its `/build.json` or the backend's `/v1/health` did not answer as expected, twice, 60 seconds apart. `/v1/health` answers 503 when the database does not answer. The issue closes when a later check passes. | Open the three addresses. Then the provider's status page, and the last Deploy run. |
