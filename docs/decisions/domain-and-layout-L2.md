# L2 · Organise the repository by area

## Goal

> structure the repo better — folders by area, no behaviour change

Organise the repository by area with no behaviour change: group `src/` into folders with CSS alongside the UI it styles, put server code under `server/`, split tests into `tests/unit` (`node --test`) and `tests/browser` (the `.mjs` runners), move the root product and design docs under `docs/` (README stays at the root), and update every import, script, config and doc link.

## Plan

1. Map the `src/` import graph and choose folders from it (below).
2. Move files with `git mv` in one moves-only commit, so history follows each file.
3. Fix imports, package scripts, Railway and Vite config, browser-test URLs and doc links in a second commit. Run Prettier on changed files only.
4. Check: identical build output, the same unit-test count as main, `/health`, the built game and a two-client race on `npm start`, and a script that resolves every referenced path.

## How the folders were chosen

The import graph has three layers:

- Pure rules shared by the server, the browser and the tests: driving physics, the circuit, and race/session rules. The server imports only `race/`, which imports `sim/` and `circuit/`. None of these import Three.js.
- Three.js drawing: the car, the venue and the scene that composes them.
- Browser-only glue: UI, audio and the network link.

Filenames stay the same. Only folders are added.

## Folder map (old path → new path)

