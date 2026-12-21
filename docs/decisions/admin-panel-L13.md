# L13 · Recorded race totals

## Goal

Count only recorded solo and multiplayer starts under Races. Keep all stored history private and intact. The owner clarified that Recorded totals should show four primary counts with short coverage labels. Earlier driving reports belong outside that section, including its details and tooltips.

## Evidence and plan

1. Compare the old reporting path with the current counters. `fa53442` and `1c214ff^` resolve to the same commit. In `src/main.js` both practice and races enter driving. In `src/net/player-count.js` the page stops reporting after a successful `POST /api/played`. The server can return 204 for a returning profile. Repeat starts on a page can be missed, and several drivers can report one race. These reports cannot supply a race, finish, practice or profile count.
2. Keep the existing write paths and notes. In `server/race-count.js`, sum solo and multiplayer starts once for both the CLI and the private API. Use the owner’s “multiplayer” label in CLI and tile breakdowns, keeping the `online` keys. Update the CLI assertions in `tests/browser/race-count.mjs`, `tests/browser/mix.mjs` and `tests/unit/gameplay-mix.test.js` alongside the admin tests. Print earlier reports separately with their cutoff and limitations.
3. In `server/admin/panels/totals.js` and `server/admin/public/panels/totals.js`, show tracked profiles, starts, finishes and practice. Use the existing local date formatter and give the last three counts one shared start date. Scope the two-column phone and four-column desktop layout to `#panel-totals` in `server/admin/public/panels/totals.css`.
4. Update `README.md` and verify the CLI, authentication, existing database and restarts in `tests/unit/race-count.test.js`, `tests/unit/admin-auth.test.js` and `tests/unit/admin.test.js`. Seed a temporary database before daily tracking and exercise real starts in `tests/browser/admin.mjs`. Compare the signed-in page with both CLIs and check that earlier reports appear nowhere in the totals section.

## Assumptions, reasons and reversals

- **Units and coverage.** The `players` table has distinct browser digests and no dates. The race counters start at `race_notes.since`, while daily trends start at `stats_notes.since`. These can differ. The counters record received events and can have gaps. Keep older unavailable periods unknown. To revise the labels, change the totals modules and scoped CSS. No data migration is needed.
- **Earlier evidence.** `race_notes.baseline` holds a single count with no start date. A saved zero is meaningful. A missing note yields null and no CLI line. Leave the existing one-time option intact. The totals reader makes no log request, assigns no dates to profiles and writes no history. A separately verified historical series can use its own dates and unit outside totals.
- **Compatibility.** The private API exposes `races.drivingReports` separately and leaves `races.estimate` null. The previous browser checks that field against null on every refresh. Removing it immediately would bring back an empty estimate line on an open page. Remove the compatibility field and its test once older pages are retired. The top-level `dailySince` uses the trends store's timestamp. The public game and tracking paths are unchanged.
- **Rollback.** Reverting the reporting and presentation changes together restores the previous display without any SQLite work. That would again mix two units. For a layout-only rollback, revert just the scoped styles and retain the recorded-start calculation.

## Open decisions

None blocking. The options for earlier evidence were an extra line in totals or a separate historical view. The owner chose the separate view. The recommendation and current choice are to retain the private CLI and API evidence and leave historical charts to L14. Only a verified race-level source could justify a future backfill.

## Verification and independent review

- On `a08b0b3`, the 43 focused checks and all 390 tests passed with Node 24, as did `npm run build`. An initial run during heavy load hit two server-start timeouts. Both passed with the original timeouts in the serial run and again under the shared lock.
- `CHANNEL=chromium node tests/browser/admin.mjs` passed against a temporary database in Asia/Kolkata under the shared lock. Four captures in the ignored `test-results/admin/` folder cover 390 and 1280 CSS pixels in light and dark. The signed-in page matched both CLI totals, omitted earlier reports, preserved daily counts on reload and refused the signed-out cookie.
- On the VPS the separate WebGL tests timed out waiting for the first race report and for Garage Save. The Mac verifier built the same commit and passed `tests/browser/race-count.mjs` and `tests/browser/mix.mjs` sequentially in Chrome with the same assertions and timeouts.
- Codex GPT-6.3 Astra reviewed `a08b0b348a65189d605881536ed52d71ab408c3a` read-only. Both low-severity findings were accepted. The CLI and README now allow for missed driving reports. For five or more digits the panel uses wider tiles to allow for grouping separators. A signed-in phone test checks the full six-digit value on one line. The scoped layout can be adjusted independently of the read paths.
