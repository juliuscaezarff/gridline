"""Model-specific grille, projector, DRL, tailgate and lower valance patterns."""

import itertools
from math import cos, sin

from hardware import badge
from shapes import (
    ALLOY,
    AMBER,
    CHROME,
    DARK,
    ICE,
    LEFT_RIGHT,
    RED,
    RUBBER,
    RUBY,
    SIGNAL,
    SMOKE,
    STEEL,
    TRIM,
    angles,
    mix,
    node,
    rounded,
)


class Panel:
    def __init__(self, m, c, s):
        self.m = m
        self.c = c
        self.s = s

    def pt(self, x, y, d):
        return (x, y, self.c.end_z(self.s, x, y) + self.s * d)

    def patch(self, mat, pts, d=0.009, f=0.14, k=1):
        # Slice the applique into strips so the edges follow the bumper curvature.
        poly = rounded(pts, f) if f else pts
        if not f and max(x for x, y in pts) - min(x for x, y in pts) < 0.09:
            self.m.face(mat, [self.pt(k * x, y, d) for x, y in pts])
            return
        cuts = sorted({x for x, y in pts})
        xs = [cuts[0]]
        for a, b in itertools.pairwise(cuts):
            n = int((b - a) / (0.025 if max(abs(a), abs(b)) > 0.71 else 0.089)) + 1
            xs.extend(mix(a, b, i / n) for i in range(1, n + 1))

        def clip(p, a, sign):
            out = []
            for j, (x, y) in enumerate(p):
                u, v = p[j - 1]
                if ((x - a) * sign > 0) != ((u - a) * sign > 0):
                    out.append((a, mix(y, v, (a - x) / (u - x))))
                if (x - a) * sign > 0:
                    out.append((x, y))
            return out

        # Include the small rounded corner extrema after interpolation.
        xs[0] -= 0.0001
        xs[-1] += 0.0001
        for a, b in itertools.pairwise(xs):
            part = clip(clip(poly, a, 1), b, -1)
            if not part:
                continue
            low, high = min(y for x, y in part), max(y for x, y in part)
            for j in range(1 + int((high - low) / 0.095)):
                band = clip(
                    clip([(y, x) for x, y in part], low + 0.095 * j - 1e-6, 1), low + 0.095 * (j + 1), -1
                )
                coords = list(dict.fromkeys((round(x, 6), round(y, 6)) for y, x in band))
                if len(coords) > 2:
                    self.m.face(mat, [self.pt(k * x, y, d) for x, y in coords])

    def strip(self, mat, pts, d, r, k=1):
        line = []
        for i, (x, y) in enumerate(pts):
            if i > 0:
                u, v = pts[i - 1]
                n = int(max(abs(x - u) / 0.048, abs(y - v) / 0.064)) + 1
                line.extend(self.pt(k * mix(u, x, j / n), mix(v, y, j / n), d) for j in range(1, n))
            line.append(self.pt(k * x, y, d))
        self.m.line(mat, line, r, 5)

    def frame(self, mat, pts, d, r, k=1):
        ring = rounded(pts, 0.118)
        self.strip(mat, ring + [ring[0]], d, r, k)

    def lens(self, x, y, w, h, k):
        for j, (mat, scale) in enumerate([(ALLOY, 1), (SMOKE, 0.846), (STEEL, 0.65), (ICE, 0.48)]):
            self.patch(
                mat,
                [(x + w * scale * cos(a), y + h * scale * sin(a)) for a in angles(12)],
                0.024 + j * 0.002,
                0,
                k,
            )

    def plate(self, y):
        s = self.s
        z = s * (self.c.end(s) + 0.048)
        self.m.box(DARK, (0, y, z - s * 0.024), (0.546, 0.143, 0.053), 0.012)
        self.m.box(CHROME, (0, y, z + s * 0.004), (0.514, 0.12, 0.008), 0.003)
        node("PlateFront" if s < 0 else "PlateRear", (0, y, z + s * 0.012), front=s < 0)

    def logo(self, y, r=0.086):
        z = self.pt(0, y, 0.046)[2]
        vitara = self.c.id == "vitara"
        self.m.box(DARK, (0, y, z - self.s * 0.024), (r * 1.72, r * 0.838, 0.054), 0.026)
        self.m.circle(DARK, (0, y, z + self.s * 0.004), r + 0.004, r * (0.88 if vitara else 0.555))
        badge(self.m, vitara, 0, y, z + self.s * 0.008, r)

    def marker(self, x, y):
        for k, label in LEFT_RIGHT:
            node(
                ("Headlight" if self.s < 0 else "BrakeLight") + label,
                self.pt(k * x, y, 0.047),
                front=self.s < 0,
            )


