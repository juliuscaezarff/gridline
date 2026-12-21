# L1 · Redline Track Day foundation

## Goal and plan

Serve an unlisted, passcode-free road garage on the existing origin. Keep Formula discovery, startup, play and records independent. Add a Vite entry and static page dispatch, pin the four cars, agree the interfaces below, then check both server modes and the built import graph. L1 supplies the entry and roster. L2–L6 implement their respective contracts.

## Shared contract

- L4 owns `src/trackday/main.js` after L1. Replace the temporary list in `trackday.html`'s `main#app` and draw on `canvas#world`. Keep the page metadata static. Read the first `room` query value, trim and uppercase it, and prefill Join for five ASCII letters/digits. Copy `location.origin + '/trackday?room=' + code`. No public links, GP storage, telemetry or leaderboard calls. Use `trackday-` for local keys.
- L1 `src/trackday/roster.js` exports `cars` in order `i20`, `vitara`, `xcent`, `venue` and `carById(id)` returning a matching record or `undefined`. Records have `{id, name, paint, color, model}` (display name, paint label, sRGB hex, absolute URL path). Only these ids select cars. Multiple people may drive the same model.
- Choice is `{carId, name}`. Player is `{id, carId, name}` with an opaque string seat id assigned by L2, or `'solo'` locally. Use `cleanName(raw)` from `src/net/driver-name.js` on both ends, falling back to `'Driver'` if empty or invalid. Use this name for the plate. Settings are `{laps, performance}` with laps 1, 3 or 5 and performance `'equal'` or `'stock'`. Default to 1 and equal.

### L2 · Rooms and client

- `server/trackday.js` exports `createTrackdayServer()` returning a `WebSocketServer` in `noServer` mode. L2 owns upgrade routing in `server/index.js`. Route `/trackday/race` exclusively here and preserve `/race` for GP. Separate rooms, players and counts. Use the existing five-character room alphabet. The first connected player hosts.
- `src/trackday/link.js` exports `trackdayLink(initial, { receive, lost })` returning `{send(message), close(), get ready()}` synchronously. Connect on the same origin (ws/wss), send initial on open, JSON encode/decode internally. L4 passes plain objects. Call `receive(message)` per event and `lost(reason)` with a string on unexpected closure. Deliberate `close()` leaves the room.
- Initial commands are `{type:'create', ...choice}` or `{type:'join', code, ...choice}`. Then `{type:'choose', ...choice}`, host-only `{type:'settings', ...settings}` and `{type:'start'}`, `{type:'input', ...input}` in a race, host-only `{type:'again'}` after results to return to lobby. Validate choices and inputs server-side. Reject unknown car ids. Apply changes through the authoritative lobby.
- Events are `{type:'lobby', code, you, host, players, ...settings}`, `{type:'race', host, frame, ...state}`, `{type:'error', message}`. `you` and `host` are player ids. Retain `you` across snapshots. Server advances L3 at 60 Hz and broadcasts at 20 Hz plus start, GO and final classification. `frame` counts steps from zero. On departure, remove lobby seats or mark unfinished cars `dnf = true` and clear inputs. Drop empty rooms.

### L3 · Shared simulation for L2 and L4

- `src/trackday/race.js` exports `DT = 1 / 60`, `race(players, settings)` returning a fresh JSON-safe state, `play(state, controls)` mutating it one tick and `order(a, b)` for sorting a copy of cars by classification. For solo free driving pass one player and `laps: 0` (practice, immediate start, no finish). Solo uses the same local tick.
- `controls` maps player id to `{steer, gas, brake, reset, headlights}`. Steer −1 left to +1 right, pedals 0–1, reset a boolean pulse consumed by play, headlights a boolean held state. Missing inputs neutral. L2 retains pulses until consumed and expires stale driving input. L4 sends current controls regularly and neutral driving input on blur.
- State is `{phase, tick, laps, performance, cars, done}`. Phase stays `'race'` or `'practice'`. Signed integer tick counts up through countdown to 0 at GO. Time in seconds is `tick * DT`. Freeze at `done`. Each car exposes at least `{id, carId, name, s, d, hdg, v, steer, throttle, brake, headlights, gear, rpm, lap, split, last, best, finish, dnf}`.
- Reuse `src/circuit/track.js`. `s` is unwrapped metres along Sepang (negative on grid), `d` metres right, `hdg` radians right relative to track. Use `p = locate(s, d)` for XYZ, Three.js yaw `-(p.angle + hdg)` and road slope as in `src/scene/scene.js`. `v` is m/s, steering and pedals normalized as above, gear integer, rpm actual engine revs per minute. Lap starts at 0 before the line, 1 on first crossing. Split is the current lap start time, last/best are durations, finish is elapsed time at flag, all seconds with 0 for unset. DNF is boolean.

