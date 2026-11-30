# Report service

The "Something wrong?" form on each parade page posts here. This small Cloudflare Worker checks the report and files it as an issue in a private inbox repository. A person reads the inbox and moves the real reports to the public issues or straight into the data.

It asks for no name or contact details. It logs nothing: not the report, not the sender's address. The sender's network address is used for one thing, the per-sender rate limit: it is the key the provider's rate limiter counts for 60 seconds. The worker never writes it anywhere. The daily cap keeps one counter per day, for everyone together.

**Status: not deployed.** `wrangler.jsonc` holds placeholders only. No account, key or token has been made.

It is its own project, apart from the page, so it can be deployed and moved on its own. It has no dependencies. It imports one file from the page, [`../lib/report.mjs`](../lib/report.mjs), so the form and the worker share the same rules and cannot drift apart.

## Try it without deploying

From the repository root:

```sh
npm test                                # includes tests/worker.test.mjs, every outside call faked
node scripts/serve-fake-reports.mjs     # the real worker code on this machine, nothing sent anywhere
```

The second command prints each "issue" instead of filing it. The top of `scripts/serve-fake-reports.mjs` says how to point a local build's form at it, and how to make it act down or busy.

## What it does, in order

1. Refuses anything but `POST` (and answers `OPTIONS` for the browser).
2. Refuses a request whose `Origin` is not `ALLOWED_ORIGIN`, a body that is not JSON, or one over 8192 bytes.
3. Validates the report with the shared rules.
4. Quietly drops a report that filled the hidden trap field, and still answers success.
5. Applies the per-sender rate limit.
6. If `TURNSTILE_SECRET` is set, requires and confirms the bot check token.
7. Applies the daily cap across everyone.
8. Files the issue. The sender's words go inside one fenced block, so a report cannot mention anyone or disguise a link.

## Bindings and settings

| Name | Kind | What |
|---|---|---|
| `ALLOWED_ORIGIN` | variable | The page's origin. Requests from any other origin are refused. |
| `INBOX_REPO` | variable | `owner/name` of the private inbox repository. |
| `DAILY_CAP` | variable | Reports accepted per day across everyone. Default 50. Set to 0 to pause intake. |
| `TURNSTILE_HOSTNAMES` | variable | Comma-separated hostnames the bot check may come from. |
| `GITHUB_TOKEN` | secret | A fine-grained token that can write issues on the inbox repository and nothing else. |
| `TURNSTILE_SECRET` | secret, optional | When set, the bot check is required. When not set, it is off. |
| `SENDER_LIMIT` | rate limit binding | 3 reports per 60 seconds per sender. |
| `COUNTS` | KV namespace | One counter key per day for the daily cap, kept for two days. |

## Free tier

Read from the provider's pages on Mon, Nov 23, 2026. Recheck before deploying.

- Workers free plan: 100,000 requests a day, 10 ms of processor time, 50 outside requests per request. This worker makes at most two.
- Key-value store, free: 1,000 writes a day. The daily cap keeps it far under.
- The rate limit binding counts per location and is approximate.
- The bot check token lasts 5 minutes, is single use, and must be confirmed on the server.
- Recheck the issue API's limits for the token.

## Go live

Each step needs the maintainer's account and their yes.

1. Choose the page's origin and make a private repository to be the inbox.
2. Make a fine-grained token: issues write, on that one repository only.
3. Make the key-value namespace and, if wanted, the bot check widget.
4. Fill in `wrangler.jsonc`, set the secrets, and deploy the worker.
5. Set `corrections` (and `turnstileSiteKey`) in `data/site.json`, build, and send one test report.

## Yearly upkeep

None. The ongoing work is reading the inbox and moving real reports on.
