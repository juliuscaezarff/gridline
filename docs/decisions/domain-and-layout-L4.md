# L4: keyboard and controller input modes, clutch on Cross

## Goal (as given)

1. On a controller, Cross (button 0, the bottom face button, A on Xbox) holds the clutch while driving and during launches, as Shift does on a keyboard. Every prompt says so. L1 becomes downshift only.
2. Add input modes. The keyboard gets progressive steering: a held key builds the turn up over time, depending on speed, and returns to centre and changes direction quickly. A tap gives a small correction and holding gives a full turn. The keyboard also gets a progressive throttle. The controller and touch keep their analog behaviour. The mode follows the device in use, and Cockpit settings has a saved override (Auto / Keyboard / Controller) plus a keyboard steering sensitivity setting.

## Design

### Input path

1. Keys, touch and the pad are read in `src/main.js`.
2. `input()` combines them into one `{ gas, brake, steer, clutch }` sample, now through the pure `combineInput` in `src/ui/input-profile.js`.
3. Solo play passes that sample to `play()` on every 60 Hz step of the frame.
4. In a room, `send('input', …)` posts it as JSON about every 33 ms. `controlHistory.record` keeps the same floats for prediction. The server's `limit()` only clamps steer to [-1, 1] and gas and brake to [0, 1].
5. `src/sim/sim.js step()` sets the target rack angle to `steer × lock(v)` and smooths it at 8.1–13.2 per second.

Nothing on this path quantises the values. `tests/unit/online.test.js` sends `steer: 0.0137` and checks that the server rack settles at 0.0137 × lock(v). `tests/unit/prediction.test.js` checks that replay steps the exact recorded value.

### Keyboard profile (`src/ui/input-profile.js`)

The keyboard profile has a state `{ h, g }`. `h` is the signed progress of the turn and `g` is the accelerator. `main.js` advances it once per animation frame with that frame's `dt`, capped at 0.1 s, and the car's speed. `input()` only reads the state, because key and pad edges call `input()` between frames.

| Control             | Behaviour                                                                                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ramp in             | Full turn after `rampTime(v)`: 0.30 s at 54 km/h or below, rising linearly to 0.55 s at 216 km/h and above, multiplied by the sensitivity (Gentle ×1.35, Standard ×1, Quick ×0.72)                                                                                               |
| Output curve        | `steer = h·(0.4 + 0.6·h)`. It responds at once, but a short tap stays small                                                                                                                                                                                                      |
| Release             | `h` returns to 0 at 1/0.12 s, so a full turn centres within 0.12 s (8 frames at 60 Hz)                                                                                                                                                                                           |
| Change of direction | `h` first unwinds at the release rate, then ramps the other way. From full left it crosses zero in at most 8 frames. Ramping from centre to full takes 18 or more frames                                                                                                         |
| Both keys           | Centre                                                                                                                                                                                                                                                                           |
| Accelerator         | Opens to 0.4 at once and reaches 1 another 0.2 s later. Lifting is instant. Before launch (`start !== 'away'`) the keyboard accelerator stays digital, so the launch and jump-start rules are unchanged. A W held into the launch stays at full; only a press after launch ramps |
| Brake, clutch       | Unchanged (digital)                                                                                                                                                                                                                                                              |

The sim's own `lock(v)` still narrows the rack at speed. The profile never caps the output, so holding a key always reaches full lock.

Measured results:

- A 100 ms tap at 52 km/h on Standard reaches a peak input of 0.200. Across all speeds and sensitivities the peak is at most 0.33.
- In the real `src/sim/sim.js step` at 52 km/h on the same corner, the old instant ±1 tap peaks at 9.25° of rack angle. The progressive tap peaks at 1.18°.
- In the real app, a 100 ms tap of D sent a peak of 0.157 to the server (`npm run test:input-modes`).

### Modes

`inputProfile(mode, device)` decides which profile shapes each device:

| Mode           | Keys                                          | Touch arrows                                      | Stick / triggers |
| -------------- | --------------------------------------------- | ------------------------------------------------- | ---------------- |
| Auto (default) | keyboard                                      | analog                                            | analog           |
| Keyboard       | keyboard                                      | keyboard (the thumb slide still scales the arrow) | analog           |
| Controller     | analog: instant ±1 and digital gas, as before | analog                                            | analog           |

