# L6 · Public lap-time leaderboard

## Goal

Players can submit their best valid Sepang lap under a nickname and see it ranked, in game and on a public `/leaderboard` page. There is one board per difficulty (Beginner, Intermediate, Hard) with all-time and this-week views. The owner can hide abusive entries with a command run inside the service.

Players report their own laps. The server applies sanity limits without replaying the race, so times can be faked. The approved driver-name flow supersedes the original nickname prompt. L8 owns the name, shared validator, prompt, Garage field and multiplayer display. L6 uses those same names, keeps a copy on the ranked entries only and supplies moderation functions for L7.

## Plan

1. Measure a lap-time floor per difficulty from the simulation. Write down the data model, keys and API.
2. Build the server: rules (`server/leaderboard-rules.js`), SQLite storage in `players.sqlite` (`server/leaderboard-store.js`), and HTTP routes plus the CLI (`server/leaderboard.js`). Write the unit tests first.
3. Report laps from the client on each new per-difficulty best in every mode (`src/net/leaderboard.js`). Offer the existing driver-name prompt from results, pause and the board if the player skipped it.
4. Build the in-game Leaderboard screen (loaded on demand), the results and pause rank panel, and the public `/leaderboard` page. The page is server-rendered into a Vite-built shell and works without JavaScript.
5. Write the Playwright oracle, take screenshots, write the README section and run the full verification.

## Lap-time floor

The floors are **1:45.000 on Intermediate and Hard** and **1:56.000 on Beginner**. A submitted lap faster than its board's floor is rejected.

How they were measured. The scratch scripts were run with Node 24.22.0 against `src/race/race.js` and `src/sim/sim.js` at base `1c214ff`. `tests/unit/leaderboard-floor.test.js` repeats the key run.

- A single player car (not a bot) runs a practice session, fed `botInput(car, [], DT, 'hard')`. Its index is set to 3, the fastest AI pace slot: `0.95 + 0.016 × ((3 × 3) mod 5) = 1.014`. Each difficulty's own player rules apply: Beginner assists, Intermediate traction and stability control, and nothing on Hard.
- All three setups and both gearboxes were tried. Then the Hard AI pace was pushed up (`difficulties.hard.pace` 1.00 → 1.15) until the laps turned invalid on track limits.
- Fastest valid flying lap at the real Hard AI pace: Hard 112.713 s, Intermediate 112.280 s (High downforce), Beginner 122.363 s (Low drag).
- Pushed pace: at 1.06 the best valid lap is 110.728 s (Intermediate, High downforce). At 1.10 and above every Hard lap and almost every Intermediate lap is invalid. Beginner hardly changes (about 122.4–123.1 s) because automatic braking caps corner speed.
- Slipstream: `src/sim/contact.js` gives up to 23% less drag behind another car. As an impossible upper bound, the run was repeated with the full draft held for the whole lap. Best valid laps: Intermediate 110.193 s, Hard 110.482 s, Beginner 121.396 s.
- The floor is about 4.7% under that draft-assisted bound: 110.19 × 0.953 ≈ 105 s and 121.40 × 0.955 ≈ 116 s. The margin leaves room for a human line that beats the AI's line-following.
- Qualifying laps start rolling at 60 m/s, so they are slower than practice flying laps and need no separate floor.
- The unit test re-simulates the draft-assisted lap on every difficulty. It fails if a floor is no longer at least 4% under that lap, or if the floor is more than 15% under it and so meaningless.

## Data model, keys and API

Both tables live in the existing `players.sqlite`. The game’s database connection has no busy wait, so a locked database cannot stall a race tick.

- `leaderboard_entries` holds a random eight-character moderation handle, difficulty, owner digest, driver name, milliseconds, gearbox, input, timestamp and hidden flag. Each browser has one entry per difficulty. Only a faster time replaces the lap and its tags. A new submission updates that browser’s displayed name across its entries, without resetting moderation.
- `leaderboard_weeks` holds the best lap for a browser, board and UTC week. It joins the all-time entry for its name and visibility. The first lap in a new week can be slower than the all-time best. Both views break ties by time set, then by handle.
- The browser keeps a random 128-bit secret in `rgp1-leaderboard-token`, separate from the player-count ID. It goes only in `X-Leaderboard-Token`. A domain-separated SHA-256 digest is the owner key. Public responses contain neither key, moderation handle nor IP address.
- The reporter reads `loadName()` on each submission. If the driver skipped the prompt, the lap stays local until the shared `askName` dialog supplies a name. With storage blocked, the game keeps L8’s session suggestion and runs without submissions. The server calls L8’s `cleanName()` on every submission.

### Routes

