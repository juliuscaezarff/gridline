"""Original Redline GP inspection bay. No external assets or textures.

Run from the repository root:
  /Applications/Blender.app/Contents/MacOS/Blender --background --threads 2 \
      --python assets/blender/build-garage.py

All dimensions below are metres in the game's X-right, Y-up, -Z-forward space.
Blender conversion is (x, -z, y); glTF's Y-up export reverses it exactly.
The editable source keeps every modeled component. The GLB batches by material.
"""

import bpy
import math
import json
import sys
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for block in list(bpy.data.materials):
    bpy.data.materials.remove(block)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.threads_mode = 'FIXED'
scene.render.threads = 2
scene.render.resolution_x = 1024
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.world.color = (0.15, 0.15, 0.15)
scene.view_settings.view_transform = 'AgX'
scene.render.image_settings.file_format = 'PNG'

asset = bpy.data.collections.new('GARAGE — modeled components')
scene.collection.children.link(asset)
preview = bpy.data.collections.new('PREVIEW — not exported')
scene.collection.children.link(preview)

def coord(p):
    x, y, z = p
    return (x, -z, y)

def mat(name, rgb, metal=0, rough=0.5, emission=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*rgb, 1)
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Roughness'].default_value = rough
    if emission:
        bs.inputs['Emission Color'].default_value = (*rgb, 1)
        bs.inputs['Emission Strength'].default_value = emission
    return m

floor = mat('Floor · satin mineral epoxy', (0.24, 0.265, 0.28), rough=0.44)
panel = mat('Wall · warm white composite', (0.68, 0.70, 0.70), metal=0.12, rough=0.38)
dark = mat('Structure · anthracite powdercoat', (0.038, 0.046, 0.057), metal=0.4, rough=0.4)
cabinet = mat('Cabinet · graphite enamel', (0.09, 0.11, 0.125), metal=0.65, rough=0.3)
silver = mat('Metal · brushed aluminum', (0.53, 0.58, 0.62), metal=0.88, rough=0.27)
black = mat('Rubber · matte', (0.017, 0.021, 0.025), rough=0.74)
scarlet = mat('Accent · Redline scarlet', (0.72, 0.023, 0.016), metal=0.2, rough=0.32)
light = mat('Light · neutral LED diffuser', (0.91, 0.95, 1.0), rough=0.3, emission=3)
screen = mat('Display · standby graphite', (0.018, 0.028, 0.039), metal=0.15, rough=0.19)
seam = mat('Floor · expansion joints', (0.08, 0.095, 0.105), rough=0.86)
white = mat('Markings · warm white paint', (0.73, 0.75, 0.74), rough=0.58)
label = mat('Detail · cool indicator', (0.19, 0.58, 0.66), emission=1.4)

def put(obj, name, material, collection=asset):
    obj.name = name
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    return obj

