# L5 · Disable driving assists on Hard difficulty

## Goal

Remove the racing line and all driving assists for human drivers on Hard. Apply the live session rule to practice, qualifying and racing, including guests and returning drivers. Keep both saved preferences available for Beginner and Intermediate. Keep the other levels, AI pace, controls and underlying racing path intact.

## Plan

1. Trace the display preference from storage through the cockpit and renderer. Check steering, pedals, tyre forces, gearbox, gravel, pits, crew, session creation, regridding, reconnect and prediction.
2. Apply Hard to each active human car. Keep the garage and room entries unchanged. Let the crew serve a car where its driver stops and charge one speeding penalty per visit.
3. Explain Hard before the start and in Controls. Keep telemetry and race signals. Test effective shifts, the rendered guide, manual stops, and session changes with saved On and Off settings.
4. Verify the production build and unit suite. Run browser and real-time tests one at a time against a local server. Reconcile public main and have the open PR reviewed before merge.

## Driving rules

- Steering, braking and stability corrections already run only for Beginner or AI. Anti-lock braking runs only for Beginner. Traction control runs for Beginner and Intermediate. Keep the shared steering rack, tyre model, damage, shift protection and input mapping.
- Hard also removes low-speed gravel relief, automatic gear selection, pit limiting, assisted box approach and on-road or in-cockpit driving advice. The racing path still feeds AI. The line toggle is disabled and the action handler protects the preference.
- A Hard car starts with the manual gearbox in first gear or in fourth on the qualifying roll. Race cars are built from copies of entries. A return from AI substitution restores the session gearbox and cancels any unfinished assisted approach. The server owns pit service, penalties and race results. Prediction uses the same driving rules.
- Keep the pre-GO roll, grid lights and clutch procedure, rev and slip indicators, map, flags, pit distance and limit, stopped crew work, deliberate recovery and AI substitution.

## Assumptions

- **A full stop means zero simulated speed.** The car centre must be within 2 m along the bay and 1 m across it, facing within about 20 degrees of the lane. This gives keyboard and touch drivers room to stop without letting the apron boundary park the car. Adjust the tolerances in `src/circuit/pitlane.js` and matching pit tests to change this. The crew follows the parked car in `src/venue/pit-crew.js`. The wheel and HUD use the same endpoint to signal a missed box.
- **Keep the existing speed measurement tolerance.** Hard checks the same 80 km/h limit and 0.14 m/s allowance throughout the lane. The existing visit flag prevents repeated five-second penalties. To change the allowance or return to checking entry only, edit `pitCrossing` in `src/circuit/pitlane.js` and its tests.
- **Keep the gearbox selector editable.** The garage stores a preference for the other levels. Hard displays the override before starting. Change the label or disable the selector in `src/ui/interface.js` if a different presentation is preferred.
- **Release the pedals in the Hard online menu.** The room keeps running. Holding full brake automatically would give the driver an extra brake command. Solo still pauses. The old automatic brake can be restored in `src/main.js` and the menu notice in `src/ui/interface.js` can be removed.
- **Use more of the available menu space on short desktops.** Qualifying, a personal best and the manual shift hint together overflowed the Single player panel by 61–66 pixels at 720 px high. The desktop rule in `src/ui/qualifying.css` keeps buttons at least 44 px high and leaves all text visible. Adjust or remove it if the surrounding layout changes, keeping both width checks in `tests/browser/difficulty.mjs`.

## Needs a decision

None outstanding. The alternative of removing only the painted line was superseded by the request to remove all driving assists. The recommended and implemented choice keeps preferences and applies the restriction to session cars only. Reverting this change needs no saved-data or network migration.

## Verification

Run on local servers, with browser and real-time checks serialized. The test drivers send steering, pedal and paddle inputs. No production rooms were used.

### Integration

