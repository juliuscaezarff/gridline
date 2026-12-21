# L2 · One-lap qualifying

## Goal

Let a solo driver or private-room host choose one flying lap before a race. The authoritative times must place the same drivers and setups into fresh cars on the actual grid. No skipping or restarting qualifying. Keep the existing quick race and both practice sessions available.

## Plan

1. Keep a single simulation for the browser and server. Add an isolated rolling approach, one measured lap, a short grid reveal and the normal competitive start.
2. Separate room ownership from car order. Bind controls, reconnects and rematches to the driver's original identity and reject stale qualifying input.
3. Show the choice, rules, crossings, remaining time, classification and race position on desktop and touch.
4. Prove actual grid coordinates, start and classification in simulation, synchronized clients and Playwright. Run regression tests and a production build before handoff.

## Assumptions and reversals

- Use the existing solo P4 and room entry order to resolve equal milliseconds and all no-times, after valid times. This preserves the old grid as the fallback. Change `qualifyingOrder` in `src/qualifying.js` and its tests to use a different seed.
- Start together 400 m before the line at 216 km/h. All drivers get the same clean air and initial conditions. All eight AI starting slots completed a clean simulated lap in about 112–115 seconds in a baseline probe. A three-minute session and 20 seconds stationary or disconnected allow recovery while bounding the wait. Adjust `flyingStart`, `SESSION_SECONDS` and `IDLE_SECONDS` in `src/qualifying.js` and the gameplay documentation to retune them.
- A cut, recovery or pit entry invalidates the whole attempt, including the approach. Finish the lap or time out. The racing car, penalties, personal-best logic and five lights begin afresh. Change the validity rules in `src/race.js` and the setup copy in `src/interface.js` to relax them.
- Use an automatic seven-second grid reveal. This lets drivers read their place without another vote or an idle-player block. Adjust `LINEUP_SECONDS` in `src/qualifying.js` to change the delay.
- Preserve the existing seat reservation and host succession policy. Freeze an absent qualifier while the shared session continues, so a replacement computer cannot earn pole for a disconnected driver. Restore normal AI takeover for the race. Change the qualifying branch of `server.js` leave/resume and the `absent` check in `src/race.js` to change this policy.

## Integration

The race options accept `{ qualifying, difficulty }`. The same `botInput` path receives the difficulty in both sessions. Combine the independent menu and room difficulty settings with these options. Complete or skip any tutorial before calling `solo` in `src/main.js` so it never consumes the lap clock. Preserve focus handling for the `qualifying-off` and `qualifying-one` buttons. The pause menu has no restart in the qualifying or lineup phase.

## Needs a decision

None outstanding. The user chose exactly one flying lap. For timing ties the alternatives are order of crossing or original grid order. The recommendation and interim implementation use original grid order so network delays cannot decide a tie.

## Verification

- `npm test` passed 76 checks, including timing interpolation, a clean simulated driver moving from P4 to pole, a recovery dropping the same entry to P8, ties, missing times, a final-tick cut, a pit entry, damage, timed repairs, penalties and host-only rematches. A network test covers a disconnect during qualifying.
- `npm run build` passed. `npm run test:assets` matched all 27 assets. `npm run test:browser` passed the existing desktop and touch paths.
- `npm run test:reconnect` passed in Chrome. A grid reconnect and a second reconnect after a crash retained the seat, distance, damage and jump penalty. The timed repair and deliberate exit worked.
- The solo Playwright run checked that Off opens the P4 grid, both practice modes start directly, and a player with an invalid attempt takes P8 behind seven valid laps. A held simulated R2 did not incur a jump penalty.
- The room Playwright run compared full snapshots on a desktop and an emulated touch phone. A third client drove a valid 2:00.107 and took P1. The host's invalid lap put them P2, and the phone's missing time put it P3. Their longitudinal grid positions of −5, −12 and −19 m advanced to −2.4795, −9.5848 and −16.5848 m at tick 62. All three cars were moving without penalties. Both browsers reacted independently to the visible GO. The test keeps the original one-second sampling point and checks that every driver moved from their own slot.
- `npm run test:qualifying-race` passed with two synchronized network clients. The guest's 1:58.939 took P1 at (−5, −2.65) m and the host's invalid lap took P2 at (−12, 2.65) m. After a host reconnect and all five lights, their distances advanced to 30.4987 m and −8.8604 m. Official times were 2:06.962 and 2:12.717, including five seconds for the host's deliberate jump. Both cars set clean race laps. The returning host kept the original manual gearbox and rematch controls. Switching qualifying off restored the original grid.
- One earlier run under heavy concurrent rendering hit a barrier near 4,131 m. With the same driving logic and an isolated server, the guest crossed that station at about 232 km/h within 20 cm of the centreline. The five surrounding snapshots arrived 44–56 ms apart. A 20 Hz simulation replay also finished cleanly. Interrupting input for 3.5 seconds at 3,967 m after Turn 14 reproduced a nearby impact at 4,119 m. The original incident lacked a packet trace, so its exact cause remains unconfirmed. No change to the course or handling was warranted.
