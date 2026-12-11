# Backend worker

One small Cloudflare Worker does four jobs for the page:

1. **Reports.** The "Something wrong?" form posts to `POST /report` (and `POST /`, kept so an earlier deployed form keeps working). The worker checks the report and files it as an issue in a private inbox repository. A person reads the inbox and moves the real reports to the public issues or straight into the data.
2. **Sightings.** `POST /sighting` takes "the front of this parade is here" or "the end is here" as miles along the route. `GET /sightings?parade=<id>` gives back the pooled reading for each, with its age, and how many raw reports came in over the last 3 hours. A reading is a reading with its age, never an arrival time.
3. **Parking.** `POST /parking` takes "this spot is full" or "this spot has spaces". `GET /parking` gives back the reports from the last 30 minutes, each with its age.

4. **Admin.** The routes under `/admin` serve the admin screen (`#/admin` on the page): device keys with roles, and notes from the ground with an optional photo. Every request needs a device key in an `Authorization: Bearer` header. See "Admin" below.

It is its own project, apart from the page, so it can be deployed and moved on its own. It has no dependencies. It imports the shared rules from the page's `lib/` ([`report.mjs`](../lib/report.mjs), [`live.mjs`](../lib/live.mjs)), so the page and the worker cannot drift apart.

**Status: deployed 12-10-26** at `api.mardigrasmambo.app`, with the report form still off (no inbox yet). `wrangler.jsonc` holds placeholders only; the deploy uses an untracked copy, `worker/wrangler.local.jsonc`, with the account and resource ids filled in. Every step below that touches an account needs the maintainer.

## Privacy

- No name or contact details are asked for.
- Nothing logs: not a body, not a sender's address.
- A sighting is stored as parade, front or end, miles (to 0.05), and the time. A parking report is stored as a place (to 3 decimals, about a city block), full or spaces, and the time. Nothing in either row says who sent it.
- The sender's network address is used for one thing, the per-sender rate limit: it is the key the provider's rate limiter counts for 60 seconds. The worker never writes it anywhere.
- Readings are deleted after 24 hours by an hourly trigger, and are never read after that even before it runs.
- Admin notes come only from the admin screen, made by someone holding a device key. A note holds what was typed, the spot and time it was saved, and the name of the key that sent it; a photo is redrawn on the phone first, so it carries no location or camera data. Notes are kept until deleted by hand. A device key is stored only as its SHA-256.

## Try it without deploying

From the repository root:

```sh
npm test                                # includes tests/worker.test.mjs and tests/live.test.mjs
node scripts/serve-fake-backend.mjs     # the real worker code on this machine, nothing sent anywhere
```

The second command runs all three jobs: reports are printed instead of filed, and readings go to memory that is gone when it stops. The top of `scripts/serve-fake-backend.mjs` says how to point a local build at it, how to make it act down or busy, and how to pretend it is a parade's date.

## What it does, in order

For every route: `OPTIONS` is answered for the browser; the `Origin` must be `ALLOWED_ORIGIN`; a body must be JSON and at most 8192 bytes. Every answer carries `Cache-Control: no-store` and CORS for `ALLOWED_ORIGIN` only.

**Reports:** validate with the shared rules; quietly drop a report that filled the hidden trap field (and still answer success); apply the per-sender limit; if `TURNSTILE_SECRET` is set, require and confirm the bot check; apply the daily cap; file the issue with the sender's words inside one fenced block, so a report cannot mention anyone or disguise a link.

**Sightings and parking:** validate with the shared rules (miles 0 to 30; places inside the box around the traced routes); for a sighting, accept it only on a date the page shows for that parade (a published date, or an Expected date from its usual slot for the newest season and the next), in the page's time zone; apply the per-sender limit (sightings 6 a minute, parking 4); apply the daily cap for that kind, counted from the database; store it.

The list of parade dates, the time zone and the box come from `worker/src/parades.json`, made from `data/parades.json` and the traced routes by `node scripts/build-worker-data.mjs`. Run it after the data changes; `npm run check` reports the file when it is stale.

## Bindings and settings

