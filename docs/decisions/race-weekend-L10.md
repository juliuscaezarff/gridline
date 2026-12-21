# Race weekend L10 · Cockpit pacing and online motion

## Goal

Improve the moving driver's view while keeping the existing artwork, controls and rules. Compare against the released game at `afbc3291925b06b2cb85857a55d475be826d04af`. A player must still be able to learn the controls, select the AI pace, qualify, launch, recover their seat and finish a race.

## Plan and decisions

1. Apply the final changes from [cockpit pacing](race-weekend-L7.md) and [multiplayer motion](race-weekend-L8.md) to the four-feature release. Compare rendering and prediction separately. Exercise both together in the built game.
2. In `src/optics.js` and `src/scene.js`, let opaque vehicle parts write depth before the scenery and draw the sky at the far plane. Hidden surfaces can skip shading. Transparent surfaces keep their ordering. Resize the drawing buffer once when the effective size changes. A cut still refreshes the mirrors and motion history. The earlier scenery partitioning experiment stays out. Restore the two files from the reference and remove the associated tests to reverse this change.
3. In `src/prediction.js`, bound travel by elapsed server ticks, packet receipt and the original acknowledgement window. Keep the whole input replay for steering and shifting. Hold a stale view after 230 ms. Trust confirmed damage, repairs, absences and finishes. A possible local hit holds the local pose for confirmation. An unrelated opponent continues within its ordinary travel budget instead of snapping back when this happens. Clearing old inputs keeps their IDs from matching a new driver binding. Restore the reference predictor and its tests to undo this independently.
4. In `src/race-link.js`, reject older ticks within a phase and earlier phases before renewing the connection timeout. The first guard remembered only previously seen phases. A regression test showed that after missing the lineup during an interruption, the client would accept both an old lineup and an old qualifying packet on the replacement transport. Comparing the ordered phases covers this case. Equal ticks can carry a seat update or the final light hold. A lobby or replacement connection starts a new sequence. This assumes a single qualifying session, lineup and race per round. To support repeated phases, change this ordering rule or revert it with its transport tests.
5. Preserve phase-tagged inputs, server-side phase checks, driver binding by ID on each transition and resume, neutral rearming and room authority. The server, AI, physics, driving controls, audio, liveries, engine, dependencies and hosting stay unchanged. The browser draws the scene. Server graphics hardware would have no work in this architecture.
6. Add **Performance mode** in the existing Cockpit settings. A 1080p eight-car view is still expensive. Let the player spend fewer pixels on the 3D view while preserving scene detail, the rear camera, shadow maps, HDR when available and native HUD and touch controls. Keep the default off. Only a stored `1` opts in. Blocked storage permits switching for the current session. Adjust the small panel layout, keep focus and scroll on changes and refresh the displayed mirror choice on rotation. To remove this option, undo the preference and panel changes in `src/main.js`, `src/interface.js` and `src/style.css`, drop the extra scale argument in `src/scene.js` and `src/optics.js`, and remove the corresponding README, package script and test coverage. No migration is needed.
7. Verify the source tree, build and release identities before publishing. The public main branch deploys to the existing Railway service. Check the exact deployed revision, health, asset hashes and private games after publication. Reverting the delivery commit on main restores the previous tree without rewriting history.

## Reproduce the measurements

Use Node 24 and Chrome. Install both directories with `npm ci`. Serve the archive and candidate in separate terminals with `./node_modules/.bin/vite --host localhost --port 55219 --strictPort` and the corresponding command on port 55217. Use the candidate's scripts for both URLs. Run the measurements sequentially.

