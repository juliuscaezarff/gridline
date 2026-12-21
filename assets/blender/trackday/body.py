"""Body sections, wheel openings, door skins, greenhouse and trim."""

from dataclasses import dataclass
from math import cos, hypot, pi, sin

from shapes import (
    ALLOY,
    CHROME,
    DARK,
    GLASS,
    LEFT_RIGHT,
    PAINT,
    RED,
    RUBBER,
    TRIM,
    interp,
    mix,
)


@dataclass(frozen=True)
class Car:
    id: str
    color: int
    width: float
    height: float
    nose: float  # Positive distances from the axle midpoint
    tail: float
    axle: float
    tire: float
    rim: float
    tread: float
    ground: float
    # Hood lip, cowl, rear window sill and deck lip heights
    lip: float
    cowl: float
    sill: float
    deck: float
    # Foot and crown of the windscreen, roof end, foot of back glass
    a: float
    b: float
    c: float
    d: float
    post: float
    quarter: float

    @property
    def w(self):
        return self.width / 2

    @property
    def suv(self):
        return self.id in ("venue", "vitara")

    @property
    def opening(self):
        return self.tire + (0.054 if self.suv else 0.037)

    @property
    def corner(self):
        return 0.215 if self.suv else 0.253

    def end(self, s):
        return self.tail if s > 0 else self.nose

    def edge(self, s):
        return s * (self.end(s) - self.corner)

    def belt(self, z):
        return interp(
            [
                (self.edge(-1), self.lip),
                (-self.axle, mix(self.lip, self.cowl, 0.66)),
                (self.a, self.cowl),
                (self.d, self.sill),
                (self.edge(1), self.deck),
            ],
            z,
        )

    def taper(self, z):
        s = 1 if z > 0 else -1
        return min(1, max(0, (abs(z) - self.axle) / (abs(self.edge(s)) - self.axle)) ** 2)

    def shoulder(self, z):
        return self.w - 0.065 - 0.017 * self.taper(z)

    def glass(self, z, y):
        rise = y - self.belt(z)
        return self.shoulder(z) - rise * (0.203 if self.suv else 0.275) - 0.08 * rise**2

    def end_z(self, s, x, y):
        # Wrap lamp lenses and brightwork around the same radii as the bumper.
        q = abs(x) / (self.w - 0.035)
        h = (y - self.ground) / ((self.lip if s < 0 else self.deck) - self.ground)
        setback = interp(
            [
                (0, 0.142),
                (0.065, 0.066),
                (0.165, 0.021),
                (0.38, 0.002),
                (0.57, 0),
                (0.72, 0.009),
                (0.9, 0.049),
                (1, 0.104 if s < 0 else 0.078),
            ],
            h,
        )
        return s * (self.end(s) - self.corner * (0.38 * q * q + 0.62 * q**11) - setback * (1 - 0.75 * q * q))


# Dimensions in metres. Proportions and trim are visual approximations.
CARS = [
    Car(
        "i20",
        0xC51E2D,
        1.734,
        1.505,
        2.085,
        1.910,
        1.285,
        0.311,
        0.208,
        0.195,
        0.164,
        0.80,
        0.944,
        1.095,
        1.035,
        -1.014,
        -0.185,
        1.218,
        1.628,
        0.246,
        1.28,
    ),
    Car(
        "vitara",
        0xF3F5F6,
        1.795,
        1.615,
        2.185,
        2.160,
        1.300,
        0.354,
        0.224,
        0.215,
        0.207,
        1.015,
        1.097,
        1.143,
        1.117,
        -0.902,
        -0.213,
        1.433,
        1.855,
        0.284,
        1.595,
    ),
    Car(
        "xcent",
        0x1765A6,
        1.660,
        1.520,
        2.040,
        1.955,
        1.213,
        0.296,
        0.192,
        0.175,
        0.165,
        0.784,
        0.957,
        1.064,
        1.022,
        -1.069,
        -0.136,
        0.802,
        1.462,
        0.207,
        1.185,
    ),
    Car(
        "venue",
        0x344453,
        1.770,
        1.582,
        2.060,
        1.935,
        1.250,
        0.329,
        0.213,
        0.205,
        0.193,
        0.963,
        1.061,
        1.136,
        1.082,
        -0.916,
        -0.186,
        1.213,
        1.612,
        0.235,
        1.225,
    ),
]


