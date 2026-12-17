# Security

## Report a problem

Report it privately: [open a private security report](https://github.com/BirchDesignLab/mardiGrasMambo/security/advisories/new) (the repository's Security tab, then "Report a vulnerability"). Only the maintainers see it. Say what you found, how to reproduce it, and what someone could do with it.

Please do not put security details in a public issue or pull request. The repository publishes no email address.

## How it is built to limit harm

- **Nothing to steal from a visitor.** No accounts, no analytics, no ads. A visitor's position, parked spot and saved settings stay on the phone.
- **A sender is not recorded.** The backend uses a network address only as the key for a 60 second rate limit, and never writes it anywhere. Readings are deleted within about a day.
- **Keys, not passwords.** The admin screen opens only with a device key; the backend stores each key as its SHA-256, with its capabilities, scope and expiry. A flag never protects anything.
- **A tight page policy.** The Content-Security-Policy allows only what the page uses: its own files, its backend, and the bot check's host only when one is set. No referrer, no content sniffing.
- **Checked files on the phone.** Every saved file is checked against its SHA-256 before it counts as saved, and an update installs only when every file passes.
- **No secrets in the repository.** Account ids and tokens live in GitHub environments; a pull request from a fork never sees one, and every workflow action is pinned to a commit.

## What is in scope

- **The backend worker** (`worker/`). It takes reports, sightings and parking reports from anyone on the internet, and serves the admin screen to device keys. Anything that gets past its origin check, size limits, rate limits, daily caps or key checks, or that makes it log or store something about a sender, is in scope.
- **The page** (`site/`, `lib/`). Anything that lets data or a link run script on the page, read what the phone has saved, or send a visitor's position anywhere.
- **The service worker** (`site/sw.js`). Anything that serves one version's files to another, or keeps a stale or tampered file.
- **The build and CI scripts**, where they handle outside input.

## What is not

- A wrong date, route or closure. That is an [ordinary issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose), and very welcome.
- The map library, tile reader and map data, which come from their own projects. Report those upstream.

## What is deployed

The page is live at mardigrasmambo.app and its backend at api.mardigrasmambo.app. The "Something wrong?" form is for mistakes in the parade information; reports about code come through the private security report above.
