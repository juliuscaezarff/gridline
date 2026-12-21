# Beginner assists that never steer for the player (L3)

## Goal

The user's complaint was that Beginner "auto-drives all of the time". They wanted F1-game assists instead: "they don't take control from you, you control the car fully, but when a turn comes they automatically brake and slightly help you turn. If I don't press turn at all, it goes straight into the walls."

The brief:

- **Steering comes only from the player.** With no steer input, the car goes straight, and it hits the wall at a corner.
- **Braking assist.** The car brakes to a safe entry speed before corners and for a stopped or slower car ahead. The player can always brake harder, and the assist never presses the throttle.
- **Steering assist.** While the player steers in the corner's direction, the assist helps the amount, capped and only with the same sign. It adds nothing when the input is zero and never steers against the input. Mild countersteer in a slide is optional.
- **Traction and stability help.** Optional. It must not steer the car round corners.

This replaces the design in [beginner-driving-L1.md](beginner-driving-L1.md). Under that design, `assistedInput()` replaced the player's steering with the AI driver's (`lineInput`), and the stick only moved the target lane.

## Design

All of it is in `src/sim/sim.js`. `step()` calls `assistedInput(c, input, dt, session, trafficAge)` for human Beginner cars, as before.

### Braking assist

- **Speed plan.** `assistPlan` is a Beginner-only copy of the reference speed plan, built once when the module loads:
  - apex speeds are `assistPace` = 0.8 of the reference plan;
  - braking zones come from a backward pass using 75% of the reference deceleration (`assistBraking`).

  Braking therefore starts earlier and is gentler, so the car has slowed before turn-in. On a straight (where the plan is at `straightSpeed`), the plan imposes no cap, so the driver keeps their top speed.

- **Command.** `lineInput(..., assisted = true)` supplies only the pedal command. It still handles pit-lane speed and traffic, and judges traffic on the car's own offset (`lane = c.d`). Its steering output is discarded.
- **Combining with the player's pedals:**

  | Pedal | Rule                                    |
  | ----- | --------------------------------------- |
  | Brake | `brake = max(player, assist)`           |
  | Gas   | `gas = brake ? 0 : min(player, assist)` |

  The assist can lift but never press the accelerator, and a firmer player brake always wins.

- **Mid-corner.** The braking assist no longer slows a car heading for the edge mid-corner (`forcedWide`). Braking mid-corner unsettled a car the player was steering. The AI keeps that term.
- **HUD.** `c.autoBrake` still drives the **Auto brake** HUD and the red brake zone of the racing line.

### Steering assist (`steeringAssist(c, steer)`)

1. **Zero input.** If the input is 0, the output is 0. In the pit lane and below 3 m/s, the input passes through.
2. **Corner gate.** `weight` = 1 when the road within `[s − (20 + v), s + 5.4 + 0.55·v]` bends by more than 1/1000 m⁻¹ (ramp from 0.0008), and 0 otherwise.
   - On a straight, `weight` = 0 and the input passes through unchanged.
   - A committed pit entry (`c.pitEntry`) counts as a right-hand bend.
3. **Direction.** The assist acts only on an input towards the sharpest bend ahead, or towards the sharpest bend behind, which is a late release. Any other input passes through untouched: widening a line, avoiding a car, aborting a pit entry or catching a slide.
4. **Need.** `need` is pure-pursuit steering, in stick units, to run parallel to the road at the car's _own_ offset. This is not a racing line.
   - The aim point is `5.4 + 0.35·v` metres ahead.
   - The offset is clamped 2.2 m inside the painted edge, or onto the pit taper.
   - The heading is anticipated by `0.2 s × yaw`.
   - The result is scaled by `(wheelbase + 0.0008·v²) / lock(v)`.
