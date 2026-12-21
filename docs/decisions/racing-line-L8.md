# L8 · Racing line on the road

## Goal

> And rather than showing brake, or there's a turn on the top. Let's have a racing line like the PS5 game. which shows red green color, that stuffr

Replace the ordinary turn name, distance, target and brake card with original markers on the asphalt. Keep important race and pit instructions. Give the local driver the same optional visual aid in practice, qualifying and races, including private rooms.

## Plan

1. Check the private baseline and trace how the car, road, mirrors, timing and pit instructions use distance around the lap.
2. Follow the existing path and braking plan, taking the local driver's speed and car condition into account.
3. Draw one short, depth-tested strip in the cockpit. Add a saved choice and cover both the Full and Minimal HUD.
4. Check the entire lap numerically, compare actual cockpit frames at different speeds, exercise the controls and measure the cost. Check compatibility with Beginner separately.

## Decisions and reversal

- The verified base of `feature/racing-line` was `14e345284ab0fa1dfa8a1d73101713652b9e8919`, tree `b6b4830d6a6e830000f31836b4da69dbe098766e`. The original speed array, tyre model, controls, AI decisions, server and packets are unchanged. `src/sim.js` exports the existing line fraction and a read-only, interpolated lookup. Restore the private exports and remove that lookup if retiring the guide.
- `src/guidance.js` reuses the tyre wear, heat, wing and floor adjustment. At each marker, use the lower of the planned speed there and 0.18 s farther on. The plan already works backwards from upcoming bends. The second sample gives time to react while the permitted speed is falling. Ease from acceleration to lift over a speed margin of 2 m/s plus 9% of current speed. Beyond the target, ease into braking over 3 m/s. Fade the restriction near the plan's maximum so an open straight stays green. The original corner calculation remains available to existing callers.
- `src/racing-line.js` follows 72% of the optimised offset in `src/line.js`, the same path used to calculate the speed profile. The rubber marks use the full offset. Separate traffic and proximity signals still matter. The guide assumes a clear road and does not try to choose an overtaking path.
- The strip samples the actual elevation and right vector about every two metres. It clears the 20 mm start paint. The first 100 m repeat past the finish for one continuous indexed range across zero. The shader aligns a whole number of markers per lap and blends distant marks to average coverage. One green chevron, two amber wings and three red sections give a second cue besides hue. Fade near the nose and by 96 m. Only the next 51 pairs of demand values need updating. Keep depth testing, disable depth writes and draw underneath transparent effects. Only the main camera sees this layer. Remove the module and its three integration points in `src/scene.js` to undo the drawing.
- `src/interface.js` reserves `#routecue` for the pit approach, lane, box, service and merge. `pitRoute` shares those exact intervals with the renderer. No guide on a standing grid, during repair, for a wreck, at the finish or in menus. The start, qualification, flag, penalty, fault and rejoin messages remain separate. Switching off the line leaves the top clear.
- `src/main.js`, `src/interface.js` and `src/style.css` add Racing line after Performance mode in Cockpit settings. Only a saved `rgp1-racing-line` value of `0` opts out. Storage failure leaves the current choice usable. Minimal HUD temporarily suppresses the line and keeps the pit exception. Undo those changes together to restore the corner card. No data migration is needed.
- Revert the L8 commit as a unit to remove the feature, its tests, package command and changes to README and DESIGN. When integrating other lanes, keep their independent setup, launch, assist and countdown changes.

## Open choices

- Minimal HUD could keep the line as a separate aid or hide it with the other nonessential guidance. We recommend and provisionally use the latter to preserve H and D-pad up as a quick way to clear the view. Switching back restores the saved preference.
- Following the full rubber path would move the markers closer to the kerbs. We recommend the speed plan's path for the margin it leaves and for consistency with the future Beginner steering path.
- No blocking product choice is required for this branch. Integrating L1 requires the assist-specific checks below.

## Integration with Beginner and neighbouring work

The private base has no assisted player driving. Every level uses the same display logic here. In L1 (`b43424bfe629f1c346ddf91cac6381a42078b9a6`), the Beginner steering target and this strip already share the path. The pace differs. The actual scene and ribbon take a nullable `assistPace` argument, unused by the standalone game. During integration expose the same read-only pace used by L1's `assistedInput`. Do not look at `aiField`, opponents or a bot's pace. No additional packets are needed.

The remaining integration in `src/main.js` passes the following value to `scene.draw`, using the exact L1 condition function once per local frame.

