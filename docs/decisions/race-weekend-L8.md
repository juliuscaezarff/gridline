# Multiplayer motion under jitter

## Goal and plan

Keep steering responsive and both cars moving consistently when input acknowledgements arrive unevenly. Preserve the server's 60 Hz simulation, 20 Hz snapshots, race rules, results and reconnect deadlines.

1. Drive the same two-car scenario through two versions of the presenter. Compare every displayed frame with an independent record of the timed server positions.
2. Fix presentation errors. Exercise input edges, held and neutral controls, late packets, contact, interruption and grid changes with deterministic tests.
3. Verify a real two-client race, classification, rematch and reconnect separately on the built game.

## Findings and decisions

The replay origin was the acknowledged input's send time plus the number of server steps already driven with that input. A delayed outbound input could move this origin backward relative to the preceding snapshot. Even the car ahead would surge because the whole field shared the resulting travel time.

- `src/prediction.js` advances a previous time estimate by the actual tick difference. Packet receipt bounds that estimate. The new travel horizon can only shorten the ordinary acknowledged projection, which is still capped at 230 ms. The existing 180 ms cap on displayed tick advancement and fallback packet age stays in place. Negative ticks wait for confirmation.
- An early experiment shortened the control replay too. Under a step increase in outbound delay, a steering reversal could then land later. The selected version replays the full input window and interpolates only distance, lateral position and heading. It keeps the steering, gearing and grip response from replay. Opponents use the same bounded travel time even when a possible local barrier hit invalidates the local projected pose. Confirmed hits, damage, repairs and other discontinuities take precedence.
- Repeated draws hold the last view after 230 ms without a fresh packet, while transmission and transport recovery continue. Old paddle edges cannot replay as new ones. Clearing the history also clears the timing estimate and displayed packet. Input IDs continue increasing to prevent an earlier binding from matching a new input. The history stores continuous controls separately from paddle edges. Opponent projection copies only motion fields.
- `src/race-link.js` rejects a regressing tick in the same phase and a return to an already completed phase. Equal ticks still carry updates such as driver changes or the final light hold. A lobby or new socket clears the ordering check. No extra messages, server changes or production instrumentation.

## Offline comparison

The public reference is `3353495341e0883df264c227112b12b6c9fa3b4f`. Run from the repository root. The extraction changes only relative import locations. Replace the revision to compare a later release against the same simulation and events.

```sh
mkdir -p test-results
git show 3353495341e0883df264c227112b12b6c9fa3b4f:src/prediction.js | sed "s|from './|from '../src/|g" > test-results/before.mjs
MOTION_BASE=1 node --test --test-concurrency=1 tests/motion.test.js tests/prediction.test.js tests/race-link.test.js
```

`tests/motion.test.js` generates six seconds of driving per case. A rolling driver changes steering direction, lifts and brakes. The server controls a car ahead heading into Turn 1. The test samples controls on render frames with the client's 33 ms send interval, applies ordered input arrivals to the actual fixed-step race, records input IDs and hold counts, and rounds snapshots to four decimals. Both presenters get the same timestamped trace. The reference interpolates the two surrounding authoritative ticks in the horizontal world plane. Neither presenter sees a future tick.

Steady delivery uses 24 ms each way. Jitter uses repeating 17–99 ms upstream and 18–120 ms downstream delays before enforcing delivery order. Two adjacent broadcasts are skipped. The longest arrival gap is 143 ms. Uneven frame intervals range from 9 to 64 ms. All frames count, including startup before the first acknowledgement.

Position error is the distance from the timed reference. Velocity error is the change in that error vector divided by the actual frame interval. A spike exceeds 5 m/s of velocity error. The values below show the baseline followed by the change, with local and opponent results in separate columns.

| Jittered trace | Frames | Local p95 position (m) | Opponent p95 position (m) | Local p95 velocity error (m/s) | Opponent p95 velocity error (m/s) | Local spikes | Opponent spikes |
| -------------- | -----: | ---------------------: | ------------------------: | -----------------------------: | --------------------------------: | -----------: | --------------: |
| 60 Hz          |    360 |          1.830 → 1.235 |             1.892 → 1.457 |                 17.672 → 0.654 |                    15.368 → 3.031 |      73 → 12 |          64 → 5 |
| 120 Hz         |    720 |          1.854 → 1.233 |             1.932 → 1.469 |                 17.599 → 0.615 |                    15.662 → 2.902 |     148 → 23 |        138 → 11 |
| 15 Hz          |     90 |          2.376 → 1.236 |             2.437 → 1.408 |                 33.529 → 0.355 |                    16.082 → 2.393 |       26 → 2 |          26 → 1 |
| Uneven         |    273 |          1.903 → 0.248 |             2.014 → 0.439 |                 31.013 → 0.478 |                    27.810 → 2.513 |      113 → 7 |         114 → 6 |

