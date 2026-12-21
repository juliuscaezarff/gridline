# L15 · Shared lap rankings

## Goal and plan

Rank clean Track Day practice and room laps on the normal public GP boards. Keep plates and invitations private, and let anonymous drivers keep driving. Use the existing browser identity, public name, validation, weekly cache and retry policy. Keep GP play, analytics and room access unchanged.

1. Trace GP timing, eligibility, name storage and submissions. Check Track Day start, update, results, exit and rematch paths.
2. Consume the local human marker at every solo step and authoritative packet. Give garage, pause and results a common ranking panel and explicit public naming action.
3. Test with local browser profiles and a temporary SQLite store. Check both board periods, limits, retries, privacy and the built import graph at integration.

## Assumptions and decisions

- The updated brief supersedes the original separation of lap records in L1 and L7. Only the GP leaderboard client, name and presentation helpers are shared here. The GP reporter reads the name at send time, sends no referrer and retains the best waiting lap for each board until Monday UTC.
- Use the normal public page in a separate tab to preserve the race. A second in-game table is an option if a later brief needs one. I recommend the existing page to keep public results and moderation consistent. No blocking decision.
- The L11 and L12 contracts supply the human marker and last driving device. Use test-only fixtures until integration. L16 will check real laps and input switching with the combined modules.

## Evidence

- Started at `75d62f52`. Fast-forwarded by normal merge to `0836b9c4` after #44 landed. Read GP's L6, L8, L9 and reconnect trails, Track Day L1, L2, L4 and L7, the README and source. No repository AGENTS.md. Node 24.22.0 and locked `npm ci` passed.
- First pass on Node 24, `npm run build` passed. `node --test --test-concurrency=1 tests/unit/{leaderboard-client,leaderboard-rules,leaderboard-store,leaderboard,trackday-motion,trackday-roster}.test.js` passed 53/53 and `node --test tests/unit/driver-name.test.js` passed 5/5. These include the weekly rollover, late requests, cross-tab saves, moderation, server floors and throttling.
- First `CHANNEL=chromium MESA=1 xvfb-run -a node tests/browser/trackday-rankings.mjs` passed. Vite substitutes timing, rendering, audio and the device sample only in a test bundle. GP timing steps supply real numbered markers, with distance between crossings skipped. A real two-seat Track Day lobby supplies the seat identities. Its clients receive serialized race snapshots in one task, with stale frames, repeated classifications, shuffled cars and a host change. Solo receives two simulation steps in one draw. The ordinary GP reporter, temporary loopback HTTP server, SQLite and public page run unchanged.
- The anonymous solo driver cancelled, named a waiting lap, went offline and retried after a reload. The same token sent the same time and tags. The two room clients had distinct tokens and a saved GP identity was preserved. The fresh browser and anonymous API agreed on both All time and This week.

| Difficulty   | Times in board order | Input in board order |
| ------------ | -------------------- | -------------------- |
| Beginner     | 2:04.500             | Controller           |
| Intermediate | 1:54.000, 1:55.000   | Keyboard, Touch      |
| Hard         | 1:48.500, 1:53.000   | Touch, Keyboard      |

- Every row used automatic. Recovery, track limits and DNF added no rows. The server refused 1:44.500 on Intermediate. No Track Day page request reached another API. The test checks exact lap bodies, absence of the request referrer, a blank referrer on the opened leaderboard, private plates in the room and public names on the boards.
- Second pass added a conflicting name save, Enter to confirm, an invalid final lap after an earlier ranked lap and a rematch with a faster pending lap. Rebuilt and repeated the ranking test successfully. The GP panel showed the earlier weekly best for a slower rematch, offered retry for the missing submission and cleared that action without a POST once the waiting lap was removed. An independent scan of the built JS found Track Day text only in its entry and only the two leaderboard API paths across its seven chunks.
- `tests/browser/trackday-garage.mjs` passed on an ephemeral loopback port with Chromium, including controller navigation, the keypad, mobile touch and the intentional renderer failure. The garage panel scrolls to the lower actions on small screens. Check that reachability again with L12's final layout. Prettier and `git diff --check` passed. No live tests or deployments.

## Integration and reversal

- In `src/trackday/main.js`, keep one `rankings` instance with the lifetime signal, the existing notification and driving callbacks, and a lazy `input.device()` read. Call `ranks.begin(state, you())` on each start including rematches. The lobby assigns local seats before the first race packet and allows no mid-race joins. Bind that ID with no pre-existing laps. The room link already drops regressing frames. Call `ranks.record(state)` after each solo `play` inside the tick loop and for each received race state before results, release or interpolation. Use the authoritative difficulty. No display frame or car best determines eligibility.
- In `src/trackday/view.js`, place the ranking section in the initial garage, race menu (including solo) and results. Call `ranks.paint()` after the view is inserted and when opening the menu. Preserve the controller keypad path for `#rank-name` while paused, its field label and focus return to the submit button. Saving is explicit and separate from the plate. A GP name change in another tab blocks a conflicting save.
- `src/trackday/rankings.js` uses GP's panel and reporter. The reporter exposes no read-only pending list. A display-only check of the existing per-board pending keys and UTC week restores retry buttons after a reload without sending a lap on page load. If the cache format changes, replace `waiting` with a shared read-only query. No Track Day code writes those keys or generates a token. The GP reporter still decides every retry, including cleared and unchanged outcomes from #44.
- Revert the L15 commit to remove the hooks, scoped style, ranking module and tests. Leave the existing GP driver name, weekly records, token and public rows intact. There is no new data store, server change or migration.
- L16 should reconcile the menu locations, run the browser test after merging and verify the end-to-end L11 physics and L12 device switch on a real lap. Update the old import and network graph checks to allow GP ranking modules and the leaderboard API while continuing to exclude GP game startup, player counts and race analytics.
