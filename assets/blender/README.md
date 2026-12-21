# Inspection bay

`garage-bay.blend` is the editable Blender source for the garage inspection
environment. `build-garage.py` constructs it deterministically and exports
`public/models/garage-bay.glb`. Every object and material is original to this
project. No downloaded meshes, images, fonts, or textures are included.

The source retains individual manufactured components with applied bevels and
weighted normals. The browser export combines those components into twelve
material batches. The workstation displays are deliberately blank in standby.

Regenerate from the repository root with Blender 5.3:

```sh
rtk proxy /Applications/Blender.app/Contents/MacOS/Blender --background --threads 2 --python assets/blender/build-garage.py
```

Append `-- --render` for an optional Cycles preview at
`test-results/garage-asset.png`. The preview camera and lighting are stored in the
Blender source but excluded from the GLB. The runtime controls lighting itself.

The game uses metres, Y up, and forward -Z. The script converts its game-space
coordinates to Blender's Z-up space, and the standard glTF Y-up export converts
them back. The car stands at the origin, on the epoxy floor. A recessed pad is
indicated with painted corner marks, without a raised platform beneath the car.

The front is open. The rear wall and equipment sit beyond the close-up camera
envelope (approximately x +/-7.7, z -9 to +9). There is no solid ceiling, and the
light fixtures stay at the perimeter so the camera may orbit above the car.

`Light · neutral LED diffuser` has an emissive strength of 3, exported using
`KHR_materials_emissive_strength`. The other materials are standard metallic /
roughness materials. There are no image dependencies. `garage-bay.json` records
the generated mesh count, triangle count, and file size.
