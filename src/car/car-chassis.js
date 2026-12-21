import { geometryBatch, TAU, surface, uvPanel, carbon, dark, silver, black } from './car-geometry.js'
import { coverUV } from './car-atlas.js'
import { buildCockpit } from './car-driver.js'

const { sin, cos } = Math

// Chassis space is in metres, with the nose along -Z. Build each level of
// detail once. The team shapes are formed from this undamaged geometry.
export function build(detail) {
  const kit = geometryBatch(detail)
  bodywork(kit)
  buildCockpit(kit)
  suspension(kit)
  forwardWing(kit)
  rearAssembly(kit)
  return kit.merge()
}

function bodywork({ detail, add, arm, ball, pipe, body }) {
  // Diffuser, sculpted floor, skid plank and outer edge elements.
  body(
    'carbon',
    [
      [-1.56, 0.06, 0.066, 0.106],
      [-1.23, 0.36, 0.055, 0.118],
      [-0.89, 0.789, 0.05, 0.13],
      [-0.72, 0.854, 0.05, 0.13],
      [-0.53, 0.89, 0.05, 0.138],
      [1.39, 0.9, 0.048, 0.126],
      [1.53, 0.57, 0.05, 0.137],
      [1.94, 0.57, 0.072, 0.165],
      [2.07, 0.6, 0.113, 0.201],
      [2.24, 0.63, 0.231, 0.274],
      [2.26, 0.624, 0.246, 0.27],
      [2.262, 0.01, 0.248, 0.249],
    ],
    0.26,
    0,
    0,
    dark,
  )
  for (const s of [-1, 1]) {
    // Upturned edge wing and a second, slotted lip above the floor.
    function edge(u, v) {
      const kick = 0.057 * (1 - u) ** 8 + 0.035 * u ** 9
      return [
        s * (0.814 + 0.032 * u + 0.063 * v - 0.03 * (1 - u) ** 8),
        0.119 + (0.026 + kick) * v + 0.011 * sin(v * Math.PI),
        -0.729 + 2.111 * u + 0.031 * v,
      ]
    }
    add('carbon', surface(detail ? 26 : 7, detail ? 6 : 2, edge), carbon)
    const knots = Array.from({ length: 12 }, (_, i) => edge(i / 11, 1))
    pipe(2, knots, 0.011)
    if (detail) {
      pipe(
        1,
        knots.map(([x, y, z]) => [x + s * 0.005, y + 0.009, z]),
        0.0035,
      )
      for (const k of [0, 1, 2, 3, 4]) {
        const a = 0.023 + k * 0.069
        add(
          'carbon',
          surface(6, 2, (u, v) => {
            const z = a + u * 0.063
            const [x, y, d] = edge(z, 0.06 + 0.8 * u)
            return [x + s * v * 0.014, y + v * 0.055 * sin(Math.PI * u) ** 0.45, d - 0.017 * v]
          }),
          dark,
        )
      }
      for (const a of [0.46, 0.58, 0.71, 0.84, 0.95]) {
        const [x, y, z] = edge(a, 0.94)
        arm('metal', [x - s * 0.063, 0.112, z], [x, y, z], 0.004, '#83818b')
      }
    }
    for (let j = 0; j < (detail ? 4 : 2); j++) {
      // Thin diffuser strakes taper into the rear exit ramp.
      const x = s * (0.112 + j * (detail ? 0.155 : 0.303))
      add(
        'carbon',
        surface(7, 2, (u, v) => {
          const h = 0.123 + 0.145 * u * u
          return [
            x * (0.83 + 0.17 * u) + s * 0.012 * v,
            h - v * (0.035 + 0.142 * u),
            1.754 + u * 0.507 - 0.035 * v * v,
          ]
        }),
        carbon,
      )
      if (detail) arm('carbon', [x, 0.264, 2.263], [x + s * 0.011, 0.087, 2.226], 0.006, carbon)
    }
    if (detail)
      for (let j = 0; j < 3; j++) {
        const x = s * (0.48 + j * 0.133)
        add(
          'carbon',
          surface(4, 1, (u, v) => {
            const h = 0.152 + 0.109 * sin(Math.PI * u) ** 0.5
            return [x + s * (u * 0.083 + 0.016 * v), 0.064 + (h - 0.064) * v, -0.961 + j * 0.035 + u * 0.524]
          }),
          dark,
        )
      }
  }
  // Main nose and rising chassis over the driver's legs.
  const nose = body(
    0,
    [
      [-2.71, 0.012, 0.184, 0.19],
      [-2.692, 0.063, 0.146, 0.218],
      [-2.642, 0.09, 0.141, 0.246],
      [-2.47, 0.102, 0.165, 0.293],
      [-2.25, 0.116, 0.195, 0.349],
      [-2.005, 0.135, 0.228, 0.43],
      [-1.74, 0.158, 0.26, 0.505],
      [-1.43, 0.19, 0.258, 0.552],
      [-1.17, 0.232, 0.172, 0.593],
      [-0.82, 0.292, 0.122, 0.639],
      [-0.57, 0.33, 0.106, 0.662],
      [-0.43, 0.345, 0.112, 0.656],
      [-0.365, 0.333, 0.12, 0.62],
      [-0.315, 0.308, 0.138, 0.53],
      [-0.312, 0.011, 0.142, 0.202],
    ],
    0.66,
    'nose',
  )
  if (detail) {
    // Small transponders, pitot head and radio aerial. Fit their feet to
    // the nose before applying the team's profile to the entire assembly.
    for (const [z, h] of [
      [-0.916, 0.094],
      [-1.175, 0.053],
    ]) {
      const [, top] = nose(z, 0)
      ball('carbon', [0, top, z], [0.01, 0.007, 0.024], black)
      arm('metal', [0, top + 0.003, z], [0, top + 0.012, z + 0.002], 0.006, silver, 0.004)
      arm('carbon', [0, top + 0.012, z + 0.002], [0, top + h, z + 0.016], 0.0035, carbon, 0.0014)
      if (z < -1) arm('metal', [0, top + h, z + 0.019], [0, top + h, z - 0.038], 0.003, silver, 0.0018)
    }
    // Paired Dzus fasteners sit flush with the forward access hatch.
    for (const side of [-1, 1])
      for (const z of [-0.714, -0.977, -1.333]) {
        const [x, y] = nose(z, 0.36 * side)
        arm('carbon', [x, y - 0.003, z], [x, y + 0.001, z], 0.008, black, 0.008, 12)
        arm('metal', [x, y + 0.001, z], [x, y + 0.0016, z], 0.0057, silver, 0.0057, 12)
        arm('carbon', [x - 0.0028, y + 0.0019, z], [x + 0.0028, y + 0.0019, z], 0.00062, black)
      }
  }
  body(
    2,
    [
      [-2.6, 0.067, 0.125, 0.154],
      [-2.3, 0.084, 0.155, 0.234],
      [-1.88, 0.118, 0.21, 0.293],
      [-1.51, 0.151, 0.19, 0.356],
      [-1.18, 0.184, 0.08, 0.274],
      [-0.49, 0.236, 0.072, 0.24],
    ],
    0.52,
  )
  // Cockpit bath, headrest and aerodynamic spine.
  body(
    'carbon',
    [
      [-0.465, 0.269, 0.209, 0.572],
      [-0.277, 0.316, 0.136, 0.53],
      [0.11, 0.322, 0.128, 0.551],
      [0.314, 0.323, 0.132, 0.721],
      [0.51, 0.325, 0.135, 0.696],
      [1.34, 0.21, 0.135, 0.448],
    ],
    0.6,
    0,
    0,
    black,
  )
  body(
    0,
    [
      [0.215, 0.078, 0.455, 0.756],
      [0.259, 0.235, 0.395, 0.774],
      [0.329, 0.298, 0.248, 0.796],
      [0.433, 0.319, 0.164, 0.829],
      [0.64, 0.325, 0.131, 0.819],
      [0.82, 0.296, 0.125, 0.76],
      [1.1, 0.258, 0.133, 0.686],
      [1.44, 0.202, 0.155, 0.586],
      [1.66, 0.177, 0.164, 0.548],
      [1.88, 0.144, 0.19, 0.49],
      [2.04, 0.107, 0.228, 0.438],
      [2.106, 0.071, 0.279, 0.399],
      [2.112, 0.005, 0.341, 0.347],
    ],
    0.84,
    'cover',
  )
  body(
    0,
    [
      [0.27, 0.04, 0.741, 1.016],
      [0.311, 0.139, 0.73, 1.051],
      [0.432, 0.148, 0.702, 1.05],
      [0.652, 0.148, 0.632, 1.01],
      [0.94, 0.125, 0.552, 0.924],
      [1.27, 0.084, 0.49, 0.789],
      [1.56, 0.045, 0.469, 0.654],
      [1.77, 0.013, 0.443, 0.53],
      [1.81, 0.006, 0.427, 0.47],
    ],
    0.8,
    'cover',
  )
  // Airbox mouth, dorsal fin and camera.
  // Recessed inlet with an elliptical lip and vertical splitter.
  add(
    'carbon',
    surface(detail ? 32 : 16, detail ? 8 : 3, (u, v) => {
      const a = u * TAU,
        b = v * TAU
      return [
        sin(a) * (0.124 + 0.012 * sin(b)),
        0.944 + cos(a) * (0.094 + 0.012 * sin(b)),
        0.263 - 0.026 * cos(b),
      ]
    }),
    carbon,
  )
  ball('carbon', [0, 0.944, 0.279], [0.118, 0.089, 0.021], black)
  arm('carbon', [0, 0.843, 0.247], [0, 1.023, 0.255], 0.008, '#4a4c51')
  arm('carbon', [0, 1.017, 0.44], [0, 1.092, 0.44], 0.032, dark)
  // Camera pod with paired apertures and a coloured identification strip.
  arm('carbon', [-0.145, 1.083, 0.44], [0.145, 1.083, 0.44], 0.028, dark)
  arm(3, [-0.131, 1.083, 0.44], [0.131, 1.083, 0.44], 0.029)
  if (detail) {
    for (const x of [-0.098, 0.098]) {
      arm('carbon', [x, 1.083, 0.438], [x, 1.083, 0.404], 0.017, dark, 0.016)
      arm('visor', [x, 1.083, 0.404], [x, 1.083, 0.402], 0.011, '#306e8e', 0.011)
      arm('carbon', [x, 1.083, 0.46], [x, 1.083, 0.472], 0.009, dark)
    }
    for (const x of [-0.018, 0.018]) arm('metal', [x, 1.083, 0.461], [x, 1.083, 0.472], 0.005, silver)
  }
  ball('carbon', [0, 1.084, 0.416], [0.039, 0.023, 0.025], black)
  for (const s of [-1, 1]) {
    const fin = [
      [0.41, 1.019, 0.74],
      [0.79, 0.996, 0.702],
      [1.19, 0.882, 0.56],
      [1.73, 0.755, 0.45],
      [1.74, 0.754, 0.458],
    ]
    add(
      'paint',
      surface(
        fin.length - 1,
        1,
        (_, v, i) => {
          const [z, hi, lo] = fin[i]
          return [s * 0.012, hi + v * (lo - hi), z]
        },
        (_, v, i) => {
          const [z, hi, lo] = fin[i]
          return coverUV(s, z, hi + v * (lo - hi))
        },
      ),
    )
    // Crescent around the driver's shoulders.
    const cheek = body(
      4,
      [
        [-0.556, 0.036, 0.375, 0.656, 0.266 * s],
        [-0.388, 0.066, 0.352, 0.647, 0.281 * s],
        [-0.19, 0.068, 0.35, 0.647, 0.285 * s],
        [0.09, 0.071, 0.347, 0.68, 0.284 * s],
        [0.242, 0.08, 0.357, 0.75, 0.251 * s],
        [0.372, 0.08, 0.329, 0.754, 0.227 * s],
        [0.57, 0.044, 0.352, 0.629, 0.235 * s],
      ],
      0.59,
    )
    add(
      'paint',
      surface(
        detail ? 26 : 8,
        detail ? 9 : 4,
        (u, v) => {
          const [x, y, z] = cheek(-0.045 + u * 0.418, s * (0.17 + v * 1.06), 0.0015)
          return [x + s * 0.0017, y, z]
        },
        (u, v) => uvPanel('cheek', s < 0 ? u : 1 - u, v),
      ),
    )
    // Moulded cockpit sill, padded head restraint and stitched inner edge.
    // The restraint falls away at the front so a glance clears the cockpit.
    const sill = body(
      'carbon',
      [
        [-0.423, 0.008, 0.575, 0.61, s * 0.243],
        [-0.349, 0.026, 0.562, 0.634, s * 0.237],
        [-0.284, 0.031, 0.584, 0.646, s * 0.231],
        [-0.115, 0.031, 0.589, 0.66, s * 0.222],
        [0.053, 0.032, 0.596, 0.674, s * 0.216],
        [0.161, 0.036, 0.621, 0.697, s * 0.202],
        [0.223, 0.032, 0.638, 0.725, s * 0.194],
      ],
      0.58,
      0,
      0,
      '#262731',
    )
    const pad = body(
      'carbon',
      [
        [-0.019, 0.014, 0.63, 0.663, s * 0.193],
        [0.027, 0.036, 0.621, 0.686, s * 0.189],
        [0.087, 0.052, 0.614, 0.713, s * 0.183],
        [0.134, 0.059, 0.614, 0.738, s * 0.184],
        [0.199, 0.066, 0.609, 0.754, s * 0.189],
        [0.242, 0.065, 0.615, 0.759, s * 0.185],
        [0.308, 0.043, 0.628, 0.732, s * 0.206],
      ],
      0.63,
      0,
      0,
      '#202128',
    )
    if (detail) {
      pipe(
        'carbon',
        [-0.378, -0.3, -0.2, -0.1, 0, 0.097].map((z) => sill(z, -s * 0.66)),
        0.0021,
        '#565659',
      )
      pipe(
        'carbon',
        [0, 0.041, 0.081, 0.118, 0.159, 0.217, 0.261].map((z) => pad(z, -s * 0.33)),
        0.0019,
        '#47444a',
      )
      for (const z of [-0.3, -0.145, -0.023]) {
        const [x, y] = sill(z, 0)
        arm('carbon', [x, y - 0.002, z], [x, y + 0.001, z], 0.007, '#10131a', 0.007, 14)
        arm('metal', [x, y + 0.001, z], [x, y + 0.002, z], 0.0049, '#8c9193', 0.0049, 12)
        arm('carbon', [x, y + 0.002, z], [x, y + 0.0024, z], 0.002, black, 0.002, 6)
      }
    }
    // Upper and lower sidepod lips, recessed radiator opening and undercut.
    body(
      2,
      [
        [-0.758, 0.031, 0.426, 0.452, 0.37 * s],
        [-0.67, 0.184, 0.419, 0.472, 0.476 * s],
        [-0.555, 0.266, 0.4, 0.48, 0.532 * s],
        [-0.35, 0.281, 0.273, 0.475, 0.526 * s],
        [0.42, 0.161, 0.134, 0.333, 0.416 * s],
      ],
      0.58,
    )
    body(
      'carbon',
      [
        [-0.566, 0.177, 0.456, 0.545, 0.493 * s],
        [-0.559, 0.259, 0.43, 0.596, 0.529 * s],
        [-0.49, 0.275, 0.407, 0.626, 0.548 * s],
        [-0.385, 0.288, 0.375, 0.622, 0.553 * s],
      ],
      0.52,
      0,
      0,
      black,
    )
    // Recessed duct face and a raised rubber lip around the cooling grille.
    const inlet = (u, depth = 0) => {
      const a = u * TAU
      const round = (n) => Math.sign(n) * Math.pow(Math.abs(n), 0.72)
      return [
        s * (0.531 + 0.254 * round(cos(a))),
        0.519 + 0.069 * round(sin(a)),
        -0.56 + 0.012 * round(cos(a)) + depth,
      ]
    }
    add(
      'carbon',
      surface(detail ? 32 : 14, 3, (u, v) => {
        const [x, y, z] = inlet(u)
        return [(1 - v) * x + v * s * 0.531, (1 - v) * y + v * 0.519, z + v * 0.038]
      }),
      black,
    )
    if (detail)
      pipe(
        'carbon',
        Array.from({ length: 33 }, (_, i) => inlet(i / 32, -0.003)),
        0.0055,
        '#30333a',
      )
    const pod = body(
      0,
      [
        [-0.603, 0.175, 0.598, 0.61, 0.487 * s],
        [-0.568, 0.245, 0.582, 0.642, 0.532 * s],
        [-0.484, 0.31, 0.548, 0.658, 0.558 * s],
        [-0.409, 0.34, 0.358, 0.661, 0.556 * s, 0.23],
        [-0.321, 0.355, 0.243, 0.664, 0.548 * s, 0.31],
        [-0.158, 0.366, 0.183, 0.66, 0.538 * s, 0.38],
        [0.073, 0.372, 0.143, 0.637, 0.518 * s, 0.4],
        [0.312, 0.369, 0.112, 0.603, 0.491 * s, 0.38],
        [0.562, 0.357, 0.093, 0.534, 0.449 * s, 0.33],
        [0.83, 0.311, 0.093, 0.448, 0.407 * s, 0.26],
        [1.055, 0.272, 0.104, 0.371, 0.352 * s, 0.22],
        [1.25, 0.223, 0.126, 0.312, 0.306 * s, 0.17],
        [1.447, 0.156, 0.143, 0.279, 0.256 * s],
        [1.623, 0.076, 0.164, 0.228, 0.191 * s],
        [1.68, 0.014, 0.176, 0.201, 0.175 * s],
      ],
      0.66,
      s === 1 ? 'starboard' : 'port',
      s,
    )
    if (detail) {
      // Individual shark gills have a raised trailing vane and a dark inset.
      for (let k = 0; k < 10; k++) {
        const slot = (u, v, lift = 0) => {
          const z = 0.012 + 0.052 * k + 0.061 * u + 0.027 * v * (0.22 + 0.78 * sin(Math.PI * u) ** 0.4)
          return pod(z, s * (-0.192 + u * (0.535 - k * 0.011)), 0.002 + lift)
        }
        add(
          'carbon',
          surface(8, 2, (u, v) => slot(u, v)),
          black,
        )
        add(
          'carbon',
          surface(8, 2, (u, v) => slot(u, 1 - v * 0.32, v * 0.007 * sin(Math.PI * u))),
          carbon,
        )
      }
      // A recessed matrix behind the inlet and a rolled lip underneath.
      for (let k = 0; k < 15; k++) {
        const x = 0.345 + k * 0.027
        const depth = Math.sqrt(Math.max(0, 1 - ((x - 0.531) / 0.259) ** 2))
        arm(
          'carbon',
          [s * x, 0.519 - 0.056 * depth, -0.562 + (0.012 * (x - 0.531)) / 0.254],
          [s * x, 0.519 + 0.062 * depth, -0.562 + (0.012 * (x - 0.531)) / 0.254],
          0.0017,
          '#202329',
          0.0017,
          4,
        )
      }
      for (const y of [0.485, 0.503, 0.521, 0.539, 0.557])
        arm('carbon', [s * 0.346, y, -0.572], [s * 0.734, y, -0.554], 0.0013, '#222733', 0.0013, 4)
      pipe(
        0,
        [
          [s * 0.319, 0.462, -0.704],
          [s * 0.437, 0.457, -0.692],
          [s * 0.64, 0.45, -0.612],
          [s * 0.766, 0.449, -0.534],
          [s * 0.835, 0.452, -0.435],
        ],
        0.011,
      )
      add(
        'paint',
        surface(
          16,
          8,
          (u, v) => pod(-0.343 + 0.307 * u + 0.015 * v, s * (-0.219 + 0.345 * v), 0.0027),
          (u, v) => uvPanel('shoulder', s > 0 ? 1 - u : u, v),
        ),
      )
    }
    // Shadowed lower channels where the sidepod meets the floor.
    body(
      'carbon',
      [
        [-0.599, 0.126, 0.115, 0.247, 0.235 * s],
        [-0.314, 0.241, 0.093, 0.361, 0.266 * s],
        [0.132, 0.314, 0.081, 0.32, 0.316 * s],
        [0.695, 0.289, 0.087, 0.28, 0.294 * s],
        [1.156, 0.236, 0.086, 0.248, 0.273 * s],
        [1.515, 0.129, 0.083, 0.189, 0.207 * s],
      ],
      0.65,
      0,
      0,
      black,
    )
    // Mirrors, booms and small outboard fences.
    arm('carbon', [s * 0.304, 0.605, -0.467], [s * 0.485, 0.68, -0.53], 0.014, dark)
    arm('carbon', [s * 0.686, 0.573, -0.483], [s * 0.61, 0.682, -0.49], 0.011, dark)
    const rounded = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.49)
    const mirror = (layer, depth, rx, ry, color) => {
      const g = surface(6, detail ? 32 : 16, (u, v) => {
        const a = (u - 0.5) * Math.PI
        return [
          rounded(cos(v * TAU)) * rounded(cos(a)) * rx,
          rounded(sin(v * TAU)) * rounded(cos(a)) * ry,
          rounded(sin(a)) * depth,
        ]
      })
      // Only the forward half is painted. Recess the back of the
      // shell below the glass to avoid a reversed duplicate sponsor
      // appearing when viewing a parked car from the rear.
      if (layer === 'paint') {
        const { position, uv } = g.attributes
        for (let i = 0; i < uv.count; i++) {
          if (position.getZ(i) > 0) position.setZ(i, position.getZ(i) * 0.62)
          uv.setXY(
            i,
            ...uvPanel('mirror', 0.5 - position.getX(i) / (2 * rx), 0.5 - position.getY(i) / (2 * ry)),
          )
        }
      }
      g.rotateY(-s * 0.32).translate(s * 0.55, 0.702, -0.502)
      add(layer, g, color)
    }
    mirror('paint', 0.052, 0.126, 0.04)
    mirror('carbon', 0.048, 0.118, 0.035, dark)
    mirror('metal', 0.05, 0.107, 0.029, silver)
    // A shaped lip follows the live mirror's own rounded frame, keeping
    // the reflection inside the pod at side-view and wide-angle settings.
    if (detail) {
      for (let edge = 0; edge < 4; edge++) {
        const border = surface(16, 4, (u, v) => {
          const [a, b] = [
            [u, 0],
            [1, u],
            [1 - u, 1],
            [0, 1 - u],
          ][edge]
          const x = 0.213 * (a - 0.5),
            y = 0.057 * (b - 0.5)
          return [
            x * (1 - 0.17 * (2 * b - 1) ** 6) * (1 + 0.09 * v),
            y * (1 - 0.24 * (2 * a - 1) ** 8) * (1 + 0.23 * v),
            0.003 * (1 - x * x * 87) + 0.001 - 0.015 * v * v,
          ]
        })
        add('carbon', border.rotateY(-s * 0.32).translate(s * 0.532, 0.702, -0.451), dark)
      }
    }
    arm(2, [s * 0.441, 0.75, -0.551], [s * 0.665, 0.75, -0.478], 0.0056)
    arm(1, [s * 0.448, 0.752, -0.551], [s * 0.659, 0.752, -0.482], 0.0041)
    for (const k of [-1, 1])
      arm(
        'carbon',
        [s * (0.55 + k * 0.077), 0.723, -0.519 + k * 0.023],
        [s * (0.55 + k * 0.077), 0.75, -0.516 + k * 0.023],
        0.006,
        dark,
      )
    if (detail) {
      arm('carbon', [s * 0.266, 0.609, -0.338], [s * 0.238, 0.631, -0.345], 0.012, dark)
    }
  }
}

