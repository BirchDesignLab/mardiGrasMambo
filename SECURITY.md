# Security

## Report a problem

This repository has no private reporting channel switched on, and it publishes no email address. So:

1. [Open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new) that says only that you have found a security problem, and which part it is in (the report worker, the page, the service worker, or the build and CI scripts). Put no details, steps or proof in it.
2. Wait to be contacted on that issue.

When the details are asked for, say what you found, how to reproduce it, and what someone could do with it.

## What is in scope

- **The report worker** (`worker/`). It takes text from anyone on the internet and files it as an issue. Anything that gets past its origin check, size limit, rate limit or daily cap, that lets a report mention someone or disguise a link, or that makes it log or store something about a sender, is in scope.
- **The page** (`site/`, `lib/`). Anything that lets data or a link run script on the page, read what the phone has saved, or send a visitor's position anywhere.
- **The service worker** (`site/sw.js`). Anything that serves one version's files to another, or keeps a stale or tampered file.
- **The build and CI scripts**, where they handle outside input.

## What is not

- A wrong date, route or closure. That is an [ordinary issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose), and very welcome.
- The map library, tile reader and map data, which come from their own projects. Report those upstream.

## What is deployed

Nothing yet. There is no public address and the report worker has not been deployed. Until it is, reports about code are still useful: they get fixed before anything goes live.
