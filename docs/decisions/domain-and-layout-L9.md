# L9 · Intermediate traction in powered turns

## Goal and plan

Reduce the rear sliding out on a basic turn or corner exit, especially with a held key. Keep the driver in charge of steering, braking and shifts.

1. Reproduce the complaint on public main `9044149`. Separate rear slip angle from longitudinal wheelspin, brake lock and front scrub.
2. Measure drive and load at both rears. Compare torque limits through turn-in, power application and unwind.
3. Exercise the shared physics in practice, racing, qualifying and replay. Check a whole lap, other difficulties, browser controls and a local room.

## Diagnosis and decisions

The old per-tyre limit already prevented longitudinal spin. In a turn the outside rear takes more vertical load, allowing more drive than the inside rear. The difference rotates the car further into the turn. There was a second problem beyond the peak of `tyre(slip)`. As side force fell, the limiter treated the drop as spare grip. In the Turn 6 keyboard run, outside drive rose from 2.16 to 3.77 m/s² between ticks 65 and 90 as rear slip climbed from 6.06° to 10.55°. Simply asking for less throttle could make the slide worse.

- **Control drive only.** For an Intermediate human, progressively lower the loaded rear wheel's existing drive ceiling towards the inside/outside load ratio. For a fractional load gain `g`, this ratio is `(1 − g) / (1 + g)`. Each tyre retains its own surface, damage, heat, wear and combined-force limits. Nothing transfers extra power to the other wheel. No new grip, brake pressure, steering correction or direct change to yaw.
- **Leave room to turn before saturation.** A smooth ramp from 40% to 55% of peak rear slip angle (about 2.4° to 3.3°) leaves gentle turns alone and builds a reserve before the model's 72% scrub threshold. Waiting until 70% for full effect let three previously clean laps run wide in the keyboard comparison below. The same curve releases the limit as the rear straightens. After peak slip, hold the lateral reservation at its peak. The physical lateral force still falls and genuine slides remain audible and visible.
- **Use the same inputs and simulation everywhere.** No extra setting, car state, clock or packet field. Solo play, the server and prediction all use `step`. Beginner retains its existing drive and ABS calculation. Hard, bots and wrecked cars bypass the new calculation.

These tuning choices assume the reported sensation includes lateral breakaway. No personal driving trace was available. The driver must still slow for the bend and unwind the steering. Too much lock can scrub the front tyres, and entering too fast or too late can still put the car wide. Hard braking can still lock a tyre. To retune, change the ramp in `rearDriveShare`. To reverse, remove that helper and restore the original `requested`-based limit in `forces`. No migration or open product decision.

## Measurements

The new [regressions](../../tests/unit/traction.test.js) run at 60 Hz. Five fail on the public base. The moderate 75% stick, 45% trigger and paddle test passes on both and matches an unassisted car at every tick. All figures below compare the public base with the change.

### Held keyboard steering

From the centre of the asphalt, hold the turn key for 90 ticks and add the accelerator from tick 15. Both use the standard keyboard ramps. Rear angle uses the direction of travel at the rear axle, 1.656 m behind the centre of mass. Yaw is the peak absolute rate. All four signed wheel slips, spin and lock were zero throughout. Both versions stayed on asphalt without contact.

| Turn | Start (m, km/h) | Peak rear (°) | Peak body (°) | Yaw (rad/s) | Peak skid   | End km/h      | End offset (m) |
| ---- | --------------- | ------------- | ------------- | ----------- | ----------- | ------------- | -------------- |
| 1 R  | 353, 65         | 5.94 → 4.14   | 1.72 → 1.72   | 0.98 → 0.93 | 0.51 → 0.28 | 72.6 → 72.9   | +2.80 → +2.67  |
| 2 L  | 478, 56         | 5.46 → 4.02   | 4.30 → 4.30   | 1.07 → 1.07 | 0.41 → 0.25 | 68.3 → 68.2   | +0.17 → +0.24  |
| 5 L  | 1587, 115       | 8.69 → 4.33   | 6.45 → 2.57   | 0.81 → 0.65 | 0.87 → 0.24 | 122.1 → 123.1 | −3.14 → −2.88  |
| 6 R  | 1850, 115       | 10.55 → 4.57  | 8.01 → 2.72   | 0.90 → 0.66 | 1.00 → 0.28 | 119.7 → 119.7 | +3.34 → +3.13  |
| 7 R  | 2275, 72        | 6.90 → 4.27   | 2.83 → 1.16   | 0.94 → 0.88 | 0.65 → 0.30 | 77.4 → 78.1   | −1.25 → −1.38  |
| 8 R  | 2388, 76        | 7.48 → 4.33   | 3.61 → 0.92   | 0.92 → 0.85 | 0.74 → 0.31 | 80.7 → 81.3   | +0.74 → +0.60  |

Peak rear angle fell 26–57%. End speed changed by −0.09 to +1.02 km/h. The front still reached 5.86–6.23° on held lock. Skid includes that front scrub. In Turns 1 and 2 the largest body angles occurred on ticks 25 and 26, before rear slip reached the new threshold.