- **Auto**: every device keeps its own profile, so the profile always follows the device that produced the input. With mixed devices, such as keys for steering and R2 for gas, the profiles never flicker.
- **Last device**: the game records the last device used (keys, pad or touch). The Controls panel label shows it, for example "Auto · Keyboard".
- **Settings**: Race menu → **Controls** → **Input mode** and **Key steering**. They are saved as `rgp1-input-mode` and `rgp1-key-steer` through the existing `store`. Values are validated, and blocked storage falls back to Auto and Standard for the session.

### Cross clutch (`src/ui/controls.js`)

`read(now, driving, menu, pedals)` has a new `pedals` context.

- **Pedals live** (driving without a focused menu, or the tutorial's launch step): Cross is the clutch and never selects.
- **Elsewhere**: Cross selects and the clutch is off.
- **Context change**: any change of context sets the existing `blockLaunch` guard. A Cross held from a menu selection, or a clutch held into a menu, needs Cross and R2 released before either counts again. A blocked clutch and gas release is unpowered, so it can never cause a jump start.
- **L1**: downshift only. The `!blockLaunch` guard on it was removed, because L1 is no longer part of the launch.

`main.js` passes `driving ? !root : lesson.pedals`. The tutorial exposes `pedals` for its clutch step, so Cross works as the clutch there instead of clicking the focused pedal. Circle still skips the lesson.

Prompts now name Cross in these places:

- the HUD start cues: "Hold Cross × + R2", "Release Cross and R2"
- the tutorial pedal hints, coaching and blocked cue
- the single-player start note
- the Controls list
- the README

## Assumptions

1. **"X" means Cross, button 0** (A on Xbox), the PS5 F1 convention, not the Xbox X button (button 2, which is recovery).
   - Files: `src/ui/controls.js`, prompts.
   - To reverse: change `buttons & 1` back to `buttons & (1 << 4)` in `controls.js`.
2. **Prompts write Cross as "×"**, the multiplication sign already used in the pad guide and README, not ✕ (U+2715), which Barlow doesn't include. Longer text says "Cross ×" or "Cross (×)".
   - Files: `src/ui/interface.js`, `src/ui/tutorial.js`.
   - To reverse: search and replace.
3. **The keyboard accelerator stays digital on the grid**, and a W held through the launch stays at full. It ramps only when pressed after launch. A ramp would change whether a release counts as powered (`hasThrottle` is gas > 0.06) on the first frame.
   - File: `combineInput` (`away`).
   - To reverse: drop the `away` condition.
4. **Brake and clutch keys stay digital.** The brief asked only for steering and accelerator.
   - File: `combineInput`.
5. **Prompts follow the device actually in use in every mode.** An override changes processing, not which button names appear, so a Keyboard override user with a blocking pad still sees "Release Cross and R2".
   - File: `main.js` `usingPad`.
6. **The settings live in their own Controls panel**, opened by the last button in the race menu.
   - Why: the Cockpit panel had 1 px of spare height at 320×568 and 9 px at 740×360. `tests/browser/performance-mode.mjs` requires it to fit there without scrolling. Every menu path that counts button presses to reach Leave race stays the same.
   - The race menu needs 23 px of scrolling at 568×320. It fits at the other measured sizes.
   - To reverse: move the two steppers back into `cockpitPanel`.
7. **Ramp numbers were tuned against the tap target** (≤ 0.35), not play-tested by a person.
   - File: constants at the top of `src/ui/input-profile.js`.

## Needs a decision

1. **What the Keyboard override is for.**
   - Auto already gives keys the keyboard profile, and the stick and triggers must stay analog. That leaves the Keyboard override only one meaningful extra: it also ramps the on-screen steering arrows. This is what the PR implements.
   - Options:
     - (a) Keep Auto / Keyboard / Controller as built. Recommended, and what I did.
     - (b) Collapse to "Key steering: Progressive / Instant".
     - (c) Also make Keyboard force keyboard button names in prompts.
   - (a) is the easiest to reverse: `inputProfile` holds the whole table.
2. **Feel of the ramp.**
   - 0.30–0.55 s to full lock with a 0.12 s return is a conservative default, adjustable with Key steering.
   - If players find Standard sluggish in the hairpins, lower `RAMP_SLOW`.
   - Meanwhile: shipped as described above.

## Verification

- `npm test`, including `tests/unit/input-profile.test.js`, the new Cross cases in `tests/unit/gamepad.test.js`, and the small-value checks in `tests/unit/online.test.js` and `tests/unit/prediction.test.js`.
- `npm run test:gamepad`, `test:tutorial`, `test:weekend`, `test:driving`, `test:qualifying` and `test:input-modes`, run one at a time against a production build (`npm run build && PORT=5184 node server.js`). The development server's HMR port was held by another worktree.

## Rebase on the L2 folder layout

The branch was rebased onto `afca155`, which contains L1, L2 and the Intermediate wheelspin limit. Git rename detection carried every edit to a moved file. The resolutions and moves:

- **`package.json`**: kept main's `tests/browser/…` scripts and added `test:input-modes`.
- **`src/main.js`**: kept main's new import paths and added the `./ui/input-profile.js` import.
- **New files, placed by the L2 map:**
  - `src/ui/input-profile.js`, beside `src/ui/controls.js`
  - `tests/unit/input-profile.test.js`, which imports `../../src/ui/input-profile.js` and `../../src/sim/sim.js`
  - `tests/browser/input-modes.mjs`
- **`tests/unit/online.test.js`**: the dynamic import is now `../../src/sim/sim.js`.
- `src/` holds no loose files except `main.js`.

## Review

An independent Claude subagent (claude-opus-5-5) reviewed head `f081696` and reported four findings. I fixed all four:

1. **Important, `tests/browser/players.mjs`:** the `WEEKEND=1` stub still held the clutch on button 4. It now uses button 0.
2. **Important:** keyboard gas dropped from 1 to about 0.45 on the frame a car became `away` if W had gone down less than 0.2 s earlier.
   - `advanceKeys` now takes `away`. Before launch a held W keeps `g` at 1, so gas stays at full through the launch.
   - Covered by a unit test that holds W for 1 frame and for 30 frames before launch.
3. **Nit:** the controller guide said "× Select" in the clutch lesson. `src/ui/navigation.js` now labels × as "Clutch" while pedal buttons are on screen, and `tests/browser/tutorial.mjs` checks it.
4. **Nit:** a released key's 0.12 s unwind took priority over the stick and touch. `combineInput` now hands steering to a touch arrow or the stick as soon as no steering key is held. Covered by a unit test in all three modes.

The coordinator also asked for a shorter single-player start hint. It now reads "Hold gas + clutch (Shift / ×). Release clutch at lights-out. Jump start +5 s.", which fits the menu at 1152×720 and 1280×720.

## Rebase on the menu-first start (2c95a77)

The branch was rebased onto `2c95a77`, which includes PR #7 (no start-light beeps) and PR #8 (the menu before circuit loading, plus `how-to-play.html`).

- **README:** the only conflict was the test table. I kept main's rows, including `test:seo`, and re-added the `test:gamepad` wording and the `test:input-modes` row.
- **`src/main.js`** merged cleanly. It keeps the three-argument `sound.update`, the deferred circuit loading and the menu focus code.
- **`how-to-play.html`:**
  - The Clutch row now reads Shift / Cross / A / Clutch, and L1 no longer appears in the guide. L1 still shifts down in the game.
  - One added paragraph explains progressive key steering and points to Race menu → Controls.
  - `tests/unit/input-profile.test.js` parses the guide's Clutch and Accelerate rows, so the guide cannot drift from the mapping.

## Cockpit layout check and Controller mode

- **Layout:** `test:performance` on `ceb28bd` showed that the two inline steppers made the Cockpit panel scroll by 168 px at 320×568, which breaks `performance-mode.mjs:109`. They moved to the new Controls panel, and `cockpitPanel` is now byte-identical to main's.
- **Controller mode:** Key steering has no effect when keys are direct. It now reads "Not used" and both buttons carry the `disabled` attribute through `bt`. The saved value stays, so switching back to Auto restores it. `tests/browser/input-modes.mjs` checks this before and after a reload.
- **`performance-mode.mjs`:** since PR #8 a cold home screen shows the static cover without the 3D scene. After the reload, the test now opens Single player to load the circuit before checking the render size.