function suspension({ detail, select, add, arm, ball, pipe, body }) {
  // Twin wishbones and push rods connect to inboard brake ducts.
  for (const s of [-1, 1])
    for (const front of [true, false]) {
      const corner = (front ? 0 : 2) + (s > 0 ? 1 : 0)
      select('arm' + corner)
      const z = front ? -1.78 : 1.82
      const x = s * (front ? 0.652 : 0.605)
      for (const top of [false, true]) {
        const y = top ? 0.435 : 0.238
        for (const aft of [-1, 1]) {
          arm(
            'carbon',
            [x, y, z],
            [
              s * 0.064,
              y + (top ? (front && aft < 0 ? -0.086 : 0.014) : front && aft > 0 ? 0.036 : -0.032),
              z + aft * (aft === 1 ? 0.416 : 0.239),
            ],
            top ? 0.017 : 0.021,
            carbon,
            0.029,
          )
        }
      }
      arm('carbon', [x, 0.201, z], [s * 0.056, front ? 0.474 : 0.434, z + 0.321], 0.018, dark, 0.023)
      arm('carbon', [x, 0.388, z - 0.124], [s * 0.067, 0.327, z - 0.237], 0.014, carbon)
      if (!front) arm('metal', [s * 0.081, 0.346, z], [x, 0.346, z], 0.039, dark)
      if (front && detail) {
        // Flattened carbon profile on the visible upper link. Exposed rod
        // ends and a threaded collar are separate from the turning knuckle.
        const link = (u, v) => {
          const a = TAU * v
          return [
            s * (0.147 + 0.464 * u),
            0.508 - 0.039 * u + 0.014 * sin(a),
            z + 0.504 - 0.426 * u + (0.062 - 0.032 * u) * cos(a),
          ]
        }
        add('carbon', surface(7, 12, link), '#262830')
        const joint = (t) => [s * (0.147 + 0.464 * t), 0.508 - 0.039 * t, z + 0.504 - 0.426 * t]
        arm('carbon', joint(0.84), joint(1.05), 0.0106, '#959998')
        arm('carbon', joint(0.875), joint(0.937), 0.017, '#363b41', 0.014, 12)
        arm('carbon', joint(0.88), joint(0.89), 0.0174, '#bdaa83', 0.0174, 12)
        arm('carbon', joint(0.945), joint(0.97), 0.014, '#9b9d9a', 0.014, 6)
        pipe(
          'carbon',
          [
            [s * 0.146, 0.451, z + 0.496],
            [s * 0.323, 0.432, z + 0.416],
            [s * 0.5, 0.41, z + 0.249],
            [s * 0.591, 0.428, z + 0.143],
          ],
          0.007,
          '#46454a',
        )
        select('knuckle' + corner)
      }
      arm('carbon', [x, 0.36, z], [s * 0.82, 0.36, z], 0.173, dark, 0.201)
      if (detail) {
        ball('carbon', [x, 0.392, z - 0.118], [0.081, 0.116, 0.122], carbon)
        ball('carbon', [x, 0.393, z - 0.192], [0.071, 0.083, 0.061], black)
        arm('metal', [x, 0.441, z], [s * 0.688, 0.441, z], 0.028, silver)
        if (front) {
          // Brake duct cowl and the inboard wake deflector steer with the hub.
          body(
            'carbon',
            [
              [z - 0.138, 0.026, 0.398, 0.499, s * 0.625],
              [z - 0.057, 0.039, 0.358, 0.54, s * 0.622],
              [z + 0.074, 0.042, 0.336, 0.566, s * 0.615],
              [z + 0.161, 0.034, 0.378, 0.539, s * 0.613],
              [z + 0.202, 0.029, 0.406, 0.502, s * 0.61],
              [z + 0.208, 0.009, 0.424, 0.47, s * 0.61],
            ],
            0.76,
            0,
            0,
            carbon,
          )
          const deflector = (u, v) => {
            const t = -0.28 + u * 1.1
            return [
              s * (0.617 + 0.012 * u + 0.009 * v),
              0.36 + (0.303 - 0.039 * v) * cos(t),
              z + (0.303 - 0.039 * v) * sin(t),
            ]
          }
          add('carbon', surface(16, 3, deflector), dark)
          pipe(
            'carbon',
            [0, 0.24, 0.5, 0.72, 1].map((t) => deflector(t, 0)),
            0.006,
            '#343942',
          )
          arm('carbon', [s * 0.631, 0.555, z + 0.064], [s * 0.633, 0.636, z + 0.087], 0.013, dark, 0.006)
          const joint = [s * 0.592, 0.477, z + 0.141]
          ball('carbon', joint, [0.025, 0.024, 0.026], '#31343a')
          arm('carbon', joint, [s * 0.58, 0.49, z + 0.161], 0.012, '#747779', 0.011, 8)
          arm('carbon', [s * 0.58, 0.49, z + 0.161], [s * 0.578, 0.493, z + 0.164], 0.005, black, 0.005, 6)
          for (let j = 0; j < 3; j++)
            arm(
              'carbon',
              [s * 0.596, 0.433 + 0.014 * j, z + 0.204],
              [s * 0.626, 0.433 + 0.014 * j, z + 0.204],
              0.003,
              black,
            )
        }
        // Broken wishbones are replaced by torn stubs. A pair of restrained
        // cables runs to the collapsed wheel instead of leaving it floating.
        select('tether' + corner)
        for (const j of [-1, 1]) {
          const anchor = [s * (front ? 0.112 : 0.096), 0.322 + j * 0.064, z + j * (front ? 0.17 : 0.082)]
          const stub = [s * (0.357 + 0.066 * j), 0.304 + j * 0.047, z + 0.118 + j * 0.26]
          arm('carbon', anchor, stub, 0.024, carbon, 0.018)
          arm(
            'carbon',
            stub,
            [stub[0] + s * 0.035, stub[1] + 0.014 * j, stub[2] - 0.013],
            0.012,
            '#888885',
            0.004,
          )
          arm('carbon', stub, [stub[0] + s * 0.027, stub[1] + 0.005 * j, stub[2] + 0.023], 0.008, dark, 0.005)
          pipe(
            'carbon',
            [
              anchor,
              [s * 0.438, 0.18 + 0.059 * j, z + 0.26 + 0.189 * j],
              [s * 0.681, 0.14, z + 0.468],
              [s * 0.896, 0.227, z + 0.46],
            ],
            0.009,
            '#363633',
          )
        }
        arm('carbon', [s * 0.13, 0.232, z - 0.126], [s * 0.505, 0.177, z + 0.234], 0.022, dark, 0.013)
        arm('carbon', [s * 0.48, 0.191, z + 0.206], [s * 0.55, 0.155, z + 0.276], 0.014, silver, 0.009)
      }
    }
}

