# L1 · First drive

## Goal

Give beginners an optional, replayable lesson they can finish in under a minute. Teach the five-light start, Automatic and Manual, the wheel lights, braking and turn-in. Keep every existing route to driving available.

## Plan

1. Trace Home, Controls, garage drafts, room entry, the start, gearbox and wheel LEDs on local main `d511062`. Compare the existing menu at desktop and phone sizes.
2. Offer an invitation below the existing mode choices and a permanent Controls entry. Model four actions in an isolated exercise. Keep Skip available from the invitation onwards.
3. Exercise keyboard, touch and simulated standard gamepad input in a real browser. Check layouts, blocked storage, invitations, setup, personal best and the next competitive start.
4. Run unit, protocol, browser and production checks on local port 5311. Keep local captures in `test-results/tutorial`.

## Assumptions and reversals

- A first-visit Home invitation suits beginners and keeps practice and race entry immediate. A valid room link bypasses the invitation, and active rooms hide replay to keep the grid in control. Remove the Home invitation from `src/interface.js` and its `offer` flag from `src/main.js` for Controls-only access.
- Return directly to the menu that opened Controls. This keeps garage drafts, lap choices and room codes intact. To return to Controls instead, change the lesson exit destination in `src/main.js` and leave `beforeHelp` intact for Back.
- A menu exercise makes retries safe. Show the game's five-light sequence, then freeze at 151 km/h in second gear and after slowing to 90 km/h in third. The speed examples and cues live in `src/tutorial.js`. Its dashboard uses the same ratios and light thresholds as the wheel. Remove `src/tutorial.js`, `src/tutorial.css` and the menu hooks to remove the lesson. The shared light helpers can then be inlined again in `src/interface.js` and `src/instruments.js`.
- Record the invitation and its outcome under `rgp1-tutorial`. Local storage falls back to session storage, then page memory. Reloading can show the invitation again when both storage APIs are blocked. Remove only that key to reset. No driving preferences need migration.

## Needs a decision

None open. Qualifying is optional before the race and runs for one flying lap with no Skip once it begins. Keep the tutorial entirely outside qualifying, practice and race state.

## Integration

Home and Controls use `data-a="tutorial"`. The lesson renders a regular menu with a header Skip button and a `#sheet` containing focusable buttons. Keep ordinary confirm, navigation and Back available. The lesson handles its own `tutorial-gas`, `tutorial-up`, `tutorial-brake`, `tutorial-down`, `tutorial-finish` and `tutorial-skip` actions. Back and Escape also exit.

In `src/controls.js`, `controller.read()` exposes the selected standard pad as `device`. Forward that same pad to the lesson each frame while navigating menus. The exercise checks R2, R1, L2 and L1 for deliberate presses. It resets on blur and disconnect. To disable direct pad sampling, remove this field and the argument to `lesson.frame`. Retain the native actions for menu navigation.

## Verification

- First visual pass found the brake explanation clipped at 568 × 320 and a crowded home footer. Shortened the copy and adjusted narrow layouts. Rechecked at 320 × 568, 390 × 844 and both rotations, plus desktop.
- Development Chrome passed the fresh, skipped and replayed routes, the four exercise actions, blocked storage, a seeded personal best, a manual garage draft and a two-client room.
- `npm run build` succeeded. All 27 assets from the production server matched the build in `npm run test:assets`. All 67 unit and protocol tests passed with `npm test`.
- `npm run test:tutorial` passed against that production build in Chrome and with `WEBKIT=1`. The keyboard example, including deliberate mistakes, took 5.210 seconds in Chrome and 5.003 seconds in WebKit. These are automated timings. No beginner reading study or physical device test was performed.
- Both engines checked the real five-light cue, the gear, speed, RPM and 15 LEDs at each shift, and the correct result after early or incorrect input. The standard pad was simulated through the browser API. Held buttons, disconnect, reconnect and simultaneous presses could not advance the exercise.
- Both engines also checked immediate dismissal, Skip from every interactive step, a held Escape key, reload after completion or dismissal, session fallback and both storage APIs blocked. A draft setup, three laps, a typed code and a personal best of 1:35.123 survived their respective routes. The next race opened with a fresh timer and no penalty. No race sockets opened before the two-player test. The invited guest had no tutorial record even after joining the grid.
- `test:browser` and `test:inspect` passed, including all teams, garage angles, save, cancel and practice on desktop and phone. WebKit initially timed out during page load and `test:reconnect` timed out during launch while running concurrently under heavy load. Both passed separately with unchanged timeouts and assertions. Reconnect covered the grid and a later crash, repair and exit.
- `test:driving` passed with keyboard, controller and touch input. A repeat run missed the second simulated mirror toggle. The test releases and presses Triangle again without waiting for a frame when screenshots are off. `CAPTURE=1` passed with both toggles. `test:pit` passed on keyboard. The touch run timed out approaching the box and passed with `TOUCH=1 CAPTURE=1`, including service, release, limiter and restart. No existing tests were edited.
- `test:webkit` also passed the mobile garage, rotation, shifting, braking, cockpit settings, pit drill and jump-start checks.