def grille(p, shape, trim):
    p.patch(DARK, shape)
    p.frame(trim, shape, 0.014, 0.011)


def i20(p):
    grille(
        p,
        [(-0.508, 0.58), (0.508, 0.58), (0.528, 0.529), (0.413, 0.299), (-0.413, 0.299), (-0.528, 0.529)],
        ALLOY,
    )
    p.patch(DARK, [(-0.47, 0.69), (0.47, 0.69), (0.408, 0.638), (-0.408, 0.638)])
    p.strip(ALLOY, [(-0.466, 0.643), (0, 0.635), (0.466, 0.643)], 0.015, 0.006)
    for j in range(6):
        for i in range(-9, 10):
            x = 0.05 * i + (j % 2) * 0.025
            y = 0.323 + j * 0.044
            if abs(x) > 0.384 + 0.018 * j or (abs(x) < 0.26 and 0.38 < y < 0.50):
                continue
            p.patch(TRIM, [(x - 0.023, y), (x, y + 0.02), (x + 0.023, y), (x, y - 0.02)], 0.016, 0)
            p.strip(STEEL, [(x - 0.014, y + 0.008), (x, y + 0.019), (x + 0.014, y + 0.008)], 0.019, 0.0028)
    p.strip(DARK, [(-0.661, 0.271), (-0.46, 0.245), (0, 0.227), (0.46, 0.245), (0.661, 0.271)], 0.013, 0.018)
    for k, _ in LEFT_RIGHT:
        lamp = [
            (0.389, 0.673),
            (0.45, 0.724),
            (0.818, 0.791),
            (0.792, 0.711),
            (0.731, 0.604),
            (0.543, 0.599),
        ]
        p.patch(DARK, lamp, k=k)
        p.frame(TRIM, lamp, 0.012, 0.007, k)
        p.patch(
            ALLOY,
            [(0.452, 0.683), (0.497, 0.697), (0.783, 0.763), (0.714, 0.623), (0.547, 0.62)],
            0.017,
            k=k,
        )
        p.lens(0.626, 0.679, 0.087, 0.058, k)
        p.strip(CHROME, [(0.554, 0.637), (0.596, 0.622), (0.689, 0.635), (0.733, 0.716)], 0.031, 0.008, k)
        p.strip(ICE, [(0.469, 0.698), (0.586, 0.726), (0.762, 0.765)], 0.025, 0.009, k)
        p.strip(AMBER, [(0.444, 0.667), (0.504, 0.665)], 0.024, 0.009, k)
        p.patch(DARK, [(0.482, 0.29), (0.557, 0.411), (0.718, 0.421), (0.773, 0.32), (0.749, 0.279)], k=k)
        p.patch(CHROME, [(0.548, 0.307), (0.599, 0.381), (0.688, 0.386), (0.736, 0.31)], 0.02, k=k)
        p.lens(0.646, 0.346, 0.05, 0.032, k)
    p.marker(0.626, 0.679)
    p.logo(0.667)
    p.plate(0.435)