def side_profile(car, z, base):
    top = car.belt(z)
    taper = car.taper(z)
    arch = abs(abs(z) - car.axle)
    # The character line is continuous over each wheel arch. Only lift the
    # lower stations when they hit the opening, retaining the hollow below it.
    profile = [
        (0, -0.092),
        (0.068, -0.061),
        (0.112, -0.038),
        (0.148, -0.04),
        (0.221, -0.046),
        (0.43, -0.032),
        (0.645, -0.021),
        (0.788, -0.017),
        (0.829, -0.007),
        (0.846, -0.01),
        (0.91, -0.036),
        (0.974, -0.051),
        (1, -0.065),
    ]
    column = []
    for h, offset in profile:
        y = max(mix(car.ground, top, h), mix(base, top, h * 0.48))
        dist = hypot(arch, max(0, y - car.tire)) - car.opening
        flare = max(0, 1 - dist / 0.155) ** 1.45
        depth = mix(offset, -0.035 - max(0, h - 0.85) * 0.313, taper)
        if h < 0.846:
            depth = mix(depth, -0.004 - 0.031 * taper, min(1, flare))
        column.append((y, car.w + depth))
    return column


def side_point(car, k, x, y, z):
    # Continue the rolled bumper onto the front and rear quarters.
    s = 1 if z > 0 else -1
    taper = car.taper(z)
    if taper:
        f = (y - car.ground) / (car.belt(z) - car.ground)
        lip = car.lip if s < 0 else car.deck
        at_end = car.w - 0.035 - max(0, f - 0.85) * 0.313
        z += taper * (car.end_z(s, at_end, mix(car.ground, lip, f)) - car.edge(s))
    return (k * x, y, z)