### Trigger and unwind

Brake at 68% for 0.4 s. Turn in over 16 ticks using `steeringAxis`, apply power at 0.7 s, then centre the stick from 1.6 s while opening the trigger fully. Read exit speed at 2.5 s. These traces stayed on asphalt without spin, lock or impact.

| Full stick | Rear ° at 60% | Exit km/h    | Rear ° at full trigger | Exit km/h     |
| ---------- | ------------- | ------------ | ---------------------- | ------------- |
| Turn 1     | 5.68 → 4.11   | 97.8 → 99.7  | 5.41 → 4.02            | 101.4 → 102.9 |
| Turn 2     | 5.24 → 3.99   | 92.7 → 93.3  | 5.17 → 3.93            | 95.5 → 96.1   |
| Turn 7     | 7.08 → 4.38   | 94.7 → 99.5  | 6.33 → 4.24            | 99.1 → 102.9  |
| Turn 8     | 7.92 → 4.46   | 93.9 → 100.6 | 6.80 → 4.31            | 99.1 → 104.1  |

With 60% trigger at Turn 8, the sum of both rear drive forces per unit mass rose steadily from 3.09 to 11.49 m/s² between ticks 100 and 125 as the driver unwound the steering. With wear 0.7 and heat 0.6, the same run improved from 8.46° to 4.76° and from 85.2 to 93.3 km/h.

From the same existing slide in either direction at 105 km/h, 60% and full power both settled below 2° by 0.45 s. On the base the 60% run was still at 2.73° after 0.75 s. Six predicted ticks matched the authoritative race and qualifying states with the packet unchanged.

## Verification

- `npm test` passed 207 tests. The focused run passed 116, including difficulty, handling, starts, motion, online play, qualifying and prediction. `npm run build`, Prettier on changed files and `git diff --check` passed.
- A full standing lap in an Intermediate human seat used keyboard holds derived from the reference driver every 50 ms, including digital accelerator on the grid. Peak powered rear slip fell from 5.55° to 4.51°. Time above 4.33° under power fell from 0.60 to 0.10 s. Lap time was 125.699 → 125.337 s. At a faster reference pace, peak rear slip rose from 4.99° to 5.24° but time above 4.33° fell from 0.72 to 0.22 s. Lap time was 119.028 → 118.639 s. Both finished without invalidation, contact or penalty.
- A local set of 72 scripted keyboard laps varied the two reference paces, all three setups, 2–4 ticks between key decisions, normal or 20% higher steering targets and accelerator thresholds of 5% or 15%. Clean finishes rose from 46 to 55. All 46 previously clean laps stayed clean, with total powered time above 4.33° down from 24.32 to 10.15 s and mean lap time from 122.17 to 122.16 s. Four runs hit a barrier on the base, none with the change. Seventeen still crossed track limits.
- All 72 simulated controller laps stayed valid with zero hits, spin or off-track ticks on both versions. These covered practice, qualifying and races, both reference paces and gearboxes, three setups and either normal or earlier power. Total powered time above 4.33° fell from 22.23 to 19.27 s. Average lap time changed from 119.567 to 119.609 s.
- A local sweep across all 15 turns, three setups, five biases, both gearboxes and three stick positions yielded zero spin in 1,350 full-power cases. Against the same base, 72 straight acceleration traces, 180 coasting or braking traces and 864 Beginner, Hard, bot and unassisted traces produced identical final car states.
- A wider 936-run comparison combined six bends, all three setups, both gearboxes, fresh and worn tyres, keyboard and analog inputs. All 713 cases with at least 5° peak rear slip on the base improved. Median reduction was 36.1%, with median peak yaw down 0.075 rad/s and median exit speed up 5.14 km/h for those cases. Across the full set, some lower-slip exits lost up to 1.63 km/h. Non-asphalt contact fell from 35 to four runs, with no new cases and no impacts.
- Eight extra 60% trigger traces started with one side on kerb or paint at Turns 1, 2, 7 and 8. Rear slip improved in each. Speed at 0.75 s was up to 1.1 km/h lower. Both versions stayed within track limits.
- `npm run test:gamepad`, `npm run test:driving` and `npm run test:input-modes` passed in Chrome using keyboard input, a simulated standard controller and emulated touch. `DIFFICULTY=intermediate npm run test:race` completed a local WebSocket race. Both clients agreed on all eight finishes and the rematch. No resets or penalties. No physical devices or production rooms were used.
- A separate local qualifying room with two scripted human seats agreed on 398 packets through Turn 2. One used ramped keys, the other a stick, 60% trigger and manual shifts. With the stick or key held into the exit from 497 to 518 m, peak rear slip under power was 4.09° for keyboard and 4.16° for stick. On 334 acknowledged three-tick windows per seat, 50 ms prediction differed by less than 2 mm in position and 0.001 rad/s in yaw under power. An offline replay with four-decimal wire rounding reproduced the same peak braking yaw error of 0.064 rad/s on both versions. No change to braking or the protocol.
