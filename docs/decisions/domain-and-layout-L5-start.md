# Hard race starts

## Goal and plan

Remove the automatic lights-out launch after a clutch tap on Hard. Reproduce it on public main, use the same session rule in solo and online races, update the cues and guide, then compare browser input with server snapshots.

## Assumptions and decisions

- Keep a tap or a braked release as a completed clutch cycle. Requiring a powered clutch release would rule out one-finger starts. On Hard, drivers time the gas or brake release themselves. Beginner and Intermediate keep the hold. To restore it on Hard, revert the condition in `src/race/start.js`, its argument in `src/race/race.js` and the matching cues in `src/ui/interface.js`, instructions and tests.
- On a 320 × 568 screen, the lights covered the last timing row. The portrait rule in `src/ui/style.css` now reserves room above the lights. Restore the original 20% position if the timing board moves.
- Keep start timing on the server in rooms. Prediction already waits for confirmation. No protocol or saved setting changes are needed. No open decisions remain.

## Verification

- On `30c73c0`, two new regressions failed. A clutch-only step and a neutral step followed by full throttle from tick −310 left the Hard car parked through GO with a 0.000 s reaction and no penalty.
- With the fix, the first powered step moved the car and added five seconds once. Holding gas through GO kept the penalty. A launch during the variable fifth light also counted as early. Waiting 18 ticks after GO gave a legal 0.300 s reaction. Beginner and Intermediate retained their automatic hold.
- In a local Hard room, two Chrome clients agreed on both launches. The keyboard host jumped by 6.533 s and the emulated touch guest reacted in 0.383 s without a penalty. The guest's solo setting was Intermediate.
- A solo mouse start after GO recorded 0.633 s. Releasing the brake under power on red after restart cost five seconds. The cue cleared the timing board, pedals and speed display at seven emulated phone sizes from 320 × 568 to 414 × 896 in portrait and 568 × 320 to 740 × 360 in landscape.
- Prediction kept an unconfirmed car stationary, then matched the first confirmed movement, reaction and penalty. In local rooms with and without AI, a reconnect or cancellation after a tap disarmed the car. Fresh gas alone could not move it.
- The simulated controller rearmed after qualifying and restart. Selecting Restart with Cross did not stage the car. A fresh Cross tap followed by R2 on red moved it and cost five seconds.
- All 201 unit tests and the build passed. Local checks covered two-client browser play, simulated controller and input modes, reconnects, eight-seat rematch, difficulty, audio, the built guide and WebKit mobile emulation. No physical hardware or production rooms were used.
