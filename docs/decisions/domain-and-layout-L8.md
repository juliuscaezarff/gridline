# Beginner braking and inside passes (L8)

## Goal

Keep automatic braking while allowing a driver to coast through mild corrections and brake later than a rival. Pull out early, straighten the car on the clear inside line and steer through the turn. Lift or brake sooner if the gap closes.

## Decision

This revises the braking part of [L3](domain-and-layout-L3.md). Human drivers inherited the AI's single-file corners and attack penalties. A rival 4.5 m to the side could trigger full braking.

- Use a separate human plan that considers both the road curvature and the racing line. A late turn can miss the ideal apex. Carry more speed through achievable bends, reserve grip for turning and allow firmer braking on straights. At full ABS, slowing from 216 to 95 km/h took 64–72 m across the three setups. Leave room for pedal response, wear and damage.
- Interpolate the target, ease off for small corrections and give a driver who already lifted more room to coast. Keep actual overspeed, pit entry and blocked lanes protected. The road markings preview the same full-power command. Live **Auto brake** overrides nearby markers. Hiding the line cannot change physics.
- Check width and relative motion. Account for a hard stop, a rival crossing the nose or the driver pulling clear. At racing speed, blend over the last half metre of lateral clearance. Reduce that margin at a crawl so a parked rival leaves room to pull away. Advance traffic along and across the road during replay. Qualifying stays isolated.
- Keep steering, pedal priority, launch, gears, contact, AI pace and the other levels unchanged.

## Measured against public `9044149`

Distances are metres before sustained turn-in at 305 m and 4813 m. The fixed-speed test samples every 0.5 m with full gas. Lift starts below 99% throttle and braking above 10% commanded pressure.

| Turn |    Speed | Previous lift / brake | New lift / brake | AI brake, five variants |
| ---- | -------: | --------------------: | ---------------: | ----------------------: |
| 1    | 216 km/h |           124.5 / 114 |          97 / 88 |             106.5–118.5 |
| 1    | 252 km/h |           157.5 / 147 |      121.5 / 113 |                 135–147 |
| 15   | 216 km/h |           127 / 116.5 |          99 / 90 |                 109–121 |
| 15   | 252 km/h |             159 / 150 |    123.5 / 114.5 |               136.5–150 |

In `tests/unit/overtaking.test.js` both cars accelerate from 198 km/h. The driver starts 10 m behind, moves inside and straightens. When the AI brakes the driver is still 10–11 m behind, within 5 km/h of the rival. These figures use actual brake pressure after smoothing.

| Scripted move            | Player brake, before → after | AI brake | Turn-in, before → after | Exit lead, before → after |
| ------------------------ | ---------------------------: | -------: | ----------------------: | ------------------------: |
| Turn 1, progressive keys |              135.5 → 110.5 m |  135.1 m |       90.4 → 104.7 km/h |           −20.5 → +28.9 m |
| Turn 15, stick           |              136.2 → 111.5 m |  130.5 m |        72.3 → 98.6 km/h |           −39.2 → +36.6 m |

All six timing variants clear the rival without contact, a cut, a trip off track, a reset or a penalty. From rest, the unimpeded driver braked 98 m before Turn 1 instead of 117 m, against 111–120 m for the AI. Braking later depends on arrival speed. On a long solo run to Turn 15 the player reached 308 km/h and braked 147 m out, close to the AI's 145–146 m at 250–267 km/h.

### Intervention in clean air

Practice from rest through the first timed lap, with full gas, no manual brake and steering 0.3 s late.

| Measure                                 |  Previous |       New |
| --------------------------------------- | --------: | --------: |
| Seconds above 4% commanded brake        |     43.85 |     36.70 |
| Entries into braking                    |        45 |        20 |
| Integrated pressure, full-brake seconds |     15.44 |     14.87 |
| Seconds at zero commanded throttle      |     45.48 |     44.62 |
| Turn 1 minimum                          | 57.1 km/h | 62.7 km/h |
| Timed lap                               |  133.84 s |  129.42 s |

Minimum speed rose in 13 of 15 turns. The linked Turns 7 and 8 kept more margin for a late steering input. Peak pressure rose from 58% to 74% in fast stops.

Replaying the previous lap's exact positions and speeds isolates the pedal change. At full gas the new assist asked for 5.32 full-brake seconds instead of 15.44. Across 269 matched bend samples up to 180 km/h, the number with zero braking rose from 189 to 250 under power and 262 while coasting. The 70 km/h and 140 km/h coasting examples at 365 m and 1870 m went from 76% and 53% brake to zero.

### Comparison with Intermediate

Run `node tests/support/overtaking.mjs` with each revision's sources and this script at the same path. Both levels use a balanced car, a same-level bot in slot 1, the same steering strategy and gaps of 6–16 m in 2 m steps. Start either 3.8 m inside at 216 km/h or directly behind at 198 km/h and move across. Beginner holds full gas. Intermediate brakes manually up to 93%, targets 70 km/h and feeds power back in. The script sweeps brake marks from 90 to 82 m.

Each cell gives clean inside passes out of six and the exit lead for a 10 m start gap. A pass requires over 5.2 m clear at exit.

| Approach                | Previous Beginner | New Beginner | Intermediate (brake mark) |
| ----------------------- | ----------------: | -----------: | ------------------------: |
| Turn 1, already inside  |        0, −27.5 m |   6, +26.7 m |         5, +17.4 m (84 m) |
| Turn 15, already inside |        0, −38.8 m |   6, +37.0 m |          2, +4.7 m (88 m) |
| Turn 1, moving out      |        0, −27.9 m |   6, +26.5 m |         5, +21.0 m (90 m) |
| Turn 15, moving out     |        0, −39.1 m |   6, +37.0 m |         6, +10.8 m (90 m) |

### Traffic and worn cars

A parked car 6 m ahead and 2.65 m across left 60 cm of space but initially prevented a restart. Scaling the extra margin with speed lets the driver clear it. An overlapping path still blocks departure. In 36 approaches to a stopped car across the lap line, the driver stopped 9.6–10.3 m away, measured between car centres.

The first damage adjustment also left the late driver overcorrecting before the final hairpin. Reducing how quickly the plan shifts to the conservative speeds kept the car on track in 60 practice runs. These cover three setups and five brake balances on fresh tyres, 82% worn tyres and two combinations of wear (45% or 65%) with 35% damage to one front flap, the rear wing and the floor. At 70% wear and 60% damage to those parts, this driver still ran off track in every setup on both builds.

## Assumptions, reversal and open decision

The driver chooses a clear line. A late move or too little stopping distance can still cause a crash. These are scripted local runs. Comfort on physical controls remains open for playtesting. Reverting this change restores the earlier assist and matching display logic. There is no saved-setting or protocol migration.