def xcent(p):
    grille(
        p,
        [(-0.399, 0.668), (0.399, 0.668), (0.526, 0.572), (0.397, 0.241), (-0.397, 0.241), (-0.526, 0.572)],
        CHROME,
    )
    for j, w in enumerate([0.391, 0.423, 0.447, 0.481, 0.446]):
        p.strip(ALLOY, [(-w, 0.291 + 0.076 * j), (w, 0.291 + 0.076 * j)], 0.016, 0.008)
    for k, _ in LEFT_RIGHT:
        lamp = [
            (0.444, 0.66),
            (0.562, 0.729),
            (0.764, 0.762),
            (0.775, 0.718),
            (0.729, 0.586),
            (0.565, 0.577),
        ]
        p.patch(SMOKE, lamp, k=k)
        p.frame(ALLOY, lamp, 0.016, 0.008, k)
        p.patch(
            ALLOY,
            [(0.471, 0.657), (0.709, 0.742), (0.759, 0.705), (0.694, 0.594), (0.572, 0.597)],
            0.019,
            k=k,
        )
        p.lens(0.617, 0.653, 0.072, 0.061, k)
        p.strip(ICE, [(0.585, 0.708), (0.697, 0.733), (0.719, 0.694)], 0.031, 0.008, k)
        p.strip(ICE, [(0.512, 0.64), (0.576, 0.614), (0.707, 0.619)], 0.027, 0.008, k)
        p.strip(AMBER, [(0.696, 0.704), (0.746, 0.731)], 0.026, 0.01, k)
        p.patch(DARK, [(0.469, 0.27), (0.542, 0.406), (0.725, 0.406), (0.763, 0.269)], k=k)
        p.strip(ALLOY, [(0.518, 0.299), (0.735, 0.299)], 0.021, 0.018, k)
        p.lens(0.646, 0.342, 0.067, 0.033, k)
    p.marker(0.617, 0.653)
    p.logo(0.596, 0.081)
    p.plate(0.438)


def vitara(p):
    grille(
        p,
        [(-0.458, 0.884), (0.458, 0.884), (0.539, 0.81), (0.455, 0.566), (-0.454, 0.566), (-0.539, 0.81)],
        ALLOY,
    )
    for j in range(4):
        for i in range(-5, 6):
            x = 0.087 * i + (j % 2) * 0.04
            y = 0.611 + j * 0.068
            if abs(x) > 0.41 + 0.014 * j:
                continue
            p.patch(SMOKE, [(x - 0.037, y), (x, y + 0.032), (x + 0.037, y), (x, y - 0.032)], 0.017, 0)
            p.strip(STEEL, [(x - 0.032, y + 0.003), (x, y - 0.025), (x + 0.032, y + 0.003)], 0.02, 0.004)
    p.strip(DARK, [(-0.538, 0.939), (0, 0.902), (0.538, 0.939)], 0.014, 0.024)
    p.strip(
        CHROME, [(-0.564, 0.919), (-0.421, 0.872), (0, 0.864), (0.421, 0.872), (0.564, 0.919)], 0.024, 0.018
    )
    p.patch(DARK, [(-0.325, 0.495), (0.325, 0.495), (0.456, 0.339), (-0.456, 0.339)])
    p.patch(
        RUBBER,
        [(-0.802, 0.293), (-0.431, 0.351), (0.431, 0.351), (0.802, 0.293), (0.739, 0.216), (-0.739, 0.216)],
    )
    p.strip(ALLOY, [(-0.721, 0.27), (0, 0.264), (0.721, 0.27)], 0.019, 0.029)
    for k, _ in LEFT_RIGHT:
        p.patch(SMOKE, [(0.456, 0.89), (0.512, 0.96), (0.837, 0.984), (0.803, 0.906)], 0.019, k=k)
        for i in range(3):
            x = 0.514 + 0.098 * i
            y = 0.904 + 0.009 * i
            p.patch(
                ICE,
                [(x, y), (x + 0.03, y + 0.045), (x + 0.092, y + 0.051), (x + 0.071, y + 0.004)],
                0.03,
                k=k,
            )
        lamp = [(0.551, 0.57), (0.617, 0.783), (0.766, 0.811), (0.812, 0.561)]
        p.patch(DARK, lamp, k=k)
        p.frame(TRIM, lamp, 0.015, 0.014, k)
        p.lens(0.687, 0.674, 0.066, 0.056, k)
        p.strip(STEEL, [(0.598, 0.593), (0.766, 0.595)], 0.025, 0.008, k)
    p.marker(0.687, 0.674)
    p.logo(0.871, 0.09)
    p.plate(0.456)