```js
const assisted = state?.difficulty === 'beginner' && me && !me.bot && !me.wrecked
const assistPace = assisted ? 0.85 * condition(me) : null
```

With this argument the renderer already gives the current brake instruction priority through 16 m and tapers it out by 26 m. It releases the floor immediately when `autoBrake` clears, keeps the ordinary preview beyond it and hides the strip during a committed `pitEntry`. The standalone game cannot turn on assistance through the guide.

During the merge keep the small “Assists on” / “Auto brake” status next to the existing gear or grip readout inside `#telemetry`, including when the preference is Off. A pedal-only label would disappear in narrow layouts. Keep `#routecue` for pits. Change the two L1 touch checks in `tests/difficulty.mjs` from the old top card to this status, the near line during braking and release with gas. Keep the intentional straight-ahead crash in `tests/driving.mjs` on an unassisted difficulty.

The ignored local `test-results/check-l1-ribbon.mjs` reads L1's simulation from the commit with `git show` into memory and exposes its private condition function for measurement. No checkout or copied simulation in the feature. Run one clean lap on each setup with one human, no AI, Beginner practice, gas held, no steer or manual brake, 60 Hz. Pass each snapshot to the actual `createRacingLine` updater. Read the pairs of equal vertex values within the live draw range and interpolate between them at 25 cm intervals from 4 to 16 m. Count a conflict if any of the 49 samples is on the green side of the transition (demand below 0.5) during `autoBrake`. Results in `test-results/l1-ribbon.json`.

| Setup          | Auto brake ticks | Base conflicts | Scaled alone | Scaled with priority |
| -------------- | ---------------: | -------------: | -----------: | -------------------: |
| Balanced       |            2,277 |            487 |           93 |                    0 |
| High downforce |            2,255 |            481 |           95 |                    0 |
| Low drag       |            2,290 |            478 |           91 |                    0 |

All 334,278 interpolated samples over 6,822 active ticks reached full red. Minimum demand was 1.900, above the shader's 1.85 threshold. Balanced T1 first engaged at 195.21 m and 230.71 km/h. All 49 samples read 2. After a brief initial toggle and sustained braking, it released at 340.16 m and 65.21 km/h with amber demand of 0.79–0.90. At 413.00 m and 67.32 km/h, throttle was 0.51 and demand was 0–0.105 (green). This checks the rendering buffer with the actual assisted car. Integrated L1 menus, traffic and network prediction remain separate work.

The earlier calculation-only experiment (`test-results/check-l1.mjs`, `test-results/l1.json`) checked seven samples spaced 2 m apart. It found 1,445 / 277 / 0 conflicting ticks. Interpolating the real buffer above found 1,446 / 279 / 0. The committed regression in `tests/racing-line.test.js` also checks a stale flag without assist pace, a synthetic request on clear green asphalt, release, the farther preview, a committed pit entry and the lap seam.

### Merge overlaps

- `src/sim.js` around the speed array and `botInput` needs both the read-only lookup and L1's assist functions. Preserve the rolling qualification guard before assists.
- `src/interface.js`, `src/main.js`, `src/style.css` and `src/scene.js` also serve the HUD labels, countdown, lights, garage and road scenery. Keep the new pit-only branch, display preference and camera layer alongside those changes.
- Keep the clutch launch in new race fixtures, gas only after a rolling countdown where applicable, and the extra controller step in Cockpit settings. Reconcile control descriptions, README and DESIGN with the final launch rules. There are no changes here to grid, garage or qualifying behaviour.

## Cockpit evidence

The local evidence root is `test-results/racing-line/` in this worktree. These images and JSON files are intentionally outside Git. The browser fixture intercepts the local development page to observe the real cockpit and set up repeatable poses. There are no game debug APIs. It first drives the app through garage inspection, practice, H, pause, Off/On, minimal HUD in the pit drill, qualifying on all three difficulty settings, an eight-car solo launch and a two-human private launch with AI off. Both standing starts use the clutch and release it at lights-out. Only the moving local car owns a visible strip. The test rejects any draw of the strip by a secondary camera.

At the same approach to T1 (198 m, same path and heading), the line changes with speed. The test compares two WebGL draws of each pose with the guide off and on. The counts below are pixels with a large colour change that meet each hue threshold. They exclude unrelated red livery, kerbs and scenery. Counts can vary by adapter.