def shell(m, car):
    g = car.ground
    w = car.w
    for s in (-1, 1):
        # Front/rear caps and bonnet (or deck) meet the body on the top rail.
        lip = car.lip if s < 0 else car.deck
        rail = car.a if s < 0 else car.d
        end = car.edge(s)

        def arc(t, h=1):
            return (w - 0.035 - max(0, h - 0.85) * 0.313) * t

        ts = sorted([i / 16 for i in range(-16, 17)] + [-0.99, -0.969, -0.91, 0.91, 0.969, 0.99])
        rows = []
        for f in [0, 0.065, 0.112, 0.165, 0.221, 0.38, 0.57, 0.72, 0.829, 0.846, 0.91, 0.974, 1]:
            y = mix(g, lip, f)
            rows.append([(arc(t, f), y, car.end_z(s, arc(t, f), y)) for t in ts])
        # Top fillet rolls upward from the outer lip to the hood.
        hood = []
        for u in [0.034, 0.11, 0.26, 0.57, 0.81, 1]:
            z = mix(end, rail, u)
            row = []
            for t in ts:
                x = car.shoulder(z) * t
                crown = (0.039 if s < 0 else 0.022) * (1 - t * t)
                ridge = 0.019 * (1 - u) * max(0, 1 - abs(abs(t) - 0.75) * 11) if s < 0 else 0
                y = car.belt(z) + (crown + ridge) * min(1, u * 12) + 0.021 * sin(pi * u) * (1 - t * t)
                pos = mix(car.end_z(s, arc(t), lip), rail, u)
                pos = mix(pos, side_point(car, 1, x, y, z)[2], abs(t) ** 10)
                row.append((x, y, pos))
            hood.append(row)
        m.grid(PAINT, rows + hood, flip=s < 0)
        # A dark return under the valance closes the bottom of the overhang.
        m.grid(RUBBER, [rows[0], [(x * 0.76, g + 0.018, z - s * 0.336) for x, y, z in rows[0]]])
        if s < 0:
            m.line(DARK, hood[1][7:-7], 0.0028, 4)
            for idx in [7, -8]:
                m.line(DARK, [r[idx] for r in hood[1:]], 0.0026, 4)
        else:
            m.line(DARK, hood[2][3:-3], 0.003, 4)
    zones = [
        (car.edge(-1), -car.axle - car.opening),
        (-car.axle + car.opening, car.axle - car.opening),
        (car.axle + car.opening, car.edge(1)),
    ]
    for k, _ in LEFT_RIGHT:
        rows = []
        for j, (start, stop) in enumerate(zones):
            n = 14 if j == 1 else 4
            for i in range(n + 1):
                z = mix(start + (0.016 if j > 0 else 0), stop - (0.016 if j < 2 else 0), i / n)
                rows.append([side_point(car, k, x, y, z) for y, x in side_profile(car, z, g)])
            if j == 2:
                break
            hub = car.axle * (-1 if j == 0 else 1)
            r = car.opening
            arch = [(hub - r - 0.016, g, -1, 0)]
            for i in range(21):
                dz, dy = -cos(i * pi / 20), sin(i * pi / 20)
                z = hub + r * dz
                base = car.tire + r * dy
                arch.append((z, base, dz, dy))
                rows.append([side_point(car, k, x, y, z) for y, x in side_profile(car, z, base)])
            arch.append((hub + r + 0.016, g, 1, 0))
            # Radial arch moulding over the skin and recessed dark wheel well.
            rim = []
            for z, base, dz, dy in arch:

                def pt(dx, dr, k=k, z=z, dz=dz, base=base, dy=dy):
                    return (k * (w + dx - 0.027 * car.taper(z + dr * dz)), base + dr * dy, z + dr * dz)

                span = 0.066 if car.suv else 0.04
                rim.append(
                    [
                        pt(-0.28, -0.008),
                        pt(-0.025, -0.008),
                        pt(0.003, 0.004),
                        pt(0.009, span * 0.38),
                        pt(0.008, span * 0.89),
                        pt(-0.015, span),
                    ]
                )
            m.grid(DARK, [row[:2] for row in rim], flip=k < 0)
            m.grid(RUBBER if car.suv else PAINT, [row[1:] for row in rim], flip=k < 0)
            m.face(DARK, [row[0] for row in rim])
        m.grid(PAINT, rows, flip=k < 0)
        # The cap and side have different row spacing. A narrow overlap inside
        # the seam seals sub-pixel cracks in oblique views.
        for edge, sign in [(rows[0], -1), (rows[-1], 1)]:
            m.grid(
                PAINT,
                [
                    [(x - k * 0.011, y, z + sign * 0.008), (x - k * 0.005, y, z - sign * 0.032)]
                    for x, y, z in edge
                ],
            )
        # The cabin floor and dark side returns are below the daylight opening.
        m.grid(
            TRIM,
            [
                [row[-1], (k * (w - 0.118), g + 0.07, row[-1][2])]
                for row in rows
                if abs(row[-1][2]) < car.axle + 0.1
            ],
        )
        doors(m, car, k)
    m.box(DARK, (0, g + 0.018, 0), (2 * w - 0.52, 0.034, car.axle * 2 + 0.7), 0.01)