function forwardWing({ detail, select, add, arm, pipe }) {
  // Swept four-piece front wing. Each element has an elliptic leading edge
  // and a tapered trailing edge instead of a slab profile.
  for (const s of [-1, 1]) {
    select(s < 0 ? 'left' : 'right')
    for (let k = 0; k < 4; k++) {
      const foil = (u, v) => {
        const a = TAU * v,
          t = 0.5 - 0.5 * cos(a)
        const x = k === 0 ? u * 0.993 : 0.075 + u * 0.918
        const rise = 0.069 + (0.04 + 0.017 * k) * sin(Math.PI * (0.118 + 0.833 * u)) ** 2
        const y = rise + 0.039 * k + (0.025 + 0.009 * k) * t + 0.009 * sin(a) * (1.5 - t) - 0.017 * u ** 8 * k
        const z =
          -2.806 +
          0.158 * u ** 1.6 +
          (k === 0 ? 0.186 * t : 0.175 + 0.092 * (k - 1) + (k === 3 ? 0.126 : 0.107) * t)
        return [s * x, y, z]
      }
      add(
        k === 0 ? 'carbon' : k === 1 ? 2 : 'paint',
        surface(detail ? 24 : 9, detail ? 12 : 6, foil, (u, v) =>
          uvPanel(k === 3 ? 'flap' : 'blade', s < 0 ? u : 1 - u, 0.5 + 0.5 * cos(v * TAU)),
        ),
        k === 0 ? dark : 0xffffff,
      )
      if (k === 3) {
        pipe(
          1,
          [0.01, 0.21, 0.39, 0.56, 0.74, 0.95, 1].map((u) => foil(u, 0.5)),
          0.0045,
        )
        if (detail) {
          for (const u of [0.048, 0.738, 0.972]) {
            const [x, y, z] = foil(u, 0.49)
            arm('carbon', [x, y - 0.075, z - 0.108], [x, y + 0.002, z - 0.002], 0.008, dark, 0.011)
            arm('metal', [x, y + 0.001, z - 0.001], [x, y + 0.013, z - 0.009], 0.0065, silver)
            arm('carbon', [x, y - 0.069, z - 0.145], [x, y - 0.013, z - 0.124], 0.006, carbon)
          }
        }
      }
    }
    const end = [
      [-2.665, 0.068, 0.095],
      [-2.626, 0.06, 0.162],
      [-2.493, 0.058, 0.221],
      [-2.291, 0.067, 0.253],
      [-2.195, 0.092, 0.25],
      [-2.182, 0.189, 0.247],
    ]
    const plate = surface(
      end.length - 1,
      1,
      (_, v, i) => {
        const [z, lo, hi] = end[i]
        return [s * (0.996 - v * 0.006), hi + (lo - hi) * v, z]
      },
      (_, v, i) => {
        const u = (end[i][0] - end[0][0]) / (end.at(-1)[0] - end[0][0])
        const [, lo, hi] = end[i]
        return uvPanel('frontPlate', s > 0 ? 1 - u : u, (0.256 - hi + (hi - lo) * v) / 0.205)
      },
    )
    add('paint', plate)
    add(2, plate.clone().translate(-s * 0.008, 0, 0))
    arm('carbon', [s * 0.988, 0.061, -2.63], [s * 0.989, 0.066, -2.178], 0.012, carbon)
    if (detail) {
      pipe(
        'carbon',
        end.map(([z, , hi]) => [s * 0.992, hi, z]),
        0.006,
        carbon,
      )
      add(
        'carbon',
        surface(9, 2, (u, v) => [
          s * (0.98 - v * (0.028 + 0.041 * sin(u * Math.PI))),
          0.063 + 0.022 * u ** 3 + 0.023 * v,
          -2.638 + 0.477 * u + 0.018 * v,
        ]),
        dark,
      )
      for (const x of [0.218, 0.548, 0.816]) {
        arm('carbon', [s * x, 0.108, -2.642 + 0.148 * x], [s * x, 0.217, -2.374 + 0.119 * x], 0.007, carbon)
      }
    }
    arm('carbon', [s * 0.067, 0.186, -2.47], [s * 0.081, 0.097, -2.645], 0.025, dark)
  }
}

