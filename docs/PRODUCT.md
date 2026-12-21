# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Three.js and a Node multiplayer server for desktop and mobile browsers. The game and the WebSocket service share a Railway deployment.

## Product Purpose

Race Formula cars with other people or against computer drivers. Beginner helps new drivers learn the circuit while they keep the wheel. Intermediate and Hard leave braking to the driver as well. The visual target is real life.

## Users

Drivers on desktop and mobile. The first build supports private races between friends and solo practice.

## Capabilities and Constraints

Sepang International Circuit in Malaysia is the only track. Follow its 5.543 km course through 15 turns, with changing elevation, two long straights, 16–22 m of asphalt and different surfaces beyond the white lines.

Drive from the cockpit in every mode. The exterior presentation is for the garage and pre-race menus. Let drivers adjust their seat and field of view, check the mirrors and glance alongside. Keep the engine, surrounding cars and tyre feedback audible from the same perspective.

Include single-player and multiplayer modes with selectable drivers and cars from real teams, including Mercedes and Ferrari. The game uses original car models, team-specific liveries with real sponsor marks and text entries from the 2026 season-opening roster. Drivers can inspect the parked car from six angles and compare teams before confirming a seat.

The first visit opens three illustrated slides over a still of Sepang. They show a five-light launch, a corner and a manual shift. Drivers control the pace, can skip at any time and can try a separate hands-on lesson at the end. After Skip, finishing or choosing practice, later visits go straight to the menu. The slides have their own versioned record, so a previous lesson cannot hide them. Quick tutorial on Home and `/#tutorial` replay from the first slide. Room links always open Multiplayer directly. The slides and lesson work before the 3D circuit loads.

The slides and practice offer Keyboard, Controller and Touch hints. Start with the active device. Keep an explicit choice through the lesson, even without the hardware, and leave the driving profile and actual inputs alone. Controller layout changes the button labels across the game. Auto-detect follows the active standard controller. Show both sets of labels if it is missing or unrecognized. Drivers can save PlayStation or Xbox / EvoFox in Controls before or during a race. Keep the choice separate from the input profile and tutorial device. The bottom face button (Cross or A) selects and holds the clutch. The left face button (Square or X) recovers the car.

Controls lets drivers replay the slides or practise the launch, braking and shifts before joining a room. Keyboard and Controller tabs show one set of bindings at a time without changing the driving profile. A standard browser gamepad works from the first slide through the finish. Keyboard and touch players can use the same controls and options.

In Garage and race setup, move up or down to a setting and left or right to change it with the stick or D-pad. Show the shortcut for an available action. Options on PlayStation or Menu / Start on Xbox or EvoFox confirms the Garage, starts the selected session or opens the race menu while driving. A host must wait for the room to confirm changes before starting.

Players can pick a one-, three- or five-lap race, with up to eight participants. Computer drivers can fill the grid. The solo driver or room host chooses Beginner, Intermediate or Hard. Intermediate is the default. Traction control limits power at each rear tyre as it runs out of grip. Stability control helps catch a slide under braking, while coasting or on the accelerator. The driver still steers and brakes. Hard has no traction control. Difficulty sets the computer drivers' pace. Race rules stay the same at every level.

Each driver chooses Automatic or Manual in the Garage on every difficulty. Automatic is the default. It shifts up as the driver accelerates and down as the car slows. Manual holds the selected gear even at the rev limit and blocks unsafe downshifts. The hands-on lesson lets drivers practise Manual without changing their choice. Computer drivers shift automatically, including substitutes until the original driver returns.

Beginner and Intermediate offer an optional racing line with acceleration, lift and braking cues. On Hard, drivers steer, brake and manage the throttle themselves in practice, qualifying and races. There is no anti-lock braking, stability intervention, gravel assistance, racing line or shift coaching. Hard keeps the saved racing-line choice for the other levels.

Beginner adds automatic corner braking, a steering assist, anti-lock braking, traction control and stability control in practice, qualifying and races. The setting applies to every player in a private room, including human-only grids. On the circuit players steer. With no input the car runs straight on. The assist gives light steering into a bend a small boost in the same direction. It never reduces a steering input or tries to keep the car on the road. Drivers can turn away from the bend, change lanes or steer off the track. Players control the accelerator and can brake harder. They choose their gearbox and whether to enter the pits.

Single-player drivers and room hosts can opt into one flying qualifying lap for each driver. The standard race starts directly by default. In qualifying, each car drives automatically on a clear straight for three seconds. At GO the driver takes over at the line with a full lap and three minutes left. There is no skip once it starts. Valid times seed the actual grid, with ties and missing times resolved in original entry order. Online the server owns qualifying and the switch to fresh race cars. Pole position does not change the room host.

Every competitive race starts with five red lights and a variable hold. Both gearboxes require one clutch press and release on the grid. Drivers can safely hold the accelerator first, build revs with the clutch held and release the clutch at lights-out. With one finger, tap the clutch on its own. On Hard, wait for GO to press the gas. After a clutch tap or a release with the brake on, only Beginner and Intermediate hold the car until lights-out. A car that gets moving early keeps its progress and takes one five-second time penalty. The race clock starts at lights-out for everyone.

The four tyres can lock, spin, overheat, wear and puncture. Impacts can break either side of the front wing, damage the rear wing or floor, or break suspension. Damage affects driving until service completes. The server owns timing, contacts, penalties, repairs and race results online.

Pit stops are optional in practice and races. Drivers choose to enter after the final hairpin. Entering above the 80 km/h limit costs five seconds once per visit. On every difficulty the car takes control at the entry line, manages speed, queues for the correct one of eleven team boxes, stops and drives out past the wall. The live cockpit shows the crew, work and service countdown. Four tyres take 2.65 seconds, or 7.65 seconds with a front wing. The exit cue counts down the distance until steering and pedals return. Manual drivers resume in first gear. Pit stop practice begins automatically 65 m before the box and can be restarted.