def doors(m, c, k):
    g = c.ground

    def side(z, y, depth=0):
        return (k * (interp(side_profile(c, z, g), y) + depth), y, z)

    def path(pts, r=0.003):
        m.line(DARK, [side(z, y, 0.002) for z, y in pts], r, 4)

    start = -c.axle + c.opening + 0.073
    end = c.axle - c.opening - 0.04
    post = c.post
    for z in (start, post):
        path(
            [
                (z + dz, mix(g, c.belt(z), h))
                for dz, h in [
                    (0.03, 0.13),
                    (0, 0.19),
                    (-0.009, 0.34),
                    (-0.014, 0.64),
                    (-0.009, 0.79),
                    (-0.008, 0.83),
                    (-0.007, 0.848),
                    (-0.003, 0.91),
                    (0, 0.976),
                    (0, 1),
                ]
            ]
        )
    path([(start + 0.03, g + 0.096), (post, g + 0.096), (end, g + 0.096)])
    path(
        [
            (end, g + 0.096),
            (end, c.tire + 0.04),
            (end + 0.065, c.tire + 0.218),
            (end + 0.24, c.tire + c.opening + 0.045),
            (c.quarter - 0.09, c.sill - 0.18),
            (c.quarter - 0.062, c.belt(c.quarter) - 0.115),
            (c.quarter - 0.05, c.belt(c.quarter)),
        ]
    )
    for z in (post - 0.16, c.quarter - 0.235):
        y = c.belt(z) - 0.135
        x, _, _ = side(z, y)
        m.box(DARK, (x, y - 0.008, z), (0.021, 0.045, 0.16), 0.02)
        m.box(
            PAINT if c.id == "venue" else CHROME, (x + k * 0.017, y + 0.006, z), (0.036, 0.031, 0.174), 0.014
        )
    if c.suv:
        m.box(RUBBER, (k * (c.w - 0.052), g + 0.043, 0), (0.078, 0.099, 2 * (end + 0.056)), 0.03)
        m.line(STEEL_LINE, [side(z, g + 0.12, 0.009) for z in (start, 0, end)], 0.007)
        # Fold the lower door skin upward toward the rear wheel arch.
        fold = [
            (start + 0.016, g + 0.13),
            (start + 0.21, g + 0.192),
            (post, g + 0.237),
            (end - 0.143, g + 0.262),
            (end, g + 0.173),
        ]
        m.grid(
            PAINT,
            [[side(z, y, 0.002), side(z, y + 0.017, 0.011), side(z, y + 0.067, -0.002)] for z, y in fold],
        )
    else:
        y = g + 0.18
        m.grid(
            TRIM,
            [
                [side(z, y + d, 0.005), side(z, y + d + h, 0.022), side(z, y + d + h + 0.012, 0.005)]
                for z, d, h in [
                    (start, 0.005, 0.007),
                    (start + 0.11, 0, 0.041),
                    (0, 0.025, 0.056),
                    (end - 0.09, 0.053, 0.062),
                    (end, 0.068, 0.012),
                ]
            ],
        )
    # Sail-mounted mirrors with repeater and reflective inset
    z = c.a + 0.222
    y = c.belt(z) + 0.095
    m.line(DARK, [(k * (c.w - 0.12), y - 0.042, z - 0.07), (k * (c.w + 0.04), y - 0.01, z)], 0.034, 8)
    x = k * (c.w + 0.052)
    m.box(DARK, (x, y, z), (0.221, 0.126, 0.154), 0.060)
    m.box(PAINT, (x, y + 0.025, z - 0.023), (0.224, 0.094, 0.132), 0.051)
    m.box(ALLOY, (x, y, z + 0.069), (0.182, 0.081, 0.025), 0.012)
    m.line(
        CHROME,
        [(x + k * 0.104, y, z + 0.011), (x + k * 0.103, y, z - 0.057), (x + k * 0.061, y, z - 0.088)],
        0.006,
    )


STEEL_LINE = 0x666B72


