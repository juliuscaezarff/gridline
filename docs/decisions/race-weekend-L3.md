# Race weekend L3 · PlayStation-style controller

## Goal

Navigate Redline GP with one browser-standard gamepad, set up a car and a room, drive from the cockpit and return to the menu. Preserve the existing five-light start, unassisted inputs, keyboard, touch and online authority.

## Plan

1. Audit the gamepad sampler, menu replacements and synthetic controller checks. The original sampler polled the first standard pad and ignored menu actions. The pause screen still accepted driving edges. Replacing a panel removed the focused element.
2. Separate sampled controls from menu actions. Require fresh presses across handoffs, cancel a lost clutch, and navigate live controls with visible focus and context hints. Include controller room-code entry.
3. Test the Gamepad API boundary in Node and the real game in Chrome via Playwright on port 5313. Check the previous driving path and online protocol.
4. Inspect captures, fix issues, record limitations and integration notes, then commit on feature/gamepad. No push, merge, PR or deployment in this lane.

## Assumptions and reversals

- Use the browser standard mapping, including PlayStation-style layouts, so axis and trigger indices have a defined meaning. In src/controls.js a disconnected or inaccessible pad supplies no driving input. To support raw devices later, add a tested mapping adapter before sampling.
- Treat connection, focus return and entry to the cockpit as input boundaries. Neutralise held launch controls until released so loss of a clutch cannot launch the car. This affects src/controls.js and src/main.js. To change this policy, adjust rearming at the boundary and rerun the grid and reconnect tests.
- Navigate live native controls in the active panel, with optional focus and return markers for future screens. This avoids a second list of menu choices. The controller-specific view and room keypad live in src/navigation.js and its stylesheet. Remove the navigation binding and stylesheet to revert to pointer and keyboard menus.
- Keep code entry local and require a separate Join action. This allows guests to check the code before connecting. In `src/navigation.js`, remove the keypad binding to return to the native text field and invitation links. In `src/main.js`, the copy fallback shows a message on a controller so a native prompt cannot block play. Restore the old prompt branch if that policy changes.
- In inspection, use the spare right stick and triggers to orbit and zoom. The existing camera math is reused in `src/showroom.js`. Remove the inspection input block in `src/main.js` and the exported rotate method to leave just the six view buttons, zoom buttons and previous pointer and keyboard inputs.

## Needs a decision

No blocking decisions. For devices exposing a raw mapping, options are a device-tested adapter or standard mapping only. Recommend standard mapping only until hardware is available. The interim implementation uses the standard browser layout. The coordinator owns integration and release.

## Integration

- Keep native buttons inside the current menu or race overlay. Controls are grouped by their rendered rows. Hidden, disabled or inert controls are excluded. A refreshed panel can restore focus using the same `data-a` value. Use `data-pad-default` on a preferred first button and `data-pad-back` on the native Back or Skip action where one exists. Circle clicks an available return action only. Do not mark a qualifying action as Skip.
- A race overlay with buttons keeps analog driving live. The D-pad changes focus while the left stick steers. A separate active panel can use `data-pad-menu` to scope navigation. Remove this marker with the panel. Keep the input reset in `clear()` at boundaries such as the change from qualifying to the race grid.
- The controller checks start at the base home screen. When onboarding is integrated, use controller input to complete or skip any first-run prompts and assert focus on the next real action. Exercise the new difficulty and qualifying rows in the combined check. Update the D-pad sequences in `tests/gamepad.mjs` for the extra rows.

## Verification log

- Initial build and previous Chrome driving checks passed. The first controller-only test covered the manual race and found an invalid test assumption about exact zero on a smoothed throttle display. The revised check observes exact zero at rest and on outgoing input packets, and verifies deceleration while moving.
- A subsequent competitive run caught contact from behind during the stationary pause test. The exact zero-speed and zero-throttle assertions now run in isolated free practice. Manual driving, braking, pause, resume and exit remain covered in the competitive race.
- During heavy system load, Playwright round trips caused a keypad press to repeat and a screenshot delayed downshifting past the safe speed. A tap now lasts one browser frame, and the test brakes below 85 km/h before asking for first. The over-rev guard and all game clocks are unchanged.
- Chrome captures are generated under `test-results/controller/`. No physical pad has been tested. The browser may require a click or keyboard gesture before allowing audio, full screen or copying. If copying is denied, the displayed room code remains usable.

## Evidence

Browser and protocol checks ran on the local production build at port 5313. Timing-sensitive runs were repeated sequentially after the host became overloaded. No timeouts, simulation clocks or server rules were adjusted.

| Check | Observed result |
| --- | --- |
| `npm test` | 73 passed. Six controller cases cover missing and inaccessible APIs, neutral inputs, analog range, held buttons, replacement, overlay sharing and rumble failure. |
| `npm run build` and `npm run test:assets` | Production build passed. All 27 served assets matched the build. |
| `npm run test:driving` | Existing keyboard, controller and touch checks passed, including a manual launch, automatic shifts, Turn 1 crash, dual-rumble request, repair and rejoin. |
| `npm run test:browser` | Garage, keyboard clutch start, cockpit settings, online invitation, jump penalty, phone touch and orientation, practice and restart passed. |
| `npm run test:race` | Two clients, no resets, identical classification and rematch. Race times were 119.4271 and 120.2124 seconds. |
| `FULL=1 npm run test:gamepad` | Controller-only menus, both transmissions, loss and rearming, live room, one-lap finish and results passed. Mouse and keyboard handoff passed after the controller route. |
| `npm run test:reconnect` | Grid and crash reconnects preserved seat, damage, distance and jump penalty. Repair and exit passed. |
| `npm run test:inspect` | Desktop and phone passed all teams, six angles, zoom, save, cancel and practice. |

The Playwright pad supplies a standard DualSense-style button and axis array in a nonzero slot. It changes browser input only. The manual path changes team, seat, setup, bias and transmission, selects a race, disconnects during clutch hold, reconnects with Options held, launches cleanly, shifts in both directions, brakes to a stop, glances, changes the HUD and mirror, configures the cockpit, resumes and exits. Free practice isolates zero-speed handoff, automatic upshifts and Square recovery. In the two-client check a phone-sized guest enters the actual host code and changes seat. The host observes analog steering and pedal values in WebSocket frames. Loss of access and reconnection with a held accelerator both give zero throttle and steering.

The optional full lap uses normal WebSocket snapshots to compute steering and pedal values in the test process. Only the simulated browser pad supplies them to the running game. The driver finished first of eight without a penalty in 2:00.360, with a best lap of 1:58.640. Cross returned to the room and Circle returned home.

Inspect `home.jpg`, `garage.jpg`, `five-lights.jpg`, `glance.jpg`, `settings.jpg`, `keypad.jpg`, `lobby.jpg`, `phone-lobby.jpg`, `landscape-pause.jpg` and `results.jpg` under the capture directory. These show the amber focus indicator, controller guide, clear driving view and fitting portrait and landscape layouts. Captures and logs remain local.
