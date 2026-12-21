"""Rolling stock and the right-hand driving position."""

from math import cos, pi, sin

from shapes import (
    ALLOY,
    AMBER,
    CHROME,
    CLOTH,
    DARK,
    ICE,
    LEFT_RIGHT,
    RUBBER,
    SIGNAL,
    SMOKE,
    STEEL,
    TRIM,
    Batch,
    angles,
    node,
)


def wheels(c):
    r = c.tire
    width = c.tread / 2
    rim = c.rim
    n = 32
    for k, label in LEFT_RIGHT:
        m = Batch()

        def ring(x, radius, k=k):
            return [(k * x, radius * cos(a), radius * sin(a)) for a in angles(n)]

        def lathe(mat, profile, k=k, m=m):
            m.grid(mat, [ring(x, d) for x, d in profile], True, flip=k < 0)

        lathe(
            0x191C21,
            [
                (-width + 0.015, rim),
                (-width - 0.004, r * 0.84),
                (-width + 0.006, r * 0.96),
                (-width + 0.028, r),
                (width - 0.028, r),
                (width - 0.006, r * 0.96),
                (width, r * 0.86),
                (width - 0.004, rim + 0.009),
                (width - 0.01, rim),
            ],
        )
        for d in [rim + 0.016, r * 0.91]:
            lathe(RUBBER, [(width - 0.001, d + 0.004), (width + 0.001, d), (width - 0.001, d - 0.004)])
        lathe(
            SMOKE,
            [
                (-width + 0.015, rim),
                (width - 0.008, rim),
                (width - 0.008, rim - 0.013),
                (width - 0.045, rim - 0.016),
            ],
        )
        lathe(ALLOY, [(width - 0.011, rim + 0.002), (width - 0.004, rim), (width - 0.006, rim - 0.008)])
        m.face(DARK, ring(-width + 0.014, rim))
        m.face(RUBBER, ring(width - 0.046, rim - 0.012))
        lathe(STEEL, [(width - 0.044, rim * 0.77), (width - 0.044, rim * 0.43)])
        m.face(SMOKE, ring(width - 0.003, 0.061))
        m.face(ALLOY, ring(width + 0.002, 0.033))
        m.face(TRIM, ring(width + 0.004, 0.025))

        # One face per spoke with raised machined facets. Each model has its own casting.
        def blade(a, mat, shape, offset=0, m=m, k=k):
            m.face(
                mat,
                [
                    (
                        k * (width + offset - 0.008 * t),
                        rim * (t * cos(a) - l * sin(a)),
                        rim * (t * sin(a) + l * cos(a)),
                    )
                    for t, l in shape
                ],
            )

        for a in angles(5):
            if c.id == "venue":
                blade(a, CHROME, [(0.18, -0.096), (0.95, -0.182), (0.95, 0.168), (0.18, 0.09)])
                blade(a, SMOKE, [(0.386, -0.045), (0.883, -0.103), (0.883, 0.093), (0.386, 0.039)], 0.002)
                blade(a, TRIM, [(0.25, 0.099), (0.94, 0.34), (0.94, 0.44), (0.45, 0.244)], -0.004)
            elif c.id == "vitara":
                blade(a, STEEL, [(0.15, -0.10), (0.6, -0.19), (0.972, 0.064), (0.98, 0.194), (0.43, 0.117)])
                blade(
                    a,
                    CHROME,
                    [(0.21, -0.061), (0.62, -0.125), (0.96, 0.116), (0.96, 0.18), (0.58, -0.047)],
                    0.003,
                )
                blade(
                    a, ALLOY, [(0.23, 0.079), (0.83, 0.27), (0.89, 0.42), (0.8, 0.43), (0.71, 0.29)], 0.002
                )
            else:
                for side in [-1, 1]:
                    pts = [
                        (0.16, 0.013),
                        (0.96, 0.07),
                        (0.916, 0.374),
                        (0.84, 0.30),
                        (0.58, 0.18),
                        (0.16, 0.076),
                    ]
                    if c.id == "xcent":
                        pts = [
                            (0.17, 0.035),
                            (0.56, 0.053),
                            (0.94, 0.238),
                            (0.91, 0.372),
                            (0.52, 0.16),
                            (0.16, 0.098),
                        ]
                    blade(a, ALLOY, [(t, l * side) for t, l in pts])
                    blade(
                        a,
                        CHROME,
                        [(t, l * side) for t, l in [pts[0], pts[1], (0.936, pts[1][1] + 0.06)]],
                        0.002,
                    )
            m.face(
                DARK,
                [
                    (k * (width + 0.002), 0.045 * cos(a) + 0.008 * cos(b), 0.045 * sin(a) + 0.008 * sin(b))
                    for b in angles(6)
                ],
            )
        mesh = m.mesh("Alloy" + label)
        for end, z in (("F", -c.axle), ("R", c.axle)):
            node("Wheel" + end + label, (k * (c.w - width - 0.014), r, z), mesh)