```sh
base=afbc3291925b06b2cb85857a55d475be826d04af
reference=$(mktemp -d)
git archive "$base" | tar -xf - -C "$reference"
(cd "$reference" && npm ci)
npm ci
# Start the two servers described above before continuing.
export BEFORE_URL=http://localhost:55219 URL=http://localhost:55217
MATRIX=1 REPEATS=12 FRAMES=72 WARMUP=24 OUT=test-results/short node tests/render.mjs startup performance
W=1920 H=1080 REPEATS=12 FRAMES=120 WARMUP=36 OUT=test-results/fullhd node tests/render.mjs startup performance
MATRIX=1 REPEATS=16 FRAMES=120 WARMUP=36 OUT=test-results/long node tests/render.mjs startup performance
MATRIX=1 OUT=test-results/quality node tests/render.mjs startup menu cockpit grid glance glanceLeft raised pillar hidden low turn1 turn2 drive bend apex crest hairpin straight lock damage rearHit pitIn gate garage stop transfer wing release pitOut merge clearance rotation
MATRIX=1 NO_HDR=1 FRAMES=36 WARMUP=12 OUT=test-results/direct node tests/render.mjs grid apex glance damage wing rotation performance
MATRIX=1 REPEATS=8 FRAMES=120 WARMUP=36 OUT=test-results/final-default node tests/render.mjs startup performance
W=1920 H=1080 REPEATS=8 FRAMES=120 WARMUP=36 OUT=test-results/final-fullhd node tests/render.mjs startup performance
MATRIX=1 OUT=test-results/final-scenes node tests/render.mjs menu grid glance turn1 bend apex damage stop wing clearance rotation
MATRIX=1 REPEATS=12 FRAMES=240 WARMUP=60 OUT=test-results/sustained node tests/render.mjs startup performance
unset BEFORE_URL
MODES=1 W=1920 H=1080 REPEATS=12 FRAMES=120 WARMUP=36 OUT=test-results/modes-hd node tests/render.mjs startup performance
MODES=1 TOUCH=1 W=844 H=390 DPR=2 REPEATS=12 FRAMES=120 WARMUP=36 OUT=test-results/modes-phone node tests/render.mjs startup performance
MODES=1 MATRIX=1 OUT=test-results/transitions node tests/render.mjs switches
MODES=1 MATRIX=1 NO_HDR=1 OUT=test-results/transitions-direct node tests/render.mjs switches
unset URL
git show "${base}:src/prediction.js" | sed "s|from './|from '../src/|g" > test-results/before.mjs
MOTION_BASE=1 node --test --test-concurrency=1 tests/motion.test.js tests/prediction.test.js tests/race-link.test.js
```

The motion extraction only changes imports. The rendering script refuses to mix a revision comparison with an option comparison. Use separate output folders to preserve each run. `tests/motion.test.js` uses the same controls and recorded simulation on both sides. `tests/render.mjs` and `tests/frame-timing.mjs` intercept the test entry point only. The fixed rendering replay moves one or eight cars at 49 m/s, with the player fourth in the field. The HUD updates every other draw. The timed interval runs between real animation callbacks including the wait after each draw. Warmup, screenshots and first draws are separate. No GPU timer queries in these runs. No time changes or test controls in the game.

## Rendering measurements

Chrome 159.0.8154.58 on Apple M3, WebGL 2 via ANGLE Metal. Both desktop sizes used DPR 1, HDR, four samples, 2048-square shadows and a 768 × 165 rear target. Phone emulation used the same computer, coarse touch at 844 × 390 CSS pixels and DPR 2, capped to 1644 × 760, HDR, two samples, 1024-square shadows and a 512 × 110 rear target. Rotation checks enable the wide mirror in portrait. The longer runs explicitly check HUD, shadow and rear target metadata outside the timed loop. The short run preceded these additional checks.

The values go from the released game to the integrated build. Successive pairs alternate which build goes first. The median and nearest-rank 95th percentile pool all intervals in a row. Counts include every stall. The sample count is per build. Mean fps divides the total frames by the total measured time.

