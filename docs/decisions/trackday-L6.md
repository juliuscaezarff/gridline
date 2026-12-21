# L6 · Road presentation and sound

## Goal and plan

Frame one road car in the garage, drive Sepang from its cabin or chase mount, and hear nearby friends. Keep the L1 frame API synchronous. Load GLBs behind it, reuse the workshop and Sepang geometry, then check the scene and mix independently of the UI and simulation.

## Files and reversal

- `src/trackday/renderer.js` owns the WebGL context, resolution, GLB cache and per-seat clones. `vehicle.js` handles poses, steering, wheels, plates, lights and distant traffic. `stages.js` supplies the bay, road, sky, shadows and cleanup. `views.js` positions the cameras.
- `src/trackday/audio.js` synthesises local and nearby engines in Web Audio. No recordings or new static assets.
- Tests are `tests/unit/trackday-views.test.js` and `tests/browser/trackday-{scene,audio}.mjs`. Revert the L6 commit and remove the two imports and calls in the integrating UI together. No Formula source, route, storage or protocol changes.

## Reversible decisions

- Keep the measured garage bounds centred, at most 88% wide and 68% high before zoom. Fit the lens within the bay instead of moving through its walls. Adjust those fractions in `garageView` if integrated controls overlap.
- Start circuit preparation 350 ms after the first loaded garage car, or immediately on race entry. This favours a quick first race over deferring the whole circuit until GO. Load one template per requested model, with independent seat transforms and plate textures. On failure, show garage status, retain a simple traffic silhouette on track and retry after 30 seconds. Distant traffic uses that silhouette past 65 m on touch or 105 m elsewhere.
- Use one local headlight beam plus visible lenses on every nearby car. Hide transparent glazing from the driver's eye. Confirm the final glass, dashboard, wheel pivots, lights and plate clearance with L5 assets before tuning mounts or per-material visibility.
- The four harmonic profiles are design choices for audible separation. Use the actual RPM and a two-revolution cycle, with a three-pulse Venue and four-pulse alternatives. Change `profiles` to retune. No blocking decision.

## Checks

- Node 24, `node --test tests/unit/trackday-views.test.js` passed 3/3 including 144 orbit and aspect combinations, signed stations, slopes, reset and fence clearance.
- Run the browser scripts individually against local Vite with `URL` and `CHANNEL=chromium`. Scene smoke used temporary GLBs with L1 mounts, simple geometry and transparent windows via `RIGS`. Captures stay in ignored test output. The garage passed at 1080 × 620 and 390 × 844. Five seats included two i20s. Tested delayed selection, malformed GLB and retry, outward plates, independent controls and lights, unobstructed forward rays, cabin and chase renders, return and disposal. A stale test reference after caching bounds was corrected. On the bend, simulated slow frames reduced the 844 × 390 touch canvas to 633 × 292. No WebGL or page errors.
- Audio initially clipped at 1.12 with eight synchronised engines. Reducing remote gain and limiting peaks brought that case to 0.82. All 13 offline cases and real Chromium gesture, resume and close passed, including RPM, load, speed, shift, stereo distance, silence and restart.
- A temporary Vite build imported both APIs in memory. All 12 public JavaScript chunks reachable through static and dynamic imports had zero Track Day modules or model URLs. The road graph excluded Formula car, scene, pit crew, simulation and sound entry modules. Shared venue code changes chunk boundaries.
- L7 should repeat both scripts without `RIGS`, inspect every final car in both views with L4 controls, run the combined build isolation check and verify audio on device. Final models, actual UI and rooms, physical phones, speaker quality and frame rates remain unverified.