5. **Wanted amount.** With `side` the sign and `amount` the size of the player's input, `enough = max(0, need·side)` and `room = enough + 0.3·max(0, bend·side)`:

   | Input           | Wanted                                                                                                                                                                          |
   | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Below `enough`  | Scaled up smoothly: `min(enough·(1 − (1 − amount/enough)³), amount + 0.55)`. Zero stays zero, the gain near the centre is at most 3, and every extra bit of stick turns harder. |
   | Above `room`    | Trimmed, keeping a tenth of the extra: `room + 0.1·(amount − room)`. More input still turns harder.                                                                             |
   | Between the two | Unchanged                                                                                                                                                                       |

   The output is `side × clamp(amount + weight·(wanted − amount), 0, 1)`. It always has the player's sign, or is zero. There is no countersteer and no deletion in a slide.

### Stability control

This is Beginner only, in `step()`. When the rear slip angle passes 0.04 rad above 12 m/s, yaw beyond what the front wheels ask for is damped at rate 8/s, and body slip is halved at the same rate. It never turns the wheels or adds rotation. It acts like a yaw-control system braking single wheels. The per-tyre ABS and traction control are unchanged, and so is Intermediate's traction control (PR #3).

### Determinism and replay

- **Pure functions.** Every assist is a pure function of the car state, the session and the latched command. The speed plan and constants are fixed when the module loads, and no new car fields are added. `step()` stays the single path used by solo play, the server and client prediction (`present()` replays `step`). The only state the assist writes is `c.pitEntry` and `c.autoBrake`, as before. The input object is never mutated.
- **Tests:**
  - `tests/unit/beginner.test.js`, "the same inputs replay to identical states", runs the same 40 s input sequence twice from one cloned session and `deepEqual`s the result.
  - The replay test now also covers a held steering input mid-corner.
  - The existing 150 ms traffic replay and Intermediate/Hard replay tests pass unchanged.

## Verification

Evidence is in `test-results/beginner-assists/` (git-ignored, local to this worktree):

- `corner-log.txt`: speed and offset per corner, Beginner and Intermediate;
- `oracle-diagnostics.log`;
- `gamepad-full.log`: a real Chrome lap driven with a simulated pad and its corner table;
- `difficulty.log` and its screenshots;
- `reconnect.log`.

### Criteria

| Criterion                    | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1(a) No steering → no corner | With zero steer and full throttle from a standstill, the assist brakes before Turn 1. The car then leaves the road inside Turn 1 beyond the edge. The applied steering is 0 every tick.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1(b) Crude driver            | Fixed ±1 or ±0.6 in each bend, 0.3 s late on both turn-in and release, plus the ±0.15 edge correction (see Decisions). Beginner completes clean, valid laps in all three setups: ±1 133.8 / 135.5 / 133.8 s and ±0.6 135.7 / 136.1 / 135.9 s. Intermediate (with PR #3 traction control) leaves the track at 326 m in Turn 1 for both amounts. Corners only, with no correction: Beginner reaches 1564 m (±1) and 1231 m (±0.6), Intermediate 326 m. Before the review fix, the assist zeroed off-bend input, and Beginner reached about 4420 m corners-only.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 1(c) Sign                    | The steering command fed to physics is checked every tick: same sign or zero. Maximum deviation is **0** (no countersteer). A unit test in Turn 1 (right) and Turn 2 (left) uses the real controller curve at 15%, 30%, 60% and full stick, and requires each to turn at least 0.01 harder than the last. It also checks that a 6.5% whisker gives under 0.03 and zero stays zero, that input away from the bend passes unchanged, and that a sliding car keeps the player's steering. Over a whole lap, 15% and 60% stick give different outputs on every corner tick (smallest gap 0.033).                                                                                                                                                                                                                                                                                                                                                                                             |
| 2 Braking                    | Full throttle held. For each heavy-braking corner (reference speed under 130 km/h), the test finds the real turn-in: the first point after the previous corner where the road bends that way by at least half the corner's 1/r for 10 m. Named boards can sit far earlier (Turn 11's board is 86 m before its turn-in). **Auto brake** must engage in the 400 m before turn-in, and the speed there must be below `cornerSpeed(1/local k) × condition`. Examples: Turn 1 95 vs 119 km/h (braking from 186 m), Turn 11 104 vs 132, Hairpin 70 vs 81, Final hairpin 92 vs 110. The minimum speed in every one of the 15 turns is still below `cornerSpeed(r) × condition`. Late braking would fail this check: with the same input on Intermediate, the car reaches Turn 1's turn-in at 272 km/h against a 119 km/h limit, and the test asserts that control case. Throttle is never raised, a firmer player brake always wins, and a full brake from 180 km/h never shows **Auto brake**. |
| 3 Online                     | `prediction`, `online`, `motion` and `beginner` replay tests pass. The difficulty and qualifying AI comparisons pass with unchanged expectations, so AI, Intermediate and Hard behaviour is unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4 Tests and copy             | `npm test` passes 169/169 on the final head. The menu reads "You steer. Auto braking and turn assist." The HUD reads **Brake + steer assist**, or **Auto brake** while it brakes. README and PRODUCT describe the new behaviour.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 5 Browser                    | On head 944fb66 (main 2c95a77), each check run under the shared `one-game-test.py` lock against `PORT=5411 node server.js`:<br>• `test:difficulty` passed. The Single player sheet fits at 1152×720 (562/562 px) and 1280×720 (567/567 px) after fonts load.<br>• `FULL=1 test:gamepad`: a real Chrome Beginner lap with crude stick steering, best 134.4 s, finish 136.0 s, 0 hits.<br>• `test:reconnect`: the grid and crash reconnects passed, and both Beginner drivers braked automatically and turned through Turns 1 and 2.<br>• `DIFFICULTY=beginner test:race`: both clients finished with 0 resets, with identical results and rematch rooms (135.0–177.4 s).<br>Logs: `test-results/beginner-assists/{difficulty,gamepad-full,reconnect-final,race-beginner}.log`.                                                                                                                                                                                                            |