### L5 and L6 · Models, presentation and audio

- L5 ships `public/models/trackday/{i20,vitara,xcent,venue}.glb`, each including the cabin. Metres, +Y up, −Z forward, +X driver's right, origin on ground midway between axles. Use exact, unique glTF node names. `WheelFL`, `WheelFR`, `WheelRL`, `WheelRR` pivot at hub centres with local axes aligned to the car at rest. Front steer about Y, roll about X. `SteeringWheel` pivots at its centre about local Z.
- Empty nodes `CameraCabin` (right-hand driver's eye, looking down −Z) and `CameraChase` (desired trailing eye, L6 aims ahead). `HeadlightL`, `HeadlightR`, `BrakeLightL`, `BrakeLightR`, `PlateFront`, `PlateRear` mark lens and plate centres just outside bodywork. Local +Z points outward, +Y up for lights and plates. L6 adds light effects and nickname planes (0.50 × 0.11 m).
- L6 `src/trackday/renderer.js` exports synchronous `createRenderer(canvas)` returning `{garage(choice, dt), orbit(dx, dy), zoom(delta), render(state, you, camera, dt), resize(), dispose()}`. Garage and render draw one frame, load models asynchronously inside the renderer and tolerate missing assets. Orbit deltas in radians, positive zoom delta moves out. Camera is `'cabin'` (default) or `'chase'`. Resize to canvas display size.
- L6 `src/trackday/audio.js` exports synchronous `createAudio()` returning `{start(), update(state, you, dt), stop(), dispose()}`. Start/resume on user gesture, stop on leaving driving, allow restart. L4 owns the frame loop. Both modules read snapshots without mutation, use the player id for `you` and receive frame delta `dt` in seconds.

## Reversible assumptions and decisions

- Paint hex values in `src/trackday/roster.js` approximate the requested finishes for display. Adjust swatches and corresponding L5 materials together if calibrated colours become available.
- Duplicate models keep friends' choices independent. One lap and equal performance mirror a short, fair first race. Change defaults or uniqueness policy together in L2 rooms and L4 setup. Zero laps distinguishes local free driving without a second physics API. Change that sentinel in L3 and L4 together if needed.
- No open decision blocks integration. L7 should repeat the import and HTTP checks after all lanes land. Full gameplay, models, audio, browser and live checks are outside L1.

## Evidence

- Node 24, `npm ci`, `npm run build` passed. `node --test tests/unit/trackday-roster.test.js tests/unit/social.test.js` passed 7/7.
- `URL=http://127.0.0.1:$PORT node tests/browser/trackday-entry.mjs` (HTTP only) passed on isolated dev and built servers. Both `/trackday` and `/trackday?room=ABCDE` returned 200, identical HTML with `<title>Redline Track Day</title>`, `noindex`, strict-origin and no code. Dev loaded `/src/trackday/main.js`, built loaded `/assets/trackday-B6fBJ8br.js`, both 200.
- Root, GP invite and guide returned 200 with their original titles. Leaderboard returned 200 with temporary storage and its existing unavailable page (503) without storage. Neither public pages, sitemap nor robots exposed Track Day.
- Vite separated its generic modulepreload polyfill into a shared chunk, changing some output hashes. Traversing static and dynamic imports from all public entries in Vite's build output found 10 JavaScript chunks and zero Track Day modules or model URLs. The only other chunk was the dedicated road entry.
