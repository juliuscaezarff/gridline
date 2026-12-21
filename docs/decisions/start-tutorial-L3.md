# L3 · First-time race starts

## Goal and boundaries

Teach a first-time driver to hold clutch and gas, wait for five red lights to go out, then release only the clutch while accelerating. Gas is safe on its own, before and after GO. Gas first and clutch first both work. Under the new race rules, a powered early clutch release moves the car and adds five seconds. No automatic penalty applies to gas alone, an unpowered release or cancellation.

The coordinator supplied this revised contract at 05:58 UTC. It supersedes the previous launch lesson and the live rules in the private base. The separate live-race lane owns actual launches, penalties, the HUD, race controls, non-tutorial documentation and general test migration. This lane changes the optional menu lesson, its input routing, tests and tutorial documentation only. Work stays on local `feature/start-tutorial`, based on private main `14e345284ab0fa1dfa8a1d73101713652b9e8919`. No publication or PR review.

## Plan

1. Trace Home, Controls, invitations and controller sampling. Build safe interactive practice outside any car or session state. Leave driving immediately accessible.
2. Check physical holds, a one-pointer alternative, retry, stale input, settings, invitations, small screens and the transition to a real race.
3. Apply the revised contract, test both input orders and the specific powered jump, and verify the production game in Chrome and WebKit. Run one command at a time under the shared test lock, serving only on port 5393.
4. Address remaining issues and verify the final build, unit, controller and weekend checks. Commit locally and report the integration boundary.

## Assumptions and reversals

- Start the clock only when the learner holds both controls. Preserve the shared five-light clock and variable hold, then freeze at GO for as long as needed. Remove the isolated exercise in `src/launch-practice.js` and its UI/input wiring in `src/tutorial.js` and `src/main.js` to remove this practice step.
- Offer an explicit tap-to-hold switch for a mouse or one finger. Keep virtual holds local and discard them on exit. Remove that switch and its input branch in the tutorial and styles to revert to physical holds alone. The live-race lane owns single-pointer access on the actual grid.
- Keep accelerating for 300 ms in practice so two fingers lifting together cannot pass. Adjust the practice duration in `src/launch-practice.js` without changing live timing.
- Use normalized trigger input from the existing controller sampler. The tutorial receives the menu sample in `src/main.js` and reads R2 with the 0.06 gas threshold. To revert, restore the previous device-only argument and digital R2 edge. Leave driving input unchanged.

## Decisions needed

None. Integrate with the live-race change before shipping. Running this branch alone retains the private base’s live launch behaviour.

## Evidence and integration

Round 1 · Verified clean branch and matching local main at the base above. Read product, design, first-drive, controller and integration notes, coordinator ledger, tests and code. No repository AGENTS.md or CLAUDE.md present. Node 24.22.0, npm ci and production build succeeded. Initial captures showed 17 px of overflow at 320 × 568 and 3 px at 568 × 320.

Round 2 · Compact spacing fixed overflow in 20 viewport sizes. The first implementation passed 114 unit and protocol checks and the full Chrome lesson after correcting the finger named in the CDP touchEnd test. These checks preceded the contract revision. A pending obsolete build was cancelled before it acquired the lock.

Round 3 · Removed the old alternative exercise and reverted provisional edits to live HUD and menu copy. Both control orders now start the signal. The lesson reports a jump only for a powered early release. Holding Gas through that mistake permits a retry by holding Clutch again. All 115 tests passed and the production game passed the full tutorial in Chrome and WebKit. The cached WebKit was an older build, so Playwright’s matching WebKit was installed under the ignored worktree test directory. No shared browser version was replaced.

Round 4 · A light analog R2 squeeze can arrive without a digital menu event after a keyboard handoff. Use the held input for the L1 hint, make pedal changes immediate and cue the release before GO. Added direct checks for the controller handoff, gas-first keyboard completion, losing gas at GO, a fresh gas-only press after GO and a single-pointer retry. The final production tutorial passed in both browsers. The remaining standalone checks also passed.

Local logs live under `test-results/start-tutorial/`. Each browser check starts and stops its own production server. No live-race module changes in this lane.

### Final production checks

