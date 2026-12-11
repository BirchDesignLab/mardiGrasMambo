# Runbook

What to do when something on the live site needs a hand. [deploy.md](deploy.md) explains the pipeline; this page is the steps. Nothing here holds an account id, token or resource id: those live in the repository's `production` environment and on the maintainer's machine.

Every step that goes through Actions needs deploys turned on (the repository variable `DEPLOY_ENABLED` set to `true`, see [deploy.md](deploy.md#turning-deploys-on)). Until then the Deploy workflow builds and checks each merge and changes nothing on the account, and the live page and backend stay the versions deployed by hand before the pipeline.

How fast a change reaches phones, for every section below:

- **The backend** answers with the new version as soon as its deploy step finishes. Phones meet it on their next request.
- **The page** reaches a phone the next time it opens with a signal: the phone saves the new version beside the old one and shows a Reload bar; the new version runs once the visitor taps Reload, or after every tab of the old version has closed. A phone with no signal keeps the version it saved.
- **A Deploy run** builds, tests and runs the offline drill before it deploys anything. Its jobs have time limits of 15 minutes (build), 10 (drill) and 20 (deploy).

## Where things run

| What | Name | Address |
|---|---|---|
| Page Worker (static files from `dist/`) | `mardi-gras-mambo`, root `wrangler.jsonc` | mardigrasmambo.app |
| Backend Worker (sightings, parking, reports, admin) | `mardi-gras-mambo-backend`, `worker/wrangler.jsonc` | api.mardigrasmambo.app |
| Database (D1) | `mardi-gras-mambo`, binding `DB` | |
| Preview Worker (pull request previews) | `mardi-gras-mambo-preview`, `wrangler.preview.jsonc` | workers.dev only |

The Deploy workflow (`.github/workflows/deploy.yml`) deploys the database migrations, the backend and the page, in that order, on every merge to `main`, then smoke-tests both addresses. The Watch live workflow checks the live site every 30 minutes. Three labels each keep at most one open issue: `deploy-failed`, `drift` and `uptime` (see the last section).

The deploy tool is Wrangler, pinned in `tools/deploy/`. Every command below that names `scripts/deploy/` needs it installed once, from the repository root: `npm ci --prefix tools/deploy --ignore-scripts`. A command run from the maintainer's machine also needs a sign-in to the account: `node scripts/deploy/wrangler.mjs login`, or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment.

## Pause live intake

When sightings or parking reports need to stop (a flood of bad reports, a cost scare):

1. Settings, Secrets and variables, Actions, Variables: set `LIVE_PAUSED` to `true`.
2. Actions, Deploy, Run workflow, branch `main`, action `deploy`.

The backend is deployed again with a daily cap of 0 for sightings and for parking reports. It refuses each new one as busy; the page says too many were sent just now (a sighting stays saved on the phone). Everything else works: the page, the crowd readings already stored, the admin screen. Every merge while `LIVE_PAUSED` is `true` stays paused.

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

The interim way, until the status banner of the live protocol work exists: add a notice for the parade to its region's `notices.json` under `data/regions/` (see [data-format.md](data-format.md#notices)) and open a pull request. The merge deploys it.

Reaches phones: as a page change, the next time each phone opens with a signal (top of this page). Phones with no signal do not see it, so say the same thing wherever the parade's own source posts.

## Revoke a key

On the admin screen (`#/admin`), Keys, Revoke next to the key. A key cannot revoke itself.

If the only owner key is lost, from the maintainer's machine:

```sh
node scripts/deploy/wrangler.mjs d1 execute mardi-gras-mambo --remote --command "UPDATE admin_keys SET revoked = <milliseconds since 1970> WHERE id = '<key id>'"
node scripts/admin/new-key.mjs "<device name>"
```

The second prints a new key once and the database command that stores its hash; run that command, then paste the key at `#/admin` on the device.

Reaches phones: a revoked key is refused on its next request to the backend.

## Restore the database

**Not yet rehearsed.** Only the restore command (step 2 below) is the one the rehearsal's restore drill runs (`scripts/deploy/rehearse.mjs`, step 8) on a scratch database, written here for the production one. Until the rehearsal has passed once, treat it as untested. The export (step 1) and the health check (step 3) are not part of the rehearsal at all; each carries its own note, which stays when the rehearsal passes.

Time Travel keeps 7 days of the database on the free plan. Never restore or export during a parade: an export blocks the database's requests while it runs.

The commands use the backend's filled-in config, `worker/wrangler.local.jsonc` (not in the repository; `node scripts/deploy/worker-config.mjs` writes it from `CLOUDFLARE_D1_DATABASE_ID` and `CLOUDFLARE_KV_NAMESPACE_ID`).

1. Export first, to a file outside the repository. **Not yet run:** the rehearsal does not run this command; nothing has proved it yet.

   ```sh
   node scripts/deploy/wrangler.mjs d1 export DB --remote --config worker/wrangler.local.jsonc --output <file outside the repository>.sql
   ```

2. Restore to a minute before the damage (UTC, ISO 8601, for example `2027-02-06T19:30:00Z`):

   ```sh
   node scripts/deploy/wrangler.mjs d1 time-travel restore DB --timestamp=<time> --json --config worker/wrangler.local.jsonc
   ```

3. Check the backend's health and one read. **Not yet run after a restore:** the rehearsal runs the smoke test after its deploys (step 5), never after its restore drill.

   ```sh
   node scripts/deploy/smoke.mjs --page https://mardigrasmambo.app --api https://api.mardigrasmambo.app --commit "" --parade <a parade id from a region's events.json under data/regions/>
   ```

Reaches phones: at once. Rows written after the restore time are gone (they are in the export).

## When a check opens an issue

| Label | What it means | First thing to look at |
|---|---|---|
| `deploy-failed` | A Deploy run failed. The issue names the commit, the step that failed, the run, and whether the rollback and its smoke test passed. A hand rollback adds a comment. The next good deploy closes it. | The run linked in the issue. If the rollback or its smoke test failed, roll back by hand (above), only the Workers listed under Problems, with the ids from the run. |
| `drift` | Live is not running the commit at the head of `main`: the page's `/build.json` or the backend's `/health` names another commit, and no Deploy run is under way or finished in the last 20 minutes. "Live was deployed by hand before the pipeline" means the page or the backend reports no commit at all. With deploys off, the issue says so. | The Deploy runs on `main`. If the last one failed, see `deploy-failed`; if none ran, run Deploy with action `deploy`. |
| `uptime` | The page, its `/build.json` or the backend's `/health` did not answer as expected, twice, 60 seconds apart. `/health` answers 503 when the database does not answer. The issue closes when a later check passes. | Open the three addresses. Then the provider's status page, and the last Deploy run. |
