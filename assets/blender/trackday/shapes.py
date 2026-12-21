"""Mesh tools for the road garage. Work entirely in game coordinates (x, up, aft)."""

import itertools
from math import cos, pi, sin, tau

import bpy
from mathutils import Vector

LEFT_RIGHT = [(-1, "L"), (1, "R")]
PAINT = "Paint"
GLASS = "Solar glass"
DARK = 0x10141B
RUBBER = 0x20232A
TRIM = 0x30353E
CLOTH = 0x444852
ALLOY = 0xB7BFCA
CHROME = 0xE1E7EA
STEEL = 0x747E89
SMOKE = 0x313E4C
ICE = 0xE2F5FF
RED = 0xC20C22
RUBY = 0x79071B
SIGNAL = 0xFF4339
AMBER = 0xF69333
METALS = (ALLOY, CHROME, STEEL, SMOKE, ICE, RED, RUBY, SIGNAL, AMBER)


def linear(rgb):
    def channel(s):
        return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4

    return [channel(((rgb >> n) & 255) / 255) for n in (16, 8, 0)]


def material(name, color, metal, rough, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = name == GLASS  # clear view from the inside
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*linear(color), 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    if alpha < 1:
        mat.surface_render_method = "BLENDED"
        shader.inputs["Alpha"].default_value = alpha
    if name not in (GLASS, PAINT):
        attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Finish"
        mat.node_tree.links.new(attr.outputs["Color"], shader.inputs["Base Color"])
    return mat


def reset(color):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global mats
    mats = {
        PAINT: material(PAINT, color, 0.33, 0.225),
        GLASS: material(GLASS, 0x243746, 0.24, 0.14, 0.75),
        "Satin": material("Satin", 0xFFFFFF, 0.03, 0.59),
        "Brightwork": material("Brightwork", 0xFFFFFF, 0.44, 0.235),
    }


def xyz(p):
    return (p[0], -p[2], p[1])


def node(name, p, mesh=None, front=False):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = xyz(p)
    if front:
        obj.rotation_euler.z = pi
    return obj


class Batch:
    """Combine static surfaces by finish. Keep independent local frames for moving parts."""

    def __init__(self):
        self.verts = []
        self.faces = []
        self.colors = []
        self.slots = []

    def section(self, mat, points, faces, smooth=True):
        off = len(self.verts)
        self.verts.extend(map(xyz, points))
        key = mat if isinstance(mat, str) else "Brightwork" if mat in METALS else "Satin"
        if key not in self.slots:
            self.slots.append(key)
        slot = self.slots.index(key)
        color = (*linear(mat), 1) if isinstance(mat, int) else (1, 1, 1, 1)
        self.colors.extend([color] * len(points))
        self.faces.extend((tuple(i + off for i in face), slot, smooth) for face in faces)

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        for key in self.slots:
            mesh.materials.append(mats[key])
        mesh.from_pydata(self.verts, [], [f[0] for f in self.faces])
        for p, (_, slot, smooth) in zip(mesh.polygons, self.faces):
            p.material_index = slot
            p.use_smooth = smooth
        attr = mesh.color_attributes.new("Finish", "BYTE_COLOR", "POINT")
        mesh.color_attributes.active_color = attr
        attr.data.foreach_set("color", [v for c in self.colors for v in c])
        mesh.update()
        return mesh

    def grid(self, mat, rows, loop=False, flip=False, smooth=True):
        n = len(rows[0])
        faces = []
        for j in range(len(rows) - 1):
            for i in range(n if loop else n - 1):
                a = j * n + i
                b = j * n + (i + 1) % n
                ring = (a, b, b + n, a + n)
                faces.append(ring[::-1] if flip else ring)
        self.section(mat, [p for row in rows for p in row], faces, smooth)

    def face(self, mat, pts):
        self.section(mat, pts, [tuple(range(len(pts)))], False)

    def box(self, mat, center, size, r=0.01, lean=0):
        # Rounded plan sections, rolled edges and optional seat-back rake.
        x, y, z = center
        w, h, d = [v / 2 for v in size]
        # Tiny switches, vents, inlays and frame clips need no rolled edge.
        if min(w, h, d) < 0.011:
            points = [
                (x + i * w, y + j * h, z + k * d + j * h * lean)
                for j in [-1, 1]
                for i, k in [(1, 1), (-1, 1), (-1, -1), (1, -1)]
            ]
            faces = [(0, 1, 2, 3), (7, 6, 5, 4)] + [
                (i, i + 4, (i + 1) % 4 + 4, (i + 1) % 4) for i in range(4)
            ]
            self.section(mat, points, faces, False)
            return
        r = min(w * 0.85, d * 0.85, r)
        edge = min(h * 0.75, r * 0.6)
        rows = []
        for dy, k in [(-h, 0.38), (-h + edge, 1), (h - edge, 1), (h, 0.38)]:
            row = []
            for i, (a, b) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for j in range(3):
                    ang = i * pi / 2 + j * pi / 4
                    row.append(
                        (
                            x + a * (w - r) + r * k * cos(ang),
                            y + dy,
                            z + lean * dy + b * (d - r) + r * k * sin(ang),
                        )
                    )
            rows.append(row)
        self.grid(mat, rows, True, True)
        self.face(mat, rows[0])
        self.face(mat, rows[-1][::-1])

    def line(self, mat, points, r=0.004, n=5):
        if r < 0.008:
            n = min(4, n)
        pts = list(map(Vector, points))
        rings = []
        axis = None
        for j, p in enumerate(pts):
            tangent = (pts[min(j + 1, len(pts) - 1)] - pts[max(j - 1, 0)]).normalized()
            u = tangent.orthogonal().normalized() if axis is None else tangent.cross(axis).normalized()
            axis = u.cross(tangent).normalized()
            rings.append([p + r * (u * cos(a) + axis * sin(a)) for a in angles(n)])
        self.grid(mat, rings, True, True)

    def circle(self, mat, center, w, h, n=20, hole=0):
        x, y, z = center

        def ring(k):
            return [(x + w * k * cos(a), y + h * k * sin(a), z) for a in angles(n)]

        if hole:
            self.grid(mat, [ring(1), ring(hole)], True)
        else:
            self.face(mat, ring(1))


def angles(n):
    return [tau * i / n for i in range(n)]


def mix(a, b, t):
    return a + (b - a) * t


def interp(data, t):
    for (x, y), (u, v) in itertools.pairwise(data):
        if t <= u:
            return mix(y, v, max(0, (t - x) / (u - x)))
    return data[-1][1]


def rounded(points, f=0.13):
    # Round polygon corners with quadratic arcs, leaving long straights intact.
    out = []
    for i, p in enumerate(points):
        p = Vector(p)
        a = p.lerp(Vector(points[i - 1]), f)
        b = p.lerp(Vector(points[(i + 1) % len(points)]), f)
        out.extend([a, (a + b + 2 * p) * 0.25, b])
    return out
