# L11 · Formula driving and damage in Track Day

## Goal and plan

Give all four unlisted road models the same human Balanced Automatic driving, assists, damage, service and eligible laps as GP. Preserve private plates, lamps, room isolation, the three-second start and Track Day classification. This supersedes L1/L3's stock and equal tunes. Keep submissions on the client in L15.

1. Start from the merged L7 room contract. Adapt GP's race step and allow only the existing human inputs and the host's difficulty.
2. Run identical controls against GP on every model and difficulty, including contact, recovery and pit service. Exercise clean, invalid and incomplete laps, practice, timeouts and serialized replays.
3. Drive two loopback sockets at 60 Hz with 20 Hz snapshots. Check settings, tampering, host transfer, DNF, rematch and isolation. Run GP regressions and build on Node 24.

## Decisions and reversal

- Use the GP practice grid in `src/trackday/driving.js` for a clutch-free start, holding it stationary until Track Day GO. A clutch start would require changing the countdown and input contract together. Translate zero laps to unbounded practice only inside the adapter. Keep L7's 600 seconds per lap and 180 seconds after the first flag. Pass the deadline from `src/trackday/race.js` into `src/race/race.js` to check the interpolated crossing before any timing write. The default is Infinity so ordinary GP calls are unchanged. Remove the optional argument and guard together if both sessions adopt the same deadlines.
- Give each road seat its own numbered pit box because road entries have no teammates. Use GP pit speeding penalties for classification and leave raw crossing times intact. Change the `driver: i * 2` mapping in `src/trackday/driving.js` if teams are introduced. To show raw finishing order instead, change `order` in `src/trackday/race.js` and the penalty test together.
- No blocking decision. Recommend retaining the shared GP rules over reviving separate tuning. Revert the lane with the dependent difficulty and reporting clients to restore the previous protocol. No migration.

## Evidence

- Base and origin/main both at `75d62f52`. Node 24.22.0, `npm ci` passed under the shared lock. README and prior L1, L2, L3, L7 and leaderboard decisions checked against GP race, sim, pit and server code. Server board input tokens are `keyboard`, `controller`, `touch`.
- First pass found obsolete expectations about which model wins, gravel pull speed and ghost expiry. The test driver now uses GP rack lock and updates every 50 or 100 ms. Direct GP replay measured 6.688 m/s in gravel on Beginner and Intermediate and 3.951 on Hard after three seconds. GP's 1.6 s ghost reaches zero on step 97 after floating-point subtraction.
- Per-tick comparison ran a complete human lap on each body against an independent GP session. Every body matched at 153.756 s on Beginner, 153.781 on Intermediate and 154.041 on Hard. Top speeds were 305.0, 305.0 and 304.9 km/h. Braking from 50 m/s took 71.79 m on Beginner and 82.15 m on the other levels.
- The two-socket production race matched GP at every 20 Hz update, including both valid finishes at 155.661 s (Venue) and 154.923 s (Vitara). The peers rematched, hit the wall, repaired, collided and agreed on a host departure. Only the wall clock was accelerated. The timing suite passed 12/12 including the fractional flag cutoff.
- Wall hits broke suspension, disabled the car and required 15 seconds of service. A second reset during repair neither skipped nor restarted the wait. Undamaged race recovery took 1.5 s, practice 0.75 s. All levels matched GP for draft, contact across the timing seam and 459 ticks of pit service with front wing damage. A speeding entry added five seconds and a reset during the pit visit did not interrupt it.
- GP regression run with `node --test --test-concurrency=1` on race, online, pit, leaderboard-floor, leaderboard-client, beginner, hard, start, damage, gravel, qualifying, difficulty, drivetrain, handling, stability, traction, sim, steering-authority and prediction passed 194/195. The real-time GP input acknowledgement window in `online.test.js` failed once during concurrent load. All eight unchanged online tests passed when repeated under the shared lock. No GP timing thresholds were changed.
- Loaded the original GP race module from `git show 75d62f52:src/race/race.js` in memory with its original dependencies. Compared an ordinary GP human race with the updated module on every tick, copying the same grid hold and issuing one recovery on each difficulty. All 29,731 ticks matched exactly from the staged grid through the invalid finish.
- Final `node --test --test-concurrency=1 tests/unit/trackday-*.test.js` passed 46/46. Each of the 12 clean model and difficulty combinations passed the server's pure `checkLap` rules. Four simultaneous cars matched at every 20 Hz JSON round trip. Socket coverage included stale input, tampered seats and settings, rematch, both deadlines, cross-room rejection and empty GP stats, races and boards with temporary storage.
- The production build under `flock /tmp/redline-trackday-heavy.lock`, Prettier checks and `git diff --check` passed. A standalone fixture smoke check verified the staged Hard packet and Beginner solo step.

## Integration

- `server/trackday.js` accepts optional create difficulty, defaults to Intermediate and requires a valid difficulty with host lap settings. The race wire state stays JSON-safe with zero for unlimited practice. Use the actual GP steering radians, metres per second, engine RPM, damage and seconds of repair and ghosting. `finish` is elapsed time, `penalty` is additional time and `order` includes it.
- Use GP's latest `validLap` through the flag. The marker is absent until the first eligible lap and survives subsequent invalid laps. Only L15 should submit it. The isolated UI fixture now stages difficulty packets on real Track Day cars. Keep this when reconciling any changes to the fixture with L12.
- L16 owns the combined browser and import-graph checks, including old stock UI assertions. No release, live writes, leaderboard submissions or physical device checks in this lane.
