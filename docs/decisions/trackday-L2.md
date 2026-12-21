# L2 · Track Day rooms

## Goal and plan

Race friends through an unlisted link or code without adding road seats, results or traffic to GP game records. Dispatch each upgrade once, validate commands in a separate in-memory room, advance L3 at 60 Hz and send the same classification to every connected driver. Exercise both endpoints with real sockets.

## Decisions and reversal

- `server/index.js` dispatches the exact paths `/race` and `/trackday/race` to separate WebSocket servers. Explicit test port zero binds loopback. `server/room-codes.js` shares only reservations for the existing alphabet. Independent random draws could collide across games. Release codes on deletion, including after GP's last held seat expires.
- `server/trackday.js` allows one to eight humans, including duplicate models. This keeps the familiar grid size and lets a host try the room alone. Change the limit or require two starters here if needed. The first remaining seat hosts. Drop departed lobby seats immediately. In a race clear controls, mark unfinished departures DNF and preserve finishers. A new join gets a new identity when the lobby reopens.
- `src/trackday/link.js` uses same-origin JSON, a 12 s initial deadline and a 5 s active-race watchdog. Server input expires after 750 ms to stop a lost throttle. Reset remains pending through newer samples until L3 consumes it.
- No blocking decision. For an idle driver, wait indefinitely or impose a classification deadline. Temporarily follow GP's 75 s from first finish and 30 min from GO as outer bounds. End earlier on L3 completion or when everyone has finished or retired, including on disconnect. Verify with L3 at integration and adjust `classify` and deadline tests together if the simulation owns different limits.
- Revert the L2 commit as a unit to restore the single GP endpoint and local code allocation. Remove L4's link usage with it if integrated. There is no data migration.

## Evidence

- Node 24, `npm ci`. `node --test tests/unit/trackday-rooms.test.js` passed 9/9. Two real links chose different cars, changed seats and settings, agreed on frames 0, 3, 6, GO at 7 and final results, rematched and released the room. Temporary GP race and trend tables and all three boards stayed empty.
- Covered both invite paths and cross-game joins, GP seat recovery, full lobby, host transfer, invalid and stale traffic, bounded input, pulse consumption, DNF, both deadlines and unexpected loss. The first cancellation check failed because the test waiter rejected the expected pre-open transport error. It now asserts both error and closure and zero application losses. A separate forced collision check confirmed retry and reuse after release.
- `NODE_OPTIONS=--import=./tests/support/trackday-race.mjs node --test --test-concurrency=1 tests/unit/{online,race-link,multiplayer-stats,live,presence,leaderboard,social,trackday-roster}.test.js` passed 64/64. GP used its real simulation.
- The preload substitutes a deterministic L3 double in test processes only. The room tests load it themselves and stage the two HTML entries without a build. Production imports `src/trackday/race.js` directly and requires L3. L7 still needs to exercise shared physics and the integrated browser flow.