def cube(name, p, d, material, bevel=0.01):
    bpy.ops.mesh.primitive_cube_add(size=1, location=coord(p))
    obj = put(bpy.context.object, name, material)
    obj.dimensions = (d[0], d[2], d[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new('Manufactured edge radius', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        mod = obj.modifiers.new('Weighted flat normals', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj

def cylinder(name, p, radius, depth, material, axis='y', vertices=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=coord(p))
    obj = put(bpy.context.object, name, material)
    if axis == 'x':
        obj.rotation_euler[1] = math.pi / 2
    elif axis == 'z':
        obj.rotation_euler[0] = math.pi / 2
    for f in obj.data.polygons:
        f.use_smooth = len(f.vertices) == 4
    return obj

def tube(name, a, b, radius, material):
    pa, pb = Vector(coord(a)), Vector(coord(b))
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=(pb-pa).length, location=(pa+pb)/2)
    obj = put(bpy.context.object, name, material)
    obj.rotation_euler = (pb-pa).to_track_quat('Z', 'Y').to_euler()
    for f in obj.data.polygons:
        f.use_smooth = len(f.vertices) == 4
    return obj

# Spacious, open-front bay. The raised volume is outside the 7 m orbit zone.
cube('Continuous epoxy floor', (0, -0.085, -5), (30, 0.16, 40), floor, 0)
for x in [-12, -6, 0, 6, 12]:
    cube('Floor sawcut X', (x, -0.0035, -5), (0.009, 0.005, 39.9), seam, 0)
for z in [-23, -17, -11, -5, 1, 7, 13]:
    cube('Floor sawcut Z', (0, -0.0035, z), (29.9, 0.005, 0.009), seam, 0)

# Recessed inspection pad: no plinth, so the car tyres touch the floor.
for x in [-1.55, 1.55]:
    for z in [-3.3, 3.3]:
        cube('Inspection corner longitudinal', (x, 0.0008, z-math.copysign(0.23,z)), (0.035, 0.003, 0.46), white, 0)
        cube('Inspection corner transverse', (x-math.copysign(0.23,x), 0.0008, z), (0.46, 0.003, 0.035), white, 0)

cube('Rear wall shadow substrate', (0, 2.85, 9.6), (19.6, 5.7, 0.3), dark, 0.025)
for i in range(10):
    x = -8.64 + i * 1.92
    cube('Rear wall lower panel', (x, 1.1, 9.39), (1.90, 2.16, 0.1), panel, 0.008)
    cube('Rear wall upper panel', (x, 3.8, 9.39), (1.90, 3.12, 0.1), panel, 0.008)
cube('Rear wall kick rail', (0, 0.10, 9.28), (19.2, 0.19, 0.12), silver, 0.008)
cube('Rear service raceway', (0, 2.22, 9.20), (19.2, 0.13, 0.13), dark, 0.012)
cube('Rear high band', (0, 5.30, 9.16), (19.2, 0.36, 0.22), dark, 0.016)
cube('Rear scarlet identifier', (-7.8, 5.3, 9.02), (1.1, 0.12, 0.016), scarlet, 0.003)

for sign in [-1, 1]:
    x = sign * 9.6
    cube('Side wall substrate', (x, 2.85, -0.3), (0.3, 5.7, 19.5), dark, 0.025)
    for i in range(9):
        z = -8.85 + i * 2.1
        cube('Side white wall panel', (sign*9.39, 2.8, z), (0.10, 5.18, 2.08), panel, 0.008)
    cube('Side kick rail', (sign*9.28, 0.1, -0.3), (0.12, 0.19, 19.2), silver, 0.008)
    for z in [-9.7, -3.2, 3.2, 9.2]:
        cube('Architectural column', (sign*9.14, 2.85, z), (0.23, 5.7, 0.27), dark, 0.015)
        cube('Column mounting foot', (sign*9.14, 0.05, z), (0.40, 0.10, 0.46), silver, 0.015)
    cube('Side high beam', (sign*9.10, 5.45, -0.3), (0.30, 0.42, 19.5), dark, 0.02)

# Ceiling stays open so a near-vertical camera cannot clip through it.
# Lights sit along the perimeter; thin fixtures define the space in reflection.
for sign in [-1, 1]:
    for z in [-5.5, 0, 5.5]:
        cube('Overhead light housing', (sign*7.8, 5.5, z), (0.36, 0.13, 4.6), silver, 0.015)
        cube('Overhead LED diffuser', (sign*7.8, 5.425, z), (0.29, 0.02, 4.43), light, 0.006)
        for dz in [-1.65, 1.65]:
            tube('Light outrigger', (sign*9.05, 5.46, z+dz), (sign*7.8, 5.58,z+dz), 0.024, dark)
    for z in [-7, -1, 5]:
        cube('Side light housing', (sign*9.19, 3.2, z), (0.09, 2.5, 0.20), silver, 0.008)
        cube('Side LED diffuser', (sign*9.135, 3.2, z), (0.016, 2.36, 0.12), light, 0.003)

for x in [-6.4, -3.2, 3.2, 6.4]:
    cube('Rear light housing', (x, 3.7, 9.22), (0.19, 2.54, 0.10), silver, 0.008)
    cube('Rear LED diffuser', (x, 3.7, 9.155), (0.11, 2.40, 0.018), light, 0.003)

def cabinet_unit(x, z, width=1.64):
    cube('Tool chest body', (x, 0.67, z), (width, 1.14, 0.74), dark, 0.025)
    cube('Stainless worktop', (x, 1.27, z), (width+0.05, 0.07, 0.81), silver, 0.016)
    for i in range(6):
        y = 0.30 + i*0.15
        cube('Tool drawer', (x, y, z-0.392), (width-0.11, 0.135, 0.055), cabinet, 0.008)
        cube('Recessed drawer pull', (x, y+0.038, z-0.431), (width-0.18, 0.018, 0.025), silver, 0.004)
    cube('Chest identity tab', (x-width/2+0.13, 1.17, z-0.43), (0.12, 0.035, 0.008), scarlet, 0.002)
    for dx in [-width*0.36, width*0.36]:
        for dz in [-0.24, 0.24]:
            cylinder('Caster tyre', (x+dx, 0.13, z+dz), 0.11, 0.07, black, 'x', 20)
            cylinder('Caster hub', (x+dx-0.037, 0.13, z+dz), 0.045, 0.006, silver, 'x', 16)

for x in [-4.2,-2.5,-0.8,0.9]:
    cabinet_unit(x, 8.65)

# A pair of monitor stations, blank in standby rather than fake telemetry.
for x in [-3.35,0.05]:
    cube('Monitor foot', (x,1.33,8.66), (0.34,0.035,0.25), dark,0.012)
    cube('Monitor upright', (x,1.56,8.77), (0.06,0.44,0.05), silver,0.006)
    cube('Monitor shell', (x,1.86,8.66), (0.94,0.55,0.055), dark,0.014)
    cube('Monitor screen', (x,1.87,8.626), (0.88,0.478,0.008), screen,0.006)
    cube('Monitor standby indicator', (x+0.40,1.605,8.623), (0.014,0.007,0.003), label,0)
    cube('Keyboard', (x,1.325,8.30), (0.48,0.025,0.17), cabinet,0.006)
    for row in range(4):
        cube('Keyboard key row', (x,1.341,8.25+row*0.031), (0.40,0.012,0.022), dark,0.003)

# Upright tyre trolley in the rear right, away from every camera position.
for x in [4.15,6.85]:
    for z in [8.15,8.85]:
        cube('Tyre rack upright', (x,1.02,z), (0.045,1.80,0.045), silver,0.006)
        cylinder('Tyre rack caster', (x,0.12,z),0.10,0.06,black,'x',20)
for y in [0.37,1.27]:
    for z in [8.16,8.84]:
        tube('Tyre rack crossbar',(4.15,y,z),(6.85,y,z),0.026,silver)
    for i in range(4):
        x = 4.48 + i*0.67
        # A game tyre is stored upright with its axle across the rack.
        bpy.ops.mesh.primitive_torus_add(major_segments=40,minor_segments=12,location=coord((x,y+0.34,8.50)),major_radius=0.255,minor_radius=0.104)
        obj=put(bpy.context.object,'Stored slick tyre',black)
        obj.rotation_euler[1]=math.pi/2
        obj.scale.z=1.55
        for f in obj.data.polygons:
            f.use_smooth=True
        # Slim sidewall lips and a small non-branded inventory dot.
        for dx in [-0.15,0.15]:
            bpy.ops.mesh.primitive_torus_add(major_segments=32,minor_segments=6,location=coord((x+dx,y+0.34,8.50)),major_radius=0.264,minor_radius=0.009)
            o=put(bpy.context.object,'Slick sidewall molding',black)
            o.rotation_euler[1]=math.pi/2
        cube('Tyre inventory tag',(x,y+0.31,8.14),(0.07,0.04,0.006),white,0.004)
cube('Tyre rack red bumper',(5.5,0.21,8.05),(2.78,0.075,0.10),scarlet,0.012)

# Small service cart on the left wall; silhouette stays outside the orbit.
cube('Service cart cabinet',(-8.55,0.57,3.8),(0.70,0.88,1.25),cabinet,0.025)
cube('Service cart top',(-8.55,1.04,3.8),(0.78,0.06,1.33),silver,0.012)
for z in [3.3,4.3]:
    for x in [-8.82,-8.28]:
        cylinder('Cart caster',(x,0.12,z),0.10,0.06,black,'x',20)
for y in [0.38,0.62,0.86]:
    cube('Service drawer',(-8.18,y,3.8),(0.035,0.20,1.15),dark,0.008)
    tube('Service drawer handle',(-8.14,y+0.05,3.38),(-8.14,y+0.05,4.22),0.012,silver)

# Authorship metadata travels with both source and GLB.
# Close-up cameras orbit around targets as far back as z=2.08. Keep the
# resulting z=8.93 camera envelope clear, not only the centred 6.85 m orbit.
for obj in list(asset.objects):
    game_z = -obj.location.y
    if game_z > 7.5 and not obj.name.startswith('Side'):
        obj.location.y -= 2.0
    if obj.name.startswith(('Side wall substrate', 'Side kick rail', 'Side high beam')):
        obj.location.y -= 1.0
        obj.dimensions.y += 2.0
for sign in [-1, 1]:
    cube('Side white wall extension', (sign*9.39, 2.8, 10.05), (0.10, 5.18, 2.08), panel, 0.008)

scene['asset_title'] = 'Redline GP original inspection bay'
scene['asset_authorship'] = 'Procedurally modeled in Blender for this project; no third-party geometry or textures.'
scene['unit_metres'] = 1.0
scene['game_axes'] = 'X right, Y up, forward -Z'
scene['open_orbit_radius_metres'] = 7.0
scene['camera_envelope'] = 'x +/-7.7, z -9..9; no solid ceiling'

def area(name,p,target,power,size,size_y=None):
    data=bpy.data.lights.new(name,'AREA')
    data.energy=power
    data.shape='RECTANGLE'
    data.size=size
    data.size_y=size_y or size
    obj=bpy.data.objects.new(name,data)
    preview.objects.link(obj)
    obj.location=coord(p)
    obj.rotation_euler=(Vector(coord(target))-obj.location).to_track_quat('-Z','Y').to_euler()
    return obj

area('Preview key',(0,7,-2),(0,0,1),3500,7,9)
area('Preview rear',(0,4,7),(0,1,0),1800,7,3)
area('Preview open door',(0,3,-10),(0,1,2),2400,10,5)
camdata=bpy.data.cameras.new('Preview camera')
cam=bpy.data.objects.new('Preview camera',camdata)
preview.objects.link(cam)
cam.location=coord((-6.4,3.3,-7.7))
cam.rotation_euler=(Vector(coord((0,1.2,3.2)))-cam.location).to_track_quat('-Z','Y').to_euler()
camdata.lens=31
scene.camera=cam

# Save the editable, unbatched source before making export-only geometry.
scene.render.filepath='/'*1023
scene.render.filepath='//../../test-results/garage-asset.png'
# Startup workspaces can retain the current user's file-browser directory.
# Keep the editable source portable when it is shared with another machine.
for screen in bpy.data.screens:
    for window_area in screen.areas:
        for space in window_area.spaces:
            if space.type == 'FILE_BROWSER' and space.params:
                # Clear the complete fixed-size field, including old bytes
                # after its terminator, before storing a shorter directory.
                space.params.directory=b'/'*1023
                space.params.directory=b'//'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/garage-bay.blend'))

export=bpy.data.collections.new('EXPORT — material batches')
scene.collection.children.link(export)
by_material={}
for original in list(asset.objects):
    obj=original.copy()
    obj.data=original.data.copy()
    export.objects.link(obj)
    by_material.setdefault(obj.data.materials[0],[]).append(obj)
asset.hide_render=True
asset.hide_viewport=True
for material,objects in by_material.items():
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name=material.name

bpy.ops.object.select_all(action='DESELECT')
for obj in export.objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active=list(export.objects)[0]
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/garage-bay.glb'),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_cameras=False,export_lights=False,export_extras=True)
triangles=sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in export.objects)
report={'meshes':len(export.objects),'materials':len(by_material),'triangles':triangles,'bytes':(ROOT/'public/models/garage-bay.glb').stat().st_size,'axes':'Y-up, metres; car at origin; forward -Z','clear_orbit_radius':7,'authorship':'Original Blender geometry, no external imagery or models'}
(ROOT/'assets/blender/garage-bay.json').write_text(json.dumps(report,indent=2)+'\n')
print('GARAGE_ASSET_REPORT '+json.dumps(report))
if '--render' in sys.argv:
    bpy.ops.render.render(write_still=True)
