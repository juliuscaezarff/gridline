# L5 · Race difficulty

## Goal

Give the solo driver and private-room host a choice of Beginner, Intermediate or Hard AI at Sepang. Keep human controls and race rules unchanged. Supply the same setting to qualifying when L4 integrates L2.

## Plan

1. Measure the original AI with fixed entries and setups over complete 5,543 m laps. Verify Hard against that reference.
2. Tune the computer drivers' speed targets. Check valid laps, clean overtakes and full-distance races with the actual 60 Hz simulation.
3. Add an accessible pre-race choice, a saved solo preference, server validation and a read-only guest view. Test malformed inputs, reconnects and rematches.
4. Run the Node suite, production build, Playwright and two-client WebSocket races. Record measurements and integration instructions here.

## Assumptions and reversals

- The original pace is Hard. Keep it when scripts omit the setting. Reduce the AI speed target for the other levels in `src/sim.js`. To reverse the tuning, set the pace factors in `src/difficulty.js` to 1. No physics or human assists change.
- A fresh solo profile and a new room each start at Intermediate. Keep the solo preference separate from server settings so a host cannot change another driver's next solo race. Adjust the default in the shared validation module or remove the solo preference read and write in `src/main.js` to undo persistence.
- A room keeps its choice with AI off or every seat occupied. Explain that it has no effect there. Change that presentation in `src/interface.js` if needed. Hosts update the setting only in the lobby, using the existing settings message in `server.js`.
- An automatic substitute for a disconnected seat in a human-only race keeps its old pace. `src/race.js` records whether the starting field includes AI so a later connection loss cannot activate a dormant setting. Remove the `aiField` check to use the room pace for every substitute.

## Needs a decision

No blocking decision. For an empty AI field, the options are to hide the saved choice or to keep it visible with an inactive explanation. I recommend the latter so switching the field back on is predictable. That is the interim behavior.

## Integration for qualifying and controller navigation

- `src/difficulty.js` defines `beginner`, `intermediate` and `hard`. Use `validDifficulty(value)` to normalize storage and session inputs. Invalid input falls back to Intermediate. Partial or invalid settings updates preserve the room's last valid value.
- This branch calls `race(entries, laps, difficulty)`. During integration keep L2's options object and use `race(entries, laps, { qualifying = false, difficulty = 'hard' } = {})`. Validate the field as in this branch. Pass `{ qualifying, difficulty }` from solo and `{ qualifying: room.qualifying, difficulty: room.difficulty }` from the server. Wrap the third arguments in `tests/difficulty.test.js` as `{ difficulty }` or `{ difficulty: bad }`. Omitted low-level arguments preserve the original Hard pace for scripts.
- Preserve the starting `aiField` flag and `state.difficulty` when qualifying changes the grid. Use `botInput(car, traffic, dt, state.aiField ? state.difficulty : undefined)` with L2's empty traffic list during qualifying and active cars during racing. The speed plan already accounts for wear, damage, traffic and the original variation by grid index. Do not scale times or apply a second modifier.
- The server includes `difficulty` in every lobby and race snapshot. Only a host's lobby `settings` message updates it. Freeze it when qualifying or the race starts. Carry the field into the new race state after qualifying. Preserve the room's value through rematches.
- The buttons use `data-a="difficulty-beginner"`, `data-a="difficulty-intermediate"` and `data-a="difficulty-hard"` with `aria-pressed`. Handle them like gearbox choices. Read-only guests and human-only rooms have no difficulty buttons. Preserve focus across the menu redraw and the host's settings acknowledgement.

## Sepang measurements

In `tests/difficulty.test.js`, a fixed balanced car uses the same 60 Hz input path in isolation. Timing runs from the line to the next crossing. The driver starts in slot one and runs three laps without a tow. The first braking point is measured from the start line when brake pressure exceeds 5%.

| AI difficulty | Speed target factor | First brake | Lap 1     | Lap 2     | Lap 3     | Valid laps |
| ------------- | ------------------- | ----------- | --------- | --------- | --------- | ---------- |
| Beginner      | 0.80                | 181.8 m     | 137.284 s | 136.870 s | 139.068 s | 3/3        |
| Intermediate  | 0.91                | 199.9 m     | 124.911 s | 124.031 s | 126.109 s | 3/3        |
| Hard          | 1.00                | 212.0 m     | 117.684 s | 116.481 s | 118.477 s | 3/3        |

Hard matched the pre-change run. All nine timed laps were free of contact, repairs and penalties. In separate five-lap races, seven AI drivers passed a player who launched 12 seconds late. All eight cars finished at each level, with 105 valid AI laps across the three fields, overtaking and no repairs. AI finish times ranged from 674.553 to 706.045 s on Beginner, 615.343 to 641.556 s on Intermediate and 584.353 to 606.117 s on Hard. Close racing can still produce contact.

