# Backend worker

One small Cloudflare Worker on the free tier does the page's live jobs, all under `/v1`. It never records who sent a reading, and the page keeps working when it is down.

1. **Live reading.** `POST /v1/sighting` takes "the front of this parade is here" or "the end is here" as miles along the route. `POST /v1/parking` takes "this spot is full" or "this spot has spaces". `GET /v1/live?o=<occurrence>` gives back one cached answer for a parade on a date: the pooled front and end with their ages, parking spots two reports agree on, the day's status, and how long the page should wait before asking again (`poll`). A reading is a reading with its age, never an arrival time.
2. **Status.** `GET /v1/status?region=&date=` gives the day's statuses for a region (a cancel, a delay, a move), each as the named source's words, and the forecast at each parade's start when one has been read. Same-day only; the dated record changes through the data.
3. **Corrections.** `POST /v1/report` takes a correction or a suggestion and stores it in the database, to be read on the admin screen. The page shows the form whenever the backend is set.
4. **Forecasts.** Every hour the scheduled run reads the National Weather Service forecast for each parade rolling in the next seven days, at its route's start corner, and keeps one line per parade. At most three forecast areas a run, so a busy week fills in over a few hours. The page shows it only with the `weather` flag on.
5. **Admin.** The routes under `/v1/admin` serve the admin screen (`#/admin` on the page): scoped keys that expire, notes from the ground with an optional photo, same-day status, pauses, and corrections to read. Every request needs a key in an `Authorization: Bearer` header. See "Admin" below.

`GET /v1/health` is for the deploy's smoke test and the scheduled checks, not the page. It needs no `Origin`, asks the database for one row, and answers `{ ok, commit, db }` with `Cache-Control: no-store`: `commit` is the commit deployed (`unknown` when none is set), `db` is true when the database answered. When it did not, the status is 503 and `db` is false.

The worker is its own project, apart from the page, so it can be deployed and moved on its own. It has no dependencies. It imports the shared rules from the page's `lib/` ([`wire.mjs`](../lib/wire.mjs), [`live.mjs`](../lib/live.mjs), [`occurrences.mjs`](../lib/occurrences.mjs)), so the page and the worker cannot drift apart.

It is deployed only by the Deploy workflow, on every merge to `main` ([docs/deploy.md](../docs/deploy.md)), at `api.mardigrasmambo.app`. `wrangler.jsonc` holds placeholders only; the deploy writes a filled-in copy, `worker/wrangler.local.jsonc` (ignored by git), from the repository's secrets with `scripts/deploy/worker-config.mjs`. Every step below that touches an account needs the maintainer.

## The calls

Every call, field and error is declared once in [`lib/wire.mjs`](../lib/wire.mjs), the admin calls in [`lib/wire-admin.mjs`](../lib/wire-admin.mjs); the worker validates with it and the page builds its requests with it. A field the call does not declare is refused (`unknown-field`).

| Call | Needs | What |
|---|---|---|
| `GET /v1/live?o=` | nothing | One occurrence's cached read (20 seconds at the edge). |
| `GET /v1/status?region=&date=` | nothing | The region's statuses for a date, cached 60 seconds. |
| `GET /v1/health` | nothing | `{ ok, commit, db }`. |
| `POST /v1/sighting` | page origin | `{ o, what, miles, seenAgo? }`. |
| `POST /v1/parking` | page origin | `{ o, cell, state }`. |
| `POST /v1/report` | page origin | `{ event, kind, text, source?, trap?, token? }`. |
| `GET /v1/admin/me` | any key | The key's name, label, capabilities, scope and expiry. |
| `POST /v1/admin/notes` | `notes:write` | `{ notes: [...] }`, 1 to 20. A note's id is made on the phone, so a note sent twice is stored once. |
| `GET /v1/admin/notes?since=&status=&limit=` | `notes:read`, or `notes:write` for the key's own | Notes received since a time, oldest first. |
| `PATCH /v1/admin/notes/<id>` | `notes:write` | `{ status }`: open, used or set-aside. |
| `PUT`, `GET`, `DELETE /v1/admin/notes/<id>/photo` | `notes:write` (put, delete); `notes:read` or `notes:write` (get) | One JPEG or WebP per note, kept small. |
| `GET`, `POST /v1/admin/keys`, `POST /v1/admin/keys/<id>/revoke` | `keys:manage` | List, make (the key is shown once) and revoke keys. A key cannot revoke itself. |
| `POST /v1/admin/status`, `DELETE /v1/admin/status/<o>`, `GET /v1/admin/status?since=` | `live:status` | Post, clear and list same-day statuses. |
| `POST /v1/admin/sighting` | `live:post` | A reading that shows as trusted. |
| `POST /v1/admin/hold`, `DELETE /v1/admin/hold/<target>`, `POST /v1/admin/clear` | `live:hide` | Pause readings for one occurrence or all of them; delete one occurrence's readings. |
| `GET /v1/admin/reports?page=`, `DELETE /v1/admin/reports/<id>` | `reports:read` | Read corrections, newest first, 200 a page (`page` from 1), and close one once handled. |
| `GET /v1/admin/counts?day=` | any key | The day's counters, for the caps. |