def badge(m, suzuki, x, y, z, r):
    def pts(seq, d=0):
        return [(x + u * r, y + v * r, z + d) for u, v in seq]

    if suzuki:
        for sign in (-1, 1):
            m.face(
                CHROME,
                pts(
                    [
                        (sign * u, sign * v)
                        for u, v in [
                            (-1, 0.31),
                            (-0.32, 0.88),
                            (0.96, 0.34),
                            (0.56, 0.076),
                            (-0.39, 0.5),
                            (0.87, -0.3),
                            (0.53, -0.46),
                        ]
                    ]
                ),
            )
    else:
        m.circle(CHROME, (x, y, z), r, r * 0.528, 24, 0.86)
        for sign in (-1, 1):
            m.face(
                CHROME,
                pts(
                    [
                        (sign * u, sign * v)
                        for u, v in [
                            (-0.67, -0.33),
                            (-0.35, 0.41),
                            (-0.21, 0.47),
                            (-0.28, 0.066),
                            (0.46, 0.147),
                            (0.25, -0.021),
                            (-0.34, -0.127),
                        ]
                    ]
                ),
            )


def steering(c, x, y, z):
    m = Batch()
    m.grid(
        RUBBER,
        [
            [
                (cos(a) * (0.171 + 0.019 * cos(b)), sin(a) * (0.171 + 0.019 * cos(b)), 0.022 * sin(b))
                for a in angles(40)
            ]
            for b in angles(8) + [0]
        ],
        True,
    )
    m.box(TRIM, (0, 0, 0.018), (0.155, 0.135, 0.065), 0.045)
    m.box(RUBBER, (0, 0, 0.044), (0.129, 0.104, 0.026), 0.022)
    badge(m, c.id == "vitara", 0, 0.012, 0.058, 0.026)
    for k, _ in LEFT_RIGHT:
        m.face(
            STEEL,
            [(k * u, v, 0.007) for u, v in [(0.056, 0.036), (0.166, 0.022), (0.164, -0.033), (0.04, -0.08)]],
        )
        m.box(RUBBER, (k * 0.113, -0.004, 0.015), (0.092, 0.053, 0.022), 0.014)
        for i in [-1, 0, 1]:
            m.box(CLOTH, (k * 0.109 + i * 0.021, 0.001, 0.025), (0.018, 0.023, 0.005), 0.002)
            m.face(
                ICE,
                [(k * 0.109 + i * 0.021 + u, v, 0.028) for u, v in [(-0.004, 0), (0.004, 0), (0, 0.004)]],
            )
        m.line(
            ALLOY,
            [(k * 0.144, -0.035, 0.024), (k * 0.045, -0.063, 0.041), (k * 0.017, -0.161, 0.01)],
            0.005,
            6,
        )
    m.face(
        TRIM, [(-0.055, -0.033, 0.023), (0.055, -0.033, 0.023), (0.02, -0.17, 0.001), (-0.02, -0.17, 0.001)]
    )
    node("SteeringWheel", (x, y, z), m.mesh("Controls"))


