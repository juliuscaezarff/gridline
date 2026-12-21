# L4 · Standing starts

## Goal and plan

Let a driver press the gas first, require one clutch cycle on a standing grid and let an early starter actually race on red. Keep everyone’s clock on the same GO. Private base `14e345284ab0fa1dfa8a1d73101713652b9e8919`, local branch `feature/grid-clutch-start`.

1. Trace keyboard, standard controller, touch and network controls through the shared simulation.
2. Separate the clutch gesture from physical movement. Protect staged cars, lap timing and classification.
3. Update the live cues, help, test drivers and standalone lesson wording. Leave the interactive lesson to L3.
4. Verify local production builds, real-time races and regressions under the shared test lock. Commit locally. No publication or PR review.

## Decisions and assumptions

- **One clutch cycle.** In `src/start.js` gas alone leaves the car in neutral, even after GO. Holding the clutch selects first and permits revs. Keep the existing 6% gas threshold after the controller dead zone. Any brake holds the car. A dry or braked release leaves first ready for gas once the lights go out. Another clutch press is optional. Once away, normal stops need no clutch.
- **Movement decides.** Input edges preserve a rapid clutch tap. A powered release requests a launch. In `src/race.js` only the first forward physics step commits it. Lifting or braking before that step cannot create a phantom jump. A step beginning at tick −1 is still red. A late packet received on green is clean. Early drivers keep steering, speed and distance through GO. Count negative reaction by elapsed red steps, including repeated ticks during the secret hold. Add five seconds once.
- **Fair timing.** Start the race clock at GO. Starting a lap clock on red would give drivers different time origins. Keep a car already beyond the line at GO on lap one with split zero, require the regular finish distance and exclude that partial lap from best times. Subsequent complete laps use the usual interpolation. In `src/contact.js`, protect staged humans and AI like cars on jacks. The moving car can still take damage.
- **Loss of controls.** `src/main.js` cancels a pending start before a packet echo if needed. Pause, blur, touch cancellation, controller loss and reconnect cannot release the clutch. `server.js` expires stale controls, rejects older numbered samples and delayed phase inputs, and clears a substitute’s unlaunched clutch on resume. Reset numbering for a rematch.
- **Presentation.** Broadcast the elapsed simulation frame separately from the signal. `src/race-link.js` rejects older frames at equal ticks. `src/prediction.js` uses elapsed frames for confirmed motion through the hold, preserving the stall limit. No remaining hold duration goes over the wire. `src/interface.js` and `src/instruments.js` show the gear, active controls, revs and what to release. Update Single player, Controls, `README.md` and `PRODUCT.md`. Only wording changes in `src/tutorial.js`.
- **One pointer.** Tap Clutch alone, then hold Gas. This uses the same dry release without latching either pedal. Touch shows the gesture. Show mouse pedals reveals the same buttons for this race on desktop. Remove that action in `src/main.js`, its cue in `src/interface.js` and its layout in `src/style.css` to reverse the mouse option.
- **Test isolation.** A unit run hit `EADDRINUSE` between probing a port and spawning a server. Explicit `PORT=0` now binds an available port atomically. `tests/online.test.js` reads the assigned port from the startup line. The default port is unchanged. Restore the old listen call and probe together to reverse this.

## Decisions needed and reversal

None open. Recommend retaining the dry cycle until launch or cancellation. Requiring both controls simultaneously would prevent the one-finger start. Change the `ready` transition and tests together if that choice changes. The partial-lap rule is isolated in the GO branch of `src/race.js`. Revert the full standing-start commit to restore the old rules and fixtures. No dependencies, garage assets, storage migration, AI pace or driving coefficients changed.

## Integration

- Keep L3’s interactive lesson, `src/tutorial.js`, normalized gamepad sample and menu hooks in `src/main.js`, `tests/tutorial.mjs` and README introduction from `885612d`. Combine its opening in `tests/weekend.mjs` with L2’s approach and L4’s P8 L1 release and P4 powered jump. Keep L4’s room and full-lap cycles in `tests/gamepad.mjs`.
- In L2 `010a092d`, tick 180 hands over a moving qualifying car. Keep the rolling guard, `raceView` and held-pedal handover before ordinary physics. No clutch at the flying line. Add the elapsed-frame guard to L2’s connection-wide phase and tick guard. Reset on lobby and permit equal frames for seat updates. Rebind by original seat and clear controls and predictions at the fresh standing grid.
- Retain the L2 qualifying sections and L4 standing sections in `tests/qualifying.test.js`, `tests/qualifying.mjs`, `tests/qualifying-race.mjs`, `tests/weekend.mjs` and `tests/full-race.mjs`. Replace bare-gas jump assertions and the ban on pre-green clutch packets. Keep the keyboard Shift cycle, touch Clutch tap, guest pilot’s red hold, host’s powered release at −60, and each staggered driver’s individual clutch cycle.
- Apply L1 assistance after the grid gate allows physics. Confirm motion after the assisted step. Pass `snapshot.frame ?? snapshot.tick` as replay argument four and keep L1’s snapshot as argument six. Check `tests/beginner.test.js`, `tests/difficulty.test.js`, `tests/online.test.js` and `tests/reconnect.mjs`. Choose Intermediate or Hard for deliberate straight-line crash fixtures if assistance steers them away. Preserve the other lanes’ room labels, server HTML, garage, performance timing and difficulty instructions.
- New race drivers can hold `{ clutch: true, gas: 1, brake: 0, steer: 0 }` through the reds and send the same controls with `clutch: false` at GO. Refresh within 45 server steps. Tag with `phase: 'race'` and increase numbered input IDs. For a jump, release on red and keep power on until actual movement. Do not use a client `red` flag.