On steady delivery the fixed-cadence results matched to rounding. With uneven frames the steady trace fell from 92 to 9 local spikes and 84 to 2 opponent spikes. At 60 Hz under jitter, p95 error in the relative position vector changed only slightly, from 0.309 to 0.306 m. The worst local startup velocity error remained 65.95 m/s at 60 Hz.

Across 2,886 paired frames, the replayed steering angle matched exactly on each frame and the travel horizon never exceeded the baseline on that frame. The longest observed horizon was 191.7 ms in both versions. In every comparison the displayed wheel began turning on the first sampled input frame. Time to 0.005 rad of steering stayed at 116.7, 91.7, 133.3 and 128 ms respectively. These are controlled simulation measurements. They cannot establish internet latency, browser frame time or physical input latency.

## Verification

- 24 targeted tests passed, including all eight comparisons. `tests/prediction.test.js` covers frozen snapshot arrays, delayed steering and shifts, neutral input, history eviction, interruption, damage, an absent driver and finish data. `tests/race-link.test.js` covers stale and repeated ticks, transport replacement, phase ordering and rematch.
- Eight additional focused checks passed for held throttle, short launch inputs, lights, penalty classification, grip, wing damage, manual shifting and service. The source of authority, wire format, handling and AI remain unchanged.
- `npm test` passed all 82 tests. `npm run build` succeeded and `npm run test:assets` verified all 27 local production files (5,490,500 bytes).
- `npm run test:race` used two WebSocket drivers against the local production server. Both completed one lap with zero resets. The clients agreed on the classification (119.4513 and 120.2439 seconds) and the rematch rooms. This exercises the server protocol separately from the rendering and motion tests.
- `npm run test:browser` exercised a desktop and an emulated touch phone in Chrome, including an invitation, a jump start, the required release and fresh launch, and orientation changes. The captured desktop showed the +5 s penalty at 0 km/h. The phone showed the opponent on track and the same penalty after the launch.
- `npm run test:reconnect` retained the same seat, damage, position and penalty across a grid interruption and another after a crash. The browser could request repair and leave without reconnecting.
- `npm run test:crash` confirmed that held throttle after an early start left the second car stationary until a release and fresh press. Only that driver received +5 s. Both clients agreed on the first driver's impact at 342 m, including broken suspension, a puncture, a lost front wing and floor damage. Both confirmed 19 s of repair with no distance gained.
- `npm run test:grid-rejoin` used eight WebSocket clients with the browser transport and input history. The third seat disconnected on the straight and returned once. All eight finished with valid best laps (125.0613–126.4617 s), matching identities, results and rematch rooms.

The live checks used Node 24.22.0 and the same local production build throughout. Run the real-time scripts individually against `npm start` after `npm run build`. No test deadlines were extended. These checks cover local sockets and emulated phone controls. Physical devices and internet routes remain unmeasured.

## Integration checks

The published qualifying release `afbc329` has the same prediction and transport sources as the reference. None of the changed files overlap its changes. Preserve phase-tagged inputs, the server's phase checks and the lineup input guard. Keep `bindDriver()` on resume and every phase transition to clear history, reset held controls and find the local driver by ID after reseeding. Continue to use the server's seat order for host authority. Exercise qualifying on and off, including a pole change and a held pedal through the grid reveal, on the combined release. This branch tests phase ordering using fixtures and does not contain that release.

## Assumptions and reversal

- Each received snapshot is parsed separately and treated as read-only. A continuous stream within the motion horizon supports advancing the estimate by server ticks. A longer interruption, lost acknowledgement or history clear discards that estimate. Revert the timing and hold logic in `src/prediction.js` to restore the prior per-acknowledgement presentation.
- A race never revisits a completed phase before another lobby or reconnection. Grid reseeding clears input history and rebinds the car by driver identity. If a future format repeats phases on the same socket, remove the phase guard in `src/race-link.js` or key it by the new session identity.
- The spike threshold distinguishes short visible corrections on this fast approach. Adjust the test metric and regenerate the table for a different scenario. This threshold has no effect on the game.
- The two production files and three test files named above are the complete implementation scope. No edits to the main loop, renderer, server, simulation, controls or shared project settings. Revert the motion commit and its accompanying tests together to undo the change.

No open product decision. The reversible choice was to keep the current transport and input cadence and correct client presentation locally.
