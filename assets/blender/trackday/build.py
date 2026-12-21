"""Run with Blender in background. No add-ons, images or external models needed."""

import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True

from body import CARS, greenhouse, shell
from fascia import fascia
from hardware import cabin, wheels
from shapes import Batch, node, reset

out = HERE.parents[2] / "public/models/trackday"
out.mkdir(parents=True, exist_ok=True)
for car in CARS:
    reset(car.color)
    body = Batch()
    shell(body, car)
    greenhouse(body, car)
    fascia(body, car)
    cabin(body, car)
    node("Body", (0, 0, 0), body.mesh("Coachwork"))
    wheels(car)
    file = out / (car.id + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(file),
        export_format="GLB",
        export_yup=True,
        export_animations=False,
        export_texcoords=False,
        export_vertex_color="MATERIAL",
        export_cameras=False,
        export_lights=False,
    )
    print(car.id, file.stat().st_size)