| Pose                   | Desktop green / amber / red | Phone green / amber / red |
| ---------------------- | --------------------------: | ------------------------: |
| 144 km/h, `accelerate` |               4,692 / 0 / 0 |             5,209 / 0 / 0 |
| 227 km/h, `lift`       |             0 / 2,855 / 306 |           0 / 3,181 / 337 |
| 266 km/h, `brake`      |               0 / 0 / 3,480 |             0 / 0 / 3,868 |

- Compare `desktop-accelerate.png`, `desktop-lift.png` and `desktop-brake.png` or their `phone-` counterparts. The middle speed shows amber at the nose and red farther on. The old card is absent. In the first pass the frozen fixture left the wheel LCD behind the HUD. Advancing the initial cut by 1/30 s refreshes it. The fixture now checks the actual wheel text, speed and pit mode on every pose. Reviewed the corrected 266 km/h desktop brake, 227 km/h phone lift and 68 km/h phone exit.
- `desktop-run-230.png`, `desktop-run-385.png`, `desktop-run-410.png`, `desktop-run-462.png` and `desktop-run-522.png` are successive snapshots of one clean scripted drive through T1 and T2 in the shared simulation. The driver is a test input only. Red at 213 km/h under brake becomes a transition at 66 km/h and green at 73 km/h under power. Red returns in the linked left, then clears again.
- Compare `desktop-assistedBrake.png` and `desktop-assistedExit.png`. These intentionally hold the same exit pose, 412.64 m and 67.02 km/h, and toggle only the brake request at pace 0.85. There are 2,970 changed red pixels during the request and none after it clears, when 4,481 green pixels appear. The synthetic request isolates the guard from the normal bend calculation.
- The desktop set covers all 15 turns. Check `desktop-crest.png`, `desktop-hairpin.png`, `desktop-finalBrake.png`, `desktop-finalApex.png`, `phone-finalExit.png`, `desktop-seam.png`, `desktop-occlusion.png`, `portrait.png` and `phone-performance.png` for direction, grade, finish paint, depth, mirror and resolution. A rival 11 m ahead reduces the changed area from 3,815 to 2,682 desktop pixels. There are zero changed pixels in the pit draw on either layout.
- `qualifying.png`, `solo-race.png`, `online-race.png`, `desktop-off.png` and `phone-pit-minimal.png` show live session status, launch, hidden line and the 65 m box / 80 km/h pit exception.
- Numerical check in the local `test-results/clearance.mjs` compares the strip with the two-metre road triangles from `src/road.js`. At 28,220 vertex, midpoint and centroid samples the strip was 11.3–36.9 mm above the asphalt. The permanent geometry tests also check both edges, turn direction, road width, height, continuity, wrap and buffer reuse.
- Moving camera checks in `test-results/road-sweep.json` cover 268 matched frames across the seam, T1 approach, T2, a crest and T15 at 1/60 s steps. All had 1,774–3,612 visibly changed road pixels. At a constant 234 km/h the T1 approach changed from 2,269 green pixels to 2,171 red. The wide mirror had zero changes at the same 32-level threshold. The initial comparison had different camera history before each cut. A second Off run reproduced the first three frames of mirror differences with both guides hidden. Replaying Off and On from matching prior poses isolated the line without changing the game. Coverage of dropouts and mirror bleed is limited to those sequences and this renderer.

## Cost

Matched local Chrome replays alternate Off then On, then On then Off. Each run warms for 18 frames and measures 60. There are 120 samples per state in each row in `desktop-timing.json` and `phone-timing.json`. The replay uses the same fixed trajectory, HUD, cars, samples, resolution and mirror settings. The desktop is 1280 × 720 with four samples. The emulated phone is 844 × 390 at DPR 2 with the game's 1644 × 760 buffer and two samples. Both use the Mac's Chromium WebGL renderer. No physical phone or GPU timer was measured.

| View                    | Mean calls Off → On | Frame interval p95, ms | CPU submission median, ms | CPU submission p95, ms |
| ----------------------- | ------------------: | ---------------------: | ------------------------: | ---------------------: |
| Desktop solo            |     205.35 → 206.35 |            17.0 → 17.0 |               1.85 → 2.30 |              3.7 → 3.6 |
| Desktop eight cars      |     465.35 → 466.35 |            16.8 → 16.8 |               2.70 → 2.35 |              3.8 → 3.8 |
| Phone layout solo       |     198.73 → 199.73 |            18.2 → 17.6 |               2.50 → 1.60 |              4.2 → 4.2 |
| Phone layout eight cars |     453.98 → 454.98 |            17.8 → 17.9 |               2.60 → 2.70 |              4.0 → 4.4 |

