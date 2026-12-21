# L1 · Admin panel foundation

## Goal

https://f1.ameeet.dev/admin asks for a password set in a Railway variable, then shows all-time players and races plus daily trend charts. Hourly stats live in the existing SQLite file, and a documented pattern lets later lanes add panels.

Settled by the user: the password lives in `ADMIN_PASSWORD`. With it unset, `/admin` and every admin API answer 404 as if they did not exist. Login is a POST with a timing-safe compare. Sessions use a signed cookie (HttpOnly, SameSite=Strict, Path scoped to the admin area, Secure behind `X-Forwarded-Proto: https`). Changing the password invalidates sessions. Login attempts are rate-limited per client IP in memory. There is a logout. Every admin response is `no-store` and `noindex`, and no data is reachable without a session. Store totals and time buckets only, with no IPs, browser ids or room codes. Buckets are UTC time-bucket `(time, metric, total)` rows in `players.sqlite`, and the UI groups them by the viewer's local day. The brief said hourly. The coordinator later chose half-hour buckets (see Assumptions). The `players`, `races` and `race_notes` tables stay the source of all-time totals. Counting failures are dropped, never thrown. Admin code stays out of the game's bundles.

## Plan

1. Serve the admin area from the Node server, outside Vite. Static admin files live in `server/admin/public/` and are read by the server. Nothing in `index.html`, `how-to-play.html` or `vite.config.js` can reach them, so no admin code enters `dist/`. `test:assets` keeps comparing only game files.
2. Add `server/stats.js`, a half-hour store in the existing database:
   - Table `stats_slots (slot TEXT, metric TEXT, total INTEGER, PRIMARY KEY (slot, metric)) WITHOUT ROWID`. `slot` is the UTC start of a half hour, as `YYYY-MM-DDTHH:MMZ`.
   - `stats_notes (key, value)` keeps `since`, the moment trend tracking began. Days before it read as "not tracked", never as zero.
   - `bump(metric)` adds one to the current slot. `peak(metric, value)` keeps the slot's highest value. Callers never choose a slot. Metric names that start with `peak.` take maximums, and every other name takes sums. Both functions refuse the wrong prefix, so a daily roll-up can never sum a peak.
   - Like the race counter, there is no busy timeout. A locked or missing database drops the bump and logs the error code.
3. Bump from the existing counters: `players` when a new digest is inserted (not on repeat visits), and `races.<kind>` after each race-kind upsert succeeds. Each bump has its own try/catch, so a stats failure can't turn a 204 into a 503 or reach the race tick.
4. Move the race-count arithmetic into `raceSummary(db)` and `raceReport(summary)` in `server/race-count.js`. Move the player count into `countPlayers(db)` in `server/player-count.js`. The CLIs and the totals panel both call them, so the panel matches the CLIs by construction. CLI output stays byte-identical.
5. Build `server/admin/`:
   - `auth.js`: an scrypt-derived signing key and a timing-safe password check. Signed `v1.<expiry>.<id>.<mac>` cookies, checked for expiry on the server. Logout revokes the cookie id. An IP limiter with a global cap.
   - `index.js`: the routes and the shared response headers. `registry.js` holds the panel registry.
   - `pages.js`: the login and dashboard HTML.
6. Build the totals and daily-trend panels with the same pattern later lanes will use: a server module in `server/admin/panels/` and a browser module in `server/admin/public/panels/`. Charts are hand-built inline SVG, with no chart dependency.
7. Tests: an in-process store test, an auth and route test with an injected clock, and spawned-server tests for the 404 rule, restarts and a database made by the current production SQL. Add a Playwright oracle in `tests/browser/admin.mjs` with screenshots at 390 px and desktop widths, in light and dark.

## Panel pattern

A panel is two files and no edits to shared code:

