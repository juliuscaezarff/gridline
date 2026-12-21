# L6 · Watch the lights at race starts

## Goal

Remove the five 707 Hz red-light beeps and the 1088 Hz GO beep. Leave the visible lights, random wait, clutch, reaction timing and jump-start penalties alone. Add no replacement cue.

## Plan

1. Trace the signal from the race clock to Web Audio. Check for other sound sources and instructions about start sounds.
2. Measure both frequencies through a standing start with a corrected clock. Check that the regression fails on the original mixer.
3. Remove the start sound and its timing path, then run the unit suite, build and Chrome audio checks.

## Decisions and assumptions

- **Use the lights at every standing start.** The red beeps count down the sequence and the higher tone announces GO. Both help a driver time a launch. Solo and room races share one audio path across all difficulties, so `src/main.js` and `src/audio/audio.js` stop forwarding the race clock, and `src/audio/audio-graph.js` loses the start oscillator. To reverse this decision, restore the clock, lamp crossings and oscillator together and change the test expectations.
- **Keep the normal cockpit mix running.** Drivers still need to hear revs, nearby cars and the crowd on the grid. The pit release is a separate service acknowledgement. In `src/audio/audio.js` a flag marks the first update after creation or stop so the mixer opens and resets its event history on resume. To undo the flag change, restore the previous first-update check with its clock input.
- **Keep a simulated race clock in the regression only.** `tests/browser/audio.mjs` supplies the former fourth argument on the grid so the original mixer would still play the cues and fail the test. The production mixer ignores it. To drop the check against the original implementation, remove `data.gridTick` and the simulated clock from the renderer and keep the same measurement windows.

## Open decisions

None.

## Evidence

The only race-start oscillator was `light` in `src/audio/audio-graph.js`. The HUD and gantry still read the race clock. The tutorial has no separate audio trigger. The existing instructions already tell drivers to watch the lights.

The test renders stereo Web Audio offline in Chrome at 48 kHz. It holds the car at idle on the grid, rewinds the clock by 30 ticks at frame 296, crosses the fifth light again at 306, holds tick −1 from frame 341 through 359 and reaches GO at 360. It scans both channels in overlapping four-frame windows, measuring the strongest amplitude within 20 Hz of each former cue and the lowest stereo RMS level. Both bands must stay below 0.02 and the mix must stay above 0.01 RMS.

With the new test and the original production code from `edc256d`, `npm run test:audio` failed at the first red. The 707 Hz peaks were 0.10131, 0.09895, 0.10395, 0.10301 and 0.10179. The GO peak at 1088 Hz was 0.11788.

The same regression passed with the fix. Values below are rounded to five decimal places.

| Phase                       | Peak near 707 Hz | Peak near 1088 Hz | Minimum mix RMS |
| --------------------------- | ---------------: | ----------------: | --------------: |
| All five reds               |          0.01121 |           0.00634 |         0.03780 |
| Clock correction            |          0.00956 |           0.00517 |         0.04270 |
| Hold at −1                  |          0.01064 |           0.00601 |         0.04007 |
| GO and the next half second |          0.00854 |           0.00645 |         0.04313 |

Free revs with the clutch held measured 0.1327 RMS against 0.0432 at idle. The 1385 Hz pit release reached 0.05237. The engine, spatial, crowd, braking, surface, impact, pit, mute, stop and resume checks passed. The two runs agreed to four decimal places on all the other mix measurements.

On Node 24.22.0, `npm test` passed all 165 tests and `npm run build` succeeded. Tests included the variable hold, both gearboxes, all three difficulties, solo and human-only starts, reaction timing and penalties. The Chrome runs used `URL=http://127.0.0.1:5196 npm run test:audio` against a private development server. Vite reported its separate WebSocket port was occupied. The test imports modules over HTTP and renders audio offline. It simulates the clock correction and does not measure a live room or physical speakers.
