# L9 · Multiplayer

## Goal

Show how online rooms are used, from creation and joining through racing, finishing, dropping and coming back. Put private all-time totals and 7- and 30-day trends in Multiplayer at order 250 on `/admin`. Count from deployment with no stored room codes or identities. Keep game behaviour, race totals and the other panels intact.

## Plan

1. Map the events below. Test the fixed vocabulary, first starts, rematches, lobby and grid buckets, invalid flags, disconnects, seat expiry and recovery.
2. Add constant-time server hooks and a two-value join hint. Use L1's UTC half-hour store and a separate start note. Register a server panel and use L1's tiles, charts and local-day helpers in the browser.
3. Exercise real rooms and classification against a disposable server, sign in with Chromium, compare the panel and race CLI, capture both themes at phone and desktop sizes and check existing suites. Seek an independent read-only review before merging.

## Metrics and hook points

All keys below have the prefix `multi.`. The only persisted event fields are the UTC half hour, a fixed metric and its count.

| Event | Keys | Hook |
| --- | --- | --- |
| New room | `created` | Successful create after inserting the room. Keep its creation time only in memory. |
| First start or rematch | `started`, `rematch` | After the host successfully creates the race. Only an accepted `again` can reopen a raced lobby. |
| Unused lobby | `abandoned` | Last socket leaves before any start. An empty held room already raced. |
| Wait for first start | `wait.under1`, `wait.1-5`, `wait.5-15`, `wait.15plus` | Minute boundaries of 1, 5 and 15 on first start only. |
| Successful join | `join.invite`, `join.code`, `join.unknown` | Admitted guest only. A host or resumed seat never joins here. |
| Rejected join | `fail.missing`, `fail.full`, `fail.started`, `fail.other` | Existing join rejection branches, including unavailable rooms. |
| Starting grid | `humans.1`, `humans.2`, `humans.3-4`, `humans.5plus`, `ai`, `human-only` | Count connected seats and the actual AI field on each start. |
| Classification | `finished` | Existing once-only completion branch. No work on regular ticks or inputs. |
| Recovery | `drop`, `resume`, `expired` | Active car in leave, successful resumeSeat, hold timer still matching that seat. |

## Assumptions

- A link join means the submitted code matches the current URL's room parameter after normalisation. The lobby also uses its mutable input to redraw, so comparing against that input would misclassify typed codes. Missing and unrecognised hints count as unknown. Malformed codes count as other failures with the existing error text. Change the comparisons in `src/main.js`, `server/index.js` and `server/multiplayer-stats.js` to change this attribution.
- Count socket closes for unfinished human cars during a race or qualifying, including deliberate departures. The server counts the qualifying session and race as one start. Exclude lineup, completed cars, results and superseded transports. Count any successful resume and only holds actually expired by the timer. Change the drop predicate in `server/multiplayer-stats.js` or the timer and resume hooks in `server/index.js` to revise those definitions.
- Use all-time rates since Multiplayer began, so a race crossing midnight cannot lift today's finish rate above 100%. Count starts as first starts plus rematches and use a separate finish metric to exclude older races in the deployment slot. Change the aggregation in `server/admin/public/panels/multiplayer.js` to use another window. Keep this panel's start in `stats_notes` independently of the older L1 date.
- Read historical totals in a worker. Refreshes can share an in-flight snapshot for the same database. Reading a six-month sample synchronously delayed the next event-loop callback by 540 ms. The worker keeps that scan off the race thread. Files involved are `server/multiplayer-reader.js`, `server/admin/panels/multiplayer.js` and the database file argument in `server/admin/index.js`. To reverse, replace the worker with direct panel queries through `read` and `stats.series`.
- Skip optional median room lifetime. Exact medians would need additional duration data. A later approximation could add a fixed histogram on room closure in `server/multiplayer-stats.js` and `server/index.js`.

## Needs a decision

None open.

## Verification

Run the browser checks with `CHANNEL=chromium` and serialize heavy suites on this VPS with `flock /tmp/redline-gp-browser-tests.lock`. The test servers use disposable local data directories.