def venue(p):
    grille(p, [(-0.509, 0.896), (0.509, 0.896), (0.495, 0.544), (-0.495, 0.544)], SMOKE)
    for j in range(5):
        for i in range(-4, 5):
            x = i * 0.108
            y = 0.562 + j * 0.068
            p.patch(
                STEEL,
                [(x - 0.047, y + 0.005), (x - 0.048, y + 0.044), (x + 0.05, y + 0.044), (x + 0.032, y)],
                0.018,
                0.08,
            )
            p.strip(ALLOY, [(x - 0.044, y + 0.042), (x + 0.046, y + 0.042)], 0.022, 0.004)
    p.patch(
        DARK,
        [(-0.771, 0.461), (0.771, 0.461), (0.758, 0.309), (0.494, 0.287), (-0.494, 0.287), (-0.758, 0.309)],
    )
    for i in range(3):
        p.strip(TRIM, [(-0.756, 0.333 + 0.046 * i), (0.756, 0.333 + 0.046 * i)], 0.019, 0.008)
    p.patch(RUBBER, [(-0.808, 0.276), (0.808, 0.276), (0.744, 0.196), (-0.744, 0.196)])
    p.strip(STEEL, [(-0.591, 0.247), (0, 0.232), (0.591, 0.247)], 0.016, 0.025)
    for k, _ in LEFT_RIGHT:
        p.patch(DARK, [(0.497, 0.899), (0.83, 0.938), (0.807, 0.837), (0.499, 0.79)], k=k)
        p.strip(ICE, [(0.622, 0.851), (0.761, 0.873), (0.785, 0.896)], 0.022, 0.019, k)
        lamp = [(0.556, 0.537), (0.562, 0.715), (0.773, 0.762), (0.801, 0.572)]
        p.patch(DARK, lamp, k=k)
        p.frame(ALLOY, lamp, 0.018, 0.011, k)
        p.lens(0.678, 0.638, 0.071, 0.063, k)
        p.frame(STEEL, [(0.592, 0.563), (0.588, 0.693), (0.752, 0.722), (0.764, 0.581)], 0.031, 0.006, k)
    p.marker(0.678, 0.638)
    p.logo(0.728, 0.093)
    p.plate(0.384)


