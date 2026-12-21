# Cockpit frame pacing

## Goal and plan

Keep a sharp first-person view on desktop and phone layouts, aiming for 60 fps when the client can sustain it. Save an unmodified reference, identify expensive passes, compare the same moving solo and eight-car workloads, then check fidelity and the full game before keeping a change.

## Assumptions and reversal

- **Opaque draw order.** The cockpit and cars cover much of the road. The sky can occupy every pixel. Draw opaque vehicle parts first, then opaque scenery, then the sky at the far plane. This lets depth testing skip hidden shading. Glass, the faded pillar, fences and effects keep their transparent ordering. To undo, remove `orderScenery` in `src/optics.js` and its use in `src/scene.js`, then restore the sky vertex position there.
- **Buffer reuse.** Three.js calls `setSize` inside `setPixelRatio`. Calling both during a cut wrote the canvas dimensions twice. Use `setDrawingBufferSize` once per change in layout or effective pixel ratio. Keep cuts resetting the mirror and shutter history. Ignore zero-area draws. Restore the size block in `src/scene.js` and remove `viewSize` in `src/optics.js` to undo.
- **Preserve detail.** Keep WebGL 2, HDR where available, shadows, antialiasing, texture filtering, rear-view cadence, motion preferences, separate HUD and current pixel caps. No new render targets, adaptive scaling, engine, assets or hosting. Pausing, a slow menu or a background tab cannot change quality. No rule, input, audio, race loop or networking edits.
- **Rejected experiment.** Splitting scenery into 256 m cells reduced submitted triangles by about 298,000 on desktop and 253,000 on the phone layout, but added about 62 and 72 draws per frame respectively. In two exploratory 1080p grid runs the simpler draw order and resize change gave 37.3/55.7 ms median/p95 versus 37.2/60.2 ms with cells. Solo median also rose with cells. Restored the original road, vegetation, park and batching sources. No spatial boundaries or visibility cuts remain.
- **Tests.** `tests/render.mjs`, `tests/frame-timing.mjs` and `tests/render.test.js` contain the replay, captures and regression checks. Test interception exposes scene internals only inside Playwright. Restore the original script and remove both new test files to withdraw the measurements. This file is the only documentation change. The replay imports the race, roster, simulation and HUD APIs, so rerun it after integrating changes to those interfaces. The moving straight is a repeatable rendering sample. A separate drive test exercises real input, turns and repairs.

## Needs a decision

None. Preserve the current visual quality and let the client use its existing WebGL path.

## Reproduction

Run `npm ci` in the candidate and in a clean archive of public reference `3353495`. Launch a standalone Vite server in each directory with `./node_modules/.bin/vite --host localhost --port 55219 --strictPort` for the reference and port 55217 for the candidate. Separate ports also isolate the dev server sockets. Use the candidate's script for both builds. Run one check at a time on an otherwise idle host.

```sh
export BEFORE_URL=http://localhost:55219 URL=http://localhost:55217
export REPEATS=12 FRAMES=72 WARMUP=24
W=1280 H=720 OUT=test-results/pacing-desktop node tests/render.mjs startup performance
TOUCH=1 W=844 H=390 DPR=2 OUT=test-results/pacing-phone node tests/render.mjs startup performance
GPU_TIMER=1 MATRIX=1 REPEATS=6 OUT=test-results/diagnostic node tests/render.mjs startup performance
unset REPEATS FRAMES WARMUP
MATRIX=1 OUT=test-results/quality node tests/render.mjs startup menu grid 127 129 2055 2057 drive bend apex damage stop transfer wing release clearance rotation
MATRIX=1 NO_HDR=1 GPU_TIMER=1 FRAMES=36 WARMUP=12 OUT=test-results/direct node tests/render.mjs grid apex rotation performance
```

The replay places the driver fourth with three opponents ahead and four behind, or alone. Cars advance at 49 m/s on the starting straight, one 1/60 s step per draw. The HUD updates every other draw. This isolates real rendering from simulation, networking and audio. Each layout keeps both scenes loaded and draws one at a time, alternating AB then BA. Each block has its own warmup. The defaults are 30 warmup frames and 120 measured frames. The script rejects mismatched adapters, viewports, main and output buffer sizes, HDR, sample counts and car counts. It records raw samples, per-run and pooled statistics, screenshots and startup data under the selected output directory.

An interval spans consecutive animation callback entries, including the wait after the last draw. Count all intervals, including stalls. Use the median and nearest-rank p95. Draw calls and triangles include shadows, mirrors and the lens pass. Async GPU timing is optional because queries can affect driver scheduling. Read queries only after sampling, discard disjoint or incomplete batches and take screenshots outside the loop. Driver elapsed times can span queued work and exceed callback intervals. Use callback times for pacing.

## Measurements

Chrome 159.0.8154.58, Three.js 0.187, WebGL 2 via ANGLE Metal on Apple M3. Both builds used HDR. Desktop was 1280 × 720 at DPR 1 with 4× MSAA. Phone emulation used coarse touch, 844 × 390 CSS pixels at DPR 2, capped at 1644 × 760 with 2× MSAA. The phone layout ran on the same M3. Physical mobile GPUs and software rendering remain unverified.

### Normal pacing

