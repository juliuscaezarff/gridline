# L10 · Retention and the play funnel

## Goal

Add a private Retention panel at order 150 to show whether players come back and where they drop off. Show DAU, WAU, new and returning profiles, D1 and days 2–7 retention, and daily visits, drivers, race starts and finishes. Count existing profiles as returning and exclude them from cohorts. Keep the game playable without storage and send only aggregates to the signed-in panel.

## Plan

1. Test the production schema, CLI output, IST midnight, duplicate reports, return windows, write failures and the authenticated response.
2. Keep the original players table intact. In the same SQLite file, add a first and latest driving day per digest plus daily totals. Use the original insert result to distinguish new profiles. The previous active day tells whether this is the first return in days 2–7. Count WAU from the latest day.
3. Send a visit once when the game loads and report driving again across IST midnight. Combine the visit and race slots with daily activity in the panel. Keep both requests independent of gameplay.
4. Use the admin kit for the tiles, chart, cohort table and daily funnel. Exercise the real routes under a test clock, inspect phone and desktop screenshots, document privacy and run the existing checks. Request one independent Astra review and merge through the PR after checks.

## Assumptions

- **IST and rolling weeks.** A day is the integer number of days since the Unix epoch after adding 330 minutes. This matches the owner's midnight, including for browsers elsewhere. WAU includes today and six previous days. Files are `server/retention.js`, `src/net/player-count.js` and the retention panels. Change the offset on both sides or the week length on the server to change future grouping. Historical day totals cannot be split into another timezone.
- **Completed windows and weighted rates.** A player counts once on the next day and independently once during days 2–7. Divide all returns by all eligible new profiles, giving each profile equal weight. Show the latest 14 non-empty cohorts and 14 calendar days of activity. This avoids counting partial windows as misses. Change the queries in `server/retention.js` and labels in the browser panel to change the weighting or range.
- **Anonymous visits.** L4 had not shipped when implementation began. A same-origin POST on game load counts reloads and works without a Railway token. It shares the Traffic panel's bot filter. Traffic recognizes `/api/visit` as a route and counts only page GETs as visits. Multiple starts, online rooms and midnight can produce ratios above 100%. To switch to Railway logs, replace the visit series in `server/retention.js`, remove the handler from `server/index.js` and `server/retention.js`, remove its entry from `server/admin/traffic/classify.js` and remove the call and helper from `src/main.js` and `src/net/player-count.js`.

## Needs a decision

None open.

## Verification

Node 24.22.0, Playwright Chromium with `CHANNEL=chromium`. Heavy checks share `flock /tmp/redline-gp-browser-tests.lock` with the multiplayer lane.

### Round 1

1. **Pass.** `node tests/browser/retention.mjs` signed in from the New York timezone against a temporary server with a controlled clock. The real routes gave DAU 4 (1 new and 3 returning), WAU 6, D1 2/5, days 2–7 2/4 and a funnel of 8 → 4 → 3 → 2. The test checks earlier days, pending windows, anonymous visit headers and bot filtering. Light and dark screenshots are in `test-results/retention/{390,1280}-{light,dark}.png`.
2. **Pass.** `npm test` passed all 327 tests including production schema and CLI preservation, legacy profiles, dates, duplicates, inactive profiles, write failures, authenticated aggregates and a continuous drive across midnight.
3. **Pending.** `npm ci`, `npm run build` and `node tests/browser/admin.mjs` passed. The two unchanged driving checks await the shared returning-driver helper from PR #29.
4. **Pass.** The README covers storage, privacy, visit measurement, rolling activity, completed windows and the units of the funnel.

### Round 2

1. **Pass.** The seeded retention oracle still passed with the Traffic filter, live panel and saved driver names. A separate local comparison matched a full 90-day history across New Year and leap day. The game and health endpoint also worked with no configured directory and with a missing directory.
2. **Pass.** Retention unit tests passed on the integrated branch. A conflict in the Traffic test was resolved by keeping both the visit and presence routes in the assertions.
3. **Retry.** The build and admin checks passed. The first combined `npm test` run hit two online simulation timing failures. `node tests/browser/player-count.mjs` timed out on the first drive in headless Chromium. In headed Chromium with Mesa, both it and `node tests/browser/race-count.mjs` timed out waiting for the first reports.
4. **Pass.** The README now distinguishes game page loads from the Railway traffic metrics.

### Round 3

1. **Pass.** At `160ef45`, including PRs #29 and #28, `node tests/browser/retention.mjs` and `node tests/browser/admin.mjs` passed again. These figures are local fixtures only.
2. **Pass.** `taskset -c 2,3 npm test` passed all 394 tests with fewer parallel workers. Assertions and deadlines are unchanged.
3. **Pending.** `npm run build` passed. With the shared VPS Mesa settings (headed Chromium, Xvfb, ANGLE GL, GPU sandbox disabled only for this isolated test), the two count tests still exceeded their 12-second waits. The player test waited for `/api/played` at line 44 and the race test waited for the Go button at line 42. The coordinator received a request for one Mac run of both unchanged suites on `160ef45`.
4. **Pass.** The owner requested explicit history coverage. The panel and funnel now state their start and earlier gaps. Pending rows show cohort age, including day 0. The game and counters have no changes after the Mac handoff.

### Round 4

1. **Pass.** `CHANNEL=chromium node tests/browser/retention.mjs` and `CHANNEL=chromium node tests/browser/admin.mjs` passed again on `b3bce04`. The updated oracle checks the measurement start, absence of earlier dates, and day 0 and day 7 pending labels. Screenshots for 390 and 1280 px in both themes show the same seeded results as round 1.
2. **Pass.** The 394 passing unit tests from round 3 cover the unchanged server, counter and client code.
3. **Pass.** On the Mac, L8 tested a clean archive of `160ef450ea3335de458a9405ac0a785a29e79e53` in one shared slot from 08:23:38 to 08:24:07 UTC. `npm ci`, `npm run build`, `CHANNEL=chrome node tests/browser/player-count.mjs` and `CHANNEL=chrome node tests/browser/race-count.mjs` each exited 0. Both suites used separate temporary servers and data. A byte comparison against `287131380f629264c959f876c11db7b2aee65132` and `b3bce0410e15eb2483cd766da3f970ace185fe29` found only five changed files, the retention panel JS and CSS, its browser oracle, README and this trail. The game, assets, counters, both count tests and returning-driver helper are identical. The only further change in this commit is this verification record.
4. **Pass.** The README documents the day-only profile data, excluded fields, anonymous visits, gaps and pending periods. The panel uses no inferred historical visits or identities.

## Independent review

Codex GPT-6.3 Astra reviewed `f20babbee7a3ab95ad15f73760872b1a9981d1db` read-only on the VPS against `f81e665f0a78df8b0ca24865e8b6ca07048a9d77`. Both findings were accepted.

- **Medium.** An unreadable launch baseline was saved as zero. After recovery this could include earlier races in the first day's funnel. A missing baseline now stays null across restarts. The panel withholds race counts and conversions for that day and explains the gap.
- **Low.** A fast browser clock could send the next day's report before server midnight. The client now schedules the rollover using the ordinary HTTP Date header, with the device clock as a fallback. The server still assigns every driving day.

The recovery case and clocks one minute ahead and behind all failed before the fixes and passed afterward. The initial Mac run predates these fixes.
