# L12 · Track Day controls and difficulty

## Goal and plan

Give the four road models GP's default keyboard, touch and standard controller response. Keep Track Day's cameras, lamps, plates, invites and automatic three-second race start. The new GP handling and lap rules supersede the L1, L3, L4 and L7 tuning decisions.

1. Trace GP's per-frame input and the server's device tags, then use its helpers in the Track Day controls.
2. Connect garage preferences, acknowledged host settings, guest display, rematches and the local racing line.
3. Compare samples with GP, check the menus and input cadence in an isolated browser, then build and hand off to L16.

## Decisions and reversal

- GP's default Auto and Standard profiles apply to everyone. Use the latest local driver's speed for key response, with the grid throttle held through GO. The simulation owns steering lock and difficulty assists. Keep Track Day's reset pulse, headlight state and packet cadence in `src/trackday/main.js`.
- One garage difficulty applies to solo practice and creating a room. Lobby settings stay in that room, so a host, guest or rematch cannot replace the garage choice. Use separate garage selectors and keys if independent defaults for the two actions become necessary.
- Keep the racing line preference local. Hard suppresses it for this session and leaves the saved preference intact. Remove only the new `trackday-difficulty` and `trackday-racing-line` keys to clear these choices.
- No blocking decision. L16 will integrate server, renderer, instruments and ranking changes. Revert the L12 changes with the associated difficulty contract if restoring the prior behaviour.

## Evidence

- Base `75d62f52`. No project AGENTS.md. Node 24.22.0 and serialized `npm ci` passed. Checked README, prior trails, GP's `src/main.js`, `src/ui/input-profile.js`, `src/ui/controls.js` and `server/leaderboard-rules.js`. Server accepts keyboard, touch and controller.
- Round 1. `node --test --test-concurrency=1 tests/unit/{input-profile,gamepad,trackday-controls,trackday-motion,trackday-roster}.test.js` passed 30/30. Compared GP and Track Day frame samples, including speed changes, direction changes, analog dead zones, mixed devices, touch slides and cancellation, held RT through grid entry, rearming, focus, hotplug and one-shot recovery. Initial Chromium run reached GO after the host acknowledgement, refusal and car edit checks. A 50 ms packet gap could pass in a single display frame. The revised fixture covers the same three metres in 12 ticks, below the snapshot discontinuity threshold and above the 100 ms maximum frame. Keep the intermediate-pose assertion.
- Round 2. `CHANNEL=chromium MESA=1 xvfb-run -a node tests/browser/trackday-garage.mjs` passed on an ephemeral loopback port. The test replays GP key shaping at the browser's actual frame intervals and compares every sample sent during the trace, including a guest at 80 m/s beside a stopped host. Checked 60 Hz practice, 20 Hz rooms, two-touch half travel and cancellation, standard pad analog values, held trigger, rematch, settings rejection, stale broadcasts, read-only guests, host transfer, plates, invite links and blocked storage. The renderer error is deliberate for Retry. `npm run build` passed. Inspection of the phone capture showed the lowest button tight against the 390 × 844 viewport edge. Tighten portrait spacing and check action visibility explicitly.
- Round 3. Repeated the 30 unit tests, isolated Chromium suite and production build successfully. Confirmed a held RT sends zero gas on the room grid until released and pressed again, then keeps full throttle through GO. A guest keeps focus in Controls during host changes and sees the line disabled on Hard. Inspected desktop, 390 × 844, 320 × 568 and landscape captures. The 390 px garage shows every action. At 320 px the first action is visible and the rest scroll into view. Screenshots remain ignored.
- An in-memory production graph check followed normal and dynamic imports. All 12 public chunks excluded Track Day, both graphs excluded test modules, and the seven road chunks shared GP controls, input profiles and difficulty definitions with the public build. Heavy commands ran one at a time under the shared lock.

## Integration notes

- The isolated browser runner supplies the L11/L13 contract through `tests/support/trackday-fixture.js`, the only support file changed outside the main area. Its driver uses GP's real `makeCar` fields. Production keeps its direct imports. The test's flat canvas cannot validate road markings, car framing, audio, physics, repairs or rankings.
- GP's online menu holds the brake except on Hard. Track Day sends that input while the race continues and sends neutral immediately on blur. Solo pauses. Keep `input.device()` for L15 and the fifth renderer argument `{ showLine }` for L13. The local garage default and room choice use GP's difficulty names and validator.
- L16 should repeat the combined room and solo checks with the actual simulation, GP car fields, line, HUD and lap reports. Update the old production race expectation for equal performance, the build graph's blanket exclusion of GP race modules and any old HUD or API selectors alongside the owning changes. No physical phone, hardware controller or live service was used here.