| Layout and field    | Frames |     Median ms |      p95 ms |  Over 20 ms | Over 33⅓ ms |
| ------------------- | -----: | ------------: | ----------: | ----------: | ----------: |
| 720p short · solo   |    864 | 16.60 → 16.60 | 18.3 → 18.4 |       0 → 0 |       0 → 0 |
| 720p short · eight  |    864 | 18.30 → 17.30 | 39.7 → 25.5 |   377 → 229 |      91 → 2 |
| Phone short · solo  |    864 | 20.10 → 17.80 | 29.3 → 32.5 |   433 → 314 |     14 → 36 |
| Phone short · eight |    864 | 18.80 → 16.80 | 28.2 → 26.4 |   317 → 111 |       5 → 2 |
| 1080p · solo        |   1440 | 29.30 → 26.80 | 42.1 → 38.2 | 1391 → 1366 |   371 → 206 |
| 1080p · eight       |   1440 | 30.70 → 27.00 | 44.4 → 40.4 | 1388 → 1358 |   521 → 268 |
| 720p long · solo    |   1920 | 18.50 → 16.70 | 31.9 → 25.4 |   700 → 168 |     75 → 10 |
| 720p long · eight   |   1920 | 19.10 → 16.90 | 30.4 → 25.8 |   759 → 262 |      45 → 5 |
| Phone long · solo   |   1920 | 17.60 → 16.70 | 28.8 → 20.5 |   478 → 104 |      15 → 7 |
| Phone long · eight  |   1920 | 18.20 → 16.70 | 25.7 → 23.6 |   489 → 142 |       6 → 2 |

In the longer runs, solo and eight-car layout medians and p95s improved at both sizes. The 1080p field went from 31.4 to 35.1 fps on average. Both 1080p workloads had a shorter median in all 12 pairs. The 720p solo tail increase in the earlier [cockpit study](race-weekend-L7.md) did not recur consistently. The short desktop test reached a refresh limit and had no intervals over 20 ms on either build. The short phone solo result was mixed. Twenty of the 36 long intervals on the candidate came in its first block. Seven of 12 pairs had a better p95. The longer, alternating recheck retained every block, including slow ones. The longer run did not reproduce a persistent solo regression.

### Confirmation with the new setting off

The first three series tested the integrated drawing and motion changes before the optional setting. We repeated eight alternating pairs per layout against the same archive with Performance mode off. Shorter median times came with mixed p95s. To check whether the slower tails persisted, the sustained 720p and phone replays doubled the timed section to 240 frames, warmed up for 60 and alternated 12 pairs.

| Layout and field        | Frames |     Median ms |      p95 ms | Over 20 ms | Over 33⅓ ms |    Mean fps |
| ----------------------- | -----: | ------------: | ----------: | ---------: | ----------: | ----------: |
| 720p · solo             |    960 | 18.20 → 16.90 | 27.4 → 27.6 |  300 → 138 |       3 → 5 | 52.7 → 55.7 |
| 720p · eight            |    960 | 18.50 → 16.80 | 25.0 → 26.8 |  301 → 128 |      4 → 10 | 53.5 → 56.1 |
| Phone · solo            |    960 | 18.20 → 16.70 | 28.3 → 24.5 |   270 → 83 |       3 → 1 | 52.8 → 57.7 |
| Phone · eight           |    960 | 18.70 → 16.70 | 23.5 → 26.6 |  312 → 117 |       3 → 3 | 53.3 → 56.5 |
| 1080p · solo            |    960 | 30.70 → 28.40 | 49.1 → 42.8 |  924 → 912 |   337 → 268 | 30.8 → 33.4 |
| 1080p · eight           |    960 | 31.20 → 27.30 | 46.1 → 39.7 |  931 → 909 |   359 → 165 | 30.7 → 35.0 |
| 720p sustained · solo   |   2880 | 17.30 → 16.80 | 26.7 → 24.7 |  566 → 247 |      14 → 3 | 55.1 → 57.5 |
| 720p sustained · eight  |   2880 | 17.70 → 16.80 | 26.8 → 26.9 |  687 → 372 |     23 → 24 | 54.3 → 56.0 |
| Phone sustained · solo  |   2880 | 17.10 → 16.70 | 25.3 → 24.2 |  466 → 257 |       3 → 1 | 56.1 → 57.7 |
| Phone sustained · eight |   2880 | 17.90 → 16.70 | 27.3 → 25.4 |  697 → 284 |     12 → 13 | 54.0 → 57.0 |

