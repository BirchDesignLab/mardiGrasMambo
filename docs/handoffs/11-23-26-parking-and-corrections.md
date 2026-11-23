# Handoff: parking-and-corrections, 11-23-26

Follows `docs/handoffs/11-23-26-screens-and-map.md`, which still holds what is built and what is not verified. This file replaces only its open questions and next step.

- Working from: `docs/plans/step-1-screens.md` (Tasks 7 to 9), `docs/decisions.md`.
- Branch and head: `main` at the commit that adds this file (pushed: no; remote: none)
- Done: the two answers below recorded in `docs/decisions.md` and `docs/05-questions.md`. No code changed.
- In progress: nothing.
- Decided by the developer (11-23-26):
  - "we can do published facts only for parking."
  - "i suppose the repo's issue page. maybe giving a simple error form to submit to the issue page would be best. we're handing this to the general public to use"
- Session's own readings:
  - Parking (Task 7) is closure times, bus detours and tow rules, each with source and checked date, plus walk rings labeled as an estimate. No local notes.
  - The corrections form cannot post straight to the issue page for the general public: that page needs an account. The form needs the small backend to pass reports on, a guard against junk, and the repo's public home to exist. Not ruled on.
- Not verified: no city's closure, bus or tow page has been opened for 2027. Biloxi published closure and rules pages for 2026 (`docs/research/build-constraints.md`, section 3, search listing only).
- Open questions:
  - Corrections form: wait for the Step 2 backend, or bring a small piece of the backend forward for it? Session's lean: bring it forward, since the public needs a way to report errors from the first day.
  - The name and the address; the repo's public home. Both are needed before a corrections form or a deploy can exist.
  - The six weak routes. Is Step 1 right, and is 01-01-27 the right go-live.
- Next step: write Task 7 in full in the plan (data fields for closure, bus and tow facts with source and checked date; checker rules; where they show on the parade page; walk rings on the map), then open each city's and the transit authority's published page and enter only what is read there. Ask the corrections-form question before building anything for it.
