# L20 · Controller choices in Garage and race setup

## Goal and plan

Start Garage on Team and let a driver browse actual cars with the left stick or D-pad. Keep a single press of Menu / Options available for confirming the Garage or starting a valid session.

1. Reproduce the problem on the public source in Chrome.
2. Group only the adjustable fields. Keep native buttons for actions and use the existing click handlers to change values.
3. Follow room updates through the local server. Check the selected driver, gearbox and race rules on both sides of a delayed update.
4. Verify controller handoffs and screen sizes, then retest the driving and multiplayer flows.

## Assumptions

- In `src/ui/interface.js` and `src/ui/navigation.js`, a stepper is one controller stop. Focus the field and describe it with its current value. For segmented choices, focus the active button, outline the row and use the existing order and wrap. Buttons such as Inspect car, Free practice, Copy invite and AI field still need Select. The AI toggle is a separate vertical stop even though it shares a line with Laps. Remove the field markers and associated navigation and CSS to restore individual arrow stops. Tab, mouse and touch still use the native controls.
- Button 9 uses the frontmost enabled Confirm or Start action in `src/ui/navigation.js`. The action may be further down a scrollable sheet. A dialog or overlay owns input while open. `src/main.js` only pauses a session that existed before the press. `src/ui/controls.js` requires a held direction to centre on a screen change. Remove the shortcut map, hints and direction guard together to reverse this. Driving mappings and the clutch and gas release requirement stay intact.
- The server already accepts multiple settings in one request. In `src/main.js` the host sees choices immediately. One settings message can be outstanding. A matching lobby update releases any further differences together. This prevents stale values during rapid changes. Start requires confirmed choices and either AI or another connected player. The server still decides who owns a seat and when a session starts. Reverting the client queue requires no protocol change.
- `src/ui/navigation.css` uses the existing amber focus and compact Barlow Condensed lettering. The guide switches between Change and Select. Menu / Options names both layouts on this base. The separate controller layout feature can supply the button name here and in `src/ui/bindings.js` without changing any controls.

## Needs a decision

No blocking decision. Keep the current repeat delay and wrap for the stick and D-pad so a driver can hold to browse teams. A future alternative would require a release between changes to two-value fields. That can be changed independently in menu navigation after physical playtesting.

## Verification

On public `1726aa7`, Garage opened on Inspect car. A single stick deflection left Ferrari on screen. D-pad Right on Team moved to Next Team and still showed Ferrari. Menu / Options did nothing in either Garage or Single player.

The local Chrome test samples bodywork in a crop excluding names and team swatches. The sample counted 8,203 red pixels on Ferrari, 19 on Mercedes and 8,201 back on Ferrari with the stick, followed by 17 and 8,165 using the D-pad. No face-button press was needed between cars. The first layout check caught a collision between Back and the qualifying hint at 568 × 320.

The guide now uses separate vertical and horizontal arrows and clears Back. Inspected Garage, Single player and host screenshots at 320 × 568, 568 × 320, 1152 × 720 and 1280 × 720. The checks also measure the focused row after rotation. The room test caught a 1 px horizontal shift when a controller became active after pointer input. Wide rooms now retain their existing 12 px padding. At 1280 and 1440 px, losing the AI sentence as the eighth person joined moved Start up 21 px. In `src/ui/player-labels.css` reserve the same third line for the longer Intermediate description as for Hard. Remove this selector if the description fits in two lines again.

In `test:controller-menus`, the EvoFox host changed 1 → 3 → 5 laps while the first request was held. The next message contained 5 laps, AI off, Hard and qualifying on. There was no start during the pending request or while alone with AI off. The DualSense guest tried the occupied seat, stayed in Garage after the rejection and confirmed George Russell. Button 9 sent exactly one host start. The server put both drivers into Hard qualifying with five race laps and no AI. The host had Manual and the guest Automatic. After joining, the simulated guest samples neutral before pressing Menu so the connection guard sees a fresh press.

The existing controller run also exercised the normal on-screen commands, the loading dialog, Inspect, keypad, manual clutch, analog controls, pause, restart, input loss and rearming. The race weekend completed the tutorial and qualifying, launched from P8 and tested a deliberate false start. The three-driver qualifying check returned the host to P2 with fresh launch controls. Chrome and WebKit ran the Controls checks. The input modes and desktop and phone inspection suites passed. The browser suite ran with hardware gamepads hidden from Chrome to isolate keyboard, mouse and touch. Both local clients agreed on the start snapshots and the jump penalty.

The production build, all 258 unit tests and the multiplayer suite passed. At one, two, eight and back to two human seats, the desktop controls kept their positions. Guests could page through compact rooms. Host transfer, AI substitution and returning drivers passed. Prettier passed on changed code, the written guide and the decision trail. README prose matches Prettier, with the compact table style retained from the base. The staged diff passed the whitespace check.

All controller and phone checks use emulation. Rooms and captures stay local. No physical pad, physical phone, public race or deployment was tested.

## Independent review

One GPT-6.3 Astra reviewer inspected the diff at `a3b9ad76fca181ddc407700f314fdc90bcecdd56` against public `1726aa7` and the twelve screenshots. The review was read-only. Both findings were accepted.

- **Medium**. A stick returning from Down through (0.4, 0.2) could issue Right on the newly focused row. The new unit test reproduced that command. In `src/ui/controls.js`, the lower release threshold now applies only to the held direction. Other directions need a full activation. A screen change still requires centring. Chrome now checks that the curved release focuses Driver and keeps Leclerc selected.
- **Low**. At 480 × 320 the qualifying shortcut could extend past the right edge. The new layout check also found a clipped Garage selector. On narrow landscape screens with a controller, `src/ui/navigation.css` gives the form more room, hides the decorative number in the driver footer and places the shortcut below Move and Change. The host room keeps its own centred guide. This media query can be removed independently if the compact layout changes.

The production build, 259 units, gamepad and controller menu suites passed after the input fix. Inspected all three additional 480 × 320 captures after rebuilding with the layout fix. The menu suite now checks fifteen screen and size combinations.
