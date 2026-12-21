# L15 · Private dashboard and historical coverage

## Goal and plan

Make it easy to tell what was measured, when it was measured and how to inspect a particular day. Preserve panel ownership, private routes, counts, refresh intervals and the two system themes.

1. Read the product, design and admin decisions. Inspect signed-in local renders with a temporary store, including days on opposite sides of New Year.
2. Refine the layout, local date labels, coverage states and shared charts. Keep live, trends and gameplay mix on their existing inputs.
3. Exercise real panel routes, keyboard, touch, refresh, anchors and narrow widths. Integrate changes from main, obtain one independent read-only review and verify the release through a PR.

## Decisions and assumptions

| Choice        | Options and reason                                                                                                       | Recommendation and interim choice                                                                                                                                                                                                                       | Reversal                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Reading order | Repeated inset cards compete with the numbers. Ruled columns make the four simultaneous readings easy to scan.           | Use a shared surface, tabular figures and section rules. Keep today's starts and peaks separate. Use Anybody italic for headlines, Barlow for timing rows and Barlow Condensed for chart titles. Keep longer definitions in native disclosures.         | Restore the previous tile and panel selectors and move the definitions back to the rows.                             |
| Periods       | A range button describes a requested calendar window. A count can cover less time.                                       | Show the intersection with each panel's own start, through the server snapshot. Use the viewer's calendar for trends and mix, compact 24-hour times, years across New Year and full dates in details. Keep explicitly zoned peer panels independent.    | Replace the shared period formatter and the two panel summaries. Leave the slot grouping intact.                     |
| Gaps          | Empty event buckets cannot establish an outage. A prior untracked day or an explicitly absent day has no measured count. | Shade missing spans, mark partial days with a diamond and measured zero with a ring. State coverage in text for focus, tap and tables. Treat the current day as partial. Unknown mix starts keep available aggregates without asserting daily coverage. | Remove optional partial markers from the chart and revert the panel use of the calendar helper. No database changes. |
| Navigation    | A fixed list of panel names would miss new panels.                                                                       | Build section links from the signed-in page, using its existing fragments. Keep the chosen range, focused day and open tables across refresh. Retain the single chart tab stop, arrows, Home and End. Escape dismisses the detail.                      | Remove the generated menu and focus restoration from the client. The section IDs and panel state remain.             |
| Terminology   | The owner chose Multiplayer for the racing mode. Connection counts measure open connections.                             | Change visible mode labels and accessible descriptions only. Retain internal keys, tone names, telemetry and totals. No historical estimate or reconciliation copy.                                                                                     | Change display strings and corresponding browser expectations together.                                              |

## Affected files

- `server/admin/public/admin.css`, `app.js`, `kit.js` and `days.js` provide the shared layout, navigation, focus handling, dates and chart rendering.
- `server/admin/public/panels/live.{js,css}`, `trends.js` and `mix.{js,css}` handle the live and reporting views.
- `tests/unit/admin-coverage.test.js`, `tests/browser/admin-coverage.mjs` and the two trend wording assertions in `tests/browser/admin.mjs` cover calendar logic, interaction and exact counts.

## Evidence and limits

The initial 390 and 1280 CSS pixel captures in both themes are under ignored `test-results/l15/initial/`. The first pass exposed a gridline through a gap label, ambiguous recent start subtotals and excess space under the share rows. Draw the missing span over the grid, group the recent breakdown with its window and align share rows more tightly.

Run `CHANNEL=chromium node tests/browser/admin-coverage.mjs` after the build. Its loopback admin server uses a temporary SQLite file, synthetic history and an injected clock. The final isolated chart exercise supplies an interior gap and large figures directly to the shared renderer. It does not simulate an outage in recorded trends. Screenshots go to ignored `test-results/admin-coverage/`.

Half-hour slots use their start day except for the first slot that contains the tracking cutoff. In zones with quarter-hour offsets some slots straddle midnight. No per-event times or per-day availability flags exist in the trend and mix inputs to split later slots or reconstruct dropped reports. The all-time mix keeps its existing 30-day table limit. Device coverage uses Chrome phone emulation. Physical hardware remains unverified. No production sign-in, operator writes, game code, storage schema or deployment settings are involved.

No owner decision is outstanding.

## Integration and verification

- The initial Chrome run on the VPS reached the admin and traffic panels. The two gameplay-driven suites stalled during game setup on this host. Chrome on the Mac verified the live suite at `46e1290`. It also caught the hidden gameplay timestamp in the mix suite. Restore one visible cutoff with the local UTC offset, retain the exact UTC instant in its title and keep only definitions in the disclosure. The unchanged mix suite then passed on the Mac at `17c2d83`, including solo, practice, two-driver qualifying, daily shares, ranges and CLI totals. Those runs cover their respective commits.
- Preserve retention's explicit timezone, the moderation save guard and reload callback, and multiplayer and traffic's own partial-day flags. On `4f47e37`, the build and all 417 tests passed under the shared browser lock. A timing-dependent driving assertion had failed in an earlier concurrent run. Its code and tests are unchanged. The admin, retention, moderation and coverage browser checks passed.
- The narrow captures showed one displaced digit in a large grouped count and too many lines in a partial-day date. Adjust the figure width and keep the date and its window together in the existing scrollable mix table. Exercise both cases at 320 CSS pixels. The calendar in the local fixture also sets the multiplayer start so all panels share the simulated year.
- The multiplayer room scenario matched all 25 counters across both ranges and themes. At `12821b6`, the build, the 21 leaderboard client tests, admin, coverage and traffic checks passed, including the saved history after expiry. The test log recorded 430 passes but a termination signal interrupted its wrapper. Repeat the full suite after review.

## Independent review

OpenAI Codex GPT-6.3 Astra reviewed `12821b6bb8b57b9f059a739c2a1d8d836be2efd7` against `b7fa29d46b2598c6f3582c626db639d2def1567a` read-only. Accept all three findings.

- Medium. Discarding days before a cutoff can lose measured starts. Use the cutoff as the lower bound within its first slot for trends, live counts and gameplay. Include earlier observed mix values with unknown coverage when its optional start was saved late. Never backfill intervening dates with zeros. Test midnight in Kathmandu and an earlier observation with a gap in the real mix endpoint.
- Medium. Control positions can shift when a panel gains tables. Restore open disclosures and keyboard focus using the card, control and calendar day. Test an open definition when the first multiplayer mix data arrives.
- Low. Escape only reached charts that held focus. Listen while a tooltip is visible and remove the listener on dismissal or disconnection. Test hovering a day while focus stays on a range button.

## Final integration

The post-review checks passed for the dashboard, retention, moderation and all five traffic scenarios, including a restart after expiry. Integrated recorded totals at `abc429e`, keeping its local dates, independent CLI comparisons and coverage assertions. In the existing admin suite only the trend label and tooltip changed, both checking three solo and two multiplayer starts. The signed-in fixture showed 67 recorded races, including 62 solo and five multiplayer, separately from earlier activity. The homepage integration at `a9baa3d` changed no admin files.

After an interrupted test run on the shared VPS, reran the combined build, signed-in admin and coverage suites and `npm test` under the lock at `a04f541`. All 435 tests passed with a clean exit. Prettier and the diff check passed. The two Mac gameplay runs remain specific to their earlier revisions. No further GPU runs were requested.

The four final theme and width captures are in `test-results/admin-coverage/` alongside keyboard, touch, daily table, gap, narrow and zoom captures. See `test-results/admin/` for the integrated recorded totals and `test-results/traffic/` for earlier activity. These are local-only artifacts with synthetic counts.
