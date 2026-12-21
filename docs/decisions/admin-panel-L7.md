# L7 · Leaderboard moderation

## Goal

Give the owner a signed-in list of visible and hidden laps with a reversible Hide or Restore action for one entry. Preserve the existing CLI, public ranking, name privacy, gameplay and other admin panels.

## Plan

1. Register a manual-refresh panel using the leaderboard store and add one protected visibility endpoint. Validate the session, request and exact target before writing.
2. Use the existing admin kit and themes. Support keyboard and touch, distinguish duplicate names, and cover empty, unavailable and retry states.
3. Exercise real routes, restarts and the public views on temporary databases. Capture Chromium evidence at 1280 and 390 CSS pixels in both themes. Recheck the latest main, run the regression suites and request one independent review after opening the PR.

## Assumptions and reversibility

- The handle identifies one browser on one difficulty. Show the all-time best, even when this week's best differs. Visibility follows the entry across both periods, improvements and renames. This is the existing CLI and store contract. Restore reverses Hide. Leave the schema and public routes alone.
- Use the existing admin session for reads and a dedicated JSON POST with an explicit boolean for writes. Repeated requests set the same state. Keep handles out of URLs and names out of requests to change visibility. Removing the route and panel leaves CLI moderation and saved visibility intact.
- Use manual refresh so entries stay put during review. Filter an authenticated snapshot locally and limit the number of rendered rows. The synchronous store lists all matching entries, so if the list grows large, add store-level paging before introducing polling.

## Decisions

No blocking decisions. For immediate changes versus a confirmation dialog, recommend immediate changes with a visible status and the opposite action available. This is the interim choice because the only change is reversible. Add confirmation in the browser module if accidental taps become a concern.

## Affected files

- `server/admin/index.js` for the protected write and `server/admin/panels/leaderboard.js` for registration and list data.
- `server/admin/public/app.js` for refresh coordination and `server/admin/public/panels/leaderboard.js` and `leaderboard.css` for presentation.
- `tests/unit/admin-leaderboard.test.js`, `tests/browser/admin-leaderboard.mjs` and their temporary fixture in `tests/support/admin-leaderboard.mjs`, plus `README.md` and this trail.

## Verification

- Started on main at `f81e665`, including L6's `1ccf771`. No project AGENTS.md or CLAUDE.md was present.
- On Node 24.22.0, the production build and four focused route tests passed. Checked disabled admin, anonymous and revoked cookies, wrong methods, malformed, oversized and cross-site changes, repeated actions, restart persistence, a locked writer and missing storage. No admin API paths, cookie name, static paths or entry styles were found in the Vite output.
- On `b211d5c`, `npm test` passed 392 tests, including the public leaderboard, CLI and admin access suites. `node tests/browser/admin.mjs` matched both counter CLIs and `node tests/browser/traffic.mjs` passed setup, data and error states. Browser runs on the VPS used `CHANNEL=chromium` and the shared `/tmp/redline-gp-browser-tests.lock`.
- `node tests/browser/admin-leaderboard.mjs` passed with temporary SQLite data. A signed-in keyboard Hide removed Mira Vale’s Intermediate 1:52.345 all-time best and 1:54.678 weekly best. After a reload, a touch Restore returned the full original public JSON and ranks. The same browser’s Hard 1:59.322 stayed intact. Fresh public pages agreed in both periods after every step. The initial hidden entry stayed off the public views. Home was still in open PR #37 at this base.
- The browser check also exercised empty results, visibility and difficulty filters, paging, a literal markup-like name, searching by entry ID, a write lock, recovery, sign-in after loss of the cookie and missing storage. Inspected light and dark screenshots for 1280 and 390 CSS pixels under `test-results/admin-leaderboard/` (ignored). Phone coverage uses Chromium touch emulation.
- First attempts at the additional WebGL checks on the shared VPS hit a timeout on Garage Back in `leaderboard.mjs` and on the first presence report in `admin-live.mjs`. The process running `mix.mjs` ended with signal 15. No gameplay or test assertions were changed.
- With the same assertions, a headed Chromium retry using Mesa on the VPS reached the grid but failed the `leaderboard.mjs` launch assertion at line 182. At 10 and 20 seconds the host was still stationary. The coordinator arranged hardware-accelerated checks of the three scripts at the same pin.
- A separate temporary-data CLI check passed. After an admin Hide, the CLI listed the handle under `--hidden`. A faster lap submitted with a new name kept both personal ranks null and left the other difficulty's time unchanged. CLI unhide and hide both appeared in the authenticated read. Admin Restore removed the handle from the CLI hidden list.
- The coordinator verified a fresh Mac archive of `b211d5c`. Install, build, `CHANNEL=chrome node tests/browser/admin-live.mjs` and `CHANNEL=chrome node tests/browser/mix.mjs` passed unchanged under the shared lock. Live showed two rooms, three connected players and one solo tab, then zero with a peak of three. Mix covered solo, practice, two-driver qualifying, daily shares, ranges and CLI totals.
- The same Mac build passed `CHANNEL=chrome npm run test:leaderboard` once, with all 331 archive files matching Git before and after the three checks. An emulated controller drove a valid Beginner lap in 2:06.453 with zero hits. The server returned 200 and both periods showed P1. Results, in-game and fresh public boards passed at desktop and 390 px, along with one unavailable-board request and working practice on the missing-directory fixture. Local Mac logs and screenshots are under `/private/tmp/redline-L7-b211d5c.XhgsKq/`.

## Independent review

Native Codex GPT-6.3 Astra reviewed `bfcba0cd816811f8cadcb2bb1ae137c0ea7c1505` against `f81e665` read-only. One low-severity finding was accepted. An admin handler constructed with a different SQLite file could read or change the shared leaderboard. The production paths agree, but a custom handler must never reach another database. Both operations now report unavailable if the handler file is missing or differs from the shared path. A separate local handler in `tests/support/admin-for-file.mjs` reproduces the mismatch with two temporary databases. The new test failed on the old list and all five focused tests passed after the fix. No findings were declined. The full synchronous list remains the scaling consideration described above.

## Final integration

Merged main at `e496824` (#35) into the branch without overwriting the Retention instructions or timezone note in the two overlapping files, `README.md` and `server/admin/public/app.js`. On the combined `9b6f807` with the database isolation fix, `npm run build`, all 402 tests in `npm test`, `node tests/browser/admin.mjs` and `node tests/browser/admin-leaderboard.mjs` passed under the shared lock. The fresh captures again show the correct entry in both themes and widths. The Mac checks above were on the earlier pin. They were not repeated after the isolation fix and Retention merge. PR #37 was not in this base. No live sign-in or production writes were used.