The three public reads need no `Origin` (the answer is the same for everyone, and the rate-limit rule below guards the quota). The posts need the page's origin. A browser must come from `ALLOWED_ORIGIN` for the admin routes too; a script sends no origin and relies on its key. A body must be JSON and small (a sighting or parking report at most 1 KB). Every answer that is not a cached read carries `Cache-Control: no-store`. CORS allows `ALLOWED_ORIGIN` only, and a preflight is cached for two hours.

## What it does, in order

**Sightings and parking:** validate; the occurrence must be a real run on that date (scheduled, or moved there by a status) and not canceled; the reading's time must be inside its window, which opens 45 minutes before the start (06:00 with no start time) and closes 6 hours after; the series must have a traced route, and the miles or the spot must be on it; a pause on the occurrence or on everything refuses it; the per-sender limit applies (sightings 20 a minute, parking 10, since a crowd shares carrier addresses); an end reading is refused when it is ahead of the pooled front; per-day and per-occurrence caps count one row each, never a table scan; then it stores the row and drops this location's cached read. The refusal words are the fixed list in `lib/wire.mjs`.

**Pooling:** the largest cluster of recent readings wins, an agreed earlier cluster holds out a single newer reading that is behind it, one report shows as one report, and parking shows a spot only when two reports agree. See `lib/live.mjs`.

**Reports:** validate; drop quietly a report that filled the hidden trap field (and still answer success); apply the per-sender limit; if `TURNSTILE_SECRET` is set, require and confirm the bot check; apply the daily cap, counted in the database; store it.