### First pass

1. **Panel oracle passed.** `CHANNEL=chromium node tests/browser/multiplayer.mjs` ran a real one-lap race over WebSockets with a moving guest drop and resume, a rematch, an abandoned room, and missing and started-room rejections. The CLI and dashboard agreed on two starts and one finish. Both ranges showed all 25 expected counts. The dashboard returned 401 without a session. Screenshots in `test-results/multiplayer/` cover 390 and 1280 px in light and dark. Adjusted the Multiplayer chart label so the grid line clears it.
2. **Counters passed.** `node --test tests/unit/multiplayer-stats.test.js` and the subsequent full suite covered the closed vocabulary, lobby and grid boundaries, via validation, failures, lost writes, a 15-second seat expiry, resumed and replaced sockets, and aggregate reads across restarts.
3. **Regressions in progress.** `npm ci`, `npm run build`, `npm test` (330 passed after integrating the leaderboard) and `CHANNEL=chromium node tests/browser/admin.mjs` passed on Node 24.22.0. Installed the matching Chromium with `npx playwright install chromium` after the cached version failed to launch. A separate game UI check added after the initial oracle timed out on the first Join click during WebGL startup with SwiftShader. Keep the two existing game regression tests unchanged and run them with the merged driver-name fixture.
4. **Documentation passed.** The README admin section lists what is counted and the privacy boundary.

### Second pass

- The additional game UI test now waits for the 3D cover to clear on a 390 px touch viewport. Both real join packets carried the chosen driver name and the expected source after following a link and editing a different link. `CHANNEL=chromium GALLIVM_PERF=no_opt xvfb-run -a node --import ./test-results/multiplayer/mesa.mjs --test --test-name-pattern="the game sends" tests/browser/multiplayer.mjs` passed. The local, untracked launcher sets only Chromium launch options for Mesa on this GPU-less machine. It uses headed Chromium and appends `--use-gl=angle --use-angle=gl --ignore-gpu-blocklist --disable-gpu-sandbox`. No test assertions or game behaviour change.
- `npm run build`, `npm test` (346 passed), `CHANNEL=chromium node tests/browser/admin.mjs` and the full `CHANNEL=chromium GALLIVM_PERF=no_opt xvfb-run -a node --import ./test-results/multiplayer/mesa.mjs tests/browser/multiplayer.mjs` passed with the traffic panel integrated. Both themes, both day ranges and all 25 counters matched the script. The real join packet check also passed.
- Measured a temporary history of 180 days × 48 slots × 60 metrics, including all 25 Multiplayer categories. The original synchronous read delayed a queued immediate callback by 540 ms. With the worker it ran after 9 ms while the complete read took 642 ms. Both returned 8,640 events per category and 1,537 recent slots. `node --test tests/unit/multiplayer-stats.test.js` and `CHANNEL=chromium node tests/browser/admin.mjs` passed with the worker.
- On `7033e38`, `npm test` passed all 347 tests, including the slot-boundary test for race starts. The full `CHANNEL=chromium GALLIVM_PERF=no_opt xvfb-run -a node --import ./test-results/multiplayer/mesa.mjs tests/browser/multiplayer.mjs` passed both the game and signed-in dashboard checks with the worker. The script runs `npm run --silent race-count` against its temporary data directory. Screenshots are saved locally as `test-results/multiplayer/{390,1280}-{light,dark}-{Rooms,Joins,Grid,Reliability}.png`.
- At this point criteria 1, 2 and 4 passed. Criterion 3 still needs the unchanged players and reconnect browser suites after PR #29 supplies the returning driver name in those tests. Review and shipping follow those checks.

### Third pass