- `POST /api/leaderboard/laps` takes `{ board, ms, invalid: false, gearbox, input, nickname }` and returns `{ board, best, improved, rank, week: { best, improved, rank } }`. Hidden entries get null ranks.
- `GET /api/leaderboard?board=&period=all|week` returns the board, period, week start, visible total, top 50 entries and the viewer’s own row when identified and visible.
- `GET /leaderboard[?board=&period=]` serves HTML with the public rankings. A small script adds the viewer’s position.
- Error statuses include 400 for malformed input, 403 for cross-site submissions, 405 for wrong method, 408 for slow uploads, 413 above 1 KiB, 415 for non-JSON data, 422 for invalid lap or name, 429 for rate limiting and 503 for unavailable storage.

## Assumptions

- The limiter in `server/leaderboard.js` uses the admin panel’s `clientAddress()` and a salted digest in memory. It trusts Railway’s `X-Real-IP` or last forwarded address only on Railway. Elsewhere it uses the socket address. To change proxy policy, adjust `limited()`.
- Twelve writes per minute per address leave room for shared connections. Reads are unrestricted. Change `WRITES_PER_MINUTE` in `server/leaderboard.js` to tune this.
- A week starts Monday at 00:00 UTC. Browser and server use `src/net/leaderboard-week.js`. The server timestamps accepted laps and prunes weekly rows older than eight weeks on write. Pending laps expire on Monday to prevent replay in the next week. Change the week helper, `KEEP_WEEKS` in `server/leaderboard-store.js` or the waiting-lap policy in `src/net/leaderboard.js` to revise these choices.
- A new submission refreshes the name on all of that browser’s entries to match the Garage. Restrict the name update in `server/leaderboard-store.js` by board to change that behavior.
- Hiding one entry hides it across both periods. To hide an entire browser instead, update by owner in `server/leaderboard-store.js`.
- Tags record the gearbox and most recent keyboard, controller or touch input. Remove tags from `src/ui/leaderboard-view.js` to omit them. The HTML page revalidates on load and the API uses no-store so moderation takes effect on the next request. Edit the headers in `server/leaderboard.js` if caching policy changes.
- The public page is indexable for discovery. To reverse this, add noindex to `leaderboard.html` and remove its entry in `public/sitemap.xml` and `tests/browser/seo.mjs`.

## Needs a decision

- Keep per-entry hiding or hide a browser on all three boards. I recommend the implemented per-entry option unless repeat abuse becomes a problem.
- Keep the page discoverable or mark it noindex. I recommend keeping the sitemap listing because the board is public and shareable. Both choices are reversible as described above.

## Rounds

### Round 1 · original nickname flow

- Built the rules, store, routes, page, CLI, reporter, rank panel and in-game screen. Rebased on `github/main` after L1's admin panel landed (`aa9be9c`); `server/index.js` and the README merged by keeping both sides.
- `npm test`: 322 pass, 0 fail (leaderboard rules, floor, store, routes and CLI, client reporter, plus every existing suite).
- `npm run build`: pass. The game's entry chunk grows by about 7.4 kB (2.7 kB gzip) for the reporter and rank panel, plus a shared 2.9 kB view chunk. The screen itself is a separate 1.4 kB chunk loaded on demand.
- `node tests/browser/player-count.mjs` and `node tests/browser/race-count.mjs`: pass.
- `npm run test:leaderboard`: pass. A real Beginner lap of 2:06.510 in a local room (emulated controller, no hits) was ranked P1 under "Oracle Racer" on the results screen, the in-game board and `/leaderboard` in a fresh context. A server with a missing data directory showed an unavailable board after one request, and practice ran.

### Round 2 · shared driver names

- Rebased on L8’s `a13f959`. Removed the interim form, filter, name route and separate name table. Fixed the weekly browser cache so a returning driver can set a slower time on Monday.
- `node --test tests/unit/leaderboard-{client,rules,store}.test.js` passed 22 tests. `node --test tests/unit/leaderboard.test.js` passed 9 tests. `npm run build` passed.
- The earlier attempted launch patch had failed before writing the file. After waiting for the actual clutch and launch packets, the Chrome test left the grid but stopped at 58 m with 18 hits. It timed out and released the lock. The combined check still needed a clean lap.

### Round 3 · isolated grid