For the confirmation at 720p, three of the five candidate solo intervals over 33⅓ ms occurred in pair two. The 10 long field intervals clustered in pairs four, six and seven. The longest submission among these long frames was 9.5 ms. The rest of those intervals elapsed between submission and the next browser callback. This timing alone cannot distinguish GPU pressure from scheduling. P95 improved in four of eight solo pairs and five of eight field pairs. The shorter phone field check also had a worse p95 even with fewer intervals above 20 ms. At 1080p the confirmation improved both median and p95 for both workloads.

Across the two final 720p runs the solo p95 fell from 27.0 to 25.4 ms. The eight-car p95 rose from 26.2 to 26.9 ms, with 27 → 34 frames above 33⅓ ms out of 3,840. Eleven of 20 field pairs improved on p95. Fourteen of the 24 candidate stalls in the sustained run came from pair 11. Sixteen of the reference's 23 came from pair one. The eight-car median fell from 17.9 to 16.8 ms and the number of frames over 20 ms dropped from 988 to 500. In all four 720p series combined, p95 improved in both test orders for both workloads. The comparison includes different block lengths, so the longest blocks carry more weight. There is no consistent tail benefit in the final 720p field runs. Retain the change for its typical frame time and overall reduction in slow frames. A device or field-size exception would lose those benefits.

On the phone, pooling the two final tests gives a solo p95 of 26.3 → 24.2 ms and a field p95 of 26.9 → 25.7 ms. Long field intervals over 33⅓ ms went from 15 to 16. Across all four phone series, the earlier solo stalls still leave more frames over 33⅓ ms in total (35 → 45), even as the median fell from 17.6 to 16.8 ms and the p95 from 27.6 to 25.8 ms. There is no claim that every tail improved.

### First draws

Each startup result is a single observation in a new page. Times are scene creation, first menu draw and first eight-car grid draw. Draw times end at the first animation callback observing a signalled GPU fence. Caches and scheduling vary. Initial menu writes to the canvas dimensions fell from four to two. A new grid at the same size went from four to zero. Phone startup was sometimes slower, so these observations do not establish a loading speed improvement.

| Layout          | Reference setup / menu / grid (ms) | Release setup / menu / grid (ms) |
| --------------- | ---------------------------------: | -------------------------------: |
| 720p short      |              901.5 / 210.2 / 114.5 |             821.6 / 170.8 / 82.2 |
| Phone short     |             2116.4 / 280.9 / 133.8 |           1999.9 / 395.7 / 184.1 |
| 1080p           |             1331.0 / 422.2 / 282.3 |           1591.0 / 331.9 / 149.7 |
| 720p long       |               826.4 / 200.0 / 99.8 |             798.0 / 183.7 / 83.2 |
| Phone long      |             1237.8 / 281.1 / 132.9 |           1582.9 / 265.3 / 148.4 |
| 720p final      |             1514.2 / 591.3 / 232.8 |           2019.8 / 264.9 / 132.9 |
| Phone final     |             1859.3 / 413.3 / 199.7 |           1519.6 / 266.9 / 133.2 |
| 1080p final     |             1594.0 / 337.8 / 185.0 |           1429.1 / 294.7 / 134.1 |
| 720p sustained  |              793.4 / 212.2 / 101.7 |            882.7 / 231.9 / 149.0 |
| Phone sustained |             1304.9 / 291.6 / 165.3 |           1625.9 / 271.9 / 132.0 |

## Separate option comparison

With Performance mode on, the drawing buffer uses at most 75% of the usual scale on each axis, capped at 921,600 pixels. This renders the 1920 × 1080 viewport at 1280 × 720, and the 844 × 390 phone layout at 1233 × 570 instead of 1644 × 760. Each row compares the same build at full resolution and at the lower resolution. All timings use the same moving workload as above. These gains are excluded from every equal-quality result.