- `server/admin/panels/<id>.js` calls `registerPanel({ id, title, order, refresh, data })`. `data(ctx)` returns JSON. It may be async and may read `ctx.stats.series(metrics, from, to)` (half-hour rows) and `ctx.read(db => …)` (a read-only connection to `players.sqlite`). Files in this folder load automatically at startup.
- `server/admin/public/panels/<id>.js` exports `render(body, data, kit, state)`. `kit` (`server/admin/public/kit.js`) supplies element, number, date, stat-tile and column-chart helpers. An optional `<id>.css` beside it is linked automatically.
- A panel that needs in-memory server state, such as L2's rooms, can instead call `registerPanel` from `server/index.js` with closures. The browser module path is the same.
- Each panel loads from its own endpoint, `/admin/api/panels/<id>`, so a slow or failing panel never blanks the others. `order` sorts the page. Totals uses 100 and trends 200. Suggested slots: L2 live 50, L3 gameplay 300, L4 traffic 400.

## Assumptions

- **Server-rendered admin area instead of a Vite entry.** A `dist/admin.html` would be public even with the password unset. `test:assets` would also expect it to return 200 in production. Files: `server/admin/**`, `server/index.js`. Reverse by adding an `admin.html` input to `vite.config.js` and serving it through the session check. That would also need `test:assets` to skip it.
- **Half-hour buckets instead of hourly (the coordinator chose this).** IST is UTC+5:30, so a UTC hour can't split at IST midnight. Half-hour slots split exactly in IST and in every whole-hour zone, at twice the rows, which is still tiny. A slot belongs to the local day of its start, so the Playwright test checks today's bar exactly in `Asia/Kolkata`. Half-hour data can always be rolled up to hourly later. Files: `server/stats.js` (`SLOT`, `slotOf`, table `stats_slots`), `server/admin/public/days.js`. To go hourly, change `SLOT` and the table name.
- **Client IP for the limiter.** On Railway (when `RAILWAY_ENVIRONMENT_ID` is set), the limiter uses `X-Real-IP`, then the last `X-Forwarded-For` entry, then the socket address. Off Railway it uses only the socket address, so local clients cannot spoof it. The Railway header page could not be loaded while building. Two failure modes need a check after deploy:
  - Railway passes a client-supplied `X-Real-IP` through unchanged. An attacker could then pick a fresh bucket for every request, and only the global cap of 100 failures per 15 minutes would hold. Check: send 5 wrong passwords and expect 429, then send one more with `X-Real-IP: 203.0.113.9`. A 401 instead of 429 means the header is client-controlled. Then switch `clientAddress` to the last `X-Forwarded-For` hop.
  - Every client shares the edge's address. The per-IP limit then acts as a global one. That can lock out the owner during an attack but does not weaken security. Check: a second network can still sign in while the first is blocked.
  - Files: `server/admin/auth.js` (`clientAddress`). Reverse by changing that one function.
- **Rate limits.** 5 failed logins per IP per 15 minutes, plus a cap of 100 failures from all IPs per 15 minutes. A blocked request gets 429 with `Retry-After` before the password is compared. A success clears that IP's count. The global cap trades a possible owner lockout during a distributed attack for a hard ceiling on guesses. Files: `server/admin/auth.js`. Reverse by changing `limits` or removing the global counter.
- **Sessions last 7 days, and logout survives only until a restart.** The cookie is stateless and signed with a key derived from the password, so it survives deploys. Logout revokes its id in memory and clears the cookie. A copy of a logged-out cookie works again after a restart, until it expires. Files: `server/admin/auth.js`. Reverse by persisting revoked ids in `players.sqlite`, or shorten `lifetime`.
- **The signing key is scrypt(password) with a fixed salt.** A leaked cookie cannot be cheaply brute-forced offline, and a new password gives a new key, which ends every session. Files: `server/admin/auth.js`. Reverse by adding a random salt in an env var (sessions would then end when it changes).
- **Short passwords are accepted with a warning.** Any non-empty `ADMIN_PASSWORD` enables the panel. One under 12 characters logs a startup warning. Files: `server/admin/index.js`. Reverse by refusing to enable below the minimum.
- **Login page answers 401.** Without a valid session, `GET /admin` returns the login form with status 401. A stale cookie is cleared, and the APIs answer 401 JSON. Files: `server/admin/index.js`.
- **Fonts come from `node_modules`.** The admin pages serve the same Fontsource files as the game from `/admin/static/fonts/`, because Vite's hashed copies are out of reach. Production installs these dependencies, as it already does for `ws`. Files: `server/admin/index.js`. Reverse by dropping the `@font-face` rules to fall back to system fonts.
- **The page follows the system light or dark setting.** `DESIGN.md` defines only the dark game UI. The light theme reuses its scarlet and ink (`#0e1520`) on white panels over a pale grey page. Chart colours were run through the dataviz palette validator against both themes' surfaces (CVD separation, normal-vision separation and 3:1 contrast): solo scarlet, online blue, players violet, practice teal. Files: `server/admin/public/admin.css`.

