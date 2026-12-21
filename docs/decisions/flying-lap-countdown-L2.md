# L2 · Rolling qualifying countdown

## Goal

Replace the manual run to the timing line with three seconds of automatic driving in every qualifying session. Hand the driver a moving car and one whole lap at GO. Keep the race start, practice sessions, room ownership and optional qualifying choice intact.

## Plan

1. Use the shared 60 Hz simulation for the roll and timing boundary. Test the first and last controlled steps, all difficulties, inactivity, invalid attempts and the fresh race grid.
2. Present the same countdown and clocks in solo and rooms. Exercise held pedals and steering, manual paddles, pause, recovery and reconnection.
3. Check the production build in a browser, compare both sides of a human-only room, then complete qualifying, race and rematch. Record evidence and integration points.

## Assumptions, decisions and reversal

- **Line placement.** Starting after the stripe would either shorten the first timed lap or require another crossing. The [F1 2020 walkthrough](https://www.trueachievements.com/game/F1-2020/walkthrough/3) describes automatic control on the way to the line. The [F1 2021 guide](https://www.trueachievements.com/game/F1-2021/walkthrough/3) describes taking over at the line in one-shot qualifying. A [player report on EA's forum](https://forums.ea.com/idea/f1-25-bug-reports-en/return-to-garage-and-flying-lap-take-too-long/13117755) describes taking over earlier in another mode. I recommend and used a pre-line roll with control at the stripe. The three-second duration is Redline's own choice. No claim of an exact PS5 sequence.
- **Timing.** Keep the existing 60 m/s starting speed. A car travels 1 m per simulation step on the centreline from −180 m. Tick 180 is the shared crossing at 0 m, lap 1, split 3 s. Monotonic ticks survive GO, so delayed snapshots can still be rejected. The lap timer subtracts the split and the session subtracts the same three seconds. Normal driving begins on the next integration interval, ending at tick 181. The interpolated finish remains at 5,543 m. Adjust `ROLL_SECONDS` and the speed in `src/qualifying.js` and retest the exact boundary in `src/race.js` to retune.
- **Inputs and absences.** Everyone gets the same clean car. No steering, tyre use, pit work, repair, penalty, AI advantage or idle count during the roll. There is no fuel model. Retain continuous controls through GO and discard pre-line recovery and shift edges. Manual remains manual, starting in fourth. A disconnected seat completes the automatic roll with the field, then freezes under the normal qualifying inactivity rule. If all drivers disconnect, the existing server pauses the room. Keeping an absent qualifier behind the line would require a second start rule. To change this, revisit the rolling branch in `src/race.js` and the socket tests.
- **Presentation.** `src/main.js` excludes first cockpit setup from the local countdown and gates one-shot controls. The server always owns online time. `src/prediction.js` limits unconfirmed motion to the last pre-line step, then uses the confirmed pose and clears pre-line replay samples without resetting input IDs or held controls. Keep the performance replay signature and ordinary motion path. `src/race-link.js` retains packet order on a replacement transport through the same round. A fresh lobby resets it. To restore the former per-transport rule, move the cursor back into `open` and revisit stale-resume tests.
- **Cues.** `src/interface.js` and `src/qualifying.css` use the existing cockpit, gear instruments, HUD type and colours. The roll shows 3, 2, 1 at 216 km/h with 3:00 left and a stationary 0:00.000 lap timer. GO lasts one second. On a narrow portrait screen the signal briefly takes the place of the corner cue. Restore the former layout here if revising the cue. Keep `PRODUCT.md` and `README.md` in step with the rules.
- **Reversal.** Revert this one lane commit together with its tests to restore manual qualifying. Keep other lanes' handling, rendering and release changes separate.

## Decisions needed

None outstanding. The provisional choices above use a shared start at the line and a single countdown for all drivers.

## Checks and integration

Work is based on private main `765ba9a973e91fa1f61e1ceb840790a91ad9e694` with Node 24.22.0. Production verification uses a worktree-local server on port 5382 and one foreground check per shared test slot. Test artifacts are local under `test-results/`.

### Simulation and browser evidence

The logs and diagnostic captures below are in `test-results/flying-lap/`. Game screenshots are in `test-results/qualifying/`.

| Check | Observed result | Evidence |
| --- | --- | --- |
| Build and assets | Node 24.22.0, clean install and production build passed. All 27 served files matched the build, including fonts and cache headers, for 5,519,840 bytes. | `install.log`, `build-release.log`, `assets-release.log` |
| Full Node suite | 115 passed. All car fields except position, lap and split remained unchanged through tick 180 for all three difficulties, with and without AI. All 24 AI slots finished valid laps. A finish on the very last step counted at 183 s. | `unit-release.log` |
| Full timed lap | Crossing at 3.000 s and finish at 114.749403 s gave 111.749 s over 5,543 m. First controlled step applied throttle, steering and brake. Old shift and repair edges were consumed. | `unit-release.log` |
| Chrome solo | Cold start showed 3, 2, 1, GO in 3.004 s at 216 km/h, fourth gear, 3:00 and 0:00.000. Pause held on 2 for over one second. Invalid lap moved P4 to P8. Restart after launch gave one fresh 3.020 s roll. Practice and pit drill stayed direct. | `qualifying-verified.log`, `rolling-{3,2,1,GO}.jpg` |
| Mobile WebKit | WebKit 27.2 in iPhone 15 Pro emulation took 3.008 s in both 393 × 852 and 852 × 393 layouts. Held W accelerated after GO. The first portrait cockpit appeared after 9.368 s of page lifetime and still showed the whole countdown. Playwright's expected revision 2405 was unavailable, so this extra check used installed revision 2370. | `webkit-cached.log`, `webkit-portrait-3.jpg`, `webkit-landscape-go.jpg` |
| Chrome room without AI | The final desktop host and touch guest each showed the cues on packets 0, 60, 120 and 180. Both received 0 m at tick 180. Held gas and brake took effect by tick 183. The third socket took pole in 120.391 s. Host rejoined during the roll and again on the grid in P2. Guest had no time in P3. All three launched without penalties. | `room-release.log`, `guest-countdown.jpg`, `host-lineup.jpg`, `guest-lineup.jpg` |
| Visible timing | The final room roll was visible for 2.926 s on desktop and 2.966 s on touch. A slower run left 2.478 s and 2.527 s. In that run the touch guest first drew GO at tick 183 with brake applied and 0:00.050 elapsed. Both clients had the same tick-180 packet. The final 320 × 568 and 568 × 320 solo rolls took 3.015 s and 3.013 s. No HUD overlap. | `room-release.log`, `qualifying-verified.log`, `touch-{roll,go}-{320,568}.jpg` |
| Simulated controller | Completed and replayed the lesson. Held R2 through GO and accelerated from 216 to 220 km/h. All seven Beginner times matched simulation. P8 launched cleanly after five lights. An early P4 launch cost five seconds. | `weekend.log` |
| Two network drivers | Guest set 119.295 s for pole. Manual host invalidated the lap by recovering, rejoined on the grid and jumped the start. Both finished cleanly in 126.9272 s and 132.6796 s including the penalty. Only the host could rematch. Seats persisted, keys rotated, qualifying off restored the original grid. | `qualifying-race.log` |
| Full races | Direct race finished in 119.4065 s and 120.1933 s. With six Beginner AI drivers the guest took pole in 112.834 s and the host had no time in P8. All eight finished. Both network drivers agreed on both classifications and rematches with zero resets. | `race.log`, `beginner-race.log` |
| General browser checks | Performance mode scaled desktop and touch resolution down and back with working mirrors, pit practice and qualifying. Invites, orientation, practice restart, grid and crash reconnects, repair and exit passed. Seat, position, damage and penalty persisted. | `performance.log`, `browser.log`, `reconnect.log` |

### Regressions caught during verification

- A reconnect notice covered GO. Moved it below the road during qualifying. The host now sees “Reconnected” during the automatic roll. Dropping at ticks 66 and 186 and opening the online menu gave one continuous countdown. See `before-rejoin-go.jpg`, `rejoin-2.jpg`, `rejoin-go.jpg` and `resume.log`.
- A pre-line pedal flick could become an unwanted shift when the thumb moved again after GO. Track the gesture while ignoring that shift. In the fixed run the held thumb accelerated in fourth to 237 km/h at 1.200 s. A new flick selected fifth at 1.300 s. Both instruments agreed. See `before-flick-check.log`, `before-flick.jpg`, `held-flick.jpg` and `fresh-flick.jpg`.
- When the last human disconnected, the room paused behind the predicted clock. Delaying the close notification by 270 ms at ticks 54, 114 and 234 repeated digits and GO, even moving 2:59 back to 3:00. `raceView` now restores the seat while keeping the displayed qualifying time and automatic position from rewinding. The repeat produced each beat once. See `stall-repro.log`, `stall-verified.log` and the regression in `tests/prediction.test.js`.
- The optional motion comparison against this lane's parent (`765ba9a`) showed identical reported metrics and control replay across eight traces and 2,886 frames. Four strict improvement checks failed on equality. The script and thresholds are unchanged. Against its documented historical reference (`3353495`) all 28 motion, prediction and transport tests passed. See `motion.log`, `motion-equality.log` and `motion-reference.log`.

### Reproduction

Use Node 24 from the worktree root. Here each foreground check runs separately through the shared slot. The local server in a second terminal is outside that slot. Stop it after the checks.

```sh
slot=path/to/one-game-test.py
flying_lap_test() { rtk proxy python3 "$slot" FlyingLap "$@"; }
flying_lap_test npm ci --no-audit --no-fund
flying_lap_test npm run build
flying_lap_test npm test
rtk mkdir -p test-results
rtk proxy git show 3353495341e0883df264c227112b12b6c9fa3b4f:src/prediction.js | rtk proxy sed "s|from './|from '../src/|g" > test-results/before.mjs
flying_lap_test env MOTION_BASE=1 node --test --test-concurrency=1 tests/motion.test.js tests/prediction.test.js tests/race-link.test.js

# Second terminal
rtk proxy env PORT=5382 node server.js

# First terminal
export URL=http://127.0.0.1:5382
flying_lap_test npm run test:assets
flying_lap_test npm run test:qualifying
flying_lap_test env ROOM_ONLY=1 npm run test:qualifying
flying_lap_test npm run test:weekend
flying_lap_test npm run test:qualifying-race
flying_lap_test npm run test:performance
flying_lap_test npm run test:browser
flying_lap_test npm run test:reconnect
flying_lap_test npm run test:race
flying_lap_test env QUALIFY=1 DIFFICULTY=beginner npm run test:race

# Additional diagnostics kept locally with this run's evidence
flying_lap_test node test-results/flying-lap/stall.mjs
flying_lap_test env WEBKIT_PATH="$PLAYWRIGHT_WEBKIT" node test-results/flying-lap/webkit-roll.mjs
```

The screenshots, diagnostic scripts and logs are local ignored files. Check this run's evidence from the root with `rtk proxy shasum -a 256 -c test-results/flying-lap/evidence.sha256`.

### Integration notes

- Beginner through `b43424b` also touches `PRODUCT.md`, `README.md`, `src/interface.js`, `src/main.js`, `src/prediction.js`, `src/qualifying.css`, `src/race.js` and `tests/online.test.js`. Combine the setup and help copy with its assist explanation. Keep the rolling guard before normal driver physics. Leave the performance replay arguments and timing in place when adding Beginner's snapshot as argument six. Apply the driver assists only to the live intervals from GO. Recheck the Beginner solo and human-only qualifying runs after integration.
- The later garage release on private main `14e3452` changed no paths in this lane. Recheck the first visible signal after a garage visit on the combined build. The independent start lesson may share menu instructions, `tests/weekend.mjs` and the first-visit flow. Keep the lesson's clutch guidance about the standing start distinct from the automatic flying start.
- The player-label work may share the room, HUD, minimap and grid result code. Keep the seat metadata when rebuilding the grid. Check that the qualifying signal remains clear of notices on the smallest touch layouts. The gravel and social-preview work should not affect the automatic straight.
- The separate clutch and jump-start lane owns the future standing-start rules. This base still supports acceleration alone at lights-out and penalizes pressing gas on red. Retain that lane's new standing-start instructions in `src/interface.js`, `PRODUCT.md` and `README.md`. The pre-existing launches in `tests/qualifying.test.js`, `tests/qualifying.mjs`, `tests/qualifying-race.mjs`, `tests/weekend.mjs` and `tests/full-race.mjs` assume a gas-only start, as do the existing red-light penalty checks and the no-clutch assertion on packets before green. Integrate its fixtures for a fresh clutch cycle, powered release after green and a powered early release for the penalty case. Keep all of those rules confined to standing starts. No clutch is necessary at the flying-lap handover.
- All runs here use this lane alone. Chrome and WebKit phone layouts use touch emulation and controller tests use the browser gamepad API with simulated input. The network checks run against a local server. Slow devices or late packets may shorten the visible portion of the shared countdown. A late client follows the room clock and never gets extra time or its own second start.
