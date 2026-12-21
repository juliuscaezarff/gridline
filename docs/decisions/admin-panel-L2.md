# L2 · Live now

## Goal

Put a “Live now” panel at the top of `/admin` at order 50. Show connected WebSocket players, open rooms by stage, races in progress and their human drivers, starts today and in the last 15 minutes, and today's peak concurrent connections. Keep daily peaks in the existing half-hour store. Include solo presence only if a small, private signal can estimate it. Keep the panel usable on phones and in both themes, refresh it while visible, keep totals private, and keep stats failures and counting work out of the race loop.

## Plan

1. Register `server/live.js` against the room map and WebSocket server in `server/index.js`. Count when the panel asks. Read starts from the existing online start and accepted solo report paths. Do no extra work per simulation tick.
2. Write `peak.connections` and `peak.site` through `server/stats.js` on arrival. Sample every 10 seconds and at half-hour boundaries so a steady population counts in the next slot. Keep each high in memory until its write succeeds or the slot ends. SQLite takes the maximum across restarts.
3. Use bodyless `POST /api/here` requests with a random 128-bit `X-Tab` value and `X-Here` set to `solo`, `online` or `gone`. Omit credentials and referrers. Reject cross-site requests, request bodies and malformed values. Keep at most 5,000 active entries in memory. Return only totals to the dashboard.
4. Render the six tiles in `server/admin/public/panels/live.js` and `live.css`. Use L1’s refresh and local calendar helpers. Read the last two days of half-hour data, sum starts and take the highest peaks for today. Show the busiest half hour. Unavailable history displays a dash.
5. Test lifecycle counts with a real grid, real WebSocket connections and a temporary SQLite database. Check expiry, storage, authentication, restart and failed writes. In Chrome compare the signed-in dashboard with two rooms and one solo tab, then check the automatic refresh after all leave.

## Assumptions

- **Connections and rooms.** Every open game socket counts, even while joining. A room needs a connected player because the server suspends an empty race. Reserved seats and results are separate. Racing includes qualifying and lineup, consistent with when the server counts a start. Human drivers exclude bots, parked finishers and disconnected seats. Change `roomCounts` in `server/live.js` and the matching labels in `server/admin/public/panels/live.js` to change these definitions.
- **Presence.** Count visible driving tabs, including practice, since sockets miss solo play. Hide, exit or pause in solo play sends a best-effort departure. Tabs beat about every 30 seconds, rotate the value at 90 seconds and forget it on departure. A missing departure expires 90 seconds after the last beat or 110 seconds after the first, with cleanup every 10 seconds. Multiple tabs, blocked requests or lost departures can skew this estimate. To remove it, drop the hooks in `src/main.js` and `server/index.js`, remove `src/net/presence.js` and `server/live-presence.js`, and remove site counts and peaks from the live modules.
- **Recent starts.** The half-hour store cannot reconstruct a rolling 15 minutes. Use 900 one-second buckets in server memory for accepted solo and online starts. The oldest edge is precise to one second. The panel discloses partial coverage after a restart. Practice is excluded from starts. To retain this window through restarts, replace `createRecent` in `server/live.js` with finer aggregate buckets and adjust the coverage note in the live panel.

## Needs a decision

None.

## Verification

- `npm run build` passed.
- `npm test` passed all 302 tests under the shared game-test lock. The earlier parallel run timed out under contention. A serial run of the earlier tree passed all 300 tests.
- `node tests/browser/admin-live.mjs` passed in Chrome with a temporary database, password and Asia/Kolkata timezone. Two real rooms showed one lobby, one race with two drivers, three connections and one solo tab. The next refresh showed zero live counts and kept peak connections at three and peak tabs at one. The unauthenticated live API returned 401. Screenshots at 390 and 1280 CSS pixels in light and dark are in `test-results/admin-live/`.
- `node tests/browser/admin.mjs` passed. Its CLI comparison still showed two players, 1,003 total races and five starts today.
- `node tests/browser/race-count.mjs` and `node tests/browser/player-count.mjs` passed unchanged against an isolated export of `8dea13c` with the shared returning-driver fixture from `3b1f9e9`. The driver-name lane owns this fixture.
- After integrating the leaderboard at `bb6e537`, the build, all 336 unit tests and both admin browser checks passed on `483d4b3`. The two counter tests passed again in an isolated export of this head using the same fixture.

## Review

Codex GPT-6.3 Astra reviewed `483d4b31784109e00fc86755b93cc808e37927b0` read-only. Both findings were accepted.

- **Medium.** The newly merged traffic classifier grouped `/api/here` under probes. Added the route and tested that it counts as a known API and never as a page visit. `node tests/browser/traffic.mjs` passed with simulated Railway data for setup, success and error states in both themes at 390 and 1280 CSS pixels.
- **Low.** A stalled departure during tab rotation could prevent every future heartbeat. A new test reproduced the failure. The existing three-second check now resumes by the next heartbeat and ignores a late reply. `node --test tests/unit/presence.test.js` passed all five tests.

## Final integration

- Integrated `main` at `a6cc1a2` after the driver-name PR merged. Neither counter test nor the shared returning-driver helper differs from that commit.
- On `bfc13e7`, `npm run build`, `npm test` (357 passing), `node tests/browser/race-count.mjs`, `node tests/browser/player-count.mjs` and `node tests/browser/admin-live.mjs` all passed under the shared game-test lock. The signed-in Live now panel again dropped to zero and retained the connection peak of three. These runs used the merged fixture directly.
- `node tests/browser/admin.mjs` passed on the post-review code at `50421dd`. Browser evidence uses local Chrome and an emulated phone. No production sign-in or physical phone test was performed.
