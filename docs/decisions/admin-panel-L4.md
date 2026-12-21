# L4 · Traffic and health

## Goal

Add **Traffic and health** at order 400 on the private `/admin` page. Show visits, unique visitors, requests by edge region, 5xx and 4xx shares, p50 and p95 total duration and top paths for today, the last seven calendar days and individual days. Read Railway HTTP logs on the server, cache aggregates and retain completed days beyond the seven-day log window. Never expose the token, source addresses or user agents. Support a phone and both system themes. An outage must leave gameplay and the rest of the dashboard working.

## Plan

1. Check Railway’s public schema and a read-only log sample. Model the same response with synthetic fixtures.
2. Classify requests, aggregate in the viewer’s calendar and save completed days in the existing SQLite file. Run bounded reads in a worker independent of the race loop.
3. Register the panel, add setup and failure states, document the service variable and verify in signed-in Chrome at phone and desktop widths.
4. Run the regression suite, open a PR on the feature branch, obtain one independent GPT-6.3 Astra review, fix accepted findings and merge through the PR. Check the resulting Railway deployment read-only. The coordinator handles the real token separately.

## API evidence

- Railway’s [public API](https://docs.railway.com/integrations/api) uses `https://backboard.railway.com/graphql/v2`. A project token goes in `Project-Access-Token` and answers `projectToken { projectId environmentId }`. Account and workspace tokens use `Authorization: Bearer`. The public documentation does not guarantee a project token can read both queries below. The read-only CLI sample used existing account access. Neither a project nor a workspace credential was created or tested live.
- [Deployment queries](https://docs.railway.com/integrations/api/manage-deployments) and public schema introspection confirmed `deployments(input: DeploymentListInput!, first: Int, after: String)` scoped by `projectId`, `environmentId` and `serviceId` from Railway. The response has `data.deployments.edges[].node` with `id`, `status`, `createdAt`, nullable `statusUpdatedAt` and sibling `data.deployments.pageInfo.{hasNextPage,endCursor}`. Include prior deployments because a release splits the week.
- `httpLogs(deploymentId: String!, beforeDate: String, anchorDate: String, beforeLimit: Int)` returns `data.httpLogs[]`. Each row selects strings `requestId`, `timestamp`, `method`, `path`, `srcIp`, `clientUa`, `edgeRegion` and integers `httpStatus`, `totalDuration`. This matches the read-only sample. See `tests/support/railway-traffic.js` for synthetic values only. Sample pages were ascending, with nanosecond ISO times, paths without queries, a Railway edge region code and status 0 for WebSocket connections. Strip queries defensively. Read backwards from the upper anchor to the lower bound, reusing the oldest exact timestamp and deduplicating by request ID. A page can include the anchor. An optional [filter](https://docs.railway.com/observability/log-filter-syntax) would change the error denominator, so read all requests.
- The schema also offers `httpMetrics` by service, environment and time range. That summary cannot apply the visit and distinct-address rules. Environment-wide [RailQL](https://docs.railway.com/integrations/api/query-observability-data) supports HTTP events and opaque cursors but explicitly requires account or workspace access.
- Railway [documents](https://docs.railway.com/integrations/api#rate-limits) 100 requests/hour on Free, 1,000/hour and 10/second on Hobby and 10,000/hour and 50/second on Pro. This service budgets 300/hour, eight/second and 60 calls per refresh including token detection, with three in flight, at most four deployment pages of 50, 5,000 log rows per call, 200,000 reduced requests, a 25-second scheduling window and ten seconds per call. Respect 429 backoff. Errors contain fixed codes and messages only. A failed refresh discards its tentative changes.

## Assumptions

- **Use the narrowest scope first.** Try a production project token and detect an account or workspace token when the project lookup rejects it. This keeps one server variable and permits fallback if project log access is denied. Verify access after setup. To change the scope, replace `RAILWAY_LOGS_TOKEN` or change detection in `server/admin/traffic/railway.js` and the setup copy in `README.md` and `server/admin/public/panels/traffic.js`.
- **Visits and request health use different populations.** Count browser GETs with 2xx or 3xx for the game, guide and public leaderboard including their HTML aliases. Known automation and health checks do not count as visits. Count distinct nonempty addresses among visits for each period using a process-keyed digest in RAM. Count all requests for errors and edge regions. Exclude connections from response times. This measures loads and addresses, which can diverge from people. Change `server/admin/traffic/classify.js` and `aggregate.js` and update the panel and README method text to revise these rules.
- **Seven local days include today.** Group by validated viewer timezone, falling back to UTC. Save completed days per zone after five minutes for delayed logs. Retain counts and percentiles and display up to 90 days. Region and path details only cover the latest week. This avoids storing identities or raw events. To change the calendar or window, update `server/admin/zone.js`, `server/admin/index.js`, `server/admin/public/app.js`, `server/admin/traffic/{index,aggregate,history}.js` and the traffic view. Earlier timezone-specific uniques cannot be reconstructed after logs expire.
- **Bound reads and preserve idle history.** Cache successful results five minutes, resume unfinished backfill after 30 seconds on demand, and re-read a five-minute overlap. Check every 30 minutes for up to four saved timezones due for a 12-hour catch-up so a week without admin visits need not lose daily totals. Use a worker to isolate the race loop. Adjust the budgets in `server/admin/traffic/index.js` or remove the timer call in `worker.js` for on-demand reads only. This assumes Hobby or higher limits and the existing single service instance.

## Needs a decision

None open. The coordinator will verify log access after supplying the variable. No Railway configuration changes are part of this PR.

## Verification

Round one found and fixed unknown asset names entering top paths, missing project ID validation, failed refreshes altering the last good counts, a page exceeding the row cap and the lost timestamp after a restart.

1. `node tests/browser/traffic.mjs` passed against a local HTTP server with synthetic Railway responses. Chrome showed five weekly visits, three unique addresses, twelve requests, 8.3% 5xx, 16.7% 4xx, p50 60 ms and p95 120 ms. The test checks both periods, an individual day, regions, top paths, setup and denial after restart. Twelve screenshots in ignored `test-results/traffic/` cover 390 px phone emulation and 1280 px desktop in both themes.
2. `node --test tests/unit/traffic.test.js` passed. Nine tests cover classification, percentiles, local days and DST, paging, caching, failures and partial coverage, timeouts, restart and catch-up.
3. The tests check captured output, API bodies, DOM and the temporary SQLite file for synthetic sensitive values. Guest traffic requests return 401. Setup makes zero upstream calls.
4. `npm run build`, `npm test` (296 passing) and `node tests/browser/admin.mjs` passed. A search of all 39 files under `dist/` found no admin or traffic markers. Full checks ran under the shared game lock.
5. The README covers both authentication paths, metric definitions, privacy, bounds, caching and history.

The live token and a physical phone remain unverified.

## Integration and review

Round two verified the small-screen table hint and singular labels in Chrome. After the leaderboard landed on main (`bb6e537`), the feature branch incorporated main with a merge to keep the already published history intact. Both leaderboard page aliases now count as visits. Both JSON routes are known paths. No leaderboard or driver-name implementation changed. `npm run build`, `npm test` (330 passing), `node tests/browser/traffic.mjs` and `node tests/browser/admin.mjs` passed on that integration.

Codex GPT-6.3 Astra independently reviewed `d2d4fd398d43b325b570b5cd899ce8aa3de28a08` read-only. All seven findings were accepted. Round three added one regression test per finding.

| Finding | Change |
| --- | --- |
| High · A skipped build could hide a serving deployment on the next page | Continue until the list ends or a removed deployment retired before the window on this single-instance service. |
| Medium · Pausing backfill truncated the cursor to milliseconds | Retain the original timestamp across refreshes and compare nanoseconds in the fake API. |
| Medium · The four newest zones starved older histories | Process up to four least recently saved zones first on each catch-up. |
| Medium · Incomplete live days hid saved days | Retain completed counts for those dates and prefer them in the daily table, chart and selector. |
| Medium · Null durations became zero and HTTP errors on the race path disappeared | Skip missing timings and connection statuses, while counting ordinary timed HTTP responses. |
| Medium · An early 503 hid a concurrent 429 | Wait for the in-flight calls and use the longest retry delay. |
| Low · The cache kept yesterday labelled as today | Regroup cached rows at local midnight without fetching again or advancing coverage. |

After fixes, `npm run build`, `npm test` (337 passing, including all 16 traffic unit tests), `node tests/browser/traffic.mjs` and `node tests/browser/admin.mjs` passed under the shared game lock. The game build contained 44 files and no admin or traffic markers. `git diff --check` and Prettier checks passed. Chrome again verified the synthetic counts, guest 401, setup, denial and sensitive-value exclusions. No findings were declined.