Each row compares reference → candidate across twelve alternating pairs, 864 measured intervals per build per case, without timer queries. The calls and submitted triangles matched frame by frame. Submission time includes any driver blocking.

| Layout and field |     Median ms |      p95 ms | Over 20 ms | Over 33⅓ ms | Median submission ms | Mean calls |
| ---------------- | ------------: | ----------: | ---------: | ----------: | -------------------: | ---------: |
| Desktop solo     | 18.80 → 17.10 | 29.4 → 31.3 |  361 → 188 |      9 → 25 |            3.3 → 2.9 |     205.15 |
| Desktop eight    | 21.05 → 17.70 | 32.4 → 28.6 |  520 → 250 |     32 → 13 |            4.0 → 3.3 |     465.15 |
| Phone solo       | 19.10 → 16.80 | 30.7 → 28.0 |  336 → 119 |     18 → 12 |            3.1 → 3.0 |     198.56 |
| Phone eight      | 20.90 → 17.10 | 30.7 → 28.0 |  523 → 176 |     18 → 11 |            4.1 → 2.9 |     453.81 |

The eight-car median improved in 10 of 12 desktop pairs and all 12 phone-layout pairs. Both layouts had fewer frames over 20 ms in 11 of 12 grid pairs. Solo medians improved in 7 desktop pairs (one tie) and 10 phone pairs. The slower desktop solo tail matters. One candidate block accounted for 17 of its 25 frames over 33⅓ ms. All samples are retained. This supports an improvement for the field at unchanged quality, with no guarantee of sustained 60 fps or a better desktop solo tail.

### Diagnostic series

Two sets of six alternating pairs with driver timing enabled also preserved all per-frame draw and triangle counts. Each row pools 864 frames per build. Timings varied with host load. The desktop solo median improved in only 6 of 12 pairs and the pooled p95 rose on desktop. The eight-car median improved in 10 of 12 desktop pairs and 11 of 12 phone-layout pairs. Phone solo improved in 10 of 12. Repeat the diagnostic command with a separate output directory to collect the second set.

| Layout and field |     Median ms |      p95 ms | Over 20 ms | Over 33⅓ ms | Driver median ms |
| ---------------- | ------------: | ----------: | ---------: | ----------: | ---------------: |
| Desktop solo     | 18.55 → 19.05 | 32.5 → 35.9 |  378 → 397 |     37 → 64 |    43.26 → 48.41 |
| Desktop eight    | 23.80 → 21.35 | 35.8 → 38.1 |  581 → 489 |     84 → 82 |    58.43 → 54.72 |
| Phone solo       | 21.50 → 17.50 | 31.8 → 29.2 |  528 → 292 |     23 → 14 |    55.50 → 41.01 |
| Phone eight      | 22.35 → 17.70 | 33.9 → 27.8 |  625 → 233 |      50 → 3 |    61.67 → 46.06 |

### Startup and fidelity

- Time `makeScene` separately from the first menu and first eight-car grid. Observe completion on the first animation callback after a GPU fence signals. This excludes navigation and module loading. The first menu consistently went from four canvas dimension writes to two. The first grid went from four to zero. Without timer queries, scene setup / menu / grid took 820.7 / 220.4 / 117.5 ms before and 818.7 / 171.5 / 98.1 ms after on desktop. The phone layout recorded 2100.8 / 270.6 / 151.0 ms before and 1193.2 / 271.4 / 134.3 ms after. These are single observations. Another phone run had the opposite setup result (947.1 → 2134.5 ms). No load-speed claim.
- Compared 32 matched HDR still and rotation pairs. The largest RGB channel difference in those decoded captures was 3/255. The 48 moving solo and grid pairs differed by at most 4/255. Inspected the grid lights, car paint, tyres, shadows, glass, mirrors, braking boards, turn, impact debris, service crew, portrait HUD and both sides of the experimental cell boundaries. Over four orientations, texture counts stayed at 59 on desktop and 56 in phone emulation. Static clearance found zero clashes across 1,092,999 desktop and 1,044,779 phone vertices on each build.
- Masking the float color attachment extension on the same adapter exercised direct WebGL rendering. An early comparison exposed a different temporary font on the wheel. The static capture now loads Barlow Condensed before painting the instruments, outside the timed replay. All 12 final direct WebGL pairs matched pixel for pixel, with texture counts stable at 54 and 52 during rotation. This checks a fallback path on capable hardware.

## Regression checks

- All 71 Node tests passed, including four new checks for capped density, rotation, buffer reuse, draw order and frame statistics. The production build and all 27 asset checks passed.
- Chrome gameplay, garage inspection, mobile WebKit emulation, audio, 22 liveries across 88 views, keyboard and touch pit stops, crash and reconnect checks passed. The first driving run missed a simulated controller release between consecutive mirror toggles. The existing `CAPTURE=1 npm run test:driving` mode gives the sampler a frame between presses and passed every assertion, including damage, repair and rejoining. Keep the release-frame wait from the newer driving test during integration.
- Two clients completed a one-lap race with zero resets and identical classification and rematch data. Eight clients also agreed on the finish and rematch after one forced disconnect and seat return.
- Both optional network race modes passed. The eight-driver clean lap rejected the ninth connection and needed zero resets. The three-lap pit race had matching pit logs, fresh tyres at release, no exit penalty and zero resets. Both runs returned every client to the same rematch room.
