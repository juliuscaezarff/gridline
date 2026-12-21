# L19 · Controller prompts

## Goal and plan

An EvoFox driver had to hold A while the game told them to hold Cross. Reproduce it on the public build, trace the existing standard gamepad positions, then use one set of names and artwork everywhere. Make the labels easy to change before and during a race. Check the same launches, practice sequence, recovery and mixed inputs again through the game UI.

On public main at `1726aa7`, Chrome with a simulated standard EvoFox showed **Hold Cross × + R2**. Button 0 alone produced 4,200 RPM and **Add R2**. With button 7 held, the game showed **Release Cross ×** at GO. Releasing button 0 produced a reaction time. The mapping was already correct.

## Decisions and assumptions

- **Choose the labels once.** Auto-detect is the default. PlayStation and Xbox / EvoFox are explicit overrides. Use the same three buttons in Controls → Controller and Race menu → Controls, with the current launch combination beside the label. A setting only in the cockpit would leave first-time drivers guessing at the grid.
- **Use the pad the game reads.** Browser IDs can be incomplete. Recognize named Sony, PlayStation, DualShock, DualSense, Xbox, XInput and EvoFox devices and known Sony and Microsoft vendor fields locally. A bare Wireless Controller or a missing pad gets both sets of labels and position hints. Guessing a brand would give some players the wrong instructions. A controller in a compatibility mode can identify as another family, so an explicit choice always wins, including during preview and reconnect.
- **Keep the preference independent.** Only `auto`, `playstation` or `xbox` goes into `rgp1-controller-layout`. Invalid values fall back to Auto-detect. If storage is unavailable, a choice still lasts for the page. The label resolver retains only the detected family. It never saves or sends the ID. Tutorial device, progress, Input mode, key steering and Garage choices have their own lifetimes.
- **Keep the existing positions.** Button 0 selects or holds the clutch, 1 goes back, 2 recovers, 3 toggles the mirror, 4/5 shift down/up, 6/7 brake and accelerate, and 9 opens the race menu. Use Cross / A and Square / X to distinguish the bottom and left buttons. Leave the input sampler, thresholds, physics, start timing, braking and room protocol alone.
- **Keep actions legible.** The amber grid cue uses compact paired keycaps for an unknown pad. The guide and practice spell out the names. Refresh only changing labels so an override or reconnect keeps focus. Show the existing release guard when a selection is held into practice. Clear a stale disconnect notice when another pad takes over.
- **Separate pausing from unplugging.** A paused driver can still see the grid behind Controls. Clearing input on pause used to replace A + RT with Shift + W. Remember the detected family for that display until the controller disconnects. A saved layout without a connected pad still previews in the guides and leaves keyboard and touch race prompts alone.

## Scope and reversal

`src/ui/controller-layout.js` owns detection, names and face artwork. `src/main.js` observes the sampled pad and saves the choice. Bindings and navigation in `src/ui` share the picker, menu guide and focus styles. The briefing, guide hints, tutorial and interface use the same names for artwork, accessible descriptions, coaching, setup, launch and repair. The README, product notes and How to play explain the setting. Unit and browser tests cover the display contract, with a dedicated `npm run test:controller-layout` script.

Revert the display changes, tests, script and guide updates together. The unused preference is safe to leave in place. Keep Quick tutorial, Tap to hold, the separate progress records, the driver's confirmed gearbox on every difficulty and any later navigation changes.

## Verification

