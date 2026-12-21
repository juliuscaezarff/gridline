# L7 · First drive and control reference

## Goal and plan

Show new drivers how to get moving before they reach the menu. Make the keyboard and controller mappings easy to inspect separately. Trace the existing menu, launch and input rules, build the illustrated steps and tabs, then check the built game with fresh profiles, returning drivers and room guests.

## Assumptions and reversals

- Three slides cover a grid start, one bend and an upshift. The red lights and the second-to-third shift change once, silently. The static drawings include both pedal states, direction of travel and the gear change. Next, Back and Skip stay under driver control. To change the sequence, edit the slide list in `src/ui/briefing.js` and the SVGs in `src/ui/briefing-art.js`.
- Reuse `rgp1-tutorial` so returning visitors keep their previous choice. Only a fresh non-invitation visit opens the guide. Finishing it counts as seen. Only the hands-on lesson can earn completed. If local storage is blocked, the choice lasts for the tab. With both storage areas blocked it lasts until reload. To make the slides replay-only, start non-invited drivers on Home in `src/main.js`.
- Treat both learning paths as menus, outside live room and driving state. This keeps first visits on the still cover and lets Controls return to the previous menu with its draft intact. A room link goes directly to Multiplayer. Before joining, drivers can choose either lesson from Controls. The static guide and metadata stay available without JavaScript.
- Keyboard and Controller are reference tabs. Opening Controls with the gamepad selects Controller. A pointer or keyboard selects Keyboard. Once open, only explicit selections change the tab. Reopen to choose the default again. To change the default, adjust the initial `selectBindings` call. To restore a combined list, replace the tab switch and render both columns from `src/ui/bindings.js`. The in-race input settings remain separate.
- Show touch hints only where the cockpit exposes touch pedals and paddles. A laptop with a secondary touchscreen may still need keyboard controls. Keep the pointer and hover queries in `src/ui/briefing.js` and `src/ui/style.css` together if cockpit availability changes.

## Open decisions

None. The final slide offers the existing hands-on exercise as an optional next step. The primary action returns to the menu.

## Verification

- All 201 unit tests, the production build and the controller and input profile checks passed. The hands-on lesson passed in Chrome and WebKit, including release before driving, incorrect inputs, retries, practice from Controls, leaving a garage draft and joining a two-player grid.
- Chrome and WebKit ran the built game with a fresh profile, all three saved outcomes, blocked storage and a room invitation. The slides kept the cover visible without starting audio, requesting the circuit or opening a race socket. The no-JavaScript guide, WebGL failure and retry, live invitation and reconnect checks also passed.
- Inspected all three slides and both tabs after fonts loaded. Checks included 320 × 568, 390 × 844, 568 × 320, 740 × 360, 1152 × 720 and 1440 × 900, plus reduced motion. The checks caught a tablet overlap in the controller legend and a WebKit tab-order issue. The legend now clears the logo and Tab reaches the actions in reading order.
- Review found three cases to cover. An extra touchscreen must not advertise hidden paddles, closing Controls with the keyboard should restore focus to the opener, and finishing practice should distinguish the saved Garage preference from Hard's manual gearbox.
- Run `npm run test:briefing` and `npm run test:controls` against the local server. Set `WEBKIT=1` to repeat in WebKit and `CAPTURE=1` to write local screenshots under `test-results/briefing`. Phones were emulated and the standard Gamepad API was simulated. Physical devices remain unverified.
