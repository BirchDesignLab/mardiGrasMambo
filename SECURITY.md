# Security

## Report a problem

Report it privately: [open a private security report](https://github.com/BirchDesignLab/mardiGrasMambo/security/advisories/new) (the repository's Security tab, then "Report a vulnerability"). Only the maintainers see it. Say what you found, how to reproduce it, and what someone could do with it.

Please do not put security details in a public issue or pull request. The repository publishes no email address.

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
