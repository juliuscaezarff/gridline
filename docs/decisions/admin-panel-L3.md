# L3 · Gameplay mix

## Goal

Show how people play in a private Gameplay mix panel at order 300 on `/admin`. Split solo and online starts by difficulty, lap count, qualifying, gearbox, controls and device. Show totals and daily shares since rollout. Count each start once, keep existing race totals intact, and let gameplay continue if any reporting fails.

## Plan and implementation

1. Read the settings at the existing start points in `src/main.js` and `server/index.js`. Solo starts, restarts and practice already post to `/api/raced`. The host's accepted start creates one online race state. Qualifying and its race share that start.
2. Send one extra `X-Mix` header on solo and practice starts. For example, `difficulty=beginner&laps=1&qualifying=off&gearbox=manual&input=keyboard&device=desktop`. Keep the race method, origin, kind and status checks. Parse the mix only after a successful race write. Ignore finishes. A repeated field becomes `other`. Discard a mix longer than 256 characters as `other` while keeping the race.
3. Capture online input and device in the existing create, join and choose messages. Keep only the two checked values in a WeakMap keyed by the live player object. They stay out of the lobby, race snapshots and logs. A returning seat keeps the same player. A garage change replaces it and retains previous values if the field is missing. Use the actual room settings and human players when the host starts. A WeakSet of race states prevents duplicate counts and allows a new rematch.
4. Record each value with `bump()` at a single timestamp for the whole start. The fixed lists in `server/gameplay-mix.js` produce 75 names of the form `mix.<mode>.<dimension>.<value>`. Each dimension also accepts `unknown` for missing data and `other` for invalid data. Neither the key nor its value can introduce arbitrary names.

   | Dimension  | Values                       | Source                       |
   | ---------- | ---------------------------- | ---------------------------- |
   | Difficulty | beginner, intermediate, hard | Game difficulty keys         |
   | Laps       | 1, 3, 5                      | Race length                  |
   | Qualifying | on, off                      | One flying lap or off        |
   | Gearbox    | manual, automatic            | Garage choice                |
   | Controls   | keyboard, controller, touch  | Menu input and control hints |
   | Device     | mobile, tablet, desktop      | Touch layout and screen size |

5. Keep the first start in the existing `stats_notes` table under `mix-since`. An earlier version used `race_notes`, which broke the existing database preservation test. The final design leaves all existing counter rows and the CLI unchanged. The new note is optional and cannot turn off trends.
6. Sum the whitelisted rows in `stats_slots` for all time. Send the last 32 days of slots for local-day grouping with the admin kit. Show the start time, counts, shares, and a table for each dimension. Unavailable data stays distinct from zero.
7. Verify the whitelist, old clients, lifecycle, failure handling, timestamps and race totals. Drive the real game menus in Chrome with a temporary database. Compare the signed-in panel to the expected starts and CLI before injecting older slots to distinguish the ranges.

## Assumptions

- Practice includes pit drills in its own mode because both use the existing practice report. Omit laps and qualifying because neither applies. To exclude these sessions, skip practice recording in `server/gameplay-mix.js` and remove the mode in `server/admin/public/panels/mix.js`.
- Online difficulty, laps and qualifying count races. Gearbox, controls and device count human driver starts because drivers can choose differently. Repeated drivers count again each race. To change the unit, adjust the online recorder in `server/gameplay-mix.js` and the panel labels and denominators in `server/admin/public/panels/mix.js`.
- Input describes menu use at solo start or the last online create, join or garage save. Gamepad navigation wins, then the touch layout unless the last press was a key or mouse. Other input counts as keyboard. A touch layout with a short screen side under 600 CSS pixels counts as mobile, other touch layouts as tablet, and the rest as desktop. This reuses the game's own hints and avoids extra requests and device identifiers. Adjust `src/net/race-count.js` to change the threshold or omit online mix fields in `src/main.js` to record unknown. Mid-race switches are outside this measure.
- The all-time view limits its expandable daily tables to the latest 30 days to bound transfer and rendering cost. All-time totals still include every slot. Extend the series window in `server/gameplay-mix-reader.js` and daily table range in `server/admin/public/panels/mix.js` to show more.

## Needs a decision

None open.

## Independent review

Codex GPT-6.3 Astra reviewed `b669cfac0b47f707bf05c3b0c406f2ba112b671d` against `a13f959`. All four findings were accepted.

