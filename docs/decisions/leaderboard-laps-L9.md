# L9 · Formula GP lap reporting

## Goal and plan

Trace a timed human lap from the simulation to the two leaderboards. Preserve eligibility and browser identity. Explain missing times to the driver without publishing race participation.

1. Check the original client with a local production build, temporary SQLite, separate synthetic drivers and the real leaderboard API.
2. Follow solo, multiplayer and rematch crossings. Separate delayed presentation from timing, a pending local lap from an accepted best, and a classified finish from a valid lap.
3. Reproduce failures before changing the client. Check the affected tests, build and both board periods again.

## Assumptions and reversibility

- Only a valid qualifying result or the simulation's numbered human `validLap` can establish eligibility. The car's `last` can be invalid and `best` can belong to a substitute. Race classification alone gives no individual explanation.
- A tied or slower lap does not replace a weekly best. Retain the explicit retry policy for an earlier local lap and the existing Monday expiry. Keep Home read-only.
- Keep feedback private to the driver's existing results panel. Offer an action when the exact cause is unknown. No historical reconstruction, player lookup, new analytics or server storage.

## Reproduction and change

1. **A delivered best could be lost.** The server keeps the latest clean human crossing, even if it is slower than the previous one. The original browser read that marker from the rendered car and at classification. If several packets arrived before the next animation frame, a later crossing could replace a faster one. In a local three-lap run, pausing presentation across lap two left the first time of 2:06.431 on the board. The socket received 2:05.037 on lap two and 2:06.675 on lap three. The browser never sent the faster second time.
2. **A classified race could end with a blank rank panel.** On a one-lap rematch with recovery, both seats got a finish time, no human marker, zero submissions and an empty panel. A later valid lap tied with or slower than an earlier accepted or pending best also left a blank panel after the session reset. Unit tests reproduced the missing outcomes.
3. **Scope.** These are reproducible client behaviors. They do not establish why a particular driver is missing. In particular, the first reproduction deliberately keeps the simulation driving while the renderer waits. It does not measure frequency in ordinary play. A packet the browser never receives cannot be recovered this way.

### Files and alternatives

- `src/main.js` reads the local seat on each accepted online snapshot after binding. The socket already rejects regressing packets, and the tracker already deduplicates a crossing across frames and reconnects. Solo still uses the local simulation step. Moving the read back to presentation would restore the loss. Sending a new history over the wire or using the car's best would add protocol work or risk attributing a substitute's lap to a human.
- `src/net/leaderboard.js` tells the existing panel when a current-week best already covers a valid lap. A faster waiting lap gets the existing name or retry action. It never submits a slower lap or starts a retry on its own. Removing those outcomes restores the earlier silent return.
- `src/ui/leaderboard-panel.js` gives a full-lap instruction only for results with no outcome and no eligible marker. It does not infer a particular incident from the final invalid flag, which resets at the line. Removing the results argument and the extra states restores the previous panel.
- `tests/unit/leaderboard-client.test.js` covers the cache, retry and panel. `tests/browser/leaderboard-laps.mjs` dispatches serialized timing steps in one browser task, repeats the final packet, then checks an invalid rematch and both in-game periods. It uses a real lobby, browser bundle, HTTP API and temporary database, skips distance between crossings and replaces the 3D renderer with a no-op. Revert the change as a unit. There is no data migration or server change.

## Local verification

For the longer exercise, a temporary Playwright harness ran the production build against a disposable store. All drivers were synthetic and had separate browser contexts. Beginner, automatic, three laps, no qualifying. Solo used the standard eight-car grid, scripted gamepad inputs and accelerated animation frames. Multiplayer used two human seats with deterministic controls supplied just before the server simulation step, an accelerated clock and the normal WebSocket broadcasts. The harness replaced scene drawing, held one client's animation frames around the second crossing and left timing, track limits, reporting, HTTP and SQLite intact.

| Fixture                     | Crossings and reports after the change                                                              | Stored best |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ----------- |
| Solo                        | Three clean laps. The first and faster second each returned 200.                                    | 2:05.026    |
| Online seat one             | Three clean laps. The first and faster second each returned 200 even during the presentation delay. | 2:05.037    |
| Online seat two             | Recover on laps one and three. Only lap two produced a marker and a POST, which returned 200.       | 2:04.884    |
| Same seats, one-lap rematch | Both recovered, both received guidance and neither sent a lap.                                      | Unchanged   |

SQLite had three distinct owners. Home, both in-game periods and both public periods in a fresh browser agreed on order, names and times. The public page revalidates on navigation. Home and the matching full board intentionally share a read for up to ten seconds on direct transitions. Re-selecting a period or difficulty reads again. There is no background polling.

The server still enforces a valid name, board, tags, whole milliseconds, minimum 1:56 on Beginner or 1:45 elsewhere, maximum 20 minutes, same-origin policy and twelve writes per address per minute. Hidden rows stay out of both periods. Each difficulty keeps a separate weekly best and waiting lap per browser. The browser reads the saved name at send time, withholds unnamed laps and needs a persistent secret. A rename travels on the next submission. A new week can accept a slower time, and expired waiting laps are not replayed.

### Repeatable checks

- On Node 24, run `npm ci`, `npm run build` and `npm test`. The client tests cover delayed responses, reconnects, bot finishes, qualifying, weekly rollover, unavailable storage, retries and the new messages. The route and store suites cover both periods, visibility and limits.
- Run `CHANNEL=chromium node tests/browser/leaderboard-laps.mjs` and `CHANNEL=chromium npm run test:home-leaderboard` against the build. Both passed locally. The Home checks include a delayed response after changing difficulty and an explicit retry after a failed POST.
- The separate full WebGL run of `npm run test:leaderboard` on a shared software-rendering host timed out moving from Garage to Multiplayer before a race started. The timing regression above uses a no-op scene so it does not depend on GPU startup. The longer harness and that regression check reporting and board contents, not rendering performance.

### Review and integration

- The independent GPT-6.3 Astra review of `33f7d4c` identified a stale retry action. While results stayed open a lap could expire on Monday or another tab could finish the submission. Both cases reproduced a retry with no current lap and no change to the panel. `src/net/leaderboard.js` now clears the action on retry without a POST. `src/ui/leaderboard-panel.js` and `src/ui/leaderboard-screen.js` show a neutral message. `src/main.js` refreshes a visible matching board in case the other tab succeeded. Removing this handling would restore the stale action. The client test checks both cases and exact request counts.
- With only scene drawing disabled, the existing real-time controller check completed a 2:06.490 Beginner lap with zero hits on the original PR head. Timing, inputs, HTTP and the WebSocket server used their normal clocks. Results, in-game and fresh public views agreed, and the missing-volume practice check passed.
- Integrated main at `75d62f5` without changes to its WebSocket routing, driver name rules or Track Day code. The built Formula game still uses the shared name validator and its own room and leaderboard paths.
- After the retry fix and integration, the Node 24 production build, all 472 unit tests, the timing-packet regression, the Home suite, the separate three-driver exercise and formatting checks passed.
