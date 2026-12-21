# L14 · Earlier activity

## Goal and plan

Recover dated activity in the private traffic panel before the retained service logs expire. Keep recorded races, players, trends and the one-time earlier count intact. Trace the old clients and counters, extend the bounded worker, save only aggregates, verify a cold start and an expired restart against an independent fixture, then check the private page in both themes. Release through a reviewed PR.

## Evidence and decisions

- In `fa53442` through the parent of `1c214ff`, a driving page stopped sending after its first successful player report. That included practice and could miss repeat races or count several drivers in one room. In `1c214ff`, solo reports carry a kind in a header and online starts are counted inside the server. An HTTP route or connection cannot supply those kinds.
- Options included spreading the earlier note across days or counting only observed activity. The recommendation and agreed choice are to use only verified events. Keep the note as an independent comparison for the operator. The owner prefers a chart with plain activity labels and dates. Leave provenance here and in the README.
- Use the existing project token, worker, rate limits and one HTTP stream. Bootstrap India automatically, including on an installation with only older daily rows. The alternative of waiting for a browser risks expiry. Keep devices on their own calendars.
- Use UTC quarter-hour counts for additive history. Daily distinct addresses and response percentiles need their original calendar and cannot be summed. A timezone-specific daily table alone cannot re-group old visits for a new viewer. Treat early boundaries, incomplete reads and old unsupported zeros conservatively.
- Do not infer the gap in trends by subtracting lifetime counters. Keep successful driving page and session report acknowledgements between the two recorded starts separate. They may already be included in the counters.

## Assumptions, reasons and reversals

- The service has one replica, seven days of retained HTTP activity and one project-scoped credential. The deployed worker refuses a mismatched project or environment and does not retry with a broader authentication method. Remove the token to stop retrieval. The lower-level client's old detection path remains tested for other callers.
- Use the existing rate limiter, overlap, worker and rollback rules. A paused read finishes its original upper bound before starting fresh tails. Under the memory cap the same reader can split older intervals along UTC quarter hours. An overloaded quarter, a stalled timestamp or an incomplete deployment listing can leave gaps. An empty response by itself does not prove a day of zero activity. The first request and deployment periods are lower bounds on coverage. Earlier records that cannot be reverified stay partial.
- Only a successful POST on the exact player route before the runtime race cutoff counts toward earlier driving activity. The trend cutoff is independent. A missing or invalid cutoff suppresses its split. Compare any discrepancy with the note using the read-only verification command. Leave both intact. Counts cannot verify actual driving, identify individuals or recover unreported sessions.
- Snapshot replacement protects saved aggregates across overlaps, empty reads and expiry. A conflicting duplicate within a read rejects the read. A smaller or incompatible re-read cannot replace a stronger saved slot. This can leave late reports uncounted if earlier events have already disappeared. No event identifiers survive restart to join disjoint partial reads.
- The worker writes only traffic tables in the existing volume. Reverting the PR leaves the additive tables unused, with the original daily rows and game counters still readable. Returning to daily-only storage loses the ability to regroup expired activity for a new timezone. Stop automatic catch-up by reverting the worker scheduling change if on-demand-only behaviour becomes preferable.

## Files and verification

- `server/admin/traffic/` owns classification, interval coverage, grouping, aggregate storage, scheduling, project-scoped reads and the operator check. The existing authenticated endpoint delivers the new fields. `server/admin/public/panels/traffic.js` and its CSS render them without changing other panels.
- `tests/support/traffic-history.js` and `traffic-loopback.mjs` feed a local-only synthetic source, temporary database and fixed clock to `tests/unit/traffic.test.js` and `tests/browser/traffic.mjs`. The fixture has an intentional note mismatch, a duplicate across deployments, failures and exact boundary values. The test verifies a covered zero and an unsupported date separately. No live fixture is checked in.
- The README covers privacy, per-metric coverage and `node server/admin/traffic/verify.js Asia/Kolkata`. The Mac coordinator owns on-service verification. No operator data changes or production sign-in are required.

## Independent review and checks

Codex GPT-6.3 Astra reviewed `09a996f5afebbf54d5c0099f9ea4dd0814ad1480` against `f81e665` read-only. All three findings were accepted.

- High. A failed deployment could bridge a gap and imply a full zero day. Only deployments with observed requests and usable bounds contribute coverage. A test separates two serving periods with an empty failed build.
- Medium. A missing cutoff could appear as a measured zero when the note returned. Each saved interval now records which splits were possible when it was read. A test removes and restores each note in turn and checks recovery on a fresh scan.
- Medium. Conflicting duplicates could change counts or timings based on response order. Compare all reduced fields and reject mismatches. Tests reverse the two responses and vary visits and duration independently.

Before review, `npm test` passed 394 tests and `npm run build` passed. Chrome for Testing verified setup, successful reads, access denial, automatic recovery and expired restart in both themes at 390 and 1280 CSS pixels under the shared browser lock. All four historical dates, including the zero day, survived restart. The guest endpoint refused access. The admin suite passed as well. Screenshots are in ignored `test-results/traffic/` and `test-results/admin/`.

## Final integration

With the review fixes and Retention integrated at `bb1a6c8`, `npm run build`, all 406 tests and both Chrome suites passed. The browser test checked stored history before the first guest request, then the rendered dates and counts on the initial and expired runs. There are 28 traffic screenshots including the expanded activity card in each theme and width. Moderator and Multiplayer changes through `423f0e7` then merged without changing the traffic implementation or its tests. The build and all 60 focused traffic, admin, authentication, moderation, multiplayer stats and shared stats tests passed on that integration. Live archive contents, a physical phone and Safari were outside these local checks.