The bounded cost is one additional draw and 100 triangles per visible frame, with 102 updated floats (408 bytes) after initial upload. Frame interval median was 16.7 ms in every case with no intervals above 20 ms in these 960 samples. These short, refresh-limited checks include normal scheduling noise and do not establish a hardware speedup or a worst-case frame rate.

## Reproduction and limits

Node 24.22.0 with the lockfile dependencies. On this Mac, run one command at a time from the worktree. The ignored local helper `test-results/run-local.mjs` binds 127.0.0.1 on port 5408 and exits with the child, freeing the port inside each lock. Elsewhere the committed browser checks accept `URL` for an existing local server as described in README. The racing-line browser fixture requires development modules. The production tests use the built application.

```sh
lock="path/to/one-game-test.py"
rtk proxy python3 "$lock" RacingLine npm run build
rtk proxy python3 "$lock" RacingLine node --test --test-concurrency=1 tests/*.test.js
rtk proxy python3 "$lock" RacingLine node test-results/clearance.mjs
rtk proxy python3 "$lock" RacingLine node test-results/run-local.mjs --dev node test-results/road-sweep.mjs
rtk proxy python3 "$lock" RacingLine node test-results/check-l1-ribbon.mjs
rtk proxy python3 "$lock" RacingLine env TIMING=1 node test-results/run-local.mjs --dev npm run test:racing-line
rtk proxy python3 "$lock" RacingLine env FULL=1 OUT=test-results/all-levels node test-results/run-local.mjs --dev npm run test:racing-line
rtk proxy python3 "$lock" RacingLine env NO_HDR=1 VIEWS_ONLY=1 OUT=test-results/line-direct node test-results/run-local.mjs --dev npm run test:racing-line
rtk proxy python3 "$lock" RacingLine env CAPTURE=1 node test-results/run-local.mjs npm run test:driving
rtk proxy python3 "$lock" RacingLine node test-results/run-local.mjs npm run test:performance
rtk proxy python3 "$lock" RacingLine env CAPTURE=1 node test-results/run-local.mjs npm run test:pit
rtk proxy python3 "$lock" RacingLine node test-results/run-local.mjs npm run test:gamepad
rtk proxy python3 "$lock" RacingLine node test-results/run-local.mjs npm run test:browser
rtk proxy python3 "$lock" RacingLine env CAPTURE=1 node test-results/run-local.mjs node test-results/use-cached-webkit.mjs
```

- Build and all 116 Node tests passed, including the six new geometry, demand, assist and visibility checks. The no-HDR direct rendering run also passed on both layouts. It masks `EXT_color_buffer_float` and retains readable markers with reduced saturation.
- The extended run passed for each of Beginner, Intermediate and Hard selected before practice, qualifying, the solo race and the private race. On this base practice has no AI and ignores the difficulty selection internally. Private races had AI filling disabled. See `test-results/all-levels/solo-beginner.png`, `test-results/all-levels/online-intermediate.png` and the other level captures in the same directory.
- Production browser, driving, pit service and simulated gamepad checks passed. The browser smoke test covered the garage, practice, restart, invitations, a live multiplayer session, touch input and rotation. See `test-results/driver-check/turn-one-braking.jpg` for a live, unmodified application frame at speed and `test-results/box/` for keyboard and touch tyre and wing service through release. Steering, shifting, launch, penalties, damage and recovery remain independent of visibility.
- Performance mode passed with keyboard, touch, persistence, blocked and invalid storage, rotations, mirrors, pit and qualifying. An initial run sampled the timer before the last pre-pause tick reached the 30 Hz HUD. Waiting one HUD interval in the test before measuring preserved the full equality check. See `test-results/settings-recheck.log` and `test-results/performance-mode/` for 320 × 568 portrait and scrolled 568 × 320 landscape controls.
- The ordinary WebKit command could not launch because Playwright expected build 2405. The Mac already had WebKit 2370. A local launcher supplies that executable path to the unchanged `tests/webkit.mjs`. Mobile emulation passed for the garage, orientation, shifts, brakes, settings, pit drill and jump start. See `test-results/webkit-cache.log` and `test-results/webkit/race.jpg` for the penalty with the line visible. No browser download or global configuration change.