- Rebased on public main `5d2c84c` with Beginner braking, steering and slide control, deferred circuit startup, the readiness checks and the three-argument audio update for silent start lights. `npm test` passed all 182 tests and `npm run build` passed. A slide with no steering input retained the same yaw and slip on Hard as the unassisted baseline. Beginner reduced both.
- `FULL=1 npm run test:racing-line` counted actual Three.js submissions to the main camera. Hard drew the colored mesh zero times in practice, the qualifying roll, the timed lap, solo launch and both moving online seats, including a guest who reconnected. Enabled Beginner and Intermediate guides drew in each session. Leaving a Hard room restored a guest’s saved Beginner guide On and Off in separate runs. The test also checked the online menu’s released pedals.
- `npm run test:difficulty` verified keyboard and phone selection and AI progress. With loaded fonts and a saved personal best, Hard fit at 1152×720 and 1280×720 with qualifying on and off. `npm run test:seo` checked the updated guide with JavaScript off at 320 px wide, plus the menu at seven sizes, deferred loading, retry and invitation handling on a local production build.
- `npm run test:gamepad` and `npm run test:driving` exercised keyboard, simulated controller and emulated touch input, including shifts and settings. Keyboard and controller navigation skipped the disabled line option. An initial two-player Intermediate launch timed out. An unchanged rerun passed, as did the rebased controller test.

### Driving and race checks

- `DIFFICULTY=hard npm run test:race` and `DIFFICULTY=hard PITS=1 npm run test:race` finished with identical results for both clients. All eight cars finished without penalties or resets. The manual pit stop took 159 ticks (2.65 s) with no alignment phase. After Hard, the next Intermediate grid restored Automatic for the host and Manual for the guest.
- `npm run test:qualifying-race` covered a clean guest lap, an invalid host lap, a fresh grid, host reconnect, jump penalty, matching results and another launch in the original seats. `npm run test:qualifying`, `npm run test:reconnect`, `npm run test:grid-rejoin` and `npm run test:performance` covered handover, reconnects, storage, HUD and mirrors.
- `npm run test:pit` checked keyboard and touch drive-throughs with a speeding penalty on Hard and assisted service on Intermediate. Unit tests drove to and from all eleven bays on both levels without contact or penalties. They also cover occupied bays, a stop in third gear, speeding twice in one visit and server authority during replay.

After integrating Beginner on `5d2c84c`, the full racing-line, difficulty, controller, reconnect, three-lap Hard pit race and qualifying-to-race checks passed again. Reconnect checked both manual Hard shifts and Beginner steering through the first two corners. The other checks cover unaffected paths from the earlier runs on `edc256d` and `2c95a77`. Browser checks used Chrome, emulated touch and a simulated standard controller. Physical controllers, phones and deployment were outside this verification.

### Independent review

A read-only review of `e0aef0c` found two issues. Both have regression coverage.

- The simulation accepted a manual stop while a teammate was parked 7 m past the mark. The board still showed WAIT and no crew appeared. The scene now uses the simulation’s occupancy rule and gives an active local stop priority over a delayed teammate position. The browser test reproduced the mismatch before the fix, then saw WAIT change to HOLD with one crew at the parked car’s offset and heading.
- Changing the room difficulty left the guest’s garage notice stale. A lobby update now changes just the Manual on Hard notice. The phone check switches both ways with the guest still editing the car and verifies the draft setup, gearbox preference and focus stay intact.

The full racing-line check now covers saved Off as well as On in solo qualifying, at solo launch and for the online host and guest.

### Input and launch integration

The final rebase on public main `ae8f3d7` preserved the keyboard profile, analog controls, separate Controls panel and Cross / A clutch. It left the server, simulation and full-race drivers unchanged from the three-lap race and qualifying-to-race runs on `5d2c84c`.

- `npm test` passed all 198 tests and `npm run build` passed. The guide test previously ruled out L1 anywhere. The guide now lists all three ways to shift in its table. Its test requires Cross / A for the clutch and L1 only for downshifting. `test:seo` checked the rebuilt guide at 320 px with JavaScript off.
- `FULL=1 npm run test:racing-line` passed with both saved choices. The phone kept separate Cockpit and Controls panels through rotation with no overflow at 320×568 and 740×360. The Hard online menu sent zero brake, throttle and steering. `test:difficulty` passed at both desktop sizes, including both qualifying settings and the new guest garage regression.
- `test:gamepad` confirmed L1 alone could not arm a Hard launch. Cross released the clutch at GO and R1 and L1 changed gears. `test:reconnect` passed both the Hard rejoin and Beginner key steering checks. `test:driving`, `test:qualifying`, `test:input-modes` and `test:performance` passed. The latter two runners now wait for the cockpit before pressing Escape, which otherwise cancels a slow circuit load.
- `test:pit` passed keyboard and touch stops, release and drive-through checks. A 193 ms tap under the new keyboard profile left the car outside the bay. The test driver now holds the turn key for 330 ms while the touch run keeps 193 ms. No service or limiter assertions changed.