- **Medium.** Partial writes could leave a race with incomplete categories. `bumpAll` now runs the normal `bump` calls in one immediate transaction without a busy timeout. A forced SQLite error midway rolls back the mix and leaves the existing race count intact.
- **Medium.** Scanning historical slots on the server thread could delay race ticks. A read-only worker now sums older rows and reads recent slots in one snapshot. Concurrent refreshes share the work. No extra totals table is needed.
- **Low.** A midnight boundary between writes could put one start on two days. The race counter now passes its timestamp through to the mix. Two isolated server tests advance the clock across midnight in India between the writes.
- **Low.** The original server test refused an early rematch and only the in-process test accepted one. The full-race test now has a `--mix` mode with an isolated database, a guest reconnect, a race finish, an accepted rematch and repeated start messages.

## Local verification before integration

- On the reviewed branch, `npm test` passed all 302 tests. `npm run build` passed with 603 additional bytes of game JavaScript (243 gzipped) over `a13f959`. The game bundles contained no admin code.
- `node tests/browser/admin.mjs` and `node tests/browser/mix.mjs` passed. The mix test saved 12 desktop and emulated phone images across three modes and two themes. Real game starts came first. Synthetic past slots were added afterward to distinguish the ranges.
- The unchanged `node tests/browser/race-count.mjs` and `node tests/browser/player-count.mjs` passed in an isolated export with only the returning-driver helper from `3b1f9e9`. That fixture belongs to the driver-name PR.

## Verification with the merged driver-name changes

The application and tests at `2d77dbc` include `main` at `a6cc1a2` (#29, #30 and #31). The shared returning-driver helper and both counter suites match that base exactly. These checks ran sequentially under the shared game test lock.

- `npm run build` passed. Both builds have nine JavaScript files. The game gained 605 bytes, 235 gzipped, over a clean build of `a6cc1a2`. The game contains no admin modules.
- `npm test` passed all 360 tests. These include whitelist fuzzing, old clients, refused reports, race totals, rollback on missing writes, reconnects, midnight boundaries and worker snapshots.
- `node tests/browser/mix.mjs` passed in Chrome with a local temporary database. It checked Beginner solo with manual gears, touch practice, and two people starting Hard qualifying for a three-lap race. The accepted guest name and manual gearbox persisted. A subsequent save with a conflicting car, different name, automatic gearbox and keyboard input failed. The host and guest kept the accepted name and the dashboard kept touch and manual for that driver. The pending save includes only seat fields the server can confirm.
- The signed-in mix and `npm run --silent race-count` agreed on one solo race, one online race and one separate practice session. The dashboard counted two human driver starts online. Twelve screenshots in `test-results/mix/` cover all three modes, both themes, 1280 px desktop and emulated 390 px phone. Historical slots added after the live flows distinguished the three ranges.
- `node tests/browser/admin.mjs`, `node tests/browser/race-count.mjs` and `node tests/browser/player-count.mjs` each passed in Chrome.

## Verification after the live and driver recovery merges

- At `f514c19`, the live panel from #32 and Gameplay mix share one online start. `npm run build`, `npm test` (376 tests), `node tests/browser/mix.mjs`, `node tests/browser/admin.mjs`, `node tests/browser/race-count.mjs`, `node tests/browser/player-count.mjs` and `node tests/browser/admin-live.mjs` passed under the shared lock. The live panel showed two rooms and three connections, dropped to zero after departure and kept the peak of three.
- At `a743e65`, the sender-only acknowledgement from #36 stays on accepted choices. A rejected car change leaves the previous driver and mix intact. `npm run build` passed with 601 extra game JavaScript bytes, 206 gzipped, compared with `2366d60`. There are still nine JavaScript files and no admin modules in the game.
- Under the shared lock, `npm test` passed all 378 tests. `node tests/browser/mix.mjs` passed the accepted and rejected Garage saves, all three modes, both driver choices and the race CLI comparison. The 12 desktop and phone screenshots were refreshed. `node tests/browser/admin.mjs`, `node tests/browser/race-count.mjs` and `node tests/browser/player-count.mjs` passed unchanged. `node tests/browser/driver-save.mjs` passed against a temporary local server, including roster fallback, a failed storage write and a successful retry.

## Final checks with the leaderboard follow-up

The application and tests at `03d0966` include `main` at `1ccf771` (#33). The leaderboard changes merged without conflicts. The final checks used the shared test slot and a temporary local database.

- `npm run build` passed. The game gained 611 bytes of JavaScript, 231 gzipped, compared with a clean build of `1ccf771`. Both versions have nine JavaScript files. The admin code stays out of the game.
- `npm test` passed all 388 tests with no skips.
- `node tests/browser/mix.mjs` passed in Chrome. The panel matched the CLI and the real starts, including the accepted rename and manual gearbox, the rejected car conflict and the two drivers' different controls. Twelve screenshots cover 390 px emulated phone and 1280 px desktop in light and dark themes.
- `node tests/browser/admin.mjs`, `node tests/browser/race-count.mjs` and `node tests/browser/player-count.mjs` each passed. The counter suites and shared returning-driver fixture are unchanged from main.
