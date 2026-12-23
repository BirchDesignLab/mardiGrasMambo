# Contributing

Mardi Gras Mambo is built and run by Birch Design Lab. It is not looking for contributors, and code from outside is not expected.

Corrections to the facts are always welcome: a link to the page where a krewe or a city posted this year's date, route or closures turns an Expected date into a Confirmed one for everyone who opens the page.

| You have | Do this |
|---|---|
| A link to the right date, route or closure | [Report it](#report-a-wrong-fact). Always welcome. |
| A fix you want to make yourself | [Fix a date in the browser](#fix-a-date-yourself-in-the-browser). It will be read and considered. |
| Code | Open an issue first and wait for a yes. A pull request will be read and considered, with no promise of a merge or a timeline. |

## Report a wrong fact

[Open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose) with the "Something wrong with a parade" form. Name the parade, say what is wrong, and link the page that shows the right answer. The organizer's, city's or transit authority's own page is best; a news story is good; "my cousin is in the krewe" is not something we can show anyone.

Please put no names, phone numbers or email addresses in an issue. This repository names krewes, cities and stations, never people.

Every parade page also has a "Something wrong?" form that needs no GitHub account.

## Fix a date yourself, in the browser

You do not need to install anything.

1. Open the region's folder under [`data/regions/`](data/regions/) on GitHub, open `events.json`, and click the pencil to edit. GitHub makes you a copy.
2. Find the parade: search the file for its name.
3. Add or change the season's entry under `seasons`: its `runs`, usually one. [docs/data-format.md](docs/data-format.md#quick-recipes) has the exact shape. Set `evidence` to `confirmed` only if you read it on the organizer's, city's or transit authority's page, and set `checked` to the day you read it. A parade that moved or was canceled takes a `state` on its run; the same page says how.
4. If that page is not already in the folder's `sources.json`, add it there, with its `publisher` (see [the recipe](docs/data-format.md#quick-recipes)).
5. Click "Propose changes", then "Create pull request". CI checks the file and shows the result at the bottom of the pull request (on a first pull request, a maintainer may have to start the checks). A maintainer reads it before anything changes.

## Work on the code

You need Node 22 or later. The page installs nothing. CI builds with a pinned minifier (`npm ci --prefix tools/minify --ignore-scripts`); without it a local build works, unminified.

```sh
npm test          # every test
npm run check     # validate the data
npm run build     # write dist/
npm run serve     # serve dist/ at http://localhost:4174/
```

The map needs files that are not in the repo. Without them the page shows routes in words, which is enough for most changes. To get them: `node scripts/fetch-map.mjs` ([site/map/README.md](site/map/README.md) has the details). To try the "Something wrong?" form with nothing sent anywhere: `node scripts/serve-fake-backend.mjs`.

The deploy tool (Wrangler, pinned in `tools/deploy/`) is for the deploy workflows only; the page and the repository root have no dependencies. A merge to `main` deploys; nothing is deployed by hand ([docs/deploy.md](docs/deploy.md)).

[docs/how-it-works.md](docs/how-it-works.md) explains how the parts fit, including route tracing and the offline cache. [docs/season-checklist.md](docs/season-checklist.md) is the yearly data pass, by month.

### Before you start

- Open an issue first, for a fix or a feature, and wait for a yes before writing code. Say who it helps and what it needs every year: many good ideas need someone to type facts in each season, and that hand work is the real cost here.
- One change per pull request.
- A pull request that does not fit the project may be closed without a full review.

### Unfinished features go behind a flag

- An unfinished feature can merge behind a flag listed in [`data/flags.json`](data/flags.json), with one sentence saying what it does. Flags are off on the live page and on in previews.
- Page code asks `state.on("<name>")` (`makeOn` in `lib/flags.mjs`); an unknown name throws, so a typo fails a test instead of hiding a feature.
- Test every flagged screen with the flag on and with it off.
- A flag hides unfinished work. It never protects anything: whatever needs protecting is checked by the backend with a key.
- A feature ships by deleting its flag from `data/flags.json` and its flag-off code path, in one pull request.

### What gets closed

These conflict with what the project is, so they are closed even when the code is good:

- A runtime dependency, a framework or another bundler. The pinned esbuild tool joins the page's modules into one file as the last step of a build; the source stays in plain modules that run without it.
- Analytics, tracking, ads or accounts.
- A paid service, or anything that costs money to run.
- A fact with no source, or a guessed time, position or station.
- An estimate shown without the word "estimate".
- A person's name anywhere: in data, code, comments or commit messages.

### House style

- **Plain JavaScript modules.** Logic goes in `lib/` as pure functions with tests in `tests/`. The page shell in `site/` stays thin.
- **Tests for logic.** Add a test that fails without your change. Use `node:test`, like the tests beside it.
- **American English only**, in everything a person reads: docs, page text, comments, issues and commit messages. Color, organizer, canceled, defense, gray. A few older data keys and values, such as `organiser` and `cancelled`, stay as they are. Distances in feet and miles, never metric. CI catches metric units and many British spellings in what a person reads.
- **No em dashes** in any file, comment or commit message. CI refuses them in tracked files. Use a comma, colon, period or parentheses.
- **Short, plain sentences** in anything a visitor reads, and in docs. Say what it does, not how good it is.
- **Honest labels.** Every date shows its source and the day it was checked. Every estimate says it is one, every time it appears. If your change shows something new, say where it comes from on the screen.
- **Say the upkeep.** The pull request template asks what yearly hand work your change adds. "None" is a fine answer when true.

### Checks

CI runs ten checks on every pull request: code and data, a season dashboard, the phone budget, a real-phone run with the server switched off, the same with every flag on, the offline drill with flags off and on, the live features on a faked parade day, the database migrations, and the public record. Pull requests from a branch of this repository also get a page preview, with its address in a comment. For branches in this repository, one comment on the pull request gathers them. The [README](README.md#checks) says what each does and how to run it locally.

The maintainers also run a copy check against a private list of words that must not appear in public. You do not need it; CI still catches em dashes, broken characters, email addresses, phone numbers and local paths without it.

The deploy tool and the pinned actions get a Dependabot pull request each month; a maintainer reviews and merges them like any other.

### Commits

Commit with GitHub's no-reply address (Settings, Emails, "Keep my email addresses private"). The public record check fails a pull request whose new commits carry any other address.

Pull requests written with a coding agent are taken on the same terms. You are still the author: read the whole diff, run the checks, and make sure the description says what the code does.

## Security

See [SECURITY.md](SECURITY.md). Do not put the details of a security problem in a public issue.

## License

Code you contribute is released under the [MIT License](LICENSE), like the rest of the code. Data you add is published with the rest of the data, with its sources linked.
