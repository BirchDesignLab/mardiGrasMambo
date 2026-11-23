# Handoffs

One file per handoff, named `<MM-DD-YY>-<slug>.md` (for example `11-23-26-research.md`). The slug
names the piece of work, in a few lowercase words joined by hyphens. A handoff is written when a
session stops before its work is done, so the next session can start from it. Each file is written
once and never appended to; the next handoff for the same work is a new file.

Decisions the developer made are recorded in their own words, in quotes, with the date. A session's
own readings are marked as the session's. A handoff links to the docs that hold the detail rather
than restating them.

## Template

```markdown
# Handoff: <slug>, <MM-DD-YY>

- Working from: <the doc or plan this session followed, with path>
- Branch and head: `<branch>` at `<full sha>` (pushed: yes or no; remote: none or name)
- Done: <items finished, with the file or commit for each>
- In progress: <the item that stopped, and exactly where>
- Decided by the developer: <each decision in their words, quoted, with date>
- Session's own readings: <conclusions the session drew, not yet ruled on>
- Not verified: <claims written down without a checked source>
- Open questions: <for the developer, each with options>
- Next step: <the first thing the next session does>
```
