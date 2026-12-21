# Driver names (lane L8)

## Name module API (for L6 and anyone else)

`src/net/driver-name.js` has no imports and never touches storage or the DOM on import, so the browser and the server can both load it.

| Export | Signature | Use |
| --- | --- | --- |
| `cleanName` | `cleanName(raw: unknown) → string \| null` | The one validation rule. NFKC, whitespace collapsed and trimmed, 2–16 code points, letters and digits from any script plus space and `- _ . '`, first character a letter or digit, small word filter. `null` means "no name". **Servers must call this on every name they receive.** |
| `blocked` | `blocked(name: string) → boolean` | The word filter alone (already part of `cleanName`). |
| `suggestName` | `suggestName(random = Math.random, previous?) → string` | A fun prefilled name such as "Turbo Badger". Every suggestion passes `cleanName`. Supply the previous value to avoid a repeat. |
| `suggestions` | `string[]` | All 400 suggestions. |
| `loadName` | `loadName(storage = localStorage) → string \| null` | Browser only. Reads on every call. Returns the cleaned saved name or `null` if absent, invalid, inaccessible or stale after a failed rename. Use at every leaderboard send and retry. |
| `saveName` | `saveName(name, storage = localStorage) → string \| null` | Browser only. Cleans and saves. Returns the saved name, or `null` if invalid or storage is blocked. |
| `storageWorks` | `storageWorks(storage = localStorage) → boolean` | Browser only. |
| `escapeHtml` | `escapeHtml(text) → string` | For any name placed in `innerHTML` or an attribute. |
| `NAME_KEY` | `'rgp1-name'` | The localStorage key for the driver's current name. |
| `NAME_MIN`, `NAME_MAX` | `2`, `16` | Length limits in code points. |

Related exports outside the module:

- `displayName(player) → string` in `src/race/roster.js`: the chosen name, otherwise the roster driver's name (bots, old clients, rejected names).
- `entry(id, choice, others)` in `src/race/roster.js` now reads `choice.name`. A seat carries `name` only when `cleanName` accepts it. The key is absent otherwise.
- `seatName(car, players)` and `seatHtml(car, players)` in `src/ui/player-labels.js`: the display name for a car or seat, with the driver tag added when two people in a room share a name.

The client's current name is the `playerName` variable in `src/main.js`. It holds `loadName()`, or a session suggestion when storage is blocked. The leaderboard uses the same validator. Ranked laps can show the name publicly, as described in the Play prompt.

## Goal (as given)

Every player has a driver name, chosen once and editable in settings, and other players see it in online rooms: in the lobby, on car labels, and in the standings and results. It goes live on f1.ameeet.dev as soon as possible.

## Plan

1. Shared name module (validate, filter, suggest, storage helpers). Done.
2. `entry()` keeps a valid name and drops anything else. The same rule applies to `create`, `join` and `choose`. Done.
3. Play-time prompt (`askName` in `src/main.js`) on Race, Free practice, Pit stop practice, Multiplayer, Create room and Join. A "Driver name" field in the Garage. The name is sent with `create`, `join` and `choose`. Done.
4. Names in the lobby roster, timing board (other-players strip included), qualifying, grid and results classification, map dot labels and join/leave notices. Done.
5. Ship to main. Then the Playwright tests (two contexts, 390px and desktop), server unit tests, existing browser suites, review and fixes.

## How it works

- The browser saves the current name under `localStorage['rgp1-name']`. The room server keeps a name in memory on the seat while the room exists. It never logs or persists it. Public leaderboard entries are separate.
- **Prompt:** a `<dialog class="name-prompt">` prefilled with a suggestion, with a "New name" button. The confirm button carries `data-pad-default`, so a controller user needs one press. On a fine pointer, the text is selected for typing. Solo shows **Skip for now** (also Escape or controller Back). Online shows **Cancel**, which doesn't join.
- **Server:** `entry()` runs `cleanName`. A missing, invalid or filtered name leaves the key out, and every renderer falls back to the roster name. An old client that sends no name creates and joins as before. `resumeSeat` reuses the held player object, so reconnects keep the name. The rematch path (`again`) never rebuilds players.
- **Wire:** names travel in lobby `players` and, through `grid()`, on each human car in race snapshots. Both go only to sockets in that room.

## Assumptions

