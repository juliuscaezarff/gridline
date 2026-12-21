# L17 · Gearbox choice on Hard

## Goal and plan

Use the driver’s Garage selection in every session on Hard. This supersedes only the forced Manual rule in L5 and the references to it in later decisions. Reproduce the limiter problem, trace the choice through the simulation and room server, update driver instructions, then check both choices in practice and a shared race weekend.

## Decisions and assumptions

- **One setting per driver.** Keep the existing Garage buttons, storage key, room entries and snapshots. A missing choice means Automatic. The host sets difficulty for the room. Only the driver chooses the gearbox. A Garage confirmation outside a room saves the profile locally. A change in a room applies to that seat and leaves the saved profile intact. Lobby updates leave an open draft and focus alone. At the start, `src/main.js` takes the confirmed mode from the assigned car so an unfinished edit cannot become the next solo choice.
- **One rule for the road.** `src/race/race.js` builds each car from its own entry. Qualifying already carries that choice by driver through the grid shuffle. `server/index.js` restores it from the reserved seat on reconnect. An AI substitute uses Automatic until then. `src/sim/sim.js` and `src/sim/transmission.js` use the same car setting for local driving, prediction and server steps. Removing the second override matters because a car labelled AUTO could still hit the limiter in first.
- **Keep the rest of Hard.** The grid still requires a clutch press and release in either mode. A powered start on red still costs five seconds. Steering, braking, throttle, stability, gravel, racing line, shift coaching and AI pace are unchanged. Automatic pit service still hands back in first gear. The existing HUD, wheel, touch paddles and shift input guards use the active car. The launch prompts and layouts from public main `c286c61` are unchanged.
- **Teach the difference.** `src/ui/interface.js` shows the driver's own mode on Hard. The Garage no longer warns about a lock. `src/ui/briefing.js` and `src/ui/tutorial.js` introduce Manual practice without changing the selected mode. The public guide, README and product description explain both choices.

To reverse the decision, revert the gearbox changes in the race, server and simulation together with their UI, guidance and tests. No storage or protocol migration is needed in either direction. There are no open product decisions.

## Verification

On public main `c53be44`, 300 uninterrupted full-throttle steps at 60 Hz in Hard free practice left both selections in first at 119.53 km/h. With the change, Automatic shifted into second at tick 198 and third at tick 258, reaching 179.85 km/h at tick 300. Braking alone returned it to second at tick 335 and first at tick 376. Manual stayed in first at 119.53 km/h until an explicit upshift. The same inputs exercised the shared race and physics loop.

In a local Hard room, the Automatic guest took pole with a 119.286 s lap. Both clients agreed on the grid and both recovered their own gearbox after separate disconnects. The guest finished in 126.712 s. The Manual host launched early and finished in 127.466 s plus five seconds. On rematch, equal pedal inputs produced 1 → 2 → 3 → 2 → 1 for the guest while the host held first. A substitute shifted the host’s car into second, then the returning driver selected third. The room test compares both clients’ server snapshots throughout the weekend.

In a three-lap Hard race, two clients with different gearboxes and six AI finished without penalties or resets. Both clients agreed on 770 pit and handover snapshots, the results and the rematch. The Automatic driver’s tyre service took 159 ticks (2.65 s). Both choices carried over to Intermediate. In a separate Hard teammate run, two Manual drivers queued for the same box and agreed on 850 pit snapshots through three reconnects. The unit suite covers both modes at all eleven boxes.

After integrating the grid prompts from public main, two Chromium clients saved opposite choices, reloaded, changed difficulty and started while the guest had an unconfirmed edit. Their wheel and HUD readings matched the selected gearboxes and both clients agreed on 282 paired server snapshots. The Automatic host reached third and returned to first with no shift commands. The Manual guest stayed in first at the limiter until using the touch paddles to select second and then first. Both saved choices survived the exit.

The production build and all 257 unit tests passed. Browser checks covered the Garage and lobby, keyboard and touch pit exits, simulated controllers, qualifying, reconnects, restarts, tutorial, slides, controls and website guide. The full racing-line check recorded zero guide draws for both modes on Hard, including after reconnect. The start checks covered the compact 320 × 320 layout, a neutral brake prompt with mixed inputs and the clutch release at GO. Runs interrupted by host stalls passed on repeat with the original assertions. Testing was local, using emulated touch and gamepad input.

## Integration with the illustrated tutorial

Public main `12a5bb5` separates the slide and hands-on progress records. Keep that distinction, Home and `/#tutorial` replay, invitation priority, Tap to hold and the device picker. Selecting Keyboard, Controller or Touch changes the hints only. The third slide explains Manual shifts and where to choose Automatic. A first pass made the controller slide scroll at 320 × 568. Shorter wording kept both sets of controller labels and the rev-light and downshift cues. The existing layout and the new gearbox guidance checks passed in Chrome and WebKit.