## Needs a decision

None open. The bucket size was settled by the coordinator: half-hour UTC slots.

## Verification

- `npm test`: 287 tests pass, including the new `stats`, `admin-auth` and `admin` suites and the unchanged player-count and race-count tests (missing volume included).
- `npm run build` passes. A grep of `dist/` for `/admin/api`, `rgp_admin`, `registerPanel`, `stats_slots`, `admin/static` and `Redline GP admin` finds nothing. Every one of the 39 files in `dist/` is byte-identical to a build of `github/main` (SHA-256 per file).
- `node tests/browser/player-count.mjs` and `node tests/browser/race-count.mjs` pass.
- `node tests/browser/admin.mjs` passes in Chrome with `Asia/Kolkata`. Its database was filled through `/api/played` (one repeat), `/api/raced`, two online room starts and `race-count --baseline 998`. The page matched both CLIs: 2 players and 1,003 races (998 estimated, 3 solo, 2 online). Today's bar showed 5, and the sign-out replay was refused. Screenshots in `test-results/admin/` (not committed): phone 390 px and desktop 1280 px, each in light and dark, plus the 30-day view and the sign-in page.
- One-off check with `github/main`'s own server and CLIs: it built a database with `/api/played`, `/api/raced`, an online start and `--baseline 998`. The branch's CLIs then printed byte-identical output. Starting the branch server left the `players`, `races` and `race_notes` rows unchanged, and the admin totals matched.
- `npm run dev` serves `/admin` too. Without the password, every admin path answers the same `404 Not found` in production and in development (where Vite would otherwise serve the game page for unknown paths).
- Not verified: Railway's forwarded-IP behaviour, a physical phone or iOS Safari (Chromium emulation only), and production.

## Review

GPT-6.3 Astra (Codex) reviewed `db603ff` read-only. It found three issues, and all three are fixed:

- **High: an incompatible trend table could stop the server from starting.** `openStats` prepared its statements outside the try block, so an existing `stats_slots` table with other columns threw at boot. Every step through statement preparation is now inside the failure handling. An unreadable start time also disables trends instead of yielding `NaN`. Covered by `tests/unit/stats.test.js` (three bad schemas) and a spawned server test that still serves `/health` and counts races.
- **Medium: with the password unset, the dev server answered `/admin` with Vite's 200 page.** Admin paths now answer the shared `404 Not found` before Vite in every mode. Production responses are unchanged. Covered by a spawned `--dev` test.
- **Medium: a tap on a phone closed the day tooltip at once.** Focus showed it and the click toggled it off. Touch also sends `pointerleave` as the finger lifts. Hover now responds only to a mouse, a tap always shows the day, and a tap outside the chart hides it. `tests/browser/admin.mjs` taps a bar and then taps elsewhere. The new assertion fails on the old code.

The design hook also flagged the sign-in error's one-sided red bar. It is now a full red border with a tinted background.