| Name | Kind | What |
|---|---|---|
| `ALLOWED_ORIGIN` | variable | The page's origin. Requests from any other origin are refused. |
| `INBOX_REPO` | variable | `owner/name` of the private inbox repository. |
| `DAILY_CAP` | variable | Reports accepted per day across everyone. Default 50. Set to 0 to pause intake. |
| `LIVE_DAILY_CAP` | variable | Sightings, and separately parking reports, accepted per day. Default 5000. 0 pauses intake. |
| `TURNSTILE_HOSTNAMES` | variable | Comma-separated hostnames the bot check may come from. |
| `GITHUB_TOKEN` | secret | A fine-grained token that can write issues on the inbox repository and nothing else. |
| `TURNSTILE_SECRET` | secret, optional | When set, the bot check is required for reports. When not set, it is off. |
| `SENDER_LIMIT` | rate limit binding | Reports: 3 per 60 seconds per sender. |
| `SIGHTING_LIMIT` | rate limit binding | Sightings: 6 per 60 seconds per sender. |
| `PARKING_LIMIT` | rate limit binding | Parking: 4 per 60 seconds per sender. |
| `ADMIN_LIMIT` | rate limit binding | Admin routes: 120 requests per 60 seconds per sender. |
| `COUNTS` | KV namespace | One counter key per day for the report cap, kept for two days. |
| `DB` | D1 database | The `sightings`, `parking`, `admin_keys`, `notes` and `note_photos` tables in [`schema.sql`](schema.sql). |
| cron trigger | `triggers.crons` | Hourly; deletes readings older than 24 hours. |

## Free tier

Figures read 12-10-26 from developers.cloudflare.com, with the page for each.

- Workers free plan: 100,000 requests a day and 10 ms of processor time per request (`/workers/platform/limits/`). The report route makes at most two outside requests.
- D1 free plan: 5 million rows read and 100,000 rows written a day, 500 MB per database (`/d1/platform/pricing/`, `/d1/platform/limits/`). The daily caps and the 24 hour delete are what keep this small.
- Cron triggers: 5 per account on the free plan (`/workers/platform/limits/`). This uses one.
- Key-value store, free: 1,000 writes a day (`/kv/platform/pricing/`). The report cap keeps it far under.
- The rate limit binding counts per location and is approximate (`/workers/runtime-apis/bindings/rate-limit/`).
- The bot check token lasts 5 minutes, is single use, and must be confirmed on the server.
- Recheck the issue API's limits for the token.

## Go live

Each step needs the maintainer's account and their yes. Steps 3, 4 and 6 were done on 12-10-26, and steps 5 and 7 without the inbox: no inbox repository, no inbox token, no `corrections` address and no test report, so the form stays off. The first admin key waits (steps 1, 2 and 8).

1. Choose the page's origin and make a private repository to be the inbox.
2. Make a fine-grained token: issues write, on that one repository only.
3. Make the key-value namespace and, if wanted, the bot check widget.
4. Create the D1 database, then apply the tables: `wrangler d1 execute <database name> --remote --file worker/schema.sql`.
5. Fill in `wrangler.jsonc` (the namespace id, the database name and id, the inbox repository), set the secrets, and deploy the worker.
6. Run `node scripts/build-worker-data.mjs` if the data changed since it was last run.
7. Set `corrections` (the `/report` address, and `turnstileSiteKey` if used) and `live` (the worker's origin) in `data/site.json`, build, and send one test report.
8. Make the first admin key: `node scripts/admin/new-key.mjs "<device name>"`, run the database command it prints, and paste the key at `#/admin` on that device. Later keys are made on the screen.

The worker can go live without the inbox: leave `corrections` unset and the form stays hidden, while sightings, parking and admin work.

## Admin

| Route | Needs | What |
|---|---|---|
| `GET /admin/me` | any key | The key's name, role and capabilities. |
| `POST /admin/notes` | `notes:add` | `{ notes: [...] }`, 1 to 20; each checked by `lib/admin-notes.mjs`. A note's id is made on the phone, so a note sent twice is stored once. |
| `GET /admin/notes?since=&status=&limit=` | `notes:read` | Notes received since a time, oldest first; only this key's own without `notes:read-all`. |
| `PATCH /admin/notes/<id>` | `notes:update` | `{ status }`: open, used or set-aside. |
| `PUT` / `GET /admin/notes/<id>/photo` | `notes:add` / `notes:read` | One JPEG or WebP per note, up to 900 KB. |
| `GET` / `POST /admin/keys`, `POST /admin/keys/<id>/revoke` | `keys:manage` | List, make (the key is shown once) and revoke keys. A key cannot revoke itself. |

A browser must come from `ALLOWED_ORIGIN`; a script sends no origin and relies on the key. Roles: `owner` (everything) and `qa` (add notes, read its own). A new role or capability goes in `lib/admin.mjs`.

## Yearly upkeep

Run `node scripts/build-worker-data.mjs` when the parade list changes, and redeploy. The ongoing work is reading the inbox and moving real reports on.