def cabin(m, c):
    base = c.cowl
    eye = base + (0.255 if c.suv else 0.269)
    driver = c.w * 0.47
    node("CameraCabin", (driver, eye, 0.074))
    node("CameraChase", (0, c.height + 1.30, c.tail + 4.75))
    steering(c, driver, base - 0.066, -0.424)
    # Door cards, centre tunnel, seats, perforated inserts and head restraints.
    cloth = 0x886D62 if c.id == "vitara" else 0x55565A if c.id == "xcent" else TRIM
    m.box(RUBBER, (0, base - 0.473, 0.284), (c.width - 0.236, 0.056, 2.04))
    m.box(TRIM, (0, base - 0.315, -0.127), (0.205, 0.23, 1.09), 0.06)
    m.box(STEEL, (0, base - 0.192, -0.213), (0.141, 0.029, 0.227), 0.014)
    m.line(RUBBER, [(0, base - 0.183, -0.18), (0, base - 0.052, -0.19)], 0.027, 10)
    m.box(TRIM, (0, base - 0.041, -0.19), (0.065, 0.07, 0.091), 0.023)
    m.box(cloth, (0, base - 0.164, 1.138), (c.width - 0.33, 0.406, 0.209), 0.061, 0.218)
    for k, label in LEFT_RIGHT:
        x = k * driver
        m.box(TRIM, (k * (c.w - 0.106), base - 0.231, 0.186), (0.082, 0.428, 1.824), 0.03)
        m.box(cloth, (x, base - 0.291, 0.122), (0.473, 0.147, 0.51), 0.057)
        m.box(cloth, (x, base - 0.082, 0.328), (0.474, 0.53, 0.154), 0.073, 0.194)
        m.box(CLOTH, (x, base - 0.099, 0.262), (0.311, 0.457, 0.039), 0.017, 0.194)
        for z, y in [(0.398, base + 0.268), (1.195, base + 0.148)]:
            m.box(cloth, (x, y, z), (0.264, 0.192, 0.138), 0.062, 0.08)
            for dx in (-0.056, 0.056):
                m.line(STEEL, [(x + dx, y - 0.062, z), (x + dx, y - 0.174, z - 0.019)], 0.008)
    m.box(TRIM, (0, base - 0.034, 1.317), (c.width - 0.179, 0.051, 0.456))
    # Dash pad and brushed trim strips.
    m.box(RUBBER, (0, base - 0.139, -0.824), (c.width - 0.176, 0.298, 0.504), 0.082)
    m.box(cloth, (0, base - 0.203, -0.611), (c.width - 0.211, 0.135, 0.125), 0.044)
    m.box(STEEL, (0, base - 0.117, -0.566), (c.width - 0.262, 0.014, 0.016), 0.005)
    m.box(TRIM, (driver, base - 0.107, -0.533), (0.096, 0.101, 0.231), 0.032)
    m.box(DARK, (driver, base - 0.025, -0.616), (0.398, 0.218, 0.146), 0.068)
    # Analogue instrument binnacle with inset telltales.
    for k, label in LEFT_RIGHT:
        x = driver + k * 0.099
        y = base - 0.022
        m.circle(STEEL, (x, y, -0.539), 0.084, 0.084, 28)
        m.circle(DARK, (x, y, -0.537), 0.078, 0.078, 28)
        for i in range(25):
            a = pi * (1.228 - i * 0.061)
            col = SIGNAL if i > 20 and k < 0 else ICE
            m.face(
                col,
                [
                    (x + r * cos(a + d), y + r * sin(a + d), -0.535)
                    for d, r in [
                        (-0.024, 0.073),
                        (0.024, 0.073),
                        (0.024, 0.061 if i % 3 == 0 else 0.067),
                        (-0.024, 0.064),
                    ]
                ],
            )
        a = pi * 1.185
        m.line(SIGNAL, [(x, y, -0.531), (x + 0.061 * cos(a), y + 0.061 * sin(a), -0.531)], 0.0029)
        m.circle(SMOKE, (x, y, -0.529), 0.009, 0.009, 12)
        m.box(DARK, (k * (c.w - 0.215), base - 0.061, -0.569), (0.116, 0.088, 0.048), 0.019)
        for i in range(4):
            m.box(STEEL, (k * (c.w - 0.215), base - 0.083 + i * 0.015, -0.543), (0.095, 0.005, 0.01), 0.002)
    for i in range(3):
        m.circle([ICE, AMBER, ICE][i], (driver, base + 0.013 - 0.015 * i, -0.538), 0.009, 0.004, 8)
    # In-dash radio on the compact cars, raised display on the SUVs.
    y = base - (0.012 if c.suv else 0.088)
    m.box(TRIM, (0, y, -0.582), (0.313, 0.189, 0.108), 0.036)
    m.box(DARK, (0, y, -0.527), (0.274, 0.161, 0.013), 0.006)
    m.box(0x253A4B, (0, y, -0.52), (0.232, 0.122, 0.008), 0.003)
    m.line(
        0x5796BA,
        [
            (-0.104, y - 0.031, -0.514),
            (-0.057, y - 0.024, -0.514),
            (-0.009, y + 0.033, -0.514),
            (0.104, y + 0.006, -0.514),
        ],
        0.003,
    )
    for i in range(3):
        m.circle(ALLOY, ((i - 1) * 0.083, y - 0.134, -0.529), 0.029, 0.029, 16)
        m.circle(DARK, ((i - 1) * 0.083, y - 0.134, -0.527), 0.025, 0.025, 16)
    m.line(DARK, [(0, c.height - 0.03, -0.288), (0, c.height - 0.114, -0.363)], 0.012)
    m.box(DARK, (0, c.height - 0.127, -0.371), (0.232, 0.082, 0.041), 0.019)
    m.box(SMOKE, (0, c.height - 0.127, -0.35), (0.209, 0.062, 0.01), 0.004)