The rules (each series' slot and written runs, its former ids, the time zone, the region and organizer, the route lengths and the box around each route) come from `worker/src/rules.json`, made from the events files and the traced routes by `node scripts/build-worker-data.mjs`. Run the script after the data changes; `npm run check` reports the file when it is stale.

## Privacy

Each public call carries only what its fields say in `lib/wire.mjs`, and the About line on the page is generated from them:

- A sighting: which parade, front or end, how far along the route you are and, if it waited for signal, how long ago you saw it.
- A parking report: which parade, a spot rounded to about 300 feet, and full or spaces.
- A correction: the parade, the kind of mistake, your words and your link (and a one-time bot check token, only when a bot check is set up).
- To show live reports, the page asks only for which parade page is open, or the region and date on screen.

None of these carries a name, and nothing records who sent a reading.

- The sender's network address is used for one thing, the per-sender rate limit: it is the key the provider's rate limiter counts for 60 seconds, an IPv6 address cut to its first four groups. The worker never writes it anywhere.
- Readings are deleted within about a day: the hourly purge removes anything older than 23 hours, in the new tables and in any rows the first backend left in its tables. The live read never looks back further than 3 hours.
- Statuses are deleted after 7 days. Counts (one row per day and occurrence, no sender) after 2 days.
- Corrections are deleted when they are read (closed on the admin screen), or after 90 days unread.
- When something fails, one line is logged: the route, a short code, the error's name and the first 160 characters of its message, with anything shaped like an address replaced. The log never holds the request, its headers, its body, its query, a key or an address. The host keeps these lines 7 days. The host's own per-request invocation log would record the request, so `wrangler.jsonc` turns it off (`observability.logs.invocation_logs`, from the Workers Logs page of the provider's documentation). The maintainer confirms once in the dashboard that invocation logs show as off for this Worker.
- Forecasts hold no visitor data: the request to the weather service names only a parade's start corner. They are deleted two days after the parade.
- Admin notes come only from the admin screen, made by someone holding a key. A note holds what was typed, the spot and time it was saved, and the name of the key that sent it. A photo is redrawn on the phone first, so it carries no location or camera data, and is deleted from the database after each pull. Notes are kept until deleted by hand. A key is stored only as its SHA-256.

## Try it without deploying

From the repository root:

```sh
npm test                                # includes the tests/v1-*.test.mjs files and tests/worker.test.mjs
node scripts/serve-fake-backend.mjs     # the real worker code on this machine, nothing sent anywhere
```

The second command runs the worker code on memory that is gone when it stops, prints an owner key for the admin screen, and can act down, busy or resting, or pretend it is a parade's date. The top of `scripts/serve-fake-backend.mjs` says how to point a local build at it.

## Bindings and settings

| Name | Kind | What |
|---|---|---|
| `ALLOWED_ORIGIN` | variable | The page's origin. Posts and admin calls from any other origin are refused. |
| `LIVE_DAILY_CAP` | variable | Lowers each kind's daily cap, never raises it: the cap is the smaller of this and the built-in one (5000 sightings, 3000 parking reports). `0` pauses live intake. Reports have their own fixed cap of 50 a day in `lib/live.mjs`. |
| `LIVE_POLL_MIN` | variable, not set | When set, the least number of seconds the page is told to wait between reads. A way to slow every page down if requests run short. |
| `TURNSTILE_HOSTNAMES` | variable | Comma-separated hostnames the bot check may come from. |
| `COMMIT` | variable | The commit deployed. Empty in the file; the deploy sets it. `/v1/health` answers with it. |
| `TURNSTILE_SECRET` | secret, optional | When set, the bot check is required for corrections. When not set, it is off. |
| `SENDER_LIMIT` | rate limit binding | Corrections: 3 per 60 seconds per sender. |
| `SIGHTING_LIMIT` | rate limit binding | Sightings: 20 per 60 seconds per sender. |
| `PARKING_LIMIT` | rate limit binding | Parking: 10 per 60 seconds per sender. |
| `ADMIN_LIMIT` | rate limit binding | Admin routes: 120 requests per 60 seconds per sender. |
| `DB` | D1 database | Every table, made by the numbered files in [`migrations/`](migrations/). |
| cron trigger | `triggers.crons` | Hourly: the purge described under "Privacy", then the forecast pull. |
| `observability` | settings | Logs on, sampling 1, the per-request invocation log off. |

There is no key-value store any more and no token for an outside repository: corrections go to the database.

## Free tier

Figures read 12-12-26 from developers.cloudflare.com, with the page for each.

- Workers free plan: 100,000 requests a day and 10 ms of processor time per request (`/workers/platform/limits/`, `/workers/platform/pricing/`). A cache hit inside the Worker still counts as a request: caching saves database reads and processor time, not requests.
- D1 free plan: 5 million rows read and 100,000 rows written a day, 500 MB per database (`/workers/platform/pricing/`, `/d1/platform/limits/`). The caps, the 20 second cache and the hourly purge are what keep this small. Whether D1 counts index entries as rows is not documented.
- Cron triggers: 5 per account on the free plan (`/workers/platform/limits/`). This uses one.
- Workers Logs: 0.5 GB a day for logs on the free plan, kept 7 days, from 12-01-26 (`/observability/pricing/`, `/workers/observability/logs/workers-logs/`). Errors only, one line each, stays far under it.
- The rate limit binding counts per location and is approximate (`/workers/runtime-apis/bindings/rate-limit/`).
- The bot check token lasts 5 minutes, is single use, and must be confirmed on the server.

**The load model's summary:** about 3,700 people a day with a busy parade page open for 30 minutes, about 6,600 on quiet ones, inside the 100,000 requests. A model, not a measurement. When requests run out the page says live reports are resting and everything else on it keeps working, until the counter resets at 00:00 UTC. Slower polling (`LIVE_POLL_MIN`) is the first lever.

## The rate-limit rule (set by hand by the maintainer)

The free plan allows one rate-limiting rule. It matches on the path, counts per IP over 10 seconds and blocks for 10 seconds. It is the only defense that stops a request before it counts against the Worker's quota, so it is set once, after the first deploy is green:

- Cloudflare dashboard, the zone for the page's domain, Security, WAF, Rate limiting rules, Create rule.
- Name: `api v1 burst`.
- If incoming requests match (edit the expression): `(http.request.uri.path in {"/v1/live" "/v1/status" "/v1/sighting" "/v1/parking" "/v1/report"})`. This matches only the public calls: the page's own files, the public feed and the admin routes are not matched. If the builder refuses `in`, use `(starts_with(http.request.uri.path, "/v1/"))`; if that is refused too, `(http.request.uri.path eq "/v1/live")` alone, since the read is where a loop would aim.
- Characteristics: IP (the only choice on free). Requests: 120. Period: 10 seconds. Action: Block. Duration: 10 seconds.
- Why 120: a carrier address shared by 300 phones polling every 90 to 120 seconds sends about 30 requests in 10 seconds, while a script looping at 100 a second is stopped within the first 10 seconds.
- Check after: the rule shows as active, and the next day's security events show no blocks from ordinary use. Look at the number once a season.

## Migrations

Schema changes are numbered files in [`migrations/`](migrations/), applied by the deploy before the worker ([docs/deploy.md](../docs/deploy.md#the-database)).

- A file never holds `BEGIN` or `COMMIT`: the database runs each file as one unit.
- Migrations only add: new tables and indexes beside the old ones, every `CREATE` with `IF NOT EXISTS`, no `DROP`. The backend before a change therefore still runs on the same database after a rollback.
- `0003_weather.sql` added the forecast tables.
- `0002_live_v1.sql` added the version 1 tables. The first backend's `sightings`, `parking` and `admin_keys` stay, and the purge still clears their old rows; they are dropped in one clean-up migration after the season.

## Admin

A key is `{ name, label, capabilities, scope, expires }`. One check, `can(key, capability, target)` in `lib/admin.mjs`, decides every route: a revoked or expired key is refused, a capability the key does not hold is refused, and a scope (regions, events or organizers) limits which parades a capability reaches. A key can make only keys that hold no more than it does, and none that outlives it.

| Capability | Allows |
|---|---|
| `live:post` | Send front and end readings that show as trusted. |
| `live:status` | Post a same-day status. |
| `live:hide` | Pause or clear live readings. |
| `reports:read` | Read and close visitors' corrections. |
| `notes:read` | Read every note in scope. |
| `notes:write` | Send notes and photos, mark them used, and see your own. |
| `flags:device` | Turn unfinished features on for this device. |
| `keys:manage` | Make and revoke keys. |

The label on a key is one of a fixed list that says where a trusted reading came from without naming anyone.

**The first key.** Run `node scripts/admin/new-key.mjs` on the maintainer's computer. It writes the key and its QR code to a folder outside the repository, and prints the inputs for the "Add admin key" workflow. The maintainer starts that workflow from the Actions tab and pastes the inputs; it is the only thing that adds a key to the live database. The inputs show in the public run log, so the key's name must be a device name and never a person's. The key itself is never in the repository, the log or this file: the maintainer scans the QR code with the phone, then deletes the folder. Later keys are made on the admin screen.

## Yearly upkeep

Run `node scripts/build-worker-data.mjs` when the events or routes change (`npm run check` reports the file when it is stale) and merge it: the worker ships with every merge ([docs/deploy.md](../docs/deploy.md)). Look at the day's counts after the first big weekend and adjust the caps in a pull request if needed. Renew the owner key before it expires.