function rearAssembly({ detail, select, add, arm, ball, box, pipe }) {
  select('rear')
  // Rear wing, DRS flap and the low beam running across the diffuser.
  for (const s of [-1, 1]) {
    // Swan-neck supports, then broad swept endplates joining the beam wing.
    add(
      'carbon',
      surface(detail ? 14 : 6, detail ? 10 : 5, (u, v) => {
        const a = v * TAU
        return [
          s * (0.112 + 0.019 * sin(a)),
          0.279 + 0.425 * sin(u * 1.94),
          2.018 + 0.351 * u ** 1.45 + 0.062 * cos(a) * (1 - 0.46 * u),
        ]
      }),
      carbon,
    )
    add(
      'carbon',
      surface(detail ? 10 : 4, 2, (u, v) => [
        s * (0.463 + 0.12 * u + 0.01 * v),
        0.221 + 0.391 * u + 0.081 * v,
        2.114 + 0.078 * u + 0.311 * v * u + 0.177 * (1 - u) * v,
      ]),
      dark,
    )
    const end = [
      [2.093, 0.469, 0.624],
      [2.144, 0.392, 0.759],
      [2.253, 0.362, 0.838],
      [2.431, 0.469, 0.881],
      [2.546, 0.583, 0.892],
      [2.581, 0.645, 0.874],
    ]
    const plate = surface(
      end.length - 1,
      2,
      (_, v, i) => {
        const [z, lo, hi] = end[i]
        return [s * (0.597 - v * 0.029), hi + (lo - hi) * v, z]
      },
      (_, v, i) => {
        const u = (end[i][0] - end[0][0]) / (end.at(-1)[0] - end[0][0])
        const [, lo, hi] = end[i]
        return uvPanel('rearPlate', s > 0 ? 1 - u : u, (0.894 - hi + (hi - lo) * v) / 0.534)
      },
    )
    add('paint', plate)
    add(2, plate.clone().translate(-s * 0.008, 0, 0))
    arm('carbon', [s * 0.58, 0.499, 2.109], [s * 0.573, 0.374, 2.258], 0.016, dark)
    // Stacked LED strips face the following car on both wing tips.
    arm('carbon', [s * 0.591, 0.883, 2.578], [s * 0.571, 0.625, 2.57], 0.015, carbon)
    if (detail) {
      pipe(
        2,
        end.map(([z, , hi]) => [s * 0.593, hi, z]),
        0.007,
      )
      arm('carbon', [s * 0.566, 0.612, 2.567], [s * 0.485, 0.248, 2.315], 0.011, carbon)
      for (let k = 0; k < 10; k++)
        box('light', [s * (0.574 + 0.0018 * k), 0.644 + 0.023 * k, 2.587 + 0.0008 * k], [0.015, 0.018, 0.008])
      for (const z of [2.268, 2.385, 2.485]) {
        const y = 0.806 + 0.29 * (z - 2.268)
        arm('carbon', [s * 0.59, y, z], [s * 0.601, y, z], 0.006, black)
        arm('carbon', [s * 0.601, y, z], [s * 0.602, y, z], 0.003, silver)
      }
    }
  }
  for (const k of [0, 1]) {
    add(
      'carbon',
      surface(detail ? 22 : 9, detail ? 12 : 6, (u, v) => {
        const x = 2 * u - 1,
          a = TAU * v,
          t = 0.5 - 0.5 * cos(a)
        return [
          x * 0.582,
          0.618 + k * 0.116 + 0.094 * t + 0.028 * sin(a) * (1.5 - t) + 0.038 * x ** 4,
          2.126 + k * 0.228 + (0.307 - 0.173 * k) * t - 0.032 * k * x ** 4,
        ]
      }),
      dark,
    )
  }
  const flap = (u, v, back = 0) => {
    const x = 2 * u - 1,
      bend = x ** 4
    return [
      x * (0.591 - 0.018 * v * bend),
      0.935 - 0.187 * v + 0.024 * bend - 0.078 * x ** 18 - 0.018 * sin(v * Math.PI),
      2.625 - 0.109 * v - 0.047 * bend + 0.011 * sin(v * Math.PI) - back,
    ]
  }
  add(
    'paint',
    surface(
      detail ? 32 : 12,
      5,
      (u, v) => flap(u, v),
      (u, v) => uvPanel('rear', u, v),
    ),
  )
  add(
    2,
    surface(detail ? 32 : 12, 3, (u, v) => flap(u, v, 0.011)),
  )
  const lip = Array.from({ length: 21 }, (_, i) => flap(i / 20, 0, 0.004))
  pipe(1, lip, 0.006)
  arm('carbon', [0, 0.642, 2.218], [0, 0.891, 2.436], 0.022, carbon, 0.019)
  arm('carbon', [0, 0.891, 2.436], [0, 0.914, 2.616], 0.026, carbon, 0.012)
  if (detail) {
    ball(0, [0, 0.904, 2.467], [0.036, 0.023, 0.112])
    arm('carbon', [0, 0.913, 2.529], [0, 0.92, 2.62], 0.012, silver, 0.008)
    for (const x of [-0.267, 0.267]) arm('carbon', [x, 0.718, 2.416], [x, 0.753, 2.516], 0.008, carbon)
  }
  for (const k of [0, 1])
    add(
      'carbon',
      surface(detail ? 20 : 8, detail ? 10 : 5, (u, v) => {
        const x = 2 * u - 1,
          t = 0.5 - 0.5 * cos(v * TAU)
        return [
          x * (0.505 + 0.016 * k),
          0.251 + 0.067 * k + 0.062 * t + 0.012 * sin(TAU * v) * (1.45 - t) + 0.031 * x * x,
          0.033 * x * x + 2.085 + 0.143 * k + 0.195 * t,
        ]
      }),
      k === 0 ? dark : carbon,
    )
  select('')
  arm('metal', [0, 0.412, 1.962], [0, 0.455, 2.325], 0.097, '#645049', 0.079, 22)
  // Hollow rolled tailpipe. The annulus has a recessed, sooty inner wall.
  const lipProfile = [
    [0.079, 2.32],
    [0.082, 2.349],
    [0.081, 2.352],
    [0.075, 2.353],
    [0.072, 2.351],
    [0.072, 2.324],
  ]
  add(
    'metal',
    surface(detail ? 36 : 16, lipProfile.length - 1, (u, _, i, j) => {
      const [r, z] = lipProfile[j]
      return [sin(u * TAU) * r, 0.455 + cos(u * TAU) * r, z]
    }),
    '#b98a6f',
  )
  arm('light', [0, 0.455, 2.326], [0, 0.455, 2.33], 0.074, 0x000000, 0.074, 28)
  box('carbon', [0, 0.312, 2.084], [0.299, 0.207, 0.307], dark)
  box('carbon', [0, 0.205, 2.306], [0.114, 0.215, 0.122], dark)
  if (detail) {
    // Temper colours on the titanium collector with separate weld bands.
    const hues = ['#b9936f', '#b69277', '#887896', '#5f639a', '#7f6484', '#93675c', '#976455']
    hues.forEach((hue, k) => {
      const z = 2.11 + k * 0.03,
        y = 0.43 + 0.0034 * k,
        r = 0.091 - k * 0.00154
      arm('metal', [0, y, z], [0, y + 0.0034, z + 0.031], r, hue, r - 0.0015, 28)
      if (k % 3 === 0)
        arm('metal', [0, y, z], [0, y + 0.00056, z + 0.005], r + 0.0015, '#b2a8a2', r + 0.001, 28)
    })
    for (const s of [-1, 1]) {
      for (const y of [0.125, 0.287]) arm('metal', [s * 0.046, y, 2.366], [s * 0.046, y, 2.37], 0.005, silver)
      arm('carbon', [s * 0.055, 0.292, 2.367], [s * 0.165, 0.233, 2.222], 0.009, carbon)
      arm('metal', [s * 0.181, 0.278, 2.18], [s * 0.181, 0.352, 2.304], 0.006, silver)
    }
    for (let j = 0; j < 5; j++) {
      for (const x of [-0.026, 0, 0.026]) box('light', [x, 0.147 + 0.03 * j, 2.373], [0.022, 0.024, 0.012])
    }
  } else box('light', [0, 0.207, 2.373], [0.074, 0.143, 0.016])
}