| Layout and field | Frames |     Median ms |      p95 ms | Over 20 ms | Over 33⅓ ms |    Mean fps |
| ---------------- | -----: | ------------: | ----------: | ---------: | ----------: | ----------: |
| 1080p · solo     |   1440 | 19.30 → 17.10 | 53.3 → 38.1 |  693 → 416 |   371 → 111 | 38.0 → 47.3 |
| 1080p · eight    |   1440 | 29.25 → 17.30 | 46.7 → 28.7 | 1379 → 335 |    445 → 18 | 32.2 → 53.8 |
| Phone · solo     |   1440 | 16.80 → 16.70 | 23.3 → 18.6 |   134 → 32 |       2 → 1 | 57.8 → 59.5 |
| Phone · eight    |   1440 | 16.80 → 16.70 | 26.9 → 19.3 |   156 → 70 |      12 → 2 | 56.3 → 58.7 |

All 12 desktop field pairs improved on the median, p95 and both long-frame counts. Solo p95 improved in nine of 12. Solo p99 went from 64.1 to 64.3 ms. The phone was already near the refresh limit and the result was less consistent. Only five of 12 phone field pairs improved on average. The pooled phone p95 fell in both workloads. This option is useful for the heavy desktop workload in particular. It cannot guarantee 60 fps. In the captures, trackside text, reflections, the steering display and paint edges soften. The eight cars, braking boards, mirrors and turn remain visible. HUD text and touch controls stay at screen resolution.

The menu remains full resolution. On a cut from menu to driving with the option enabled the canvas dimensions must change, adding two writes. The full and reduced first grid draws took 115.8 and 99.1 ms on the desktop, and 216.5 and 115.4 ms in phone emulation. No switch occurs automatically during a race.

## Online motion

Across 2,886 paired samples with steady delivery or jitter and two missed broadcasts, replayed steering was identical on every frame. The travel horizon never exceeded the original on those frames. Its maximum remained 191.7 ms. Steering began on the first sampled input frame and reached 0.005 rad at the same time in both versions.

| Frame schedule with jitter | Local p95 velocity error (m/s) | Opponent p95 velocity error (m/s) | Local spikes | Opponent spikes | Steering to 0.005 rad (ms) |
| -------------------------- | -----------------------------: | --------------------------------: | -----------: | --------------: | -------------------------: |
| 60 Hz                      |                 17.672 → 0.654 |                    15.368 → 3.031 |      73 → 12 |          64 → 5 |                      116.7 |
| 120 Hz                     |                 17.599 → 0.615 |                    15.662 → 2.902 |     148 → 23 |        138 → 11 |                       91.7 |
| 15 Hz                      |                 33.529 → 0.355 |                    16.082 → 2.393 |       26 → 2 |          26 → 1 |                      133.3 |
| Uneven                     |                 31.013 → 0.478 |                    27.810 → 2.513 |      113 → 7 |         114 → 6 |                        128 |

Velocity error measures how fast the difference from the timed server position changes. A spike exceeds 5 m/s. On the 60 Hz jitter trace the p95 position error fell from 1.830 to 1.235 m locally and 1.892 to 1.457 m for the opponent. The p95 relative gap barely changed (0.309 to 0.306 m). The worst local startup spike remained 65.95 m/s at 60 Hz. The largest local peak over all traces was 82.28 m/s at 15 Hz in both versions. On this slower jitter trace the p95 gap improved from 0.422 to 0.231 m. Steady fixed rates matched to rounding, while steady delivery with uneven frames fell from 92 to 9 local spikes and 84 to 2 opponent spikes. See [the trace design and limitations](race-weekend-L8.md). These controlled comparisons cannot measure internet or physical input latency.

## Integrated verification

The initial HDR comparison included 62 image pairs across the cockpit, halo choices, steering, turns, pit entry, service, wing replacement, damage, mirrors and rotation. The largest channel difference was 6 out of 255. The maximum mean absolute difference across a pair was below 0.001 per channel. The corresponding direct WebGL checks masked the float colour extension, covered 18 pairs and reached a maximum difference of 10. Across the first 136 moving pairs the largest difference was 8, with four pixels over 4 in two phone solo captures. The final comparison added 96 moving pairs and 22 static or rotation pairs. The peak channel differences were 12 and 6 respectively. Each pair had a mean absolute channel difference below 0.001. The clearance check found no track intrusions across 107 meshes at either layout. Frame-by-frame triangle and draw counts matched within each comparison.

