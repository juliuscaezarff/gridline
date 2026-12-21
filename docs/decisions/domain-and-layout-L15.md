# L15 · Race launch instructions

## Request and plan

On the standing grid, GO was easy to see but “Hold Shift · Add W / ↑” blended into the dark halo. The driver already had the clutch down at 4200 RPM. Make the next input clear at a glance.

1. Reproduce that moment on public main with the actual keyboard controls. Check the same cockpit against the revised HUD.
2. Separate the next action from held controls, timing and engine speed. Check each launch state against the existing start rules.
3. Inspect the cockpit at desktop and phone sizes, including the wide mirror. Exercise starts, restarts, qualifying and private rooms on a local server.

## Decisions and assumptions

- The player can already read GO. Give the next action the game's amber background and dark ink, with separate keycaps for W and ↑. Put the held input and live revs in the dark strip below it. Only **Show mouse pedals** is a button. Keep it mounted while the five lamps change and GO appears so a keyboard user can activate it without refocusing.
- Keep the signal above the action. Reveal GO only when the race clock reaches lights-out. With both controls held, say to hold the clutch on red and release it at GO. With the clutch alone, keep asking for gas even after GO. Keep the one-finger route and the extra wait on Hard after a clutch tap. The existing game state decides what has been pressed and which device to name. With the mouse pedals open, a single pointer must leave Gas to reach Clutch. If the driver presses Gas first, prompt them to release it before clicking Clutch.
- Use the existing Barlow face for instructions and Anybody for GO. Reserve space for five RPM digits so a change from four to five does not move the cue. A solid background and steady text work against both sky and bodywork with reduced motion. On wide screens, raise the cue to leave a clear view of the car ahead. On short screens, fit the signal below a wide mirror and between the timing and speed readouts.
- Keep changes in the start renderer in `src/ui/interface.js` and the standing-grid rules in `src/ui/style.css`. To reverse the presentation, revert those changes along with the mouse cue expectation in `tests/browser/browser.mjs` and remove `tests/browser/launch-cue.mjs`. No input, simulation, network, audio or storage change needs undoing.

## Reproduction

Run `npm run build` and `npm start`, then run `node tests/browser/launch-cue.mjs` against the local server. Set `URL` for a different local port, `CAPTURE=1` for screenshots or `WEBKIT=1` for Playwright WebKit.

For a manual check, start a solo race and hold Shift with the throttle untouched. Wait for GO. Expect **Add W / ↑**, **Hold Shift** and **4200 RPM** at zero speed. Keep Shift down and press ↑. Release Shift only when prompted and check for a reaction time. Repeat with a simulated standard controller using Cross and R2, then tap Clutch alone on a phone. On Hard, wait for GO before pressing Gas.

## Verification

- Compared the same P4 cockpit on public `98c1803` and the revised game at 1280 × 1024. Holding Shift alone at GO left the car stationary. The new cue puts **Add W / ↑** over the dark halo, with **Hold Shift** and **4200 RPM** below it. Checked daylight, a hidden centre post, a solid post with the wide mirror, and the view of the pack at 1280 × 720.
- Calculated contrast using relative luminance of the opaque CSS colours. The action measures 11.81:1, the key labels and held input 18.31:1, the RPM readout 12.26:1 and the mouse button 10.63:1.
- The focused regression passed in Chrome and Playwright WebKit with reduced motion. It checks the stationary clutch-only start at GO, the keycaps, four- and five-digit revs, clutch release, reaction, restart, mouse focus and single-pointer recovery. Inspected both engines at 320 × 568, 390 × 844, 568 × 320, 740 × 360 and 1280 × 720. The compact layout leaves space below a landscape mirror. The two Hard hints can wrap separately on a narrow phone.
- A separate synthetic layout sweep exercised 18,040 combinations at 22 sizes, including eight-player timing rows, both mirror settings, blocked controls, brake, ready, red and GO states and a jump start. No measured cue or signal overlapped the timing board, mirror, race tools, speed display or pedals. The primary line stayed above its context and inside the viewport.
- A local controller simulation checked Cross, partial R2, L2, the release guard and full revs. The action rectangle stayed fixed as RPM crossed 10,000. Verified the Hard brake case with and without power, one-finger timing, an early departure and the mouse-only cycle.
- On `ef52bb2`, `npm run test:browser` passed and covered solo and room launches, pause, blur, restart, two independent touch contacts and a Hard room. The two clients agreed on the early driver's single five-second penalty and the guest's clean getaway. An initial mouse check timed out on both public and modified builds when Chrome offered a connected controller and the game showed Cross and R2. Repeated with an empty Gamepad API device list for this keyboard, mouse and touch suite. No timeout or input assertion was relaxed. `npm run test:driving` independently verified a clean controller launch at 10,126 RPM and the normal shift, brake, damage and repair paths.
- On the same build, `npm run test:gamepad`, `npm run test:webkit` and `npm run test:audio` passed. Coverage included a blocked controller, reconnect, keyboard and controller handoff, an online start, mobile jump starts and cockpit audio.
- Integrated public `c53be44` with both handling changes. The launch patch was unchanged. The production build, all 254 unit tests, the focused Chrome and WebKit checks and the layout sweep passed. The solo portion of `npm run test:qualifying` passed the rolling countdown, P8 start, trigger guard and restart into qualifying. The unit tests covered fresh grids and a post-qualifying jump.

## Review follow-up

- Reproduced **Release L2** with Cross held and S on the keyboard, while the simulated pad's L2 was untouched. The game combines brakes from all devices. The cue now says **Release brake** without guessing the source. The focused test checks that releasing S restores **Add R2**.
- At 400 × 320 the centred instruction had only 78 px for a 130 px lamp strip. At 320 × 320 it had 14 px. In these very narrow landscape and square windows, place the signal and instruction to the right of the timing rows. Leave space for the speed display and pedals. Restore the normal positions when the start cue or jump warning clears. The focused test includes both sizes.
- Rebuilt the game and passed the focused checks in Chrome and Playwright WebKit, including Cross with keyboard braking. In a separate sweep of 5,880 compact layouts per engine at 21 sizes, the cue and signal fit on screen and cleared the timing board, mirror, tools, speed and pedals. In the production build at 568 × 320, a mouse-only Hard start on red showed the five-second penalty and kept the wider steering row clear of the speed display.

## Limits

The two-client browser check after qualifying still needs a quiet run of `ROOM_ONLY=1 npm run test:qualifying`. Earlier attempts lost a clean pilot lap or timed out. During the final attempt, gaps between observed race packets reached 10.98 s for the host and 12.16 s for the guest. Both connections closed repeatedly during qualifying. The guest was out of the session when the test looked for its brake pedal, before the new grid. A repeat of the general browser suite on the combined build also missed the brief reaction readout during heavy load. These runs did not establish a pass. All rooms were local. Touch and controllers were emulated. No physical-device, wide-area network or first-time driver study was performed.