- `npm run build`, `npm test` and `npm run test:assets` passed (`build.log`, `unit.log`, `assets.log`). All 115 tests passed, including five new practice checks. All 31 served assets matched the build, 8,072,296 bytes.
- `CAPTURE=1 npm run test:tutorial` in Chrome and with `WEBKIT=1` passed the complete lesson, replay and skip from every action (`tutorial.log`, `tutorial-webkit.log`). The fresh keyboard flows took 12.714 s and 12.148 s including scripted mistakes. These are automated timings. No timed response is required at GO.
- Both Shift keys, W, Up, simultaneous holds, repeats, a simulated blur, lost pointer capture, a held controller on entry, partial R2 input (0.06 below the normalized launch threshold, 0.25 and 0.31 above it), disconnect at GO and reconnect with R2 held were checked. The lesson accepted Gas first or Clutch first. A powered early release showed a jump explanation and allowed immediate retry. A gas-only press after a missed release did not pass.
- Chrome exercised independent touch IDs in both orientations including cancellation and losing Gas. WebKit used a one-finger tap sequence. Both ran the mouse alternative too. The visual pass covered 20 opening layouts from 320 × 568 to 1920 × 1080 (`layout.log`). No scrolling or overlap with the header. The Gas button's vertical position stayed fixed through five states on the four reference phone sizes and desktop.
- Both browsers preserved the manual garage draft, three laps, a 1:35.123 best, completion and skip persistence, blocked-storage fallbacks, typed room code and direct invite bypass. Neither opened a race socket before the two-player invitation test. Held keys through Skip did not start a real race. Both clean clutch starts exceeded 15 km/h with no penalty. The separate early powered release displayed +5 s.
- `npm run test:weekend` passed (`weekend.log`). From a fresh profile, the simulated controller held L1, added R2 at 0.36, waited through all five reds and released L1 alone. The player proceeded through the gearbox and brake exercises, replayed from Controls, skipped via Circle, retained settings and finished the base’s qualifying and race checks. See `test-results/controller/release-clutch.jpg` and `lesson.jpg`. The later live race assertions are still for the older base rules.
- `npm run test:gamepad` and `npm run test:browser` passed (`gamepad.log`, `browser.log`). These covered menu focus, the garage and inspection, performance settings, clutch disconnect and reconnect, switching devices, a two-client room, phone orientation and practice restart.
- `CAPTURE=1 npm run test:driving` and `npm run test:webkit` passed (`driving.log`, `webkit.log`). The simulated controller made a clean 10,126 RPM clutch launch. Existing paddle, pedal, manual and automatic gear, braking, repair, mobile cockpit and pit checks passed. Prettier passed on all changed JavaScript, CSS and test files.
- Captures are local under `test-results/tutorial/`. Inspect `start-1280x760.jpg`, `jump-1280x760.jpg`, `release-1280x760.jpg`, `hold-320x568.jpg`, `release-568x320.jpg` and `webkit-clean-390x844.jpg`. These are Playwright browser tests with emulated touch and simulated standard gamepads. No physical device or novice usability study was performed.

### Reproduction

Install from the lockfile with Node 24. The browser checks use the built client and `URL=http://127.0.0.1:5393` against `PORT=5393 node server.js`. For a matching isolated WebKit, set `PLAYWRIGHT_BROWSERS_PATH=./test-results/start-tutorial/browsers` for both `npx playwright install webkit` and the WebKit tests. The local helper `test-results/start-tutorial/run.py` starts and stops only this check’s server and saves its log. For example, this run used separate invocations of the shared foreground lock.

```sh
rtk proxy python3 path/to/one-game-test.py StartTutorial python3 test-results/start-tutorial/run.py build npm run build
rtk proxy python3 path/to/one-game-test.py StartTutorial python3 test-results/start-tutorial/run.py tutorial env CAPTURE=1 npm run test:tutorial
```

The helper and captures are ignored local evidence. The checked-in npm scripts also work against an existing production server.

### Integration handoff

- Keep this lane’s `src/main.js` menu hooks and normalized controller sample, without changing the live lane’s own input handling or L1/L2 session transitions. The exercise consumes only `gridClock(false)`, `advanceClock`, `lightCount`, `JUMP_PENALTY`, `DT` and the existing light markup. It does not call `startingInput`, mutate a car, open a socket or write a setting.
- This lane changes the introduction and tutorial verification entry in `README.md`. Replace the old live grid text in step 4, `PRODUCT.md` and `src/interface.js` with the live lane's rules. Combine the opening lesson in `tests/weekend.mjs` with L2’s qualifying changes and the live lane’s launch cases. L3 does not change `tests/gamepad.mjs`.
- `tests/tutorial.mjs` uses genuine powered clutch releases in the clean race cases and the +5 s case. The older base confirms the penalty but cannot establish movement during a jump. The live lane must verify that movement and safe gas alone on both sides of GO after integration.
- On this base, `tests/weekend.mjs` lines 116–147 still include an R2-only P8 launch and R2-only P4 penalty. `tests/gamepad.mjs` lines 384–392 and 445–467 use R2 without L1 for the room and optional full lap. Live migrations should also check `tests/start.test.js` lines 31–62, `tests/online.test.js` lines 95–100, 186–208 and 241–261, plus the gas-only expectations in `tests/browser.mjs`, `tests/qualifying.mjs`, `tests/qualifying-race.mjs`, `tests/webkit.mjs`, `tests/crash.mjs` and `tests/reconnect.mjs`. These are left intact for standalone regression coverage.