### Qualifying time budget

An isolated simulation used L2's rolling conditions without merging the qualifying branch. Each of the eight grid slots started on the centreline 400 m before the line at 60 m/s (216 km/h), with fresh tyres, a balanced setup and the matching automatic gear. The probe used `botInput(car, [], DT, difficulty)`, the normal pit and physics steps and interpolated crossings at 0 and 5,543 m. All 24 runs finished without leaving the track, entering the pits, hitting anything or needing repairs.

| AI difficulty | Valid laps | Slowest slot | Approach | Timed lap | Total elapsed | Time left of 180 s |
| ------------- | ---------- | ------------ | -------- | --------- | ------------- | ------------------ |
| Beginner      | 8/8        | P6           | 5.826 s  | 134.996 s | 140.822 s     | 39.178 s           |
| Intermediate  | 8/8        | P6           | 5.367 s  | 122.249 s | 127.616 s     | 52.384 s           |
| Hard          | 8/8        | P6           | 5.268 s  | 114.868 s | 120.137 s     | 59.863 s           |

Keep the 180-second cap. The slowest run left over 39 seconds. The four timing columns round independently to milliseconds.

### Live room measurements

The one-lap `npm run test:race` checks use two real WebSocket clients and six server-driven opponents. One client launches at lights-out. The second waits 20 seconds and drives at a fixed Beginner pace so the AI can finish before the room classifies the race. At the first snapshot at or after 60 seconds, each AI car had travelled farther on the higher setting. Positions below are rounded to metres from the start line.

| AI difficulty | P3    | P4    | P5    | P6    | P7    | P8    |
| ------------- | ----- | ----- | ----- | ----- | ----- | ----- |
| Beginner      | 1,957 | 2,324 | 1,928 | 2,229 | 1,897 | 2,194 |
| Intermediate  | 2,211 | 2,485 | 2,163 | 2,384 | 2,105 | 2,356 |
| Hard          | 2,308 | 2,614 | 2,286 | 2,482 | 2,260 | 2,440 |

Both clients recorded the same finishing order and times for all eight drivers. All 18 AI entries and six client entries completed a valid lap. Neither client used recovery. Times below include the launch and are sorted by finishing position.

| AI difficulty | All eight finish times in seconds                                              |
| ------------- | ------------------------------------------------------------------------------ |
| Beginner      | 116.8020, 132.4959, 139.7703, 140.6455, 144.0609, 144.9279, 145.7598, 158.9241 |
| Intermediate  | 116.7838, 121.8485, 127.5595, 128.3647, 132.0339, 132.8614, 133.6469, 158.9075 |
| Hard          | 116.7982, 117.6863, 121.0075, 122.0705, 125.2181, 126.1484, 126.9436, 158.9238 |

## Verification log

- Base `d511062` on `feature/difficulty`, Node 24.22.0. Installed with `npm ci`. All 67 base tests passed. Local production checks used port 55185.
- `npm test` passed 73 tests, including matching car states for automatic and manual inputs, braking, damage, practice and a temporary substitute. A separate check keeps player progress outside local traffic from changing AI commands. `npm run build` passed and `npm run test:assets` matched all 27 files.
- Chrome's `npm run test:difficulty` read the first AI marker on the cockpit map 25 s after lights-out. The three positions were about 12.6%, 14.6% and 16.1% around the circuit. Keyboard selection, phone taps in both orientations, a reload, bad storage, the guest view and both players' separate solo choices passed. `npm run test:browser` also passed.
- A 320 × 568 phone host plus seven WebSocket clients filled the room. The inactive message appeared, Hard returned when a seat opened, the scrolled lobby stayed in place and all seven clients received matching human-only starting snapshots. Mobile WebKit emulation passed the phone setup check and `npm run test:webkit` after a startup timeout.
- `npm run test:reconnect` passed after the test was updated to wait for a replacement socket's first snapshot before reading its car. Both the on-grid and stopped-wreck reconnects preserved Beginner. The seat, jump penalty, damage, position, recovery and exit checks passed. The adjusted 1152 × 720 screen showed all race setup and launch instructions without scrolling.
- The first real-time races timed out during heavy machine load. With both front-row players holding still, AI queued behind them. A simulation confirmed they moved once a lane opened. The second pass used one normal launch and one late start. AI finished but the scripted clients fell behind under renewed load. The checks keep the original timeout and require every driver to finish a valid lap.
- The third pass ran the three `npm run test:race` checks sequentially in an exclusive test window with `DIFFICULTY=beginner`, `DIFFICULTY=intermediate` and `DIFFICULTY=hard`. All passed with the original 210-second timeout. Both clients checked the difficulty on every race packet and matched their original room settings on rematch.
- Physical devices, the combined qualifying flow and controller menu navigation are outside this isolated verification. Check them separately during integration.
