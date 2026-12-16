# Feature tours

Build with every flag on and run `node scripts/ci/phone.mjs` to include these tours.

Add one `.mjs` file exporting `async function run(build)`. Start `scripts/serve-site.mjs` on your lane's port, wait for its serving message and use `launch` from `../chrome.mjs` to open a tab. Write screenshots to `ci-out/tours/`. Close Chrome and stop the server in a finally block. Throw on failure: the tour shows as a failed step in the flags report's tour table (and fails the check), and the next tour still runs.