def greenhouse(m, c):
    # Traverse the roof rail from the windshield foot to the tail. Share every
    # boundary vertex with the side glazing, including the corner fillets.
    h = c.height
    front = [
        (c.a, c.cowl),
        (mix(c.a, c.b, 0.24), mix(c.cowl, h - 0.086, 0.24) + 0.012),
        (mix(c.a, c.b, 0.75), mix(c.cowl, h - 0.086, 0.75) + 0.016),
        (c.b, h - 0.086),
    ]
    roof = [
        front[-1],
        (c.b + 0.085, h - 0.054),
        (c.b + 0.24, h - 0.044),
        (mix(c.b, c.c, 0.48), h - 0.038),
        (c.c - 0.24, h - 0.047),
        (c.c - 0.072, h - 0.056),
        (c.c, h - 0.077),
    ]
    back = [
        roof[-1],
        (mix(c.c, c.d, 0.43), mix(h - 0.077, c.sill, 0.43) + 0.017),
        (mix(c.c, c.d, 0.87), mix(h - 0.077, c.sill, 0.87) + 0.006),
        (c.d, c.sill),
    ]

    def row(z, y, bow, crown):
        return [
            (c.glass(z, y) * t, y + crown * (1 - t * t), z + bow * (1 - t * t))
            for t in (i / 16 for i in range(-16, 17))
        ]

    for s, profile in ((-1, front), (1, back)):
        window = [
            row(z, y, s * 0.046 * (1 if j in (1, 2) else 0), 0.039 if s < 0 else 0.022)
            for j, (z, y) in enumerate(profile)
        ]
        edge = 0 if s < 0 else -1
        m.grid(GLASS, window, flip=True)
        m.line(DARK, window[edge], 0.019, 6)
        m.line(DARK, window[-1 - edge], 0.015, 6)
        if s < 0:
            for i in [3, 16]:
                m.line(RUBBER, [(x, y + 0.019, z - 0.024) for x, y, z in window[edge][i : i + 13]], 0.007)
        elif c.id != "xcent":
            m.line(RUBBER, [(x, y + 0.023, z + 0.02) for x, y, z in window[edge][15:28]], 0.01)
            m.box(PAINT, (0, h - 0.061, c.c + 0.046), (c.width - 0.419, 0.063, 0.183), 0.031)
            m.box(RED, (0, h - 0.068, c.c + 0.139), (0.38, 0.025, 0.014), 0.006)
    roof_rows = [row(z, y, 0, 0.022 if j == len(roof) - 1 else 0.039) for j, (z, y) in enumerate(roof)]
    m.grid(PAINT, roof_rows, flip=True)
    m.grid(TRIM, [[(x, y - 0.021, z) for x, y, z in rr] for rr in roof_rows])
    for k, _ in LEFT_RIGHT:

        def pt(z, y, d=0, k=k):
            return (k * (c.glass(z, y) + d), y, z)

        # Roof return, rain channel and painted A-pillar
        def rail(p, drop=0):
            return [pt(z, y - drop, 0.003) for z, y in p]

        m.line(TRIM, rail(front[:-1] + [(c.b, h - 0.093), (c.b + 0.066, h - 0.078)]), 0.038, 9)
        m.line(
            PAINT,
            [
                pt(z, y, 0.017)
                for z, y in front[:-1]
                + [(c.b, h - 0.095), (c.b + 0.072, h - 0.083), (c.b + 0.204, h - 0.078)]
            ],
            0.035,
            10,
        )
        m.line(DARK, rail(roof, 0.056), 0.015)
        m.grid(
            PAINT,
            [
                [
                    pt(z, y, -0.019),
                    pt(z, y + 0.003),
                    pt(z, y - 0.009, 0.013),
                    pt(z, y - 0.036, 0.015),
                    pt(z, y - 0.057, 0.009),
                ]
                for z, y in roof
            ],
        )
        # Blacked-out C post on the hatch. Upright quarterlight on the Vitara.
        dark = c.id == "i20"
        q = c.quarter
        qtop = min(c.c - 0.04, q - (0.24 if c.id == "venue" else 0.154))
        stations = [
            (c.a, c.cowl),
            (front[1][0] + 0.024, front[1][1] - 0.054),
            (front[2][0] + 0.02, front[2][1] - 0.056),
            (c.b + 0.02, h - 0.143),
            (c.b + 0.12, h - 0.109),
            (c.post, h - 0.099),
            (qtop - 0.13, h - 0.111),
            (qtop, h - 0.134),
        ]
        top = stations[-1]
        tip = (q, c.belt(q) + (0.061 if c.id in ("venue", "i20") else 0.026))
        window = [[pt(z, c.belt(z)), pt(z, y)] for z, y in stations[1:]]
        window.append([pt(q, c.belt(q)), pt(*tip)])
        m.grid(GLASS, window, flip=k < 0)
        m.face(GLASS, [pt(*stations[0]), window[0][1], window[0][0]][::k])
        m.line(DARK, rail(stations[1:] + [tip]), 0.018, 7)
        m.grid(RUBBER, [[pt(z, y), pt(z, y + 0.032, -0.003)] for z, y in stations[2:]])
        m.line(DARK, [pt(z, c.belt(z)) for z, y in stations] + [pt(*tip)], 0.019)
        if c.suv:
            m.line(ALLOY, [pt(z, y - 0.013, 0.015) for z, y in stations[3:]], 0.005)
        # A and B pillar returns
        m.grid(DARK, [[pt(*p), pt(*r)] for p, r in zip(front, stations)])
        p = c.post
        m.grid(
            DARK,
            [
                [pt(p + dz - 0.05, y, 0.012), pt(p + dz + 0.048, y, 0.012)]
                for y, dz in [(c.belt(p) - 0.003, 0), (h - 0.094, 0.046)]
            ],
        )
        m.line(TRIM, [pt(p, c.belt(p), 0.016), pt(p + 0.046, h - 0.092, 0.016)], 0.005)
        if c.id in ("vitara", "xcent"):
            m.line(DARK, [pt(q - 0.254, c.belt(q)), pt(qtop - 0.05, h - 0.12)], 0.021)
        coat = DARK if dark else PAINT
        m.grid(
            coat,
            [
                [pt(*x), pt(*y)]
                for x, y in zip(
                    [top, (mix(qtop, q, 0.6), mix(top[1], tip[1], 0.6)), tip, (q, c.belt(q))], back
                )
            ],
        )
        m.face(coat, [pt(*top), pt(*roof[-1]), pt(*roof[-2]), pt(qtop - 0.13, h - 0.111)])
        m.line(coat, rail([(c.c - 0.072, h - 0.093)] + back), 0.032)
        m.line(DARK, [pt(*top), pt(*tip)], 0.016)
        if c.id == "venue" and k < 0:
            y = c.belt(1.387) - 0.192
            m.box(TRIM, (k * (c.w - 0.013), y, 1.391), (0.014, 0.131, 0.178), 0.006)
            m.box(PAINT, (k * (c.w - 0.009), y, 1.391), (0.014, 0.124, 0.17), 0.006)
        if c.suv:
            x = k * (c.w - 0.302)
            m.line(
                ALLOY,
                [
                    (x, h - 0.012, c.b + 0.04),
                    (x, h + 0.036, c.b + 0.172),
                    (x, h + 0.04, c.c - 0.175),
                    (x, h - 0.018, c.c - 0.04),
                ],
                0.023,
                8,
            )
            for z in (c.b + 0.193, c.c - 0.191):
                m.box(TRIM, (x, h + 0.003, z), (0.046, 0.052, 0.087))
    if c.id == "i20":
        m.line(DARK, [(0, h - 0.025, 1.04), (0, h + 0.246, 1.217)], 0.006)
    else:
        m.box(TRIM, (0, h - 0.001, c.c - 0.168), (0.065, 0.042, 0.133), 0.018)
        m.face(TRIM, [(0, h, c.c - 0.235), (0, h + 0.067, c.c - 0.108), (0, h, c.c - 0.101)])