- Merged PR #29 from main into `f135268` and confirmed that `tests/browser/players.mjs`, `tests/browser/reconnect.mjs` and the returning-driver helper match main exactly. `npm run build`, `npm test` (351 passed) and `CHANNEL=chromium node tests/browser/admin.mjs` passed on this integration.
- On the VPS, both real-time game suites used a fresh local server under the shared lock. `CHANNEL=chromium GAME_TEST_DPR=0.5 GALLIVM_PERF=no_opt xvfb-run -a node --import ./test-results/multiplayer/mesa.mjs tests/browser/players.mjs` timed out after 22 seconds waiting for the guest's first sheet at line 94, before Join. The same command with `tests/browser/reconnect.mjs` timed out waiting for the first visible speed display at line 87, before the first drop. A separate passing link check measured about 38 seconds for the first 3D frame with Mesa. The coordinator arranged one run on the Mac with the same assertions.
- Kept both live and historical counters when merging #32, the name recovery path from #36 and the lap tracker from #33. The two real-time suites remain unchanged.
- On `50e2832`, `npm run build`, `npm test` (379 tests), `CHANNEL=chromium node tests/browser/admin.mjs` and the full Mesa Multiplayer command above passed. The two real-time suites ran separately on the Mac at `157c7111a384d50698f91d1ed3aafb633168e390` with `CHANNEL=chrome GAME_TEST_DPR=0.5` and separate local servers. Both failed. The multiplayer suite reached line 472 after the returning driver's reconnect notice, but the observer never found the returning driver in the four nearby timing rows. The reconnect suite passed the grid, crash, repair and exit checks, then detected a track-limits violation on the second drive at 56.71 m. Criterion 3 remains open.

### Fourth pass

- The Mac takeover image put the observer in P3. Replaying that order with the timing renderer shows P2–P5 in the four rows and the P1 driver on the other-players strip before and after a control change. The image alone cannot establish the post-resume state. A new eight-seat WebSocket check drives a jump past the observer and verifies the original host and car on both connections, with one drop and resume, seven joins and one start. The targeted test passed.
- The second Mac failure had no hits and an offset of −11.54 m. A local simulation with the same `keyTurn`, `advanceKeys` and `play` functions, a stationary second car and 20 Hz decisions cleared both turns at 0–350 ms of simulated input delay in 50 ms steps. At 400 ms it left the track with no hit despite requesting right steering. This demonstrates sensitivity to delayed input. The original run did not measure latency.
- Compared with the tested Mac tree, #33 updates valid-lap reporting and Garage wording. #28 adds the private driver mix and a start timestamp. Neither changes steering, the timing rows or seat recovery. The integrated version shares the timestamps returned by `countRace` and keeps the join hint alongside the driver mix. The two original browser suites and their driver fixtures remain byte-identical.
- On `57000755a1a28b488e68c20bb03a600f5d040f6e` with main `f81e665f0a78df8b0ca24865e8b6ca07048a9d77`, the VPS passed `npm run build`, `npm test` (399 tests), `CHANNEL=chromium node tests/browser/admin.mjs` and both tests in the full Mesa Multiplayer command. The new eight-seat test and the slot-boundary test also passed separately. The signed-in panel, screenshots and `npm run --silent race-count` agreed on two starts and one finish.
- On the same PR commit the Mac passed `npm ci`, `npm run build` and `CHANNEL=chrome GAME_TEST_DPR=0.35 URL=http://127.0.0.1:5499 node tests/browser/players.mjs`, including both stationary and moving returns. The matching `tests/browser/reconnect.mjs` passed grid and crash recovery, repair and exit but went off track at Turn 1, 363.15 m into the second drive. Its last sample showed 0.222 rad of right steering while the script requested left. The key field describes a request, without confirming that the browser applied it.
- Compared both source archives in 20 two-human simulations with the real input helpers and physics. The control and motion traces matched exactly. Both could complete Turns 1 and 2, and both could go off track with a delayed steering change. A separate paired Mac check on ANGLE Metal, Apple M3 ran the unchanged reconnect suite once per commit with a passive observer (`CHANNEL=chrome GAME_TEST_DPR=0.35 node --import ./observe.mjs tests/browser/reconnect.mjs`). The PR passed, including both clean assisted turns. The main baseline failed the same clean-driving assertion at line 183 after passing all recovery checks. These outcomes show variability on both versions. They establish neither a cause for the earlier failures nor a driving fix in this PR. No changes were made to gameplay, either suite or their driver helpers to obtain these results.
- In that pair, the baseline showed a right-turn request in 195 of 195 guest samples through 323.37 m, yet all 290 host inputs in that stretch had zero steering. Across the drive, nonzero steering sends were 0/1,535 and 0/1,574. Before launch there were 2,801 and 2,758 ms event gaps. The guest jumped from frame 306 to 459 and tick −6 to 144. Those gaps exceeded the 1,800 ms retry interval. The test listens to the original guest socket while the observer follows replacements. This is consistent with losing that socket, but does not prove a replacement or key latency. The PR recorded 468/922 and 518/920 nonzero steering sends, a maximum guest gap of 1,319 ms and no jump beyond six frames. One pair cannot establish a performance difference.
- Checked tracking coverage with an older L1 date, older mix date and 12 unrelated slot rows, including the deployment half hour. The Multiplayer totals and all 25 series began empty. Only a new room counted. No data comes from logs or historical connections. The first-day chart marker passed standalone checks at local midnight, one millisecond after midnight and later in the day in Asia/Kolkata and on a daylight saving transition in America/New_York.
- After the visible label and coverage note changed, `CHANNEL=chromium node --test --test-name-pattern="Multiplayer counts actual" tests/browser/multiplayer.mjs` passed again. The signed-in oracle now also checks “Multiplayer races today” and the all-time boundary. It regenerated all 16 screenshots. No game code changed after the Mac checks.