def rear(p):
    c = p.c
    if c.id == "i20":
        p.logo(0.922, 0.073)
        p.plate(0.487)
        p.marker(0.619, 0.914)
        p.patch(RUBBER, [(-0.641, 0.181), (-0.549, 0.269), (0.549, 0.269), (0.641, 0.181)], 0.022)
        p.patch(RUBY, [(-0.386, 0.589), (0.386, 0.589), (0.345, 0.394), (-0.345, 0.394)])
        for k, _ in LEFT_RIGHT:
            lamp = [
                (0.274, 0.981),
                (0.69, 1.011),
                (0.825, 0.973),
                (0.762, 0.823),
                (0.557, 0.881),
                (0.356, 0.888),
            ]
            p.patch(RUBY, lamp, k=k)
            p.frame(DARK, lamp, 0.013, 0.005, k)
            p.strip(RED, [(0.328, 0.956), (0.657, 0.969), (0.766, 0.949), (0.696, 0.877)], 0.022, 0.023, k)
            p.strip(SIGNAL, [(0.367, 0.957), (0.69, 0.966)], 0.029, 0.006, k)
            p.strip(ICE, [(0.571, 0.916), (0.691, 0.894)], 0.029, 0.012, k)
            p.strip(RUBY, [(0.464, 0.919), (0.427, 0.969)], 0.032, 0.01, k)
            p.strip(RED, [(0.458, 0.434), (0.712, 0.456)], 0.015, 0.023, k)
            p.strip(ICE, [(0.648, 0.434), (0.712, 0.441)], 0.03, 0.013, k)
    elif c.id == "xcent":
        p.logo(0.896, 0.072)
        p.plate(0.676)
        p.marker(0.581, 0.751)
        p.strip(CHROME, [(-0.452, 0.821), (0.452, 0.821)], 0.018, 0.016)
        p.patch(
            RUBBER,
            [
                (-0.747, 0.401),
                (-0.423, 0.299),
                (0.423, 0.299),
                (0.747, 0.401),
                (0.758, 0.254),
                (-0.758, 0.254),
            ],
            0.019,
        )
        for k, _ in LEFT_RIGHT:
            lamp = [(0.32, 0.815), (0.49, 0.88), (0.792, 0.921), (0.77, 0.68), (0.433, 0.713)]
            p.patch(RUBY, lamp, k=k)
            p.frame(RED, lamp, 0.016, 0.009, k)
            p.strip(RED, [(0.377, 0.801), (0.464, 0.741), (0.672, 0.729), (0.727, 0.831)], 0.021, 0.022, k)
            p.strip(ALLOY, [(0.411, 0.822), (0.704, 0.865)], 0.02, 0.022, k)
            p.strip(DARK, [(0.526, 0.73), (0.538, 0.88)], 0.035, 0.004, k)
            p.strip(RED, [(0.482, 0.335), (0.721, 0.37)], 0.022, 0.017, k)
    elif c.id == "vitara":
        p.logo(0.976, 0.071)
        p.plate(0.754)
        p.marker(0.648, 0.962)
        p.patch(SMOKE, [(-0.86, 1.049), (0.86, 1.049), (0.86, 0.928), (-0.86, 0.928)])
        p.strip(RED, [(-0.842, 1.016), (0.842, 1.016)], 0.023, 0.014)
        for k, _ in LEFT_RIGHT:
            for x in [0.52, 0.635, 0.75]:
                p.strip(RED, [(x, 0.955), (x + 0.086, 0.956)], 0.021, 0.019, k)
            p.strip(TRIM, [(0.722, 0.763), (0.736, 0.547)], 0.014, 0.05, k)
            p.strip(RED, [(0.736, 0.594), (0.731, 0.556)], 0.048, 0.036, k)
            p.strip(ALLOY, [(0.727, 0.732), (0.727, 0.693)], 0.051, 0.029, k)
            p.strip(STEEL, [(0.249, 0.846), (0.395, 0.657), (0.672, 0.641)], 0.007, 0.005, k)
    else:
        p.logo(0.84, 0.068)
        p.plate(0.505)
        p.marker(0.694, 0.917)
        p.patch(DARK, [(-0.807, 0.601), (0.807, 0.601), (0.799, 0.401), (-0.799, 0.401)])
        p.strip(RUBY, [(-0.795, 0.967), (0.795, 0.967)], 0.013, 0.034)
        p.strip(SIGNAL, [(-0.792, 0.967), (0.792, 0.967)], 0.04, 0.009)
        for k, _ in LEFT_RIGHT:
            p.patch(
                RUBY,
                [
                    (0.391, 0.978),
                    (0.841, 0.99),
                    (0.836, 0.793),
                    (0.59, 0.808),
                    (0.562, 0.888),
                    (0.466, 0.901),
                ],
                k=k,
            )
            p.strip(RED, [(0.473, 0.924), (0.739, 0.933), (0.733, 0.822)], 0.025, 0.026, k)
            for x in [0.523, 0.604, 0.682]:
                p.strip(SIGNAL, [(x, 0.929), (x + 0.055, 0.929)], 0.045, 0.01, k)
            p.strip(ALLOY, [(0.631, 0.854), (0.696, 0.854)], 0.024, 0.017, k)
            for i in range(3):
                p.strip(TRIM, [(0.299, 0.445 + 0.059 * i), (0.755, 0.445 + 0.059 * i)], 0.019, 0.009, k)
                p.strip(
                    RED if i else ICE,
                    [(0.655, 0.445 + 0.059 * i), (0.748, 0.445 + 0.059 * i)],
                    0.021,
                    0.022,
                    k,
                )
    if c.suv:
        p.patch(RUBBER, [(-0.818, 0.359), (0.818, 0.359), (0.82, 0.213), (-0.82, 0.213)], 0.016)
        p.patch(
            ALLOY if c.id == "vitara" else STEEL,
            [(-0.527, 0.34), (0.527, 0.34), (0.705, 0.218), (-0.705, 0.218)],
            0.034,
        )
        p.strip(TRIM, [(-0.465, 0.278), (0.465, 0.278)], 0.038, 0.017)
        for x in [-0.366, -0.183, 0, 0.183, 0.366]:
            p.strip(SMOKE, [(x, 0.273), (x, 0.231)], 0.04, 0.016)
    for k, _ in LEFT_RIGHT:
        if c.id == "vitara":
            p.strip(
                TRIM,
                [(0.576, c.deck - 0.018), (0.589, 0.84), (0.55, 0.611), (0.496, 0.591), (0, 0.591)],
                0.008,
                0.003,
                k,
            )
        else:
            p.strip(
                TRIM,
                [(0.53, c.deck - 0.018), (0.549, 0.84), (0.497, 0.624), (0.417, 0.594), (0, 0.594)],
                0.008,
                0.003,
                k,
            )
        z = c.edge(1)
        y = {"xcent": 0.817, "i20": 0.937, "vitara": 0.989, "venue": 0.887}[c.id]
        length = {"xcent": 0.245, "i20": 0.309, "vitara": 0.212, "venue": 0.134}[c.id]

        # Wrap each lens onto the return using the cap surface at its first station.
        def tip(x, h, k=k, y=y):
            return p.pt(k * x, y + h, 0.019)

        x = {"i20": 0.793, "xcent": 0.765, "vitara": 0.833, "venue": 0.821}[c.id]
        lo, hi = (-0.047, 0.048) if c.id == "vitara" else (-0.069, 0.059)
        rows = [[tip(x, lo), tip(x, hi)]]
        for dz, dx in [(-0.018, 0.025), (0.062, 0.011), (length, 0.005)]:
            rise = (0.013 if c.suv else 0.074) * dz / length
            rows.append(
                [
                    (k * (c.w - dx), y + rise + lo * (1 - 0.85 * dz / length), z - dz),
                    (k * (c.w - dx - 0.002), y + rise + hi, z - dz),
                ]
            )
        p.m.grid(RUBY, rows)
        p.m.line(
            RED,
            [tip(x, 0.018)] + [(pt[1][0] + k * 0.002, pt[1][1] - 0.024, pt[1][2]) for pt in rows[1:]],
            0.011,
        )
        # Bridge the outer projector edge across the curved front wing.
        front = Panel(p.m, c, -1)
        x, h, length = {
            "i20": (0.751, 0.741, 0.194),
            "vitara": (0.76, 0.948, 0.148),
            "xcent": (0.714, 0.703, 0.124),
            "venue": (0.772, 0.892, 0.164),
        }[c.id]

        def wing(x, y, front=front, k=k):
            return front.pt(k * x, y, 0.024)

        low = 0.035 if c.suv else 0.057
        start = [
            [wing(u, h - low), wing(u, h + 0.018)]
            for u in (x, x + 0.023, c.w - 0.063, c.w - 0.047, c.w - 0.037)
        ]
        end = c.edge(-1)
        start.extend(
            [
                [(k * (c.w - 0.027), h - low, end + 0.012), (k * (c.w - 0.029), h + 0.014, end + 0.012)],
                [(k * (c.w - 0.017), h + 0.018, end + length), (k * (c.w - 0.023), h + 0.027, end + length)],
            ]
        )
        p.m.grid(SMOKE, start)
        if not c.suv:
            p.m.line(ALLOY, [r[1] for r in start], 0.006)
            p.m.line(STEEL, [r[0] for r in start], 0.005)
            p.m.line(
                ALLOY,
                [
                    (pos[0] + k * 0.002, pos[1] - 0.029, pos[2] - 0.002)
                    for pos in [row[1] for row in start[:-1]]
                ],
                0.012,
                5,
            )


