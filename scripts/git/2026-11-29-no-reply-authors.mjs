// One-off, 11-29-26: merges made in the hosting site's web page were written with the account's
// real address (and once a display name) as author. This rewrites a branch so every author and
// committer whose address is not a no-reply address becomes the Lab's account with its no-reply
// address. Nothing else changes: same files, same messages, same dates. Commit ids change from
// the first rewritten commit on.
//
// It rewrites the branch you name, locally. Pushing it is a separate, forced push.
// Keep a bundle of the old history first: git bundle create <file> --all
// Check after: node scripts/check-history.mjs
//
// Usage: node scripts/git/2026-11-29-no-reply-authors.mjs <branch>
import { execFileSync } from "node:child_process";

const [branch] = process.argv.slice(2);
if (!branch) {
  console.error("usage: node scripts/git/2026-11-29-no-reply-authors.mjs <branch>");
  process.exit(1);
}

const NAME = "Birch Design Lab";
const EMAIL = "306906758+BirchDesignLab@users.noreply.github.com";
const filter = `
case "$GIT_AUTHOR_EMAIL" in *noreply*) ;; *) export GIT_AUTHOR_NAME="${NAME}"; export GIT_AUTHOR_EMAIL="${EMAIL}";; esac
case "$GIT_COMMITTER_EMAIL" in *noreply*) ;; *) export GIT_COMMITTER_NAME="${NAME}"; export GIT_COMMITTER_EMAIL="${EMAIL}";; esac
`;
execFileSync("git", ["filter-branch", "-f", "--env-filter", filter, "--", branch], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, FILTER_BRANCH_SQUELCH_WARNING: "1" },
});
