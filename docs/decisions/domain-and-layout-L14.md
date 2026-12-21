# Beginner steering authority (L14)

## Goal and plan

Let the player turn as far as they ask, even into a wall. Reproduce the lost steering on public `98c1803`, remove input reductions and check handling, brakes, pits and replay in solo and online sessions. This supersedes the steering trim and blind full-lock lap in [L3](domain-and-layout-L3.md).

## Diagnosis and decision

The old assist looked ahead and behind, aimed inside the painted edges and kept only a tenth of the input beyond its target. At 35 m/s it reduced full left at 1,312 of 5,543 metre samples and full right at 1,784. At half input the counts were 1,037 and 1,308. All four counts are now zero.

Help only light steering into the local bend. Up to 30% extra fades quadratically to zero by 65% input. The addition peaks below 0.03 of full scale. A 0.20 command becomes about 0.229 in a tight bend, moving a coasting car at 15 m/s about 5 cm farther into Turns 1 and 2 in half a second. The boost fades at low speed and in a slide. Straight, opposite, firm and off-track inputs pass through. Zero stays zero.

Keep device mapping, physical rack, stability, [braking and traffic](domain-and-layout-L8.md), other levels, bots and network state unchanged. The driver can abort on the taper. [Auto pit](domain-and-layout-L12.md) still starts on crossing the speed line in the lane.

## Reproduction

Balanced car, centre, 126 km/h, matching gear, Standard key plus gas at 60 Hz for up to 150 ticks. Each left run previously stayed on track with all 126 full-lock commands below 0.25. The old right runs left the road late and missed the wall. Run `node --test tests/unit/steering-authority.test.js`.

| Start and direction | Old maximum offset | New maximum offset | New off-track tick | New impact tick |
| ------------------- | -----------------: | -----------------: | -----------------: | --------------: |
| 992 m left          |              4.6 m |             25.6 m |                 79 |             124 |
| 1392 m left         |              6.2 m |             23.8 m |                 79 |             117 |
| 2556 m left         |              5.2 m |             18.5 m |                 79 |             104 |
| 2734 m left         |              4.6 m |             15.0 m |                 82 |              94 |
| 1339 m right        |             14.4 m |             15.1 m |                 78 |              92 |
| 2435 m right        |             13.8 m |             16.8 m |                 79 |              96 |

## Test changes and evidence

- Check the full range every metre, including edges and near lock. All 36 holds across six stations, both directions, progressive keys, mapped stick and a 75% touch slide left the track and caused damage. Prediction covers a light boost and an untrimmed hold.
- Replace fixed 100% or 60% steering 0.3 s late with a driver who looks down a chosen lane every 150 ms and responds 50 ms later. Turn and unwind in 5% stick steps or tap Standard keys. Keep full power, with no manual brake, AI commands, racing line or recorded inputs. Retain the corners-only comparison with Intermediate and check separate lines through Turns 1 and 2.
- Use these controls for braking, replay, late P4 start, qualifying and restart, worn tyres, difficulty and the hairpin before the original pit approach. For passes, keep the lane changes and turn-in marks, then correct every 100 ms until the rival exits. All six passes met the original safety margins and braked 19.0–24.6 m later. All 24 Beginner cases in `tests/support/overtaking.mjs` passed.
- Balanced, high downforce and low drag laps took 126.619, 127.057 and 126.300 s on stick, and 128.363, 128.884 and 128.381 s on keys. A separate 120-lap sweep across all brake balances, wear up to 82% and aero damage up to 35% had no invalid laps or hits. The widest key run put the car centre 0.30 m over the paint with tyres still on track.
- Room, gamepad and reconnect drivers now react to live snapshots. In human-only qualifying both clients held opposite keys from 992.28 m at 35.21 m/s. Both left after 78 ticks, hitting left and right walls after 123 and 108 ticks. Chrome sent 39 mapped steering values at full trigger on a 127.059 s gamepad lap with zero hits. Two-client races with six AI matched results and rematches with zero resets, including a 123.996 s guest pole lap.

## Checks and limits

The production build, all 246 unit tests (including prediction, motion, online play and pits), full gamepad, both Beginner race variants and keyboard and touch pit practice passed locally. The two-browser weekend restored an offline qualifier and finished with matching results and zero penalties. Three browser checks needed a repeat. Reconnect timed out during driving, difficulty timed out waiting for restart lights and input modes saw full steering on a 100 ms tap. All passed with original assertions and timeouts. The repeated tap sent 0.200 and holding reached full lock.

## Assumptions and reversal

Drivers ease off steering as the road opens up. Sustained full lock can now run off the inside. Gain and fade are tuning choices. Set gain to zero for direct steering throughout, or revert the change with its drivers and copy for the previous handling. No migration or product decision is pending. These local checks use scripted inputs, simulated controllers and emulated touch. Physical feel and wide-area latency remain untested.