1. **A skipped solo prompt returns after a page reload.** The brief left the frequency open. Skip sets the in-memory flag `nameSkipped`. Online Play still asks. Files: `src/main.js` (`askName`). To reverse: count skips in storage or ask every Play.
2. **With storage blocked, there is no prompt at all.** A session suggestion is used and can be edited in the Garage for the session. This follows "use the suggestion for the session and never block Play". Files: `src/main.js` (the `playerName` initialiser). To reverse: drop the `storageWorks()` branch so blocked storage gets the prompt every session.
3. **Duplicate names are told apart by the driver tag**, for example "Sam · HAM", and by team colour. Files: `src/ui/player-labels.js` (`seatName`). To reverse: remove the `hasTwin` check.
4. **Map dot labels keep the three-letter driver tag.** The 40 px tag boxes and `placeTags` spacing can't fit names. The timing board pairs names with those tags on desktop. The dot’s accessible label includes the full name. Narrow screens can truncate the timing row. Files: `src/ui/interface.js` (`drawMap`). To reverse: derive a three-letter tag from the name.
5. **The lobby confirms a Garage name and car together.** A rejected car selection keeps the draft editable and leaves storage and both rosters unchanged. To separate them, add an independent rename message to `src/main.js` and `server/index.js`. A missing name on a full seat selection falls back to the roster.
6. **An empty Garage field keeps the current name.** It does not delete it. A non-empty invalid name blocks Confirm with a message. To require a name here too, remove the empty-value fallback in `src/main.js` (`save`).
7. **The character set allows letters from any script**, not only ASCII, so names like Hülkenberg or Pérez work. Combining marks, symbols, emoji, invisible and direction characters are rejected. The word filter covers English abuse only. Files: `src/net/driver-name.js`. To reverse: tighten the `allowed` pattern.
8. **Invite links prompt at Join.** Guests can see the room code before they choose a name. The home menu prompts on Multiplayer. To change the timing, move the `askName` calls in `src/main.js`.
9. **A failed name write leaves the new name available for play in this tab.** The browser warns the driver. To avoid publishing an older name, `src/net/driver-name.js` masks the previous value in memory until a successful save or a different valid value appears on disk. If the previous value could not be read, only a confirmed save or a match with the intended name clears the uncertainty. Reloading starts from browser storage. To change this policy, revise `loadName` and `saveName` together.
10. **Only one choice can be pending per socket.** In `server/index.js` the choosing socket gets `choiceApplied` on its own lobby reply. If the server falls back to a roster name, `src/main.js` enables another attempt without saving the rejected name. A taken car is still an explicit rejection of the entire choice. If the client later permits concurrent choices, replace the one-bit acknowledgement with a request number.

## Verification

- [PR 27](https://github.com/ameeetgaikwad/f1/pull/27) merged at `a13f959`. Railway deployment `d465ed70-6d5f-4f45-b37d-04ae90cf6e60` reached SUCCESS for that commit.
- Run `npm run build` and serve the result with `PORT=5499 node server.js`. Set `URL=http://127.0.0.1:5499` for browser tests. Use the shared game-test slot for each run.
- `npm run test:driver-names` uses two separate Chrome profiles with empty name storage. It drives a real lap with scripted keyboard input and captures the prompt, room, starting grid, standings and classification in `test-results/driver-names/`. Widths are 1280 and 390 CSS pixels. The phone is emulated. The invite code is masked.
- `npm test` covers the shared validator, all suggestions, storage errors, duplicate names, qualifying order, finisher identity and real WebSocket fallback and resume. The existing browser suites use `returningDriver` for a returning player or `namedDriver` for a saved name without skipping the briefing.
- The first local lap on the merged build finished in 129.781 and 133.683 seconds. Both screens showed both names through rematch. Follow-up checks cover a rejected Garage choice and an accepted retry.
- [PR 29](https://github.com/ameeetgaikwad/f1/pull/29) integrates the leaderboard prompt notice. The combined build and all 325 unit tests passed. The player-count, race-count and invitation suites also passed with the name prompt in place.
- Browser checks use accelerated rendering where available and the game's performance setting. Earlier runs missed a deferred reconnect during screenshot capture and let the host drift during the guest launch. The tests now release the next real resume attempt if needed and steer from the first moving frame. The game clock and race assertions stay unchanged.
- On a busy machine, `GAME_TEST_DPR=0.5` lowers the device pixel ratio for `driver-names`, `players` and `reconnect`. The default is 1. CSS viewport sizes stay the same. The name test follows any replacement connection and uses the ordinary R key and timed service for a stranded car. Both drivers must still finish.
- PR 29 merged at `a6cc1a2`. Railway deployment `d1f0c3ae-a3e6-4eb2-bd50-d66748c72db9` reached SUCCESS. Both `players` and `reconnect` passed at the lower density, including the Full/Minimal HUD toggle. The repeat two-driver lap showed both names on both timing boards, then one scripted driver stalled at 3,916 m and the run was interrupted. The completed results and rematch evidence above came from PR 27.
- The independent Astra review flagged the Garage disclosure (owned by the leaderboard change), a pending save on server fallback and stale-name publication on storage failure. Run `node tests/browser/driver-save.mjs` against the local build for the two save cases. The test changes one outgoing name to simulate an older validator and uses the actual server response. Unit tests cover the private acknowledgement, failed write, withheld lap submission, retry and later saves in another tab.

## Needs a decision

None.
