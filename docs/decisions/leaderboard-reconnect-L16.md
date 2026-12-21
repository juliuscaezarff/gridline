# L16 · A clean lap first seen on reconnect

## Goal and plan

Offer a driver's clean finish once when the first snapshot showing it arrives on the replacement connection. Reproduce the loss with the original client, fix the tracker, then check repeated packets, classification, fresh seats, rematches, qualifying and the existing submission rules locally.

On `f81e665` a simulated Beginner driver finished a clean lap in 2:08.021 with zero hits. The same serialized snapshots produced one offer while connected and zero when the seat was rebound before reading the crossing. Even the final classification could not recover it. This reproduces a failure mode. We have no evidence about the reported player's own race.

## Assumptions and reasons

- `start()` in `src/main.js` creates a tracker for each session, including a rematch. The room keeps a seat ID through a reconnect and a qualifying grid reorder. A new tracker still has to ignore an existing race lap even if the room reuses that ID.
- `bindDriver()` runs before `recordBest()` on resume. Previously each bind marked the incoming lap as seen. Keep the last consumed number when the same identified seat returns to the same tracker. On first bind, a different seat or a missing ID, use the incoming number as before. Driver controls and prediction still reset on every bind.
- Only the race simulation writes `validLap`, and only on a clean human crossing. The car's best or last time can belong to a substitute. Keep the marker as the sole source for race laps. Qualifying has its own one-time result. The reporter still checks weekly bests, pending laps and the saved driver name at send time.

## Files and reversal

- `src/net/leaderboard.js` remembers the bound seat in `lapTracker()`. Removing the seat variable and same-seat guard restores the previous behavior.
- `tests/unit/leaderboard-client.test.js` uses real timing steps, replacement views and intercepted submissions. Run `node --test tests/unit/leaderboard-client.test.js`. The original tracker misses the first lap, a later lap and the first race lap after qualifying when each is first seen on resume. All 21 client tests pass with the fix.
- This decision record documents the change. Reverting the PR restores the earlier code and tests together. No server, schema, stored data, UI or shared client entry point changes are required.

## Open decisions

None blocking. The options are to keep progress in the existing session tracker or add round identifiers to the wire protocol. I recommend the tracker and used it here. A new identifier would be useful if a future client reused trackers across rounds. Recovery remains limited to the original tab successfully reclaiming its seat. There is no backfill for old sessions.