Eight consecutive resolution changes per case at both layouts and both starting settings held the same geometry, texture and program counts. The WebGL error code stayed zero. The first draw after a switch used a fresh rear view on the same car and reset the HDR shutter. The renderer resource counts cannot rule out all browser or driver leaks.

- `npm ci` and `npm run build` succeeded on Node 24.22.0. Prettier passed on all changed source, test and package files. `npm test` passed all 110 tests. The separate reference run passed 25 motion, presentation and transport tests. The authoritative simulation completed all 24 qualifying slots with the selected pace. The longest approaches plus laps were 140.822, 127.616 and 120.137 seconds for Beginner, Intermediate and Hard.
- `npm run test:liveries` passed 88 views covering 22 cars and 11 paint schemes. `npm run test:audio` passed the offline Web Audio checks, including spatial cues, shifts and service. All 27 production assets matched by SHA-256, including the fallback fonts.
- `tests/performance-mode.mjs` exercises the new control in a production browser. It covers keyboard focus, saved and invalid choices, blocked storage, a 320 × 568 panel, an actual touch swipe at 568 × 320, rotation, the pit drill and qualifying, full-resolution restoration and HUD geometry. A first draft of the test compared the speed getter itself. Reading its value fixed the assertion. The first portrait capture showed part of Resume below the panel. Short displays now put Resume and Back together. The open settings panel follows the orientation-dependent wide mirror.

The final moving and still replays preceded one more change confined to the paused Cockpit panel. On a landscape phone, the bottom of Resume could extend 4–7 CSS pixels past the panel. Compact step labels and a shorter hint fix it without reducing touch targets. The timed replay has no settings panel. The renderer, on-track HUD and input paths remained unchanged. The rebuilt production game was used for the subsequent layout and race checks.

Chrome passed the unmodified tutorial with the keyboard, a standard gamepad and touch, including early and wrong inputs, skip at every step, replay, blocked storage, garage changes, direct invitation and private grid. On macOS, Playwright WebKit 27.2 placed trusted desktop mouse clicks outside the viewport in both the reference and the candidate. The nominal target centre was (196, 479) and the click arrived at (−1001, 1622). The local WebKit installation first needed its matching browser revision. A separate copy of the full tutorial script using trusted taps and touch-enabled contexts passed on that Mac with the same actions, assertions and deadlines. The checked-in tutorial script is unchanged. The macOS desktop mouse path remains unverified in this environment.

On Linux ARM64 the unchanged WebKit tutorial passed on the reference and the final build with Playwright 1.66.0, WebKit 27.2, Node 26.15.0 and software WebGL. Trusted pointer, mouse and click events reached the intended button on both builds. The first candidate attempt timed out waiting to observe five red lights. The control and subsequent candidate run used the same image, browser, test and deadlines. Both cleared the full suite, including direct invitation and the private grid. Software rendering in this test is for functional coverage only.

### Controls and multiplayer

- The production build passed the Chrome and macOS WebKit phone checks. On desktop, switching Performance on and off changed the drawing buffer from 1920 × 1080 to 1280 × 720 and back. At 320 × 568 CSS pixels with storage blocked, it went from 640 × 1136 to 480 × 852 and back. The wide mirror and controls remained usable across rotation. Both keyboard and touch completed the pit drill with tyre and wing service, release and limiter checks.
- `npm run test:weekend` used only a simulated standard controller to complete, replay and skip the lesson, change AI difficulty, qualify and launch from P8. Holding the throttle and clutch through the reset gave a clean launch after release. An intentional early press from P4 incurred five seconds. With `FULL=1 npm run test:gamepad`, the controller toggled Performance twice with the same focus and mirror preference. Manual and automatic driving, controller loss, two-client play and a hit-free lap with a best time of 124.543 s passed.
- The solo difficulty test found the leading AI at 12.6%, 14.6% and 16.1% of a lap at about 25 s for Beginner, Intermediate and Hard. It checked the host's choice, the read-only guest view, keyboard, touch and storage fallback. Solo qualifying off, practice and pit settings stayed independent. An invalid flying lap placed the solo driver eighth.
- `ROOM_ONLY=1 npm run test:qualifying` joined a desktop host and touch guest with a third socket driver. A valid 120.113 s lap took pole. The invalid host resumed in P2 after a deliberate disconnect on the new grid. The guest had no time, retained Performance mode and started third. On both browsers the observed input IDs increased across the change, only qualifying and race inputs went out, and no throttle, clutch, shift or reset leaked into the red lights. Both players launched on fresh input after GO. All three had advanced by tick 61 with no penalties.
- The driving and inspection checks covered camera controls, all teams, manual and automatic shifts, braking, damage, repair and rejoining. On the local server the crash clients agreed on the impact at 342 m and a 19 s repair. The browser kept the original seat, distance, damage and five-second penalty across grid and crash reconnections.
- The first `npm run test:qualifying-race` was interrupted before a verdict. A full rerun passed with the same checks and deadlines. With no AI, the automatic guest took pole in 118.935 s and the returning manual host kept P2. The server ignored out-of-phase inputs and a guest settings change. The intentional jump added exactly five seconds to the host's official time. Both compared the same snapshots, finished cleanly in 127.0307 and 132.7089 s including the penalty, kept their seats and host on rematch and restored the original grid after turning qualifying off.

