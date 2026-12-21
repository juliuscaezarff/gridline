# L16 · Finding and replaying the illustrated tutorial

## Goal and plan

A driver who had used the older tutorial could miss all three slides. A driver without an active controller could miss its instructions. Reproduce both cases on the public build, separate the two records, add direct replay, then check the real game with different devices, storage permissions and invitations.

## Decisions, assumptions and reversal

- The old offer and the first slides both wrote `rgp1-tutorial`. On the public base, a clean profile saw slide 1. Each of `seen`, `skipped` and `completed` alone led to Home, as did a completed profile with `#tutorial`. There was no Controller selector. There is no reliable migration. Even drivers who already saw the illustrations may see them one more time.
- In `src/main.js` and `src/ui/tutorial.js`, only `rgp1-briefing-v1` gates the slides. Skip records `skipped`. Finishing or choosing Try the controls records `seen`. Opening, turning pages, closing early or arriving by invitation records nothing. The hands-on lesson keeps its own key. A skipped replay keeps an earlier completion. Storage falls back from local to tab to page memory. With neither store available, a reload starts fresh.
- Only the exact `#tutorial` fragment requests replay. Replace it without rewriting the path, query or history state. An invitation wins on load. In an open game only idle Home acts on the request. The Quick tutorial button follows the three modes in `src/ui/interface.js`. The written guide remains alongside it. `src/ui/welcome.js` shares the description and guide link with the static page.
- In `src/ui/guide-hints.js`, `briefing.js`, `tutorial.js` and `navigation.js`, show the active device unless the driver picks Keyboard, Controller or Touch. The choice lasts through practice, including mouse and keyboard navigation, then resets on exit. Show PlayStation and Xbox names together. Cross stays the clutch during pedal practice. Left and right change the focused hint there. No driving inputs or preferences change. The layout is in `style.css`, `briefing.css` and `tutorial.css` under `src/ui/`.
- To reverse, restore the L7 startup gate and menu, original hints, styles, tests and returning-driver fixture together. Leave stored keys in place. A future substantially different guide can change the briefing version independently.

## Verification

- Reproduced on `c53be44`. On the feature build, Chrome and WebKit opened slide 1 for clean and legacy-only profiles. The browser checks in `tests/browser/briefing.mjs` cover all three illustrations, button labels and spoken descriptions, device changes, explicit choices without a controller, progress on reload, blocked storage, direct replay and mixed invitation URLs. No circuit request, race connection or sound was needed to view the introduction.
- Checked Home, the slides and practice with and without the controller legend. The layout sweep covered 29 viewport sizes including 320 × 568 and 568 × 320. The captures exposed a cramped Xbox upshift label and short-screen footer collisions. The tests now check label overlap and another small landscape layout. `tests/support/menu-cover.mjs` waits for the matching portrait or landscape image before decoding it. Returning-driver fixtures seed the new tab marker. Fresh and invitation profiles stay unseeded.
- The standard Gamepad API was simulated. Controller navigation reached Quick tutorial, changed hints during practice, required release after selection and returned to Single player. Phone sizes and touch were emulated. Physical phones and controllers remain unverified. All rooms stayed local.
- The production build and all 254 unit tests passed. Chrome and WebKit ran the briefing, Controls and hands-on suites. They covered a controller preview without hardware, keyboard and touch, saved Garage and room drafts, failed or interrupted launches and two-player grids. Hash changes left active lobbies and races alone. SEO, invitation privacy and performance-mode checks passed.

## Integration and review

- Integrated public `c286c61`. The unchanged `tests/browser/launch-cue.mjs` uses the shared returning-driver fixture and passed in Chrome and WebKit. The full race check and simulated controller suite passed on a quieter host after earlier timeouts and missing frames. The same assertions and time limits applied.
- Selecting Controller with **Tap to hold** on could still suggest tapping the clutch. Keep Cross and R2 as physical holds. A pedal held on screen by a click, touch or Enter stays held across hint changes and needs a second tap to release. The lesson checks exercise both the controller and a hardware-free preview.
- Simulated losing a valid invitation before the game started. The previous fragment, storage and privacy checks still passed. The mixed-link check now also requires the prefilled room code and no slides before leaving the page.
