# Beginner driving assistance

## Goal

Help a first-time driver slow down and turn automatically while keeping the accelerator, steering corrections and brake available. Apply Beginner to everyone in the session, including rooms without computer drivers. This updates the human handling decision in [Race difficulty](race-weekend-L5.md).

## Plan

1. Reproduce a missed braking point, a short steering tap and a full-throttle correction on grass.
2. Share the circuit's braking distances, racing line and traffic awareness with the driver aids. Apply them before the shared tyre model in solo play, on the server and during input replay.
3. Check complete laps, the qualifying grid, human-only rooms, controller navigation, touch input, pit entry and reconnects.

## Assumptions and reversals

- The host chooses one difficulty for the whole room. The game keeps the previous solo preference and Intermediate default. `src/interface.js` always exposes the host's choice, including on a full grid. `src/main.js` passes the solo choice to both practice modes.
- On Beginner, `src/sim.js` aims for 85% of the reference speed profile to leave grip for corrections. The value is independent of the computer drivers' pace. A held steering key selects a line across the road. Intermediate and Hard retain direct steering and braking. Remove the Beginner branch in `step` and its tyre force limits to return to unassisted driving.
- Anti-lock braking and traction control ease off at each tyre's grip limit. The driver must still launch, accelerate, shift in Manual and slow for their pit box. Hold right just after the final hairpin to take the pit entry. The assist helps line up with the lane and leaves the box choice to the driver.
- The existing start rules, timing, personal bests, contact, damage, track limits and pit penalties still apply. Driving assistance cannot guarantee a clear path through traffic.

## Verification

### Driving measurements

The 60 Hz practice check in `tests/beginner.test.js` holds only the accelerator with an automatic gearbox. Before the change the car left the track at 325.8 m and crashed. On Beginner it braked before Turn 1, turned right and then left, and completed the 5.543 km lap. These measurements use the default 56.3% front brake bias and count the first automatic brake application above 10% pressure.

| Setup | First brake after timing line | Speed at first brake | Minimum speed in Turn 1 | Valid lap |
| --- | ---: | ---: | ---: | ---: |
| Balanced | 198.4 m | 229.2 km/h | 58.6 km/h | 125.957 s |
| High downforce | 198.1 m | 228.3 km/h | 58.6 km/h | 126.159 s |
| Low drag | 197.0 m | 231.1 km/h | 58.6 km/h | 125.842 s |

- All 15 combinations of setup and brake bias completed practice without contact, track departures, wheelspin or lock-up. Full braking from 180 km/h stopped the balanced car in 71.8 m on Beginner and 82.1 m on Intermediate.
- All 22 additional driving simulations finished with zero off-track ticks and no penalties for the measured driver. The three five-lap starts from P4 included one light contact in the high-downforce car on lap one, at 441.8 m and 59.9 km/h. Neither car sustained damage. The ten delayed launches (0.1 to 3 s), three flying laps and two human-only starts had no contact for that driver.
- The four steering checks covered holding left, holding right, a brief right tap and steering through bends. Holding right took the pit entry deliberately. Continuing past the finish in practice confirmed a 76.5 km/h entry and a clean exit. A separate test steered and braked into the team box for service.
- In two- and eight-driver simulations with only human seats, every car braked, turned both ways and finished a valid lap on accelerator input alone after launch. This held for both a fresh accelerator press at green and a powered clutch release at green.
- An isolated comparison with the previous physics matched Intermediate and Hard car states sampled every half second for a scripted lap in each setup. Seven AI cars with a stationary human matched at one-second samples across 5,500 ticks at each difficulty.

### Production checks

The local production build passed on Node 24.22.0. All 101 tests in `npm test` passed, including steering corrections, manual shifts, grass recovery and the 150 ms traffic replay. Build with `npm run build`, serve with `PORT=5378 npm start` and set `URL=http://127.0.0.1:5378` for the following checks.

| Check | Observed result |
| --- | --- |
| `npm run test:difficulty` | Keyboard and touch selected all three levels. Touch practice showed Auto brake and Assists on. Host and guest settings matched with and without AI. Both drivers could exit with their solo preferences intact. |
| `npm run test:reconnect` | The returning host and guest each braked before Turn 1 and turned through Turns 1 and 2 on accelerator input alone with AI off. On Hard, reconnects preserved the jump penalty, damage and stopped position. |
| `FULL=1 npm run test:gamepad` | Holding only R2 in Chrome finished first in 127.687 s, with a 126.165 s timed lap, no penalty and no contact. The rematch kept Beginner. |
| `QUALIFY=1 DIFFICULTY=beginner npm run test:race` | With six AI drivers, the guest took pole in 123.348 s and the untimed host started eighth. Both clients agreed on the grid, all eight valid finishes and the rematch. Neither client reset. |

An additional Chrome host and seven WebSocket guests filled all eight seats with AI fill enabled. The host could still select Beginner. After clutch launches, all eight accelerated, braked automatically and steered through both opening corners without contact, damage or a penalty.

The browser checks used Chrome with emulated touch and a simulated standard gamepad. Physical phone and controller handling remain unverified.

### Integration notes

- Local input replay copies the automatic brake flag only when the predicted car supplies it. This keeps the original Intermediate and Hard car fields. An isolated check of the newer prediction code passed all 29 Beginner, prediction and motion tests. Keep its tick and packet timing arguments, append the snapshot as argument six, and measure traffic motion from the beginning of the full replay duration.
- These runs use the standing-start rules of this branch. When integrating mandatory clutch starts, update the launch prompts and standing-start fixtures together. After a clean clutch release, the accelerator alone should still carry the car through the corners. Practice and a rolling qualifying lap need no standing launch.

## Needs a decision

None for the local change.