- Used local production builds, private test servers, simulated standard pads and emulated phone viewports. No physical device or deployed session was used. Screenshots stay in ignored `test-results`.
- Before #23, the production build and all 262 unit tests passed. These include both physical mappings through the real sampler, active standard pad selection, unknown IDs, invalid settings and changing between Auto-detect and an override.
- The same EvoFox launch now shows **Hold A + RT**, **Add RT**, **Hold A** and **Release A**. PlayStation shows **Hold Cross × + R2**, **Add R2**, **Hold Cross ×** and **Release Cross ×**. Releasing button 0 with 7 held produces a clean start. An early release with power still earns +5 s.
- Checked all three slides at 320 × 568, including the Manual shift explanation, and layout controls at 320 × 568, 568 × 320, 740 × 360 and 1280 × 720. Checked 320 × 320 launch prompts, including the longer unknown-pad guard. Hard setup with a personal best and qualifying on or off fits at 1152 × 720 and 1280 × 720 with either family, a generic pad or no pad.
- The Controls, briefing, practice and launch checks passed in Chrome and WebKit. Covered reduced motion, concurrent touch and controller use, keyboard and D-pad focus, Tap to hold, Quick tutorial, a saved override with no pad, denied storage, reconnect and direct invitations. The guide also fits at 320 px with JavaScript disabled.
- The controller weekend completed the lesson, qualified and launched from P8, then drew a penalty for jumping from P4. The qualifying suite matched two clients before and after GO, restored the host in P2 and required fresh launch input after a held trigger. The browser, input modes, performance, Inspect and driving checks passed. The driving check initially paused during a touch shift and passed unchanged on rerun. A damaged car showed Square on PlayStation and X on EvoFox before button 2 repaired it.
- The difficulty suite initially timed out waiting for the Intermediate race clock. The unchanged rerun passed all three difficulties, Hard with either gearbox, guest draft focus, the confirmed seat on both clients and the saved Automatic choice on reload. Mobile WebKit also passed orientation, shifts, braking, the pit drill and a jump start.
- Local screenshots exposed a crowded dual-label menu legend and a stale disconnect notice on an immediate swap. Tightened the paired legend and checked that unplugging still shows the notice. The rotation test once measured a detached panel. It now waits for the replacement and asserts that it retains focus. A WebKit check matched **Hold A** inside the previous **Hold A + RT** frame. Waiting for the full text fixed the test without changing HUD timing.
- Checked the diff and changed content with Prettier. Kept the README's existing compact table spacing. The formatter differed only in table padding on both base and branch.
- No open product decisions. Button 9 uses the same names in setup, Controls and the cockpit.

## Review follow-up

The independent review of `595b255` found that a saved Xbox preview could make the recovery button announce X with no controller attached. Keyboard X glances right. The new Free practice check reproduced that description before the fix. Race buttons now identify R, C and Escape as keyboard shortcuts and add the labelled controller shortcuts only while a pad is connected. Race and Inspect descriptions refresh on unplug and reconnect even during a saved override. The controller test checks this with a saved Xbox layout, no pad, a Sony pad and an EvoFox.

## Direct menu controls

Integrated public main at `719f1bd` after review. A separate local build of that revision reproduced **Release Cross ×** at GO on EvoFox. The same sequence on the integrated branch showed **Release A**. Keep the direct stick and D-pad edits, stick centring across screens, button 9 shortcut and server confirmation from #23. The same shortcut confirms the Garage or starts the available race or qualifying session. Only its name and presentation change here. Reversing this feature should leave the menu actions in place.

The full **Options / Menu / Start** text overflowed beside **Start qualifying** at 320 px. Keep all three names in Controls. In the compact guide for an unknown device, use **Menu / Options**. Identified devices and saved overrides show **Options** or **Menu / Start**. The amber key outline separates the button from the action.

The combined menu check measures Team, the qualifying choice, the Start button and the host room with all three label sets across six viewport sizes. All 72 combinations fit, including 320 × 568, 480 × 320 and 568 × 320. Both stick and D-pad changed the rendered car directly. Switching a simulated EvoFox to PlayStation labels and back in Controls kept the three-lap selection. The delayed host update prevented an early start. After confirmation the server accepted one start, with a Manual host and Automatic guest.

The multiplayer check twice reported a misplaced roster at 960 × 640. The same assertion failed on public `719f1bd`. The test measured a detached sheet with zero width after the server replaced the pending settings. The live roster started at x = 627. The test now waits for Start to become enabled before measuring the confirmed Hard and Intermediate layouts. All previous checks remain in place.

After integration, the production build and all 264 unit tests passed. Chrome and WebKit passed controller layouts, Controls, briefing, tutorial and launch cues. Controller menus, gamepad, input modes, driving, Inspect, mobile WebKit, performance, the written guide, browser interactions, multiplayer, difficulty, weekend and qualifying also passed. The input sampler, server, simulation and race rules match public `719f1bd`.
