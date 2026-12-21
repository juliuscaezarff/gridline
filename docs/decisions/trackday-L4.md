# L4 · Track Day garage and driving

## Goal and plan

Get friends from either unlisted URL to a Sepang race without touching Formula startup, records or menus. Reserve the visible canvas for the selected road car, collect the plate and invite, then run practice locally or follow the authoritative room through results and rematch. Use the L1 imports directly. Exercise the entry with isolated substitutes until integration.

## Controls

- Click a model or use ← / → or the bumpers. Drag or use the right stick to orbit. Zoom with pinch, wheel, buttons or triggers. Edit the plate before joining or use **Change car & plate** in the lobby.
- Navigate with Tab and Enter, or the D-pad / left stick and Cross / A. Circle / B goes back. Select an input with the controller to open its keypad. Menu / Options activates the primary command.
- Drive with WASD or arrows, Space to brake, or left stick and RT / R2 for gas and LT / L2 for brake. Hold an arrow and pedal together on touch. Slide inward to unwind steering or down to ease off a pedal.
- C or Y / Triangle switches cabin and chase. H or D-pad up toggles headlights. R or X / Square resets. M or D-pad down toggles audio. Esc or Menu / Options opens controls and exit. Practice pauses there. Online time continues with neutral input.

## Decisions and reversal

- Nothing blocks integration. Practice uses stock so each car can be tried at its own pace. For parity with the default one-lap equal race, change the practice setting in `main.js`. Room settings and same-model choices come from L2.
- Interpolate poses in L4, about one 20 Hz snapshot behind, to avoid stepping between packets. Keep the latest server classification and countdown. L6 draws supplied poses and sizes to the canvas display box. To compare direct drawing, use the latest state instead of sampling `motion.js`. A 12-second command timeout returns to setup with the code retained for manual retry.
- Revert the L4 commit to restore the L1 entry. It changes `trackday.html` (loading/retry only) and `src/trackday/main.js`, adds sibling `controls.js`, `view.js`, `motion.js` and `trackday.css`, this trail and the tests below. Optional browser cleanup removes only `trackday-name`, `trackday-car` and `trackday-sound`.

## Evidence

- Node 24, `node --test tests/unit/trackday-{motion,roster}.test.js` passed 4/4 including angle wrap, shuffled cars, stale packets, resets and stalls.
- `node tests/browser/trackday-garage.mjs` passed in Chromium. Its isolated Vite runner aliases only the four missing imports to `tests/support/trackday-fixture.js`. Checked both URLs, four choices, editing, exact clipboard URL, host and guest, settings acknowledgement, 60 Hz practice, 20 Hz input, interpolation, neutral on blur, results, rematch, errors, retry and disposal. Includes simulated gamepad and Chromium two-touch events. The intentional renderer exception exercises Retry.
- Initial overflow check caught skewed backgrounds. Inset them and tightened the smallest layout. Captures and overlap checks passed from 320 × 568 through 1400 × 800 including phone landscape. Screenshots stay local.
- In an isolated copy with the same four test replacements, `npm run build` and `tests/browser/trackday-entry.mjs` passed on dev and built servers. Only the Track Day bundle contained the plate storage key.
- L7 should repeat with real siblings, two clients, actual models and audio. Camera framing, physical devices, network feel and full laps remain unverified here.