### Changed test expectations, and why

These asserted the old self-driving behaviour, which the user rejected:

- **`beginner.test.js`:**
  - "accelerator only drives a clean lap" became the crude-driver lap plus the zero-steer run-off.
  - The late launch in traffic and human-only qualifying now use the crude driver. Racing seven AI cars, the P4 start allows one light contact (no repair, damage under 0.2). The run had one contact at 4754 m.
  - "a short key tap settles back to the centre" became "a released key leaves the car pointing where it was". There is no self-centring.
  - In the grass rejoin, the driver follows the bend.
  - In the pit box test, the driver holds a line into the lane and back out. The assist still lines up a committed entry.
- **`difficulty.test.js`, "only Beginner changes human handling":** the auto car gets the same crude, late steering at every level, so Intermediate and Hard still match the baseline. Beginner gets past Turn 1 without leaving the road.
- **Browser and network runners** (`reconnect`, `gamepad FULL`, `full-race` with Beginner) now steer with `crudeSteer`. `test:reconnect` also needs a clutch tap at the start; that comes from main (8118e88).

## PR review

A native Claude subagent reviewed head `81c36ee`. Findings and outcomes:

1. **High: in a bend the assist cancelled input away from the need and flattened the size of the input.** Fixed.
   - Input away from the bend ahead (and from the bend just exited) now passes through untouched.
   - A large input keeps a tenth of its extra, so more input turns harder.
   - Tested in "in a bend the assist follows the driver".
2. **High: a slide deleted every input, including the player's countersteer.** Fixed: the slide scaling is removed. Stability control in `step()` still damps the slide.
3. **Medium: the tests couldn't detect 1 and 2.** Fixed with the new test.
   - Declined: changing the braking test to entry speed. Criterion 2 asks for "below a safe entry speed" before the corner. Measuring at the minimum inside the turn is the conservative reading, and the trail lists entry speeds too.
4. **Medium: pit entry.** Fixed by 1: a committed entry counts as a right-hand bend, so steering left to abort passes through.
5. **Medium: the copy overstated control.** README and PRODUCT now describe trimming and pass-through accurately.
6. **Medium: browser evidence.**
   - The browser runners use slightly stronger straight-line nudges (pad 0.45 of the stick, full-race 0.3, keyboard full key), because their picture arrives about 100 ms late over the network.
   - The browser runs are listed below, including the failures.