## Evidence

Logs are in `test-results/grid-start/`. Screenshots and the paired trace are in `test-results/`. They are ignored local evidence. The checked-in tests recreate them.

### Rounds 1 and 2

- Initial 118 tests and build passed. The first Chrome run spent much of the red interval rotating and taking a portrait. Rotate before the room clock starts, run both clients’ inputs concurrently and capture portrait separately. The required WebKit version was missing, so install it in the ignored worktree directory. Both browser reruns passed. Round 2 added two movement tests. Both passed. The only suite failure was the port conflict described above.
- `qualifying-race2.log` records the guest’s 118.897 s pole and the manual host’s return to P2. At GO the guest stayed at −5 m. The host had moved from −12 m to −7.1296 m at 3.8906 m/s, 2.5 s early. The host stopped and resumed without another clutch, finishing in 127.4951 s, classified at 132.4951 s. The guest won in 126.7438 s. Both result views matched. Only the host could rematch. Keys rotated, seats persisted, gas through GO kept both parked and fresh cycles launched both cleanly.
- The direct race finished in 119.4455 s and 120.2275 s without resets (`race2.log`). Two clients also saw the same red jump, impact at 342 m and 19 s repair (`crash1.log`). The standalone Chrome lesson and clean race passed (`tutorial2.log`).

### Round 3

- **Solo and paired starts.** `browser3.log` covers W and Up, pause, blur, clean and early starts, mouse, one finger, two independent touch IDs and cancellation. See `test-results/{gas-first,gas-after-go,clutch,solo-jump,mouse-ready,phone-start,jump-start,phone-jump-observer}.jpg`. In `test-results/grid-start/grid-proof3.json` both clients saw steering and one +5 s. The host progressed from 138.8624 m at 55.1409 m/s on the last red snapshot to 139.7827 m at 55.3129 m/s on GO to 141.6317 m two steps later. The guest stayed at −12 m penalty-free until adding Clutch after GO and lifting only that finger.
- **Controls.** `gamepad3.log` includes an impact-free 126.2004 s lap, classification, room return and mixed W/L1 handoff. `driving3.log` confirms a 10,126 RPM clean launch, shifts, braking and touch flicks. `reconnect3.log` confirms seat, distance, penalty, damage and repair. `webkit3.log` covers mobile orientation, practice, pit drill and a real jump.
- **Timing and ranking.** In `race-jump3.log` the host left 2.55 s early and was 26.0282 m past the line at 25.008 m/s at GO. Neither client saw a lap on red. The jumper reached the normal finish, earned no best time for the partial lap and crossed first in 116.6153 s. The one penalty changed that to 121.6153 s. The clean driver won on 117.3946 s. Both clients matched through rematch. Eight drivers finished and agreed after a seat return (`grid-rejoin3.log`) and in a separate full room (`race-full3.log`). In `race-qual3.log` the guest took pole with the host P8 behind six Beginner AI. All eight finished without a reset.
- **Regression checks.** All 120 tests passed (`unit3.log`), covering all levels and gearboxes, weak or braked releases, stale inputs, the last red step, over 100 steps at −1, staged contact, AI timing and best laps. All 27 motion, prediction and connection checks passed against the documented historical reference `3353495` (`motion3.log`). The production build passed and all 31 served assets matched 8,066,967 bytes (`build3.log`, `assets3.log`).

- The complete simulated weekend (`weekend3.log`) covered a clean P8 launch after qualifying and an intentional P4 jump. In `qualifying3.log` two rendered clients agreed on the reshuffled grid and all three cars moving cleanly at tick 60. The host resumed in P2. The WebKit lesson and live manual race passed (`tutorial-webkit3.log`).
- An offline check also exercised the `JUMP=1` race for every possible final hold, feeding the drivers four-decimal snapshots at the server cadence. All 115 reached the expected finish order and best-lap treatment. At GO the early car was 5.48–51.19 m beyond the line. See the local-only `holds.mjs` and `holds3.log` alongside the logs.

