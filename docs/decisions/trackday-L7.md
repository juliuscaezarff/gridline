# L7 · Integrated Track Day

## Goal and plan

Ship a passcode-free Sepang garage for friends on the existing server. Keep Formula play, discovery and records separate. Merge the room, driving, garage, model and scene commits over the foundation, check the production graph, then drive two real clients through the built page.

## Decisions and reversal

- The simulation owns both deadlines in `src/trackday/race.js`. Classify at the earlier of 180 seconds after the winner and 600 seconds per lap from GO. `server/trackday.js` calls the same function on departure so the last retirement can settle results immediately. Change the constants and deadline tests together. GP keeps its existing finish rule.
- The first build pulled the Formula roster into the road bundle through pit signs. `src/scene/scene.js` supplies the existing drivers to the shared venue. Without them, `src/venue/` draws numbered Sepang bays. `src/net/name-rules.js` shares validation and escaping while GP keeps its own storage helpers. The road garage uses only its own keys.
- Rooms start with one equal lap, allow duplicate models and offer stock tuning. Practice uses stock. Retain the common equal contact body and longer stock Vitara for fairness. Visual lengths including trim exceed the stock contact lengths by about 11–12 cm. Tune in `driving.js` if contact feels wrong.
- No open decision or schema migration. Revert the integrated PR as a unit and rebuild to remove the entry, assets and server endpoint together. A server restart drops in-memory rooms. Optional browser cleanup removes only the three Track Day keys.

## Proof

- Node 24, `npm ci`, `npm run build`, production `tests/browser/trackday-entry.mjs` and `npm run test:assets` passed. All 54 files matched. `tests/browser/trackday-build.mjs` follows static and dynamic imports from public and road entries and rejects test modules in either graph. All 12 public chunks excluded Track Day, and all seven road chunks excluded GP roster and storage.
- `CHANNEL=chromium MESA=1 xvfb-run -a node tests/browser/trackday-race.mjs` on local production passed after a terminated SwiftShader run. Two pages created a room and joined by invitation. The i20 and Venue drove under keyboard input and agreed on 849 consecutive 20 Hz snapshots, including GO and headlights. Checked both garages, cabin, chase, plate, guest DNF and solo driving. No page errors or GP API requests.
- Focused GP and road suites passed 101 tests plus an overlapping 100-test rerun after isolating signs and names, including rematch, GP reconnect, cross-game joins and both deadlines. The short room test clock keeps real classification and proves input still moves a driver 179 seconds after the flag and after 30 minutes in a five-lap race.
- Two additional stock sockets received 95 matching snapshots at three-tick intervals. At tick 102, Xcent and Venue reached 5.01 and 6.70 m/s. Disconnect transferred the host and marked the departing driver DNF. GP player, race, trend and leaderboard rows stayed empty.
- Chromium scene and audio checks on Vite with all four shipped GLBs passed. Verified cabin sightlines, chase, five seats, wheel motion, independent plates, headlamps, brake lamps and 13 audio renders. No rig overrides.
- Leave complete online laps and rematches, physical controllers, phones, WebKit and device performance to post-merge testing. Captures stay in ignored test output.

## Review follow-up

- Compare the interpolated crossing time with the shared cutoff before recording the lap. The new race test puts two crossings on opposite sides of the limit in one tick. Treat stick motion as D-pad navigation only outside driving. The garage controller test checks diagonal steering leaves light and sound settings alone.
- `tests/unit/trackday-rooms.test.js` also runs two loopback sockets against the production room and physics, advancing only the clock. The stock Venue and Vitara finished at 222.938 s and 230.015 s. Both peers agreed on every packet, results, restored lobby and fresh rematch grid.
- The GP grid render retained its Formula signs and lights. The production two-page run preceded the review changes. Rebuilt and repeated entry, assets, graph, garage controls and road tests after the fixes.