7. **Low: the racing line's red zone uses the full-braking plan scaled by `assistPace`, while the assist brakes earlier on 75% braking.** Declined for now: the live **Auto brake** override paints the line red wherever the assist actually brakes. Follow-up: draw the line from `assistPlan`.
8. **Low: SEO files in the diff.** Not part of the PR; they come from a newer main.

## Decisions

- **1(b) wording changed (coordinator, option 1).** The original oracle held a fixed steer only inside bends and zero everywhere else. That can't close a full lap while "zero input goes straight" holds. With zero input the car keeps the heading it had when the player let go, and 0.005 rad over the 805 m back straight is about 4 m of drift. A same-sign assist can't undo over-rotation. Criterion 1(b) is now judged on the crude driver plus a fixed ±0.15 nudge towards the centre once within 3 m of the edge on a straight, also 0.3 s late. The same driver is used at both levels. The nudge stops once the car points back inwards. The corners-only distances are reported alongside.
- **Bends come from curvature, not `TURNS`.** The crude driver treats any stretch where |k| > 0.001 as a bend. That includes kinks the named turns omit, such as 1020–1038 m. Over the 1420–1490 m left kink, the road turns about 0.05 rad.

## Assumptions

1. **Beginner pace 0.8 with 75% braking (was 0.85 of the AI plan).**
   - Why: a crude, late line is tighter than the racing line, and late braking into turn-in spun the car.
   - Files: `src/sim/sim.js` (`assistPace`, `assistBraking`), `src/main.js` (the racing line shows `assistPace`).
   - Reverse: change the two constants.
2. **No top-speed cap on straights for Beginner** (previously 0.85 × 92 m/s, about 282 km/h).
   - Why: braking assist, not a limiter.
   - Files: `lineInput` in `src/sim/sim.js`.
   - Reverse: drop `assisted && plan >= straightSpeed ? Infinity :`.
3. **Stability control as yaw damping in `step()` (Beginner only)** rather than countersteer.
   - Why: countersteer capped at 0.25 couldn't catch spins, and it steers against the player.
   - Files: the `step()` block guarded by `assists === 'beginner'`.
   - Reverse: delete the block. 1(b) then fails in some setups.
4. **The steering assist trims an excessive input in bends** towards what the bend needs (+30% of the bend's steering).
   - Why: a crude full-lock input then still makes the corner without over-rotating, which zero-input straights could not undo.
   - Files: `steeringAssist`.
   - Reverse: set `high` to `amount`.
5. **The menu and HUD wording.**
   - Menu: "You steer. Auto braking and turn assist." (coordinator's wording, fits at 1152 and 1280).
   - HUD: **Brake + steer assist** / **Auto brake**.
   - Files: `src/ui/interface.js`, `tests/browser/difficulty.mjs`.
   - Reverse: edit both strings and the regexes.
6. **Single Beginner setting, no separate toggles.**
   - Why: brief default.
   - Reverse: not needed. Toggles would be a follow-up that passes options into `assistedInput`.

## Needs a decision

- **Separate brake and steer toggles, as in the F1 games.** Options:
  1. Keep the single Beginner setting. This is what the branch does, and it is the easiest to reverse.
  2. Add two toggles under Beginner.

  Recommendation: 1 now, 2 as a follow-up.

- **Keyboard taps.** L4's keyboard ramp is not on main yet. In simulation, a held key ramping at 4–8 per second completes a lap on time, but adds about 0.12 s of delay, so with 0.3 s late it leaves at 2257 m. Rhythmic blind taps (50% duty regardless of the car) cannot make the bends, because the assist adds nothing between taps by design. Options:
  1. Accept: players steer and hold.
  2. Raise `steerHelp` above 0.55 for keyboard input.

  Recommendation: 1. Revisit once L4 lands.

## Not verified

- Physical controllers, phones and touch steering in a Beginner corner. Touch steering uses the same `steer` command.
- `players.mjs` and `racing-line.mjs`. This branch doesn't change them.