| Old path | New path |
| --- | --- |
| `src/main.js` | `src/main.js` (entry, unchanged) |
| `src/audio.js`, `audio-graph.js`, `audio-sources.js` | `src/audio/` |
| `src/car.js`, `car-atlas.js`, `car-chassis.js`, `car-driver.js`, `car-geometry.js`, `car-impact.js`, `car-livery.js`, `car-panels.js`, `car-shape.js`, `car-tyre-art.js`, `car-tyres.js`, `team-paint.js`, `brands.js`, `brand-paths.json`, `instruments.js` | `src/car/` |
| `src/track.js`, `line.js`, `pitlane.js` | `src/circuit/` |
| `src/sim.js`, `contact.js`, `damage.js`, `transmission.js`, `guidance.js` | `src/sim/` |
| `src/race.js`, `start.js`, `qualifying.js`, `difficulty.js`, `roster.js`, `launch-practice.js` | `src/race/` |
| `src/race-link.js`, `prediction.js` | `src/net/` |
| `src/scene.js`, `optics.js`, `mirrors.js`, `effects.js`, `daylight.js`, `racing-line.js`, `garage-stage.js`, `showroom.js` | `src/scene/` |
| `src/venue.js`, `venue-batch.js`, `venue-finish.js`, `venue-pits.js`, `venue-stands.js`, `event.js`, `park.js`, `terraces.js`, `trackside.js`, `vegetation.js`, `road.js`, `surfaces.js`, `pit-apron.js`, `pit-visuals.js`, `pit-crew.js`, `pit-crew-models.js` | `src/venue/` |
| `src/interface.js`, `tutorial.js`, `player-labels.js`, `navigation.js`, `controls.js` and `style.css`, `qualifying.css`, `player-labels.css`, `tutorial.css`, `navigation.css` | `src/ui/` |
| `server.js` | `server/index.js`, with a two-line `server.js` at the root that imports it |
| `social.js` | `server/social.js` |
| `tests/*.test.js` (22 files, plus L1's `social.test.js` after the rebase) | `tests/unit/` |
| `tests/*.mjs` runners (24 files, including the `weekend.mjs` helper used by `gamepad.mjs`) | `tests/browser/` |
| `tests/frame-timing.mjs`, `tests/pit-input.js` (used by both unit tests and runners) | `tests/support/` |
| `DESIGN.md`, `PRODUCT.md`, `LIVERIES.md` | `docs/` |

What each folder holds:

- `audio/`: Web Audio engine, transmission, tyre and pit sounds.
- `car/`: car model, livery, team paint, brand artwork, tyres and the steering-wheel instruments.
- `circuit/`: Sepang centreline, racing line and pit lane geometry.
- `sim/`: car physics, contact, damage, gearbox and driving guidance.
- `race/`: race clock, lights and launch, qualifying, difficulty, roster and launch practice.
- `net/`: WebSocket link and client-side prediction.
- `scene/`: Three.js scene, cameras, mirrors, lighting, effects, the drawn racing line and the garage inspection bay.
- `venue/`: road surface, trackside, grandstands, buildings, vegetation, pit buildings and pit crew.
- `ui/`: HUD and menus, tutorial, player labels, menu navigation, gamepad mapping and all stylesheets.

## What changed besides the moves

- Every relative import, `new URL(..., import.meta.url)` path, dev-server URL (`'/src/sim.js'` → `'/src/sim/sim.js'`) and Playwright route glob (`'**/src/scene.js*'` → `'**/src/scene/scene.js*'`) was rewritten by a script driven by the map above. A glob that stops matching fails silently, so these were checked separately.
- `package.json`: `test` runs `tests/unit/*.test.js`; every `test:*` script runs `tests/browser/<name>.mjs`. `dev` and `start` still run `node server.js`.
- `vite.config.js` imports `./server/social.js`.
- README gains a **Repository layout** table and names the test folders under **Verification**. Links to `LIVERIES.md` now point to `docs/LIVERIES.md`; `docs/LIVERIES.md` links into `src/car/`. `docs/garage-presentation.md`, the `brands.js` credits comment and the `crash.mjs` usage comment use the new paths.
- `tests/unit/motion.test.js` gives the extraction command for its optional `MOTION_BASE=1` comparison with the new path `src/net/prediction.js`. The command in the older trails points at the old path.
- Prettier ran on the changed code files. It rewrapped two import lists (`src/sim/contact.js`, `src/venue/pit-visuals.js`) that became longer than 110 characters.

## Rebase on L1

L1 (`9274ee8`, `409353f`) merged first. Its edits are kept in the moved files:

- `server/social.js` and `tests/browser/social.mjs` use `https://f1.ameeet.dev/`.
- In `tests/browser/social.mjs`, the one conflict resolved to keep both the new origin and the deeper `../../dist/` path.
- L1's new `tests/social.test.js` moved to `tests/unit/social.test.js` and imports `../../server/social.js`. This happens in the second commit, so the first stays renames-only.
- README keeps L1's play link and release paragraph.

Main then gained `b8ccdb4` (Intermediate wheelspin limit), so the branch was rebased again:

- Its edits to `src/sim.js`, `src/interface.js`, `src/style.css`, `PRODUCT.md`, README and three tests followed the renames.
- One conflict, in the `tests/unit/difficulty.test.js` imports, kept main's two new imports (`step` and `steeringAxis`) under the new paths.

## Verification

All results are for the head rebased on `b8ccdb4`. The same checks also ran against the earlier bases: `d63df2d` gave 159/159 tests on both sides, and `409353f` gave 163/163. Both produced the same build result.

- **Build:** `npm run build` on main `b8ccdb4` and on this branch both write 33 files with the same names apart from content hashes.
  - 32 files are byte-identical.
  - The entry chunk has the same SHA-1 (`6f673f8…`) under a new name hash: `index-B-DiqSCf.js` → `index-CCe8RQkQ.js`.
  - `dist/index.html` differs only in that script name.
- **Unit tests:** `npm test` passes 165/165 on main and 165/165 on this branch.
- **Built server:** with `PORT=8137 npm start`, `/health` returns `ok 200`. `/` serves the game card with `og:url` `https://f1.ameeet.dev/`, and `/?room=ABCDE` serves the invite card.
- **Two-client race:** under the shared test lock, `PORT=8137 node server.js` was run on this build, then `URL=http://localhost:8137 npm run test:race`. Both clients connected, finished one lap with 0 resets (118.914 s and 119.662 s) and got identical results and rematch rooms. Exit code 0.
- **Path check:** a script resolves 466 references and finds 0 missing. It covers:
  - `package.json` scripts, `railway.json`, `.railwayignore` and `index.html`;
  - every relative JS import and URL in `src/`, `server/` and `tests/`;
  - every runner dev URL and route glob;
  - every Markdown link and the backticked paths in docs that are not trail files;
  - every `node tests/...` command.

## Assumptions

1. **A root `server.js` stays as a two-line entry.**
   - Why: `railway.json`, `npm start`, `npm run dev`, the online unit test and the README all start `node server.js`. Merging main deploys to Railway, so the deploy config stays untouched. `resolve('dist')` and Vite's middleware root use the working directory, which is unchanged.
   - Files: `server.js`, `server/index.js`.
   - Reverse: point `railway.json` `startCommand` and the `dev`/`start` scripts at `node server/index.js`, change `online.test.js` to spawn `server/index.js`, and delete the root `server.js`.
2. **`tests/support/` holds helpers used by both test folders.** `frame-timing.mjs` is imported by `unit/render.test.js` and two runners; `pit-input.js` by `unit/pit.test.js` and `browser/full-race.mjs`. This goes beyond the two folders in the brief.
   - Files: `tests/support/*`, and the imports in those five files.
   - Reverse: `git mv` both into `tests/browser/` and change the unit imports to `../browser/...`.
3. **`tests/browser/` also holds WebSocket-only runners** (`crash`, `full-race`, `grid-rejoin`, `qualifying-race`, `assets`) and the `weekend.mjs` helper used by `gamepad.mjs`. They run against a live server like the Playwright runners and are started by `npm run test:*`.
   - Reverse: move them to another folder such as `tests/live/` and update their `package.json` scripts.
4. **Filenames are unchanged**, so `src/car/car-chassis.js` keeps its `car-` prefix. This keeps every move a pure rename and keeps `git log --follow` and grep habits working.
   - Reverse: a later rename-only commit.
5. **Historical decision trails are left as written.** Their backticked `src/...` and `node tests/...` paths record the tree at the time. Their Markdown links only point to sibling trail files and still resolve. README links `race-weekend-L10.md` as the performance procedure, so README now says its render runner is `tests/browser/render.mjs`.
   - Files: `docs/decisions/*.md` (unchanged), `README.md`.
   - Reverse: rewrite the paths inside those trail files.
6. **Markdown was not run through Prettier.** `README.md` and `LIVERIES.md` were already unformatted on the base, so formatting them would add unrelated churn.

## Needs a decision

1. **Local `.impeccable/` metadata points at the old paths.** `.impeccable/` is gitignored and untracked at `d63df2d`, so it cannot change in this PR. It exists only in the main checkout. Impeccable's `context` command resolves `docs/PRODUCT.md` and `docs/DESIGN.md`; a test copy found both after the move.
   - The two surface briefs need path updates:
     - `.impeccable/surfaces/index-html.md`: `src/style.css` → `src/ui/style.css`. `src/main.js` stays. Its `FINISH` line names `DESIGN.md`, which is now `docs/DESIGN.md`.
     - `.impeccable/surfaces/garage-inspection.md`: `src/garage-stage.js` → `src/scene/garage-stage.js`, `src/scene.js` → `src/scene/scene.js`, `src/showroom.js` → `src/scene/showroom.js`.
   - Options: 1) apply these edits in the main checkout after this PR merges (recommended); 2) leave them, since the files are local notes.
   - Meanwhile: nothing changed outside this worktree.

## PR review

A native Claude subagent (claude-opus-5-5) reviewed head `fdf772c` read-only. It reported five findings:

1. **High:** main had moved to `b8ccdb4` and the PR conflicted in `tests/unit/difficulty.test.js`. **Fixed** by rebasing, with the conflict resolved under the new paths. 165/165 tests pass.
2. **Low:** the optional `MOTION_BASE=1` baseline in `motion.test.js` no longer had a working extraction command. **Fixed** by documenting it in the test.
   - After the fix, the extracted module imports resolve.
   - 4 of its 8 comparisons fail, and main fails the same 4 with its original command. That predates this PR and is listed as a follow-up.
3. **Low:** the two-client race smoke test was not yet recorded. **Fixed**: it is now recorded under Verification.
4. **Low:** `.impeccable/` still uses the old paths. It is outside the PR and stays under Needs a decision.
5. **Nit:** the renames-only first commit cannot run on its own. **Declined:** the brief asked for a moves-only commit followed by a path-fix commit, and Railway deploys only the tip. A bisect can skip that one commit.

## Follow-ups

- `MOTION_BASE=1` comparisons: 4 of the 8 cases fail when a module is compared with itself, on main as well. The cause is unknown and was not investigated here.
