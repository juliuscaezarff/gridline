# L5 · Road cars

## Goal and plan

Build four original cars for the unlisted garage, with right-hand driving views and the L1 rig.
Shape the bodies and glass around individual wheelbases, add trim and cabins, export from
Blender, then check the actual files in Three.js. Keep the Formula experience untouched.

## Files and reversal

- `assets/blender/trackday/` contains the editable source. Change section dimensions and
  glazing in `body.py`, lamps and trim in `fascia.py`, wheels and interiors in `hardware.py`,
  and common mesh and material helpers in `shapes.py`.
- Run `rtk proxy blender --background --factory-startup --python-exit-code 1 --python assets/blender/trackday/build.py`
  at the repository root with Blender 5.3.1 on PATH. This rebuilds all four files in
  `public/models/trackday/`. No external images, fonts, add-ons or downloaded geometry.
- `tests/unit/trackday-models.test.js` loads each GLB through the game's loader. Revert
  this lane's commit to remove the generator, models, tests and trail together.

## Assumptions and decisions

The supplied front and side references guide the silhouettes. Rear views informed the lamp
patterns. Body dimensions, tyre sizes and trims are visual approximations. Paint uses the
roster's sRGB values. Shared cabin parts keep the files small. The gauges and mirrors are
static details. Glass is single-sided so the driving view stays clear. L6 supplies the
animated controls, lighting effects and names on the blank plate backings.

No decision blocks integration. Plain indexed GLBs keep the stock loader usable without
a decoder. Consider compressed geometry or simpler distant models if phone measurements
justify them. Adjust section values and regenerate for any trim corrections.

## Evidence

- **Visual pass.** Rendered all four exports locally in Chrome WebGL with neutral studio
  lighting from front and rear three-quarter, profile, head-on, cabin and chase viewpoints.
  Four passes addressed square corners, grille overlap, wheel arch seams and lamp returns.
  Cabin checks used the eye marker facing −Z at 66° vertical FOV. Chase checks aimed ahead
  at 54°. The contact sheet stays outside the repository.
- **Rig pass.** Node 24, `rtk node --test tests/unit/trackday-models.test.js tests/unit/trackday-roster.test.js`
  passed 6/6. Checked unique names, metre bounds, hub alignment and X roll at ground level,
  Y steering axes, steering wheel pivot, road sightlines, light and plate normals and
  clearance across the nickname plane. The first hub check caught a 2 mm asymmetry
  in the wheel envelope. The final inner sidewall balances the outer hub cap.
- **Asset pass.** Rebuilt twice with identical SHA-256 digests. Khronos glTF Validator
  reported no errors or warnings, only the eight intentional empty markers per car.
  Four materials and four meshes per file, with front and rear wheels sharing geometry
  on each side. Counts include all four wheels, excluding lights and plates added by L6.

| Model | Bytes | Triangles | Draw calls |
| --- | ---: | ---: | ---: |
| i20 | 871,236 | 29,628 | 14 |
| Vitara | 912,048 | 30,299 | 14 |
| Xcent | 842,356 | 28,993 | 14 |
| Venue | 1,008,904 | 32,685 | 14 |

Full garage and Sepang framing, live controls, player name overlays, physical phones and
multiplayer performance remain integration checks.
