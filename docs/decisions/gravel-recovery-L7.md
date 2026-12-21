# Gravel recovery

## Goal and plan

Make it easier to drive back from the gravel while keeping a substantial cost for leaving the circuit. Measure a standing pull, a steered rejoin and a clean asphalt control on private base `14e345284ab0fa1dfa8a1d73101713652b9e8919`. Tune the per-wheel rolling load, then repeat the same inputs and check the shared session and prediction paths.

## Decision

Treat this as a surface property for every driver, session and difficulty. In `src/sim.js`, each wheel on gravel sheds up to one third of its rolling resistance while the driver accelerates. At maximum reduction the coefficient is 1.28, still above grass at 1.09. The existing low-speed ramp makes surface rolling resistance zero at rest.

The reduction scales with net engine demand up to 6 m/s². Its speed factor is `max(0, 1 − (v / 10)²)²` with `v` in m/s. This tapers smoothly to zero at 36 km/h. A 30% cut with a linear fade from 4 to 10 m/s gave 17.96 km/h at three seconds. The chosen curve gave 17.39 km/h and avoids sharp changes in slope at the ends of the fade. Gravel drag, tyre grip, wheelspin, damage and engine torque retain their original formulas.

The pedal check matters. The first trial used engine demand alone, which still reduced resistance briefly when the driver lifted or started braking because throttle decays over several frames. The final version requires positive accelerator input and a released brake as well. It adds no car or packet fields. The AI still requests its existing automatic recovery if already off track below 4 m/s.

## Measurements

Use Node 24 and `rtk proxy node --test tests/gravel.test.js`. To reproduce the reference, copy this test into an isolated archive of the base with its `package.json` and `src` directory. Its diagnostics print the three runs and rejoin times before the new acceptance checks fail. Each cell gives speed in km/h and cumulative travel in metres. Travel sums average speed over each 1/60 s step. The centreline station alone understates distance around the outside of the bend.

| From rest                        |          1 s |           2 s |            3 s |
| -------------------------------- | -----------: | ------------: | -------------: |
| Turn 1 gravel, base              |  8.61 / 1.39 |  12.08 / 4.32 |   14.23 / 7.99 |
| Turn 1 gravel, tuned             |  9.42 / 1.48 |  14.21 / 4.81 |   17.39 / 9.23 |
| Uphill gravel near Turn 4, base  |  6.13 / 0.86 |   9.92 / 3.14 |   12.11 / 6.21 |
| Uphill gravel near Turn 4, tuned |  6.48 / 0.89 |  10.94 / 3.36 |   14.22 / 6.86 |
| Start straight asphalt, both     | 27.14 / 3.34 | 62.83 / 15.82 | 100.50 / 38.42 |

Start with `makeCar(0)`, zero heading and speed. Turn 1 uses `s=365, d=-40`, full throttle and straight steering. The uphill run uses `s=1260, d=-40`, half throttle and 0.4 right steering. The full-throttle road control uses `s=0, d=0` to stay on the straight. All four contact patches stayed on the named surface every tick with zero hits.

On Turn 1 the centreline station advanced 0.67, 2.07 and 3.80 m on the base and 0.71, 2.30 and 4.38 m after tuning. At the final hairpin (`s=4850, d=40`, 0.45 throttle, 0.35 left steering), three-second speed rose from 10.71 to 12.21 km/h.

For the rejoin, start in the same Turn 1 trap facing 0.85 rad toward the circuit. Hold full throttle for nine seconds, steering 0.2 right for the first three seconds and straight thereafter. The last tyre cleared gravel at **4.12 s** (previously 4.68 s). All four reached asphalt at **7.67 s** (previously 8.67 s) and stayed there through the end of the run. No contact, reset or repair occurred. The lap remained invalid.

## Verification and integration

The six tests in `tests/gravel.test.js` cover the pulls, rejoin, zero through four wheels on gravel, pedal transitions, a fast arrival, stopping, and deterministic replay without changing the authoritative snapshot. On level ground at `s=4000, d=-36`, coasting from 4 m/s stopped the car in 3.48 m and full braking in 0.96 m. From 144 km/h with full throttle already applied, half a second of gravel slowed the car to 133.12 km/h. These results were unchanged.

- Equal starting states matched the base on every sampled frame on asphalt, kerb, paint, grass, high-speed gravel and during lift-off and braking. With 40% throttle at 4 m/s, moving each successive wheel from grass to gravel reduced acceleration. The difference from the base increased by 0.0653 m/s² per gravel wheel. A flat rear tyre, bent upright or eighth gear still reduced progress.
- The same inputs produced matching motion, tyre state and lap validity in practice, qualifying and race simulation at all three difficulties. Each level replayed 58 frozen packets for 100 ms apiece. Exact inputs agreed within 1e-8, and the largest position difference after four-decimal network rounding was under 0.1 mm.
- Two WebSocket clients on a local server agreed on all 612 race snapshots. The driver launched from the grid, braked straight ahead from station 229 m, stopped on four gravel tyres, then held full throttle and right lock until the heading reached 1.05 rad. Straightening the steering brought all four tyres back onto asphalt, with no contact or reset and an invalid lap. All 473 driving snapshots matched the same acknowledged inputs in solo practice at network precision. Over 103 predictions at 100 ms, each position coordinate differed by less than 0.1 mm.
- Replaying this grid run at 60 Hz, both cars stopped at `s=338.4084, d=-36.1248` pointing away from the road. Apply full throttle through tick 418, brake through tick 757 and then use full throttle and right lock. Check the heading every three ticks starting at tick 760. Unwind at 1.05 rad. This took 6.15 s on the base and 5.25 s after tuning. From the first tick back on power, rejoining took 11.52 and 9.98 s respectively. With the same fixed 5.25 s of lock, gravel exit took 8.12 and 6.42 s. The slower car still needed more steering to reach the road.
- An AI driver already moving at 5 m/s with full throttle and the same rejoin heading returned to asphalt in 5.23 s, down from 5.50 s at each level. A stopped off-track AI still requested service.
- In an isolated archive of Beginner `b43424bfe629f1c346ddf91cac6381a42078b9a6`, full throttle alone from the Turn 1 rest position gave 18.99 → 22.03 km/h after three seconds and 8.18 → 7.65 s to rejoin. The assist steered without wheelspin, contact or repair. The lap stayed invalid.

For Beginner integration, keep `driving` after `brakeDemand` in the private `forces` signature and call. Keep L1's trailing `assisted` parameter and `beginner` argument. Compute the pedal check after the assists have resolved the driver's inputs. No start, grid or other session changes belong to this patch.

The local branch passed all 116 tests and the production build. All 12 Beginner tests and the six gravel tests passed together in the isolated archive. The network check was local. No combined release, live service, browser or physical controller was tested here.

## Reversal and open decisions

Revert this local commit to withdraw the tuning, its test file and this note. If already integrated, remove the `driving` argument and condition, and use `road.roll` directly again, preserving the other lanes' parameters. No migration or saved preference change is required. No product decision is outstanding.