### Round 4

- The performance check caught a paused practice timer changing from 0:00.033 to 0:00.050 while changing rendering resolution (`performance3.log`). The 30 Hz HUD could still show the prior 60 Hz simulation tick. A local Chrome probe saw this in 18 of 30 pauses. Refresh the solo HUD immediately on pause in `src/main.js`, after clearing the clutch. This also shows neutral immediately for a cancelled launch. Online timing is unchanged. Removing that one refresh restores the deferred update. The repeat saw zero changes in 30 pauses (`pause3.log`, `pause4.log`). The unchanged desktop and touch performance check passed (`performance4.log`).
- Final build, all 120 tests and all 31 served assets passed, 8,066,987 bytes (`build4.log`, `unit4.log`, `assets4.log`). Chrome also checked neutral during pause and passed all solo, mouse and touch starts again. The final paired trace in `test-results/grid-proof.json` shows the host at 142.1924 m before GO, 144.9927 m on GO and 147.8186 m just after. Both clients saw one penalty and the other car parked at −12 m. See `browser4.log`.
- The final controller lap finished in 126.2806 s with zero hits. P8 after qualifying, the deliberate P4 jump, room rejoin, manual shifts, mixed W/L1, the WebKit jump, the Chrome lesson, the crash and 19 s repair all passed again. See `gamepad4.log`, `weekend4.log`, `qualifying4.log`, `reconnect4.log`, `driving4.log`, `webkit4.log`, `tutorial4.log` and `crash4.log`. Prettier passed on all changed source and test files (`format4.log`).

### Limits

Tests used local servers, Chrome and WebKit, emulated touch and simulated standard gamepads. No physical controller or phone, WAN latency run, novice usability study, deployment or combined sibling build. Exact distances and reactions vary with the real inputs and random hold. Recheck the same flows on the combined build.

## Reproduction

Use Node 24 and `npm ci`. Chrome is the default for the browser scripts. For WebKit, use the Playwright version from the lockfile. Each real-time check runs against a fresh production game on `127.0.0.1:5397` and the server exits with the check. No clock changes, production rooms, test endpoints or privileged race commands are needed.

This worktree's ignored helper is `test-results/grid-start/local.mjs`. The following equivalent shell functions also work in a clean checkout with the shared lock installed. Run each command separately.

```sh
run_redline_check() {
  rtk proxy python3 path/to/one-game-test.py GridStart "$@"
}
run_redline_race_check() {
  run_redline_check sh -ec '
    export PORT=5397 URL=http://127.0.0.1:5397
    node server.js &
    game=$!
    stop_redline_game() {
      kill "$game" 2>/dev/null || true
      wait "$game" 2>/dev/null || true
    }
    trap stop_redline_game EXIT
    until curl -fs "$URL/health" >/dev/null
    do
      kill -0 "$game"
      sleep 0.1
    done
    npm run "test:$1"
  ' sh "$1"
}
run_redline_check npm test
rtk proxy mkdir -p test-results
rtk proxy git show 3353495341e0883df264c227112b12b6c9fa3b4f:src/prediction.js | rtk proxy sed "s|from './|from '../src/|g" > test-results/before.mjs
run_redline_check env MOTION_BASE=1 node --test --test-concurrency=1 tests/motion.test.js tests/prediction.test.js tests/race-link.test.js
run_redline_check npm run build
run_redline_race_check assets
run_redline_race_check browser
run_redline_race_check qualifying-race
run_redline_race_check race
JUMP=1 run_redline_race_check race
run_redline_race_check weekend
run_redline_race_check qualifying
run_redline_race_check driving
run_redline_race_check crash
run_redline_race_check reconnect
run_redline_race_check grid-rejoin
run_redline_race_check tutorial
run_redline_race_check performance
FULL=1 run_redline_race_check gamepad
FULL=1 run_redline_race_check race
QUALIFY=1 DIFFICULTY=beginner run_redline_race_check race
PLAYWRIGHT_BROWSERS_PATH="$PWD/test-results/grid-start/browsers" run_redline_check node_modules/.bin/playwright install webkit
PLAYWRIGHT_BROWSERS_PATH="$PWD/test-results/grid-start/browsers" CAPTURE=1 run_redline_race_check webkit
PLAYWRIGHT_BROWSERS_PATH="$PWD/test-results/grid-start/browsers" WEBKIT=1 run_redline_race_check tutorial
```

For a manual check choose a direct race, hold W through GO and verify neutral at zero speed without a penalty. Keep W down, add Shift, watch the revs build and release Shift to start. Repeat with a friend in a room without AI. This time release Shift under power after the first red and steer gently. Both players should see the moving car, five-second addition and unchanged signal. The other player can wait, then drive away cleanly. On a phone try tapping Clutch first with the gas off, then holding Gas through lights-out. Check the result and return to the room for a fresh grid.