- A second local seat waits at the start while the driver launches on an empty track. The test checks motion every eight seconds and reports distance, speed and validity. It still requires a real valid finish, rank and matching rows on both surfaces. The in-race viewport is smaller to reduce rendering load. Evidence is captured at 1280 and 390 CSS pixels.
- `node tests/browser/leaderboard.mjs` passed in the shared test slot. An emulated DualSense drove a real Beginner lap of 2:06.469 with no hits. Chrome showed Oracle Racer at P1 in results, the in-game all-time and weekly rows, and the public board in fresh profiles. A missing data directory produced one board request, an unavailable message and a playable practice session. Screenshots are local in `test-results/leaderboard/` for results, in-game and public pages at 1280px and 390px, with both colour schemes for the public page.
- PR #30 was merged independently at `bb6e537` (head `9c260df`) before review. Railway deployment `6d423534-0f43-420e-8d58-8543fecfacb9` reported SUCCESS at that exact merge. Read-only checks for health, public HTML and weekly JSON returned 200. `URL=https://f1.ameeet.dev npm run test:assets` matched all 44 files.
- Follow-up PR #33 at `3f46e0f` shares the existing proxy policy and retries opening SQLite on a later request after a temporary lock. A focused run timed out waiting for one server to start under load. The isolated test passed unchanged, followed by `npm test` (323 passed) and `npm run build` (passed) under the shared lock.
- `node tests/browser/player-count.mjs` and `node tests/browser/race-count.mjs` passed as unchanged copies using L8’s `3b1f9e9` helper outside the index. The local SEO integration combined the sitemap assertion with L8’s named-driver setup and passed all eight sizes and the invitation checks. `npm run test:assets` matched 44 local files. Against the same temporary directory, `npm run --silent leaderboard -- --list`, `--hide` and `--unhide` passed with public page checks.
- Additional local Chrome fixture at 390px (`node test-results/l6-name.mjs`, not shipped) passed. With 52 seeded drivers, cancelling the shared prompt sent nothing. Confirming sent one pending lap, then both the in-game and public pages showed the top 50 plus the viewer in P53.

### Round 4 · independent review and follow-up

- The single independent GPT-6.3 Astra review on Codex covered both PRs from `a13f959` through `3f46e0f`. All four findings were accepted and addressed in `e5d7081`.
- The simulation records the number and time of each valid human finish independently of the car’s best. The browser reads each finish once, including a slower first lap on Monday or a finish after a faster computer substitute. Qualifying still counts once whether observed before or after the field is rebuilt.
- A delayed response can update the saved best without putting a rank in another race. The client keeps accepted and waiting laps in separate keys for each board and carries over the original cache. The Garage name field describes publication on the leaderboard. L8 keeps ownership of saving, cancelling and reopening the name.
- `node --test tests/unit/leaderboard-client.test.js` passed all 16 tests including two real timing-line steps, delayed responses, multiple tabs and cache migration. The first post-review drive detected a track-limits violation at 165 m and stopped. The test driver now accelerates straight out of its grid box and converges on the centre before the first corner. The test uses the game’s performance setting with the same clean-lap and ranking assertions.
- The interrupted queued retry had only logged the slot request and no process remained. After #29 merged at `a6cc1a2`, the branch incorporated the shared returning-driver fixture and confirmed Garage save flow. The name notice uses `aria-describedby`. The reporter calls `loadName()` again at each send or retry. A null result keeps the lap local. Name storage and recovery remain in L8’s module.
- `node tests/browser/leaderboard.mjs` passed on the integrated build at `3ceb0c7`. The emulated controller completed a clean Beginner lap of **2:06.461** with zero hits. Results showed P1 in both periods. The in-game board and fresh public context agreed at 1280px and 390px. The missing-volume server returned an unavailable board after one request and practice stayed playable. The new screenshots are in `test-results/leaderboard/`, with earlier evidence preserved separately.
- Integrated verification at `5494152` used the files on main from #29. `npm test` passed 351 tests, including a retry that waits for a fresh driver name. `npm run build`, `node tests/browser/player-count.mjs`, `node tests/browser/race-count.mjs`, `npm run test:seo` and `npm run test:assets` passed. The SEO check covered eight viewport sizes and the asset check matched all 44 files. The CLI list, hide and unhide checks verified the public HTML against a temporary database.
- The separate local 390px Chrome fixture verified Garage disclosure, rejected rename, cancellation and reopening, a server-confirmed rename, an unnamed pending lap carried over from #30 and the viewer at P53 below the top 50. The fixture uses seeded local data. The real lap above came from the Chrome drive.
- #32 changed the race-count route during verification. After merging it, `895916e` passed all 367 tests, the build, both browser counter checks, the moderation CLI and 44 asset comparisons.
- With #36’s shared `loadName()` resolver merged at `30005fb`, `npm test` passed all 369 tests, including withholding a stale name after a failed save and re-reading it after a cross-tab rename. `npm run build` and the 390px Garage, pending lap and P53 checks passed.
