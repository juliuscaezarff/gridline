# L13 · Intermediate corner stability

## Request and diagnosis

The driver still reported spins in ordinary Intermediate turns on both keyboard and controller after the powered-exit change. No turn phase or telemetry was available. I tested braking, coasting and acceleration, including the transitions between them. I included touch because all three devices feed the same simulation.

At public base `98c1803`, start a fresh, balanced car in Turn 6 at 1850 m, centred, 135 km/h. Over 14 ticks at 60 Hz build right steering to 0.8, hold through tick 69 and unwind by tick 80. Apply 60% brake for 45 ticks and full gas from tick 53. The body already points 6.7° away from its travel direction at tick 45. At tick 116 the difference is 84.8° and the nose is 109.1° from the road direction. All four tyres are still on asphalt. One tick later the front left reaches the kerb. Both longitudinal wheelspin and lock-up are zero.

Under combined cornering and deceleration the rear can slide sideways while the wheels keep rolling. As the rear passes peak lateral grip, the front can keep rotating the car faster than the direction of travel changes. Releasing the wheel or applying power can be too late. Limiting rear drive cannot catch a spin with the accelerator released.

## Decision

Apply a yaw damper in the shared physics step for Intermediate humans only. Body slip is travel direction minus heading. When rotation and slip have opposite signs, rotation pushes the nose farther away from the direction of travel. In that case, reduce the rotation rate smoothly. Rotation back towards the direction of travel passes through. Multiplying by a positive decay factor can neither start a turn nor reverse it.

- Allow 0.065 rad (3.7°) of body slip through 30 m/s, rising linearly to 0.115 rad (6.6°) by 45 m/s. A first version acting as soon as the rear tyres scrubbed cost four clean keyboard laps, particularly in fast sweepers. The higher allowance keeps useful cornering there.
- Ramp the decay rate from zero to 16/s across the next 0.08 rad of outward slip. Keep the existing blend to low-speed steering and leave impact response alone. This is a game stability assist, without simulated extra wheel braking.
- Keep the player's steering rack, pedals and shift commands. No target line, road direction, automatic slowing, throttle command, grip change or change to tyre feedback. Automatic pit driving returns before this code. Beginner, Hard, bots and wrecks bypass it. No option, saved state or packet field changed.
- To reverse, remove the Intermediate block following Beginner stability in `src/sim/sim.js` and revert its guidance and tests. No migration is needed.

## Whole turns

Run `node --test tests/unit/stability.test.js`. The fixed controls include release, reapplication and driving beyond the bend. The comparison uses the same key holds or stick and pedal commands on the public base. Rotation integrates signed yaw through the whole run. Heading error is relative to the road. A slide that settles facing backwards still fails.

The table gives base → changed peaks and signed rotation in degrees. Recovery is measured from the last steering release until yaw stays below 0.1 rad/s and body slip below 2°. All eight changed runs kept four tyres on asphalt, advanced every tick and ended with less than 5° heading error. None of the base runs made a controlled exit.

| Turn and action                              | Slip        | Heading error | Rotation   | Recovery | Exit km/h |
| -------------------------------------------- | ----------- | ------------- | ---------- | -------- | --------- |
| 6 · keys, full brake, release and turn again | 90 → 5.25   | 179.6 → 9.1   | 246 → 75   | 0.28 s   | 196       |
| 12 · keys, overlap gas and brake             | 77.7 → 4.49 | 122.4 → 11.3  | −188 → −66 | 0.30 s   | 176       |
| 6 · keys, lift and accelerate while turning  | 90 → 7.61   | 179.3 → 9.2   | 289 → 71   | 0.30 s   | 206       |
| 12 · keys, lift and accelerate after release | 90 → 6.17   | 175.9 → 7.7   | −228 → −66 | 0.38 s   | 179       |
| 7 · direct arrow, 55% brake                  | 90 → 5.00   | 149.6 → 10.5  | 160 → 65   | 0.22 s   | 155       |
| 12 · direct arrow, coast                     | 90 → 5.51   | 163.4 → 10.2  | −203 → −62 | 0.27 s   | 191       |
| 8 · stick, hard brake                        | 81.0 → 4.48 | 123.8 → 7.0   | 186 → 63   | 0.18 s   | 168       |
| 12 · stick, lift and reapply gas             | 90 → 6.58   | 179.3 → 5.1   | −259 → −67 | 0.18 s   | 195       |

The Turn 7 impact disappeared. In Turn 6 peak yaw fell from 2.48 to 0.82 rad/s, with 0.98 peak lock-up still reported. In the separate 135 km/h example, slip peaked at 5.43°. Just releasing the wheel still took the car across the inside edge. Steering left for half a second from tick 80, then turning right again from tick 130 through 210, kept the car on asphalt and produced a 169 km/h exit. The same correction on the base reached 87.4° slip and ended facing backwards.

In the Turn 9 hairpin, a stick driver entered at 101.7 km/h, braked at 60% for 44 ticks and took power from tick 56. From tick 83 the same reference driver took over for both runs. Slip fell from 21.6° to 7.6° while the car still turned 140° left and exited at 129 km/h.

## Wider checks

These local comparisons use scripted inputs. They measure selected failure cases and do not estimate how often a player spins.

