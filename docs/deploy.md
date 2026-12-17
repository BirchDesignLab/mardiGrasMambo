# Deploying

The page is at mardigrasmambo.app and the backend at api.mardigrasmambo.app, both on the maintainer's Cloudflare account. A merge to `main` is the only way a change reaches them: nothing is deployed by hand. Nothing in this repository holds an account id, token or resource id; they live in the repository's GitHub environments. [runbook.md](runbook.md) has the steps for when something needs a hand (pause, roll back, restore).

**Today deploys are off.** The live page and backend were deployed by hand before this pipeline existed. Deploys turn on once the map release exists and the rehearsal has passed (see [Turning deploys on](#turning-deploys-on)). Until then every merge is built and checked, and nothing on the account changes.

## The pipeline

Deploy starts when CI finishes green on a push to `main`, and deploys the commit CI checked. A red CI deploys nothing: fix it, or run Deploy by hand (below), which is still allowed for rollbacks and hotfixes. A commit that is no longer the head of `main` is skipped; the newer one deploys after its own CI. A CI rerun of a commit already live deploys nothing. The Deploy workflow (`.github/workflows/deploy.yml`) builds the site once, with the map sources fetched and checked by hash, and runs the tests, the data check and the go-live check over the build. A preflight (`scripts/deploy/preflight.mjs`) checks that the build is a production build of that commit: every flag off, no preview, any map pack it carries matching its hash, and, once deploys are on, every map pack the build lists present. The offline drill then loads the build in headless Chrome, saves a parade, switches the server off, restarts the browser and reopens it.

Then, if deploys are on, it applies the database migrations, deploys the backend, deploys the page, and smoke-tests both live addresses (`scripts/deploy/smoke.mjs`): the live page's `/build.json` names the merged commit, the backend's `/v1/health` answers with the same commit and a database that answers, one live read (`/v1/live`, a parade's occurrence today or the next one) works and is answered again from the edge cache two seconds later, and the page sends its security headers. After an automatic rollback to a backend from before `/v1`, the smoke test checks that backend's `/health` instead and skips the live read. The backend goes before the page: it must already serve the page phones saved days ago, and the new page then meets a backend that knows it.

If anything fails after the live versions are noted, each Worker the run changed goes back to its noted version, the smoke test runs again, and one issue labelled `deploy-failed` says which step failed and whether the rollback passed. Migrations are not undone: they only add. One run goes at a time; a newer merge waits for the one before it.

Started by hand (Actions, Deploy, Run workflow), the same workflow deploys `main` again (action `deploy`), whatever CI says, or rolls both Workers back to the deployment before the current one (action `rollback`).

Every 30 minutes the Watch live workflow checks that the page, its `/build.json` and the backend's `/v1/health` answer (`uptime`), and that both run the commit at the head of `main` (`drift`). Each keeps one issue, closed again when the check passes. While a merge's CI runs, the check can count the gap as drift for one check.

The deploy tool is Wrangler 4.173.1, pinned with a lockfile in `tools/deploy/` and run through `node scripts/deploy/wrangler.mjs <args>`. The workflows install it with `npm ci --prefix tools/deploy --ignore-scripts`. The page and the repository root have no dependencies.

## Turning deploys on

Deploys stay off until the repository variable `DEPLOY_ENABLED` is `true`. The maintainer sets it after two things:

1. **The map release exists.** Until it does, builds go without the map (routes in words), and the pipeline fetches the map as optional.
2. **The rehearsal has passed.** Actions, Rehearsal, Run workflow. On scratch names it proves what a deploy relies on (below), then deletes everything it made, also after a failure. Its report is on the run's summary page.

With `DEPLOY_ENABLED` set, the map becomes required: a merge whose build lacks a map pack, or carries a source whose hash differs from `data/map-files.json`, fails before anything is deployed. The first deploy then records migration `0001_init.sql` over the tables that already exist (the adoption the rehearsal proves first on a scratch database) and replaces the hand-deployed build with `main`.

`LIVE_PAUSED` set to `true` deploys the backend with a daily cap of 0 for sightings and parking reports ([runbook.md](runbook.md#pause-live-intake)).

## What the rehearsal still has to prove

Read from Wrangler 4.173.1's source and help, not yet seen against the account:

- `rollback` declares `--yes`, but skips its prompt anyway when not run interactively.
- `d1 migrations apply` with its input closed answers yes.
- `versions upload` prints the "Version Preview Alias URL" line only when the account's workers.dev previews are on.
- `d1 time-travel restore --json` skips its prompt; `delete` falls back to yes when not interactive.

Not yet verified at all, and what the rehearsal checks: rollback, migrations and a deploy against the account; preview aliases on this account's plan; whether workers.dev applies the build's `_headers` file (so whether previews send `X-Robots-Tag: noindex`); the shape of `d1 info --json`; a Time Travel restore.

Verified on this machine with no account: `node scripts/deploy/migrations-check.mjs` applies the migrations to a local database twice over, once over tables made by hand with rows in them (the way production's were made) and once on an empty database.

## Previews

Every pull request from a branch of this repository gets a preview: the Preview workflow builds the change with every flag on and uploads it as a version of the preview Worker (`mardi-gras-mambo-preview`, `wrangler.preview.jsonc`, workers.dev only) under the alias `pr-<number>`. One comment on the pull request gives the address and is edited on each push.

- **No backend.** A preview is built with `live`, `corrections` and `turnstileSiteKey` empty, so sightings, parking and the report form do not show. CI's live features check still tests them against the real backend code on a faked parade day.
- **Every flag on**, and a line on every screen saying it is a preview of a proposed change.
- **Not for search engines.** The preview build's `_headers` carries `X-Robots-Tag: noindex`. Whether workers.dev applies that file is not verified yet; the rehearsal checks it.
- **Forks get none.** A pull request from a fork never runs the preview job and never sees a secret. Nothing here uses `pull_request_target`.

Previews use their own Worker so their versions never crowd the live page's version history, which rollback relies on. The live page's `wrangler.jsonc` turns off its own workers.dev and preview addresses (`workers_dev` and `preview_urls` false).

## Flags

Unfinished work merges behind a flag. The list is `data/flags.json`, each flag with one sentence saying what it does. Today it holds eleven: the seven finished features waiting to ship (`my-block`, `broadside`, `weather`, `near-here`, `changes`, `embed`, `display`), `events`, `offline-ui`, `subscribe`, and `preview-note` for previews. A feature with its own screen (my block, near here, weather, the TV display) is a pack of its own, outside the core budget, until its flag goes.

- The live page has every flag off: the production build uses `--flags=none` (the default) and the preflight refuses a build with any flag on.
- Previews have every flag on.
- `node scripts/build-site.mjs --flags=all`, `--flags=none` or `--flags=<name>,<name>` builds any mix locally (`MAMBO_FLAGS` sets the default). CI's "Every flag on" check builds with every flag on and runs the phone check on it.
- A device can turn a flag on for itself: the browser storage key `mambo-flags` holds `{ "<name>": true }`. The admin screen's This device section sets it for a key that holds `flags:device`.
- The flag set is part of the build's version, so turning a flag on later reaches phones as an update.

A flag hides unfinished work. It never protects anything: whatever needs protecting is checked by the backend with a key.

## The build stamp

`dist/build.json` says what a build is: `version` (a hash of the build's contents and flags; a commit alone does not move it, so a docs-only merge does not make every phone download again), `commit` and `dirty` (from `MAMBO_COMMIT`, else `GITHUB_SHA`, else `git rev-parse HEAD`), `flags`, and `preview` on preview builds only. The smoke test and the drift check read `commit` from the live page.

## The map sources

The map sources are not in the repository. `data/map-files.json` names a GitHub release on this repository (today `maps-2026-12-17-2`) holding each region's map source and the map glyphs, each with its size and SHA-256, plus the map library versions from npm with their integrity hashes. `node scripts/fetch-map.mjs` fetches them all and checks every hash; the build cuts a route group's map only from a source whose hash matches.

A build without the map sources still works and shows each route in words; with deploys on, the preflight refuses a build with a map pack missing.

Cutting a new map (only when a traced route changes): [site/map/README.md](../site/map/README.md) has the steps, ending with `scripts/maps/release-maps.mjs`, the release, and a pull request with the new `data/map-files.json`.

## The database

Migrations are numbered files in `worker/migrations/` (`0001_init.sql` is the schema as first applied by hand). They only add: every table and index is created `IF NOT EXISTS`, and a test refuses any `DROP`. That keeps a rollback safe, since an older backend still works with the newer database.

The Deploy workflow applies them with `d1 migrations apply DB --remote --force` before the backend deploys. To add one, write the next numbered file and run `node scripts/deploy/migrations-check.mjs`, which needs no account. CI's "Database migrations" check runs the same.

The backend's deploy config is `worker/wrangler.jsonc` with placeholders where the ids go; `node scripts/deploy/worker-config.mjs` writes the filled-in copy, `worker/wrangler.local.jsonc` (ignored by git), from the `CLOUDFLARE_D1_DATABASE_ID` secret.

## The page's headers

The build writes `dist/_headers` from `site/_headers`: no-cache on the front page, the service worker and `build.json`; five minutes on the other files; a Content-Security-Policy that allows only what the page uses: the backend's `live` address from `data/edition.json`, and the bot check's host only when the edition has a `turnstileSiteKey`; no referrer; no content sniffing; position allowed for the page itself only. Change the address in `data/edition.json` and the policy follows on the next build.

## Settings only the maintainer changes

Sessions and workflows never change the account or the repository's settings. These are the maintainer's, by hand; ids and tokens go only into the places named here.

Done:

- Cloudflare, on the `mardigrasmambo.app` zone: Always Use HTTPS, and HTTP Strict Transport Security including subdomains.
- GitHub: a `production` environment, limited to `main` (a custom branch policy), with one required reviewer who approves each deploy, and with `CLOUDFLARE_API_TOKEN` (the deploy token), `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_DATABASE_ID`.
- GitHub Actions may open pull requests (the weekly season data pull request needs it).

Still to do:

- Delete the `CLOUDFLARE_KV_NAMESPACE_ID` secret, if it was ever set: the backend binds no key-value namespace and the deploy no longer asks for it. The rehearsal's own secrets check (`.github/workflows/rehearse.yml`) still names it, so delete it once that check no longer does.
- The account's workers.dev subdomain, with previews on (previews and the rehearsal use it).
- A `preview` environment with a narrower token (Workers scripts and account settings only, no zone, no database) and `CLOUDFLARE_ACCOUNT_ID`.
- After the map release and the rehearsal: the repository variables `DEPLOY_ENABLED` (`true`) and `LIVE_PAUSED` (`false`).
- The map release named in `data/map-files.json`.

If the rehearsal reports a missing token permission, Wrangler names it: add exactly that one. Keep Cloudflare secrets out of repository-level secrets, so branch workflows cannot read them.

## Each year

- Recut the map and publish a new release only if a traced route changed ([site/map/README.md](../site/map/README.md)); the pull request with the new `data/map-files.json` deploys it on merge.
- The backend's slim rules (`worker/src/rules.json`, built by `node scripts/build-worker-data.mjs`) ship with every merge, like the page. Nothing is deployed by hand.
- Renew the Cloudflare tokens if they expire, and update the environments' secrets.
