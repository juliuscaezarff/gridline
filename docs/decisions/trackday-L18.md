# L18 · Original Track Day engine notes

## Goal and plan

Keep the four synthesised road engines at GP speeds. Compare #43 (`75d62f52`) with L13 (`435b4f0e`), translate only the audio input, then measure local and nearby engines in Chromium.

## Assumptions and decisions

- `src/sim/transmission.js` supplies 4,200 rpm at idle, 12,700 at the shift light and 13,600 at the limiter. Use the corresponding 850, 6,200 and 6,600 rpm from #43's `src/trackday/driving.js` for every profile. All four shared those landmarks. If the gearbox changes, update the audio anchors and matching browser cases together.
- A single straight line misses the shift point. Two straight segments change slope there. Use a straight rise to the light and a quadratic above it with the same initial slope. This keeps pitch increasing smoothly through the light. The curve is confined to `roadRPM` in `src/trackday/audio.js` and can be retuned independently.
- Apply Doppler after the conversion. Restore #43's `rpm / 6800` for power, exhaust filtering, intake and Venue turbo. Keep L13's 96 m/s wind and transmission scaling because speeds still come from GP. Gear cuts and damage remain unchanged. Revert this commit to restore L13's direct GP pitch. No pending decision or interim workaround.

## Evidence

- Node 24.22.0, `npm ci`, loopback Vite and `CHANNEL=chromium node tests/browser/trackday-audio.mjs` with installs and browser runs under `flock /tmp/redline-trackday-heavy.lock`. All 45 renders passed, along with gesture, suspend, resume and disposal. The suite retains distance, grid, impacts, mute, rematch, flat tyre and repair checks.
- At all three GP inputs the local and nearby crank oscillators reached 7.0833, 51.6667 and 55 Hz. Spectra confirmed three pulses per cycle for Venue and four for i20, Grand Vitara and Xcent. The Vitara's stronger second harmonic and Xcent's stronger third separated the four-pulse voices. Stereo subtraction isolated the rival. Both paths responded to throttle and upshifts. A 24 m/s closing speed raised the nearby crank from 25.0006 to 26.8815 Hz.
- In-memory checks covered all 9,401 integer GP revs with strictly increasing pitch and a maximum change in slope below 0.00042. Injecting unconverted revs separately into the driver and rival failed the respective idle assertions.
- Compared 12 pairs of 48 kHz stereo renders against #43 directly from Git. Each half-second render mixed a driver and a car alongside, with identical noise seeds, matched road revs, gear, load and normalised wind speed (55 m/s in #43, 96 in L13). Maximum absolute sample difference was below 0.00000024 across all four models and three landmarks. No physical listening, recordings, full build or live gameplay checks in this lane.
