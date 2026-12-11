# The offline drill, by hand on an iPhone

About 30 minutes. CI runs the same ideas in headless Chrome on every change (`scripts/ci/offline-drill.mjs`), but only a real iPhone shows what Safari does with saved pages. Run it on the preview address the pipeline posts on the pull request, and again on the live address after the merge.

Write down the iOS version first. For each step, note what you expected and what you saw. Take a screenshot of anything wrong.

## Part 1: Safari tab

1. With signal, open the address in Safari.
2. Pick a region.
3. Open a parade that has a map. The strip under the date card says Saving, then Ready for no signal.
4. Open that parade's day page and tap Save my day.
5. Open `#/saved` (the Saved on this phone link on the About page). The parade's region, its map and the map drawing code are listed.
6. Turn on Airplane Mode in Settings.
7. Close Safari from the app switcher, then open it again and go to the address.
8. Open the list, the parade (the map draws), the day page and Today.
9. Note the strip's state and the "List from" date on each.

## Part 2: an update while away

1. With signal, wait for a new deploy, or have a small data change merged.
2. Open the address once with signal. Without tapping anything, the page says "A newer parade list (from ...) is ready."
3. Turn on Airplane Mode. Close Safari from the app switcher. Open it again and go to the address.
4. The newer list shows (it takes over at a cold start), and the strip still says Ready for no signal.

## Part 3: from the Home Screen

1. Tap Share, then Add to Home Screen. If you do not see it, tap Edit Actions.
2. Open the page from its icon. Check the icon shows the three beads, not a screenshot of the page.
3. Repeat Part 1's offline steps (6 to 9) from the icon.
4. The strip never says At risk here.

## Part 4: optional, from another app

If Facebook or Messenger is installed, open the address from a link inside it. Note what the strip says: it should say this browser will not keep a copy and offer to copy the link.

## What to report

A small table per part (step, expected, seen), the iOS version, and screenshots of anything wrong, pasted into the pull request.

Android is unverified until someone runs the same drill on a device, with Chrome's install prompt or menu in place of Add to Home Screen.