### Socket test conditions

In the first two-client race with six Beginner AI on macOS, an AI car took pole and the guest-pole assertion failed. Two diagnostic reruns added a read-only listener to observe the guest car. On the first, gaps between loopback messages reached 1,850 ms. The guest went off at 1,229 m, hit a barrier and needed two resets. The next run saw 325 gaps above 100 ms with a maximum of 3,103 ms. The guest again went off track, this time at 3,611 m, and the race deadline expired. High system load coincided with those gaps. We cannot establish the cause of the first missed pole from its log. The server, the two qualifying socket scripts, their local imports and the dependency lock were byte-identical to the reference across 17 files. These scripts do not run the browser predictor. The separate eight-client rejoin script uses the updated transport and input history.

For the remaining local protocol checks, an offline Linux ARM64 container used Node 24.22.1, the same source, locked packages and a loopback server. The browser checks above ran separately. The Linux socket commands used the original clients without the diagnostic listener. No test deadline, assertion, control, simulation clock or server behavior changed.

- With `QUALIFY=1 DIFFICULTY=beginner npm run test:race` the guest took pole in 112.453 s and the host started P8 with no time. The AI qualifying times ranged from 128.212 to 134.996 s. Both clients saw eight valid race laps, no penalties or resets, a matching classification and the original rematch settings.
- With qualifying off, the same two clients and six AI finished full Intermediate and Hard races. The quickest finishes were 116.7187 s and 116.7839 s respectively. Each run had eight valid laps, zero resets and identical results and rematch rooms on both clients. The field includes two scripted clients, so the quickest finish cannot establish AI speed.
- `npm run test:grid-rejoin` dropped the third connection during a race with eight clients. That seat returned exactly once. All clients saw the original drivers, the same results and identical rematch seats. Every car logged a valid lap, ranging from 125.0115 to 126.4442 s.
- `PITS=1 npm run test:race` completed three laps with two clients. Both reported the same pit entry, box, tyre service and release ticks. Wear dropped from 17.02% to zero with no pit penalty. Both saw zero resets, matching 350.2808 and 389.0714 s finishes and the same rematch seats.

## Limits and decisions

These are sequential runs on one Apple M3 computer. Callback intervals include scheduling, driver work and time waiting for the browser. A replay isolates drawing cost but cannot measure full race responsiveness. The motion traces isolate prediction. Their gains cannot be added to the rendering gains. Warm caches, other activity and temperature can affect results. No physical phone, wireless controller, vibration motor or other GPU was measured. The controller uses a simulated standard gamepad in the real browser. Touch and WebKit coverage use browser emulation. Masking the float colour extension exercises the fallback on this adapter.

The release keeps WebGL 2, fixed quality defaults and a local opt-in setting. No telemetry, device detection for the new choice, engine replacement or infrastructure change. Wider device coverage would be valuable before considering any automatic changes. No decision is required to leave this preference off by default.