### Acceptance

1. **Passed.** The signed-in WebSocket and Chromium oracle matched 25 counters, both ranges and both themes at 390 and 1280 px.
2. **Passed.** The full unit suite covers each counter, fixed names, invalid source values, eight-seat recovery and the real expiry timer without duplicate events.
3. **Passed with browser variability recorded above.** The race CLI, build, 399 unit tests and admin browser checks passed on the VPS. The unchanged players and reconnect suites passed on the same game and server revision on the Mac.
4. **Passed.** The README lists Multiplayer metrics, scope of the rates and the exclusion of room codes and identities.

### Independent review and fixes

Codex GPT-6.3 Astra reviewed `c7fecb106b72dee29bb693bbc580e09f0b0f57b0` read-only against `f81e665`. Accepted all five findings.

- Bound both historical and recent queries by the first tracking slot and omit untracked days from the selected range. Older rows must stay out of the totals even if the first date write was unavailable. The first slot remains inclusive because the store only distinguishes half hours.
- Write the three or four start categories with the shared `bumpAll` transaction. An injected SQLite failure on grid size rolls back that start and leaves the next write working.
- Exclude the Railway logs token from the local test service and generate a random admin password per server. There was no evidence of real traffic access in earlier checks.
- State when the first day is partial in the coverage note, including on versions of the chart kit that ignore the optional marker.
- Keep the live oracle on one calendar day by selecting UTC for the hour containing Kolkata midnight. The test still checks the exact counts, dates and both ranges without changing the race clock.

The five targeted unit checks for timestamps, first starts, unavailable writes, rollback and coverage passed. These fixes change aggregate reads and start writes, the dashboard and test isolation. No client driving code, input logic, seat handling or real-time browser fixtures changed.

### Verification after review

Merged main through #35 (`e496824`) without conflicts. On `0c1e81149de6014747f0070eede77881a8e037be`, including all five fixes, `npm run build`, `npm test` (409 passed), `CHANNEL=chromium node tests/browser/admin.mjs` and `CHANNEL=chromium GALLIVM_PERF=no_opt xvfb-run -a node --import ./test-results/multiplayer/mesa.mjs tests/browser/multiplayer.mjs` passed under the shared lock. Both Multiplayer tests passed, including the real drop, resume, finish and rematch, CLI totals, partial-day note, all 25 counters and the two real game joins. The checks regenerated 16 screenshots. Prettier and `git diff --check` passed. The two Mac suite passes above apply to `5700075`. Those suites were not repeated after the review or retention integration.
