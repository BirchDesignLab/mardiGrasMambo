# Mardi Gras Mambo report service

A small Cloudflare Worker. The "Something wrong?" form on each parade page posts here. The worker
checks the report and files it as an issue in a private inbox repository. A person reads the inbox
and moves the real reports to the public issue page. It asks for no name or contact details and
stores nothing about the sender. It logs nothing.

It is its own project, apart from the page, so it can be deployed and moved separately. It has no
dependencies. It imports one file from the page, `../lib/report.mjs`, so the form and the worker
share the same rules. Tests are in `../tests/worker.test.mjs` and run with `npm test` from the
repository root, with every outside call faked.

## What it does, in order

1. Refuses anything but `POST` (and answers `OPTIONS` for the browser).
2. Refuses a request whose `Origin` is not `ALLOWED_ORIGIN`, a body that is not JSON, or one over 8192 bytes.
3. Validates the report with the shared rules.
4. Quietly drops a report that filled the hidden trap field, and still answers success.
5. Applies the per sender rate limit.
6. If `TURNSTILE_SECRET` is set, requires and confirms the bot check token.
7. Applies the daily cap across everyone.
8. Files the issue. The sender's words go inside one fenced block, so a report cannot mention anyone or disguise a link.

## Bindings and settings

| Name | Kind | What |
|---|---|---|
| `ALLOWED_ORIGIN` | variable | The page's origin. Requests from any other origin are refused. |
| `INBOX_REPO` | variable | `owner/name` of the private inbox repository. |
| `DAILY_CAP` | variable | Reports accepted per day across everyone. Default 50. Set to 0 to pause intake. |
| `TURNSTILE_HOSTNAMES` | variable | Comma separated hostnames the bot check may come from. |
| `GITHUB_TOKEN` | secret | A fine-grained token that can write issues on the inbox repository and nothing else. |
| `TURNSTILE_SECRET` | secret, optional | When set, the bot check is required. When not set, it is off. |
| `SENDER_LIMIT` | rate limit binding | 3 reports per 60 seconds per sender. |
| `COUNTS` | KV namespace | One counter key per day for the daily cap. |

`wrangler.jsonc` holds placeholders only. Nothing in this folder has been deployed, and no account,
key or token has been made.

## Free tier (read from the provider's pages on 11-23-26)

- Workers free plan: 100,000 requests a day, 10 ms of processor time, 50 outside requests per request. This worker makes at most two.
- Key-value store, free: 1,000 writes a day. The daily cap keeps it far under.
- The rate limit binding counts per location and is approximate.
- The bot check token lasts 5 minutes, is single use, and must be confirmed on the server.
- Recheck the repository issue API's limits for the token when deploying.

## Go live (each step is the developer's to do, with their yes)

1. Decide the page's origin and make a private repository to be the inbox.
2. Make a fine-grained token: issues write, that one repository only.
3. Make the key-value namespace and, if wanted, the bot check widget.
4. Fill in `wrangler.jsonc`, set the secrets, and deploy the worker.
5. Set `corrections` (and `turnstileSiteKey`) in `data/site.json`, build, and send one test report.

## Hand work

Reading the inbox, and moving real reports to the public issue page or straight into the data. No yearly work.
