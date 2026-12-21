# L10 · Solo difficulty

## Goal and plan

Start each new Single player setup at Intermediate. Keep the driver's choice through menu edits and the event. Check the selected button and assist description against the car, gearbox and AI on track, then leave and try another setup.

## Decisions and reversal

- A new page or a return home ends the previous setup. Clear the solo override at home so the Garage there also drops the Hard notice. Returning from Controls, Garage or Inspect, redrawing the menu, going to the grid and restarting all stay within the same setup.
- Use the shared default and leave old browser values untouched. This changes no saved car, gearbox, guide or control settings. To restore persistence, reinstate the validated read and the solo selection write in `src/main.js` and remove the reset at home.
- The room host still controls difficulty through reconnects and rematches. The simulation keeps the existing Hard default for callers that omit difficulty. No decisions are pending.

## Evidence

- The new browser check failed on `9044149`. With Hard saved, the first Single player screen had Hard selected. After the change, both old Hard and Beginner values stayed untouched and each new setup selected Intermediate.
- `npm run test:difficulty` passed on a local production build. At 25 seconds the first AI marker reached 12.6% of the lap on Beginner, 14.6% on the untouched default and 16.1% on Hard. The assist text and gearbox matched the choice through restarts. Both clients used the host's Beginner assists and returned to Intermediate in solo. The phone check also covered a direct invite and blocked storage.
- The 201 unit tests, production build, `test:gamepad`, `test:browser`, `test:input-modes`, `test:weekend` and `test:qualifying` passed. Hard retained manual shifts through qualifying, regrid and restart. A separate Chrome and mobile WebKit check recorded no reads, writes or deletions of the old key during setup, tutorial replay, practice, restart or reload. Saved controls, car setup and line preferences survived. Phones were emulated and controllers simulated.
- `CHANNEL=chromium FULL=1 npm run test:racing-line` passed with the original assertions and timeouts. Hard drew no guide, including on guest reconnect. Leaving the room restored Automatic and the saved guide setting on Intermediate. Two earlier Chrome runs timed out waiting for a guest to accelerate during connection interruptions.
