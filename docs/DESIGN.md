---
name: "Gridline"
description: "Cockpit instruments and race controls at Sepang International Circuit."
colors:
  primary: "#df2622"
  command: "#0a111ce8"
  field: "#131d29"
  tool: "#08101dd9"
  ink: "#0e1520"
  white: "#ffffff"
  focus: "#fec75c"
typography:
  headline: {"fontFamily":"'Anybody Variable', sans-serif","fontSize":"clamp(30px, 2.9vw, 54px)","fontWeight":840,"letterSpacing":"-0.03em","lineHeight":1.05}
  mode: {"fontFamily":"'Anybody Variable', sans-serif","fontSize":"clamp(18px, 1.53vw, 31px)","fontWeight":840,"letterSpacing":"-0.03em","lineHeight":1.12}
  title: {"fontFamily":"'Barlow Condensed', sans-serif","fontSize":"clamp(24px, 2vw, 38px)","fontWeight":600,"letterSpacing":"0.015em","lineHeight":1.12}
  body: {"fontFamily":"Barlow, sans-serif","fontSize":"15px","fontWeight":500,"lineHeight":1.4}
  label: {"fontFamily":"Barlow, sans-serif","fontSize":"13px","fontWeight":700,"letterSpacing":"0.09em"}
rounded:
  field: "4px"
  command: "5px"
  tool: "50%"
  pedal: "13px"
spacing:
  field: "6px"
  tools: "9px"
  commands: "10px"
  modes: "12px"
components:
  button-primary: {"backgroundColor":"{colors.primary}","textColor":"{colors.white}","rounded":"{rounded.command}","padding":"0 7.5%","typography":"{typography.mode}"}
  button-secondary: {"backgroundColor":"{colors.command}","textColor":"{colors.white}","rounded":"{rounded.command}","padding":"0 7.5%","typography":"{typography.mode}"}
  button-tool: {"backgroundColor":"{colors.tool}","textColor":"{colors.white}","rounded":"{rounded.tool}","width":"45px","height":"45px"}
  input-room: {"backgroundColor":"{colors.field}","textColor":"{colors.white}","rounded":"{rounded.field}","height":"50px"}
  selector: {"backgroundColor":"{colors.field}","textColor":"{colors.white}","rounded":"{rounded.field}"}
---

# Design System: Gridline

## Overview

**From the grid to the cockpit**

The circuit fills the screen. A dark wash at the edges keeps white lettering legible as the car, buildings and track move behind it.

The interface borrows from race broadcasts. A driver number can be read at a glance, while smaller labels identify the team and circuit. In a race, the middle of the road stays visible between the timing board and the instruments.

**Key Characteristics**

- Italic capitals for actions and large numbers
- Condensed names with small team swatches
- A clear view of the car during selection

## Colors

Scarlet marks the primary command. Dark blue surfaces separate secondary actions, fields and tools from the road. White text reverses to dark ink on a light selection. Amber outlines keyboard focus.

**The Team Colour Rule.** Pair the livery colour with a name or abbreviation so drivers can identify a team without relying on colour.

## Typography

Anybody Variable italic carries commands, headings and race numbers. Set its width axis to 100 for menu options and 115 for headings. Barlow Condensed identifies drivers and venues. Barlow handles instructions, field labels and timing rows.

**The Timing Rule.** Keep tabular numerals on the clock so rapidly changing digits hold their alignment.

## Layout

Menus use a full viewport with safe-area insets. The main stack sits on the left with wider gaps than the garage controls. At an aspect ratio of 96:100 or narrower, the car sits above the controls. Secondary menus scroll within the lower panel. Landscape screens up to 600px tall use shorter buttons and a compact timing board.

## Driver view

**Garage inspection.** Frame the stationary car in the clear centre of the screen. Keep the team selector and camera controls at the edges. Switching teams preserves the view so players can compare bodywork.

All driving takes place inside the cockpit. The eye point stays with the driver during contact, a puncture or repair. A glance turns the head smoothly while the car continues along its original heading. The helmet view keeps the physical mirrors and shift lights in focus. Limit motion blur to scenery beyond the nose.

Display the extra wide mirror by default on a narrow viewport. Drivers may override that choice, adjust seat height, halo pillar visibility and field of view, and switch to a minimal HUD. Keep the clutch and launch cue accessible until the start, with separate red indicators for each light. Use an icon and text together for damage. Keep the centre of the road unobstructed in both phone orientations.

On Beginner and Intermediate, show the optional racing line on the asphalt. Green chevrons indicate acceleration, two amber sections indicate lift and three red bars indicate braking. Use the driver's speed and the upcoming bends. Hide the guide with minimal HUD and when pit instructions take over. On Hard, hide the guide and mark it unavailable in Cockpit settings.

Reserve the distance cue for the pit lane. Show the driver number, limit and service timing in text. The board over each box changes from amber BOX to red HOLD and green GO. Show WAIT for a busy crew or passing traffic. On every difficulty, identify automatic driving from entry through exit, show the remaining service time and count down the distance to handover. Keep “You drive” visible even with minimal HUD.

## Elevation & Depth

Dark gradients and translucent panels carry most of the contrast. A soft shadow separates the course outline and start signal from changing scenery.

## Shapes

Command backgrounds lean forward (−10°). Fields have almost square corners. Circular tool buttons use outlined SVG icons. Touch pedals have larger radii and a light border.

## Components

- **Mode buttons** pair a leading icon with a trailing chevron. On hover the surface turns white and moves right (5px). Keyboard focus uses an amber outline (3px) with a small offset (3px).
- **Garage selectors** centre the current team, driver or setup between previous and next buttons. Lap options invert the selected value to white with dark text.
- **Race rooms** pair an uppercase code field with Join. The lobby makes the code and copy action a single button.
- **Race instruments** group gear, speed, revs and time. Touch steering sits on the left and the brake and accelerator sit on the right. Pressed controls turn white.

## Do's and Don'ts

- Do place the red action first in a stack of race choices.
- Do give every icon button an accessible name and a visible keyboard focus state.
- Don't skew the text or icons with the button background.
- Don't let the map compete with touch steering and pedals.
