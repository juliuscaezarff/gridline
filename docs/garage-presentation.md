# Garage inspection bay

Open **Garage → Inspect car** to view the existing Formula car in the Blender-authored workshop. The six camera presets, orbit, zoom, team selection, confirmation and cancellation use the existing controls. Home, setup menus and driving keep the circuit presentation.

The bay is original generic motorsport workshop geometry, not a reconstruction of a real team's garage. It contains no external models, photographs, sponsor graphics or textures. Existing cars and their livery credits are unchanged.

## Assets

- `assets/blender/garage-bay.blend`: editable source, with individual workshop components.
- `assets/blender/build-garage.py`: reproducible Blender generator/exporter.
- `assets/blender/garage-bay.json`: exported mesh, triangle and size report.
- `public/models/garage-bay.glb`: runtime model, merged by material.

The GLB uses metres, Y up and the car's forward direction of −Z. The car stands at the origin. The ceiling stays open and the equipment sits beyond the full inspection camera range, including its close-up targets. Area lighting, a car shadow and a one-time reflection capture are supplied by `src/scene/garage-stage.js`.

## Integration

The runtime loads the GLB and its loader only on entering inspection. While loading or after a failed download, the existing circuit inspection remains usable. A new visit retries a failed request. A loaded bay is reused across visits and team changes.

The existing player car is temporarily moved into the presentation scene for one synchronous render. A `finally` block restores its circuit parent, child order, position, orientation, reflection and render target. No new car rig, simulation state or multiplayer messages are introduced. The model adds no geometry or lighting to a racing frame.

To integrate with the other feature branches, keep the new module and assets, apply the small `src/scene/scene.js` import, initialization, loading gate and render branch, and retain the `.glb` MIME entry in `server/index.js` so production serves the model. No changes to `main.js`, `interface.js`, controls, physics or race settings are needed.

## Verification

Run `npm run build` and start `npm run dev`, then in another terminal:

```sh
URL=http://localhost:5173 node tests/browser/garage-stage.mjs
URL=http://localhost:5173 npm run test:inspect
```

`garage-stage.mjs` tests lazy loading, delayed and failed requests, retry, reuse, restored transforms and reflections, child order, render-failure cleanup and return to driving on desktop and touch-emulated phone. `test:inspect` exercises all team choices, camera presets, orbit, zoom, save, cancel and cockpit return. Screenshots are written under `test-results/`.

When other local game threads are testing, run each browser command through their shared `one-game-test.py` wrapper. This change is an extension of the existing design system; `DESIGN.md` and its existing controls remain the visual reference.

Verified for this change: the production build, both browser suites on desktop and touch-emulated phone, and all 31 production files including the model's bytes and MIME type. The built inspection view was also opened and visually checked in the in-app browser. Physical phones and frame-rate targets were not tested.

Independent rendered review: **ship**. Desktop, phone, helmet and rear captures retained clear controls and useful inspection subjects, with no material fixes. The reviewer confirmed that this extension matches the existing design system, so `DESIGN.md` is preserved. The review used a fresh independent agent because the skill's named finish reviewer was unavailable.