def script(p):
    # Small raised tailgate lettering, drawn from simple strokes without a font.
    glyphs = {
        "A": ["0714203447", "1333"],
        "C": ["40000747"],
        "D": ["07003041463707"],
        "E": ["40000747", "0333"],
        "G": ["400007474424"],
        "I": ["2027"],
        "N": ["07004740"],
        "R": ["07003041433303", "2347"],
        "T": ["0040", "2027"],
        "U": ["000617374640"],
        "V": ["002740"],
        "X": ["0047", "4007"],
        "0": ["0040470700"],
        "2": ["004044040747"],
    }
    word, x, y, h, spacing = {
        "vitara": ("GRAND VITARA", 0, 0.875, 0.026, 0.043),
        "venue": ("VENUE", 0, 0.741, 0.031, 0.081),
        "xcent": ("XCENT", -0.391, 0.948, 0.028, 0.034),
        "i20": ("I20", -0.413, 0.805, 0.034, 0.035),
    }[p.c.id]
    for i, char in enumerate(word):
        u = x + (i - (len(word) - 1) / 2) * spacing
        for stroke in glyphs.get(char, []):
            points = [
                (u + (int(a) - 2) * h / 6, y + (3.5 - int(b)) * h / 7)
                for a, b in zip(stroke[::2], stroke[1::2])
            ]
            p.strip(CHROME, points, 0.012, 0.0026)


def fascia(m, c):
    {"i20": i20, "vitara": vitara, "xcent": xcent, "venue": venue}[c.id](Panel(m, c, -1))
    rear(Panel(m, c, 1))
    script(Panel(m, c, 1))
