# L3 · Track Day driving and timing

## Goal and plan

Run one deterministic 60 Hz simulation for road practice and room races. Reuse Sepang's surveyed centreline, slopes, surfaces and walls. Drive the four stock cars through complete laps with controls alone, verify the timing and contact rules, then repeat with serialized state. Keep every Formula entry and module unchanged.

## Decisions and reversible assumptions

- `src/trackday/race.js` starts races at −180 ticks. Everyone stays parked through tick zero. The first forward crossing starts lap 1. Each further 5,543 m crossing uses a fractional tick for timing. Practice starts at zero and never ends. Finishers sort by elapsed time, then running cars and DNFs by distance within each group. A reset stops and aligns the car on its side of the road, keeps all clocks and distance, and suspends contact for 1.5 s.
- A connected idle driver can hold up a rematch. Allow 600 s per scheduled lap in total and 180 s after the winner, whichever expires first. Mark remaining drivers DNF. These constants allow a slower learning lap. Adjust them and the countdown in `race.js` if shorter waits are preferred, and confirm the HUD with L4. No decision blocks integration.
- `src/trackday/driving.js` uses game estimates for acceleration, wheel power, drag, grip, low-speed turning radius and automatic ratios. The Venue shifts more quickly. Braking and steering share a fixed tyre grip budget. Equal mode uses the i20 tune and a common 4.00 × 1.76 m oriented body. Stock extends the Vitara to 4.34 m. Retune there after playtesting or comparison with L5 models. These figures are approximations, without manufacturer measurements or Formula downforce.
- To reverse just L3, revert this commit together with dependent L2/L4 imports when integrated. The only other files are this note, `tests/support/trackday-driver.js` and `tests/unit/trackday-{driving,race}.test.js`.

## Evidence

Node 24, `node --test --test-concurrency=1 tests/unit/{trackday-*,circuit,race}.test.js` passed 21/21. The test driver changes inputs every 100 ms. It stayed on asphalt, checked world travel within 2% of full distance and repeated every stock lap exactly from a fresh grid.

| Stock | Lap (s) | 0–100 km/h (s) | 100–0 km/h (m) |
| --- | ---: | ---: | ---: |
| i20 | 231.536 | 11.75 | 44.4 |
| Vitara | 229.125 | 10.87 | 48.3 |
| Xcent | 234.879 | 12.83 | 46.3 |
| Venue | 221.348 | 8.73 | 45.7 |

- Four separate lines in one race finished Venue 223.479 s, Vitara 230.216 s, i20 234.321 s, Xcent 237.520 s from GO. A replay round-tripping JSON at 20 Hz produced identical results. A temporary five-lap four-car run matched every snapshot over 69,451 ticks.
- Passed two practice laps, three laps with digital steering, five with analog, equal-mode identity, automatic shifts, barrier and car contact, reset, backwards recrossing, disconnect flags, same-tick order, timeouts and frozen results. The missed Turn 1 test initially retained 52% speed after two seconds. Increasing gravel resistance brought it to 47%. All four can steer out under power.
- L7 should check actual L2 disconnects, snapshots and rematch, L4 controls and L6 cabin, audio and model fit. Only the L1 interface was available here. No browser, device or live checks in this lane.
