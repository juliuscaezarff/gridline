# L16 · Integrated GP driving in Track Day

## Goal and plan

Give all four road bodies the same Balanced Automatic GP driving, assists, damage, service, lap rules and public lap rankings. Keep private invitations, plates, cabins, chase, lights and road sounds. Leave GP discovery, analytics and rooms alone.

1. Verify the remote heads and merge by SHA. Start at L11 `40888e2`, take main `0836b9c` including the lap reporting fixes, then L12 `2136853`, L13 `435b4f0`, L14 `9841fcc` and L15 `08dba29`.
2. Reconcile the live controls, display, lap tracker and test contracts. Check the build graphs, HTTP entry, assets, production room, individual GP comparisons and the journey from driving to the two public boards.
3. Review the combined release, address findings and leave real-time distance, WebKit and device checks for the follow-up.

## Assumptions and reversal

- The updated request supersedes stock and equal tuning and the earlier leaderboard separation. Use the existing GP engine for every body. Keep automatic gears, the three-second clutch-free hold, solo practice, 1/3/5 laps and human seats. One pit box per seat avoids teammates blocking service. The host sets room difficulty. Keep Intermediate as the garage default and save each driver's line preference independently. Hard always hides the line.
- Use unwrapped distance for live gaps and penalty-adjusted seconds between finishers. Packets have no shared sector history. The classification and display add the penalty to the raw crossing once. A change to live time gaps would need more timing data.
- In `src/trackday/main.js` bind the local seat at each start, take the latest human marker after every solo step and on every accepted race packet before presentation. Keep GP name, token, retry and weekly semantics. No plate fallback. In `view.js` disclose public ranking above the actions and keep the full panel below them so the driver sees the controls on a phone. Keep a single set of pause actions with the line toggle and ranking panel. In `rankings.js` restrict invalid-lap guidance to pause and results so it cannot refer to an ended practice in the garage.
- `tests/support/trackday-fixture.js` keeps real driving with staged room packets and a render probe. `tests/browser/trackday-build.mjs` allows the shared simulation, input, ranking and presentation dependencies, including the default bias from the roster. Both import graphs exclude tests. Only leaderboard API paths and related identity and cache keys are allowed in the road graph.
- No open product decision. Recommend retaining the existing GP board and validation policy. A separate board would split the requested rankings. To undo, revert this integrated release as a unit and rebuild both client and server. No schema change. Leave shared GP names, tokens and saved laps intact. Clear only the local Track Day difficulty and line preferences if desired.

## Integration evidence

- Node 24.22.0, clean install, production build, entry, all 53 assets and import graphs passed. The 11 public chunks had no road references. Seven road chunks excluded GP startup, sockets and analytics. No public links, production requests or live data. The focused run passed 125 tests covering Track Day, GP race, online, names and leaderboard client, rules, storage and routes. All four models matched GP per tick on all three levels. The two-socket Hard test completed a full race, fresh rematch, crash, repair and host departure.
- Chromium garage, ranking and GP lap-packet regressions passed. Checked controller keypad entry of a separate public name while paused, held trigger rearming, difficulty and line settings, touch and rotation. Inspected desktop and phone captures. At 390 × 844 all actions and the disclosure fit. At 320 × 568 the first action fits and the rest scroll. The garage uses a canvas probe. The ranking fixture stages crossings and tests retries, storage conflicts, multiple packets per draw and stale results against real loopback HTTP and temporary SQLite.
- The full-resolution software WebGL run timed out waiting for acceleration. Repeated `tests/browser/trackday-race.mjs` with `CHANNEL=chromium MESA=1 ROAD_SCALE=0.6` under Xvfb on an ephemeral production server with temporary storage. Only pixel density changed. Two invited drivers in an i20 and Venue agreed on 591 consecutive packets including grid and GO. Verified real keyboard movement, both map positions, standings, lamps, departure, solo driving, recovery invalidation and ranking feedback. Inspected the moving cabin and chase captures with green line marks in both. No API requests or page errors.
- A separate disposable Chromium exercise used the real app loop, Track Day physics, room server, WebSocket, GP reporter, HTTP and SQLite. A test bundle omitted scene drawing and supplied scripted steering and pedals to practice, with accelerated animation frames. For rooms a temporary Node load hook accelerated the room clock and supplied driver inputs every three ticks before the simulation step. It never changed distance, timing, markers or validation. The anonymous Xcent completed 153.822 s with zero submissions until a public name was saved. The Venue and Vitara supplied 154.262 and 152.910 s. Both drivers recovered on the rematch and made zero additional submissions. SQLite entries and weekly rows, both anonymous API periods and fresh public page order agreed. This checks full distance and reporting separately from real-time input delivery.
- The model, effects, audio, detailed HUD and line comparisons are recorded in the component trails. Leave full real-time rendered laps, physical controllers, hardware performance, WebKit and broad device regression for the follow-up. Captures, temporary stores and the accelerated harness stay outside the release.

## Road audio

Merge L18 `2149c45` over the integrated release. Keep the four original road engine voices. Only `src/trackday/audio.js` converts GP idle, shift and limiter speeds to 850, 6200 and 6600 rpm before Doppler. This leaves actual revs, the HUD and Formula sound unchanged. Revert that mapping and its test together to return to the higher pitch. L18 verified 45 Web Audio renders and compared samples against the original release. The combined WebGL driving and accelerated ranking exercises preceded this sound change.

## Review and fixes

One independent GPT-6.3 Astra review of `9891d13` found two reporting cases. Both are fixed in `src/trackday/rankings.js` and covered by `tests/browser/trackday-rankings.mjs`.

- A driver can complete a clean lap just before the deadline and be classified DNF on the same tick. The DNF guard discarded that crossing. Trust the human marker and GP deduplication even on a final packet. The regression uses the real Track Day tick near the cutoff and delivers the result twice with a host change. One new Beginner time appears in both periods. A DNF without a marker remains unreported.
- A waiting lap from an earlier race could hide the reason an invalid rematch produced no new time. Render the GP no-valid-lap message separately from the prior lap and retry action. The regression checks both messages and zero new submissions.
- Rebuilt with the road-audio mapping and both fixes. The ranking browser test, 37 race and GP reporter tests, graph checks, entry routes and all 53 asset comparisons passed again.