- **5,976 fixed holds** over 2.5 seconds. Turn in for 70 ticks at 350, 462, 1587, 1850, 2275 and 2388 m in turns 1, 2, 5, 6, 7 and 8. Use 90%, 100%, 110% and 120% of 78, 70, 135, 135, 90 and 90 km/h respectively. Vary steering amount, braking duration and delay before power. Cases over 15° of body slip before leaving asphalt fell from 1,061 to zero. Track departures fell from 2,626 to 2,217 and impacts from 178 to 66. One new departure replaced a 90° slide. Many deliberately long holds or early releases still miss the bend.
- **3,960 turn entries** across all 15 bends, including all three key profiles, stick and direct arrows, braking, lift, coast, reversals, taps, pedal overlap and power. The first 83 ticks used preset controls, then the same reference driver tried to finish the bend. Three approach speeds and four combinations of setup, brake bias, gearbox and wear were used. Before a departure or impact, cases exceeding 12° of body slip at 17 m/s or more fell from 1,248 to zero. Of those, 1,082 were still entirely on asphalt. Peak slip was 90° → 11.05°. The 8/s damping ceiling initially left seven fast cases over 12°. Doubling the ceiling while preserving the initial slope caught those too.
- The same 3,960 trials counted 828 → 1,385 forward completions at least 15 m past the bend, without impact or departure and within 20° of the road heading. Of the 43 lost completions, 41 had slid over 30° on the base. Two worn high-downforce cars now went wide with direct arrows under full braking. Impacts fell from 657 to 574. A late or excessive input can still exceed the available cornering grip.
- **By device.** In 1,620 keyboard entries, slides above 12° fell from 300 to zero and forward completions rose from 321 to 453. In 1,260 stick entries the same counts changed from 411 to zero and 266 to 454. In 1,080 direct arrow entries they changed from 537 to zero and 241 to 478. On the base, 165 keyboard and 168 stick attempts went backwards. None did after the change.
- **Full laps.** At two reference paces on three setups, all 55 previously clean runs in 72 scripted keyboard attempts stayed clean. Mean lap time on those runs was 122.172 → 122.177 s, with mean speed in bends above 0.01 m⁻¹ unchanged at 90.59 km/h. All 72 analog runs still finished cleanly across practice, races, qualifying and both gearboxes. On another 216 slower-sampled keyboard attempts and 144 analog attempts including delayed responses, clean completions were 37 → 37 and 84 → 103 respectively. Of 504 attempts, keyboard laps with over 12° body slip above 17 m/s before departure or contact fell from three to zero and stick laps from 42 to zero. No previously clean lap was lost.
- **Isolation.** Nine groups of 90 paired runs matched the base tick for tick. These covered Beginner, Hard, bots, wrecks, active impact response, automatic pit driving, no session, straight driving and gentle steering. The six-tick replay windows in the regression cover the brake, lift and direction changes of the steering rack in all three session types. They check packet immutability as well as the simulated pose and pedals.

## Verification

All eight new unit tests fail on both the original public base and its successor `ef52bb2`, which includes [Beginner steering](domain-and-layout-L14.md). Repeating the 5,976 holds, 3,960 entries and 504 lap attempts after integrating that change gave identical Intermediate measurements. The paired isolation checks also passed against the new base.

The delayed-input regression samples the test driver every 100 ms at Intermediate reference pace and every 50 ms at the faster reference pace. Both human seats stay on Intermediate. With one sample of reaction delay, both base runs exceed 45° of slip on asphalt in Turn 5. The changed laps finish on asphalt in 127.550 and 118.685 s.

- `npm test` passed all 254 tests and `npm run build` passed. A focused group of 45 tests included the Beginner coasting comparison, deliberate barrier contact, six overtakes and all six clean stick and keyboard laps alongside these regressions.
- A local Intermediate race with two WebSocket clients and six AI cars finished with identical results and rematch rooms, valid laps, no penalties and no resets. Both clients in a separate crash test confirmed the same damage and repair.
- The difficulty, public guide, input mode, driving, gamepad and pit stop checks passed in Chrome. They included manual shifts, controller triggers, a crash and repair, touch pedals, automatic pit handover on all three levels, and the revised explanation in solo and multiplayer. The first input mode run timed out waiting for launch speed. An unchanged rerun passed.
- Two local Chrome qualifying runs used keyboard events and a simulated standard gamepad. Both linked the right and left through Turns 1 and 2 and passed 555 m on asphalt with no hits, browser warnings or errors. After integrating the Beginner change, peak slip was 4.60° and 3.99° respectively. In 382 three-tick comparisons, replay of recorded inputs differed from the rounded server position by at most 0.4 mm.
- Two WebSocket qualifying runs paired a keyboard driver with a delayed stick driver through Turn 6. The clients agreed on car state in all 1,822 paired snapshots. Replaying 3,710 three-tick windows from rounded packets gave maximum position and yaw rate differences of 4.4 mm and 0.134 rad/s. In the 22 windows where damping changed yaw rate by over 0.001 rad/s, the maximum yaw rate error was under 0.00017 rad/s. An earlier run at the faster pace stayed on track but exceeded the probe's 30° road heading limit at 30.4°. A rerun with the same driver and limits peaked at 29.4°. The standard pace run peaked at 21.7° across the two cars.

Independent review caught a one-tick discrepancy. The tyre forces sample the surface before the car moves. The tests now also check every contact patch after movement. A shorter Turn 12 hold of 85 ticks followed by release passes the old checks at tick 227, but the front right is already on the kerb. The new check catches it. The asphalt counts above use the updated measurement.

These checks used local servers, scripted drivers, a simulated controller and emulated touch. No physical devices or production rooms were tested. The driver still has to slow down and unwind the steering. With both the faster pace and a 100 ms reaction delay, one lap still ran wide in Turn 6 even though peak slip stayed below 10°.
