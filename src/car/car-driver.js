import { TAU, surface, uvPanel, V, carbon, dark, silver, black } from './car-geometry.js'
import * as T from 'three'
import { teamPaint } from './team-paint.js'
import { badge } from './car-panels.js'

// The driver's paint shares the livery texture but has a separate batch
// so the eye camera can hide the shell, visor strip and mounting hardware.
export function helmetMaterial(map) {
  return new T.MeshPhysicalMaterial({
    map,
    side: T.DoubleSide,
    vertexColors: true,
    metalness: 0.17,
    roughness: 0.225,
    clearcoat: 0.96,
    clearcoatRoughness: 0.11,
  })
}

export function sleeveGeometry() {
  // Sculpted cloth folds and a narrowed gauntlet at the wrist. The local
  // y coordinate is unit length, scaled only along each articulated sleeve.
  const geometry = surface(36, 24, (u, v) => {
    const a = v * Math.PI * 2
    const fold = Math.sin(u * 37 + Math.sin(3 * a + u * 6) * 1.52)
    const rib = Math.sin(u * 65 + Math.cos(4 * a - u * 10) * 0.81)
    const shape = 0.048 + 0.007 * Math.sin(Math.PI * u) - 0.014 * u
    const radius = shape + (1 - u * 0.7) * (0.003 * fold + 0.0016 * rib)
    return [Math.cos(a) * radius, u - 0.5, Math.sin(a) * radius * 0.94]
  })
  geometry.setAttribute(
    'color',
    new T.Float32BufferAttribute(Array(geometry.attributes.position.count * 3).fill(0.91), 3),
  )
  return geometry
}

export function fabricMaterial(color) {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    color,
    roughness: 0.81,
    side: T.DoubleSide,
  })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 cloth;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n cloth=position;')
    shader.fragmentShader =
      'varying vec3 cloth;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // The instanced cylinders are the sleeves. The palms and gloves
        // are merged into a single separate mesh on the steering wheel.
        if(cloth.y<.51){
          float h=cloth.y+.5;
          float a=atan(cloth.x,cloth.z);
          float seam=h+.031*sin(3.*a);
          float stitch=step(.0,sin(a*44.));
          if(abs(seam-.66)<.082)diffuseColor.rgb*=.26;
          if(abs(seam-.74)<.012||abs(seam-.565)<.009)diffuseColor.rgb=vec3(.87,.87,.82);
          if(abs(seam-.7)<.006||abs(seam-.604)<.006)diffuseColor.rgb+=vec3(.23)*stitch;
          if(abs(sin(a*1.5+.4))<.052)diffuseColor.rgb*=.42;
        }
        vec2 textile=vec2(cloth.x+cloth.y*.33,cloth.z+cloth.y)*2000.;
        float knit=sin(textile.x*3.14)*sin(textile.y*3.14);
        float fine=1.-smoothstep(.36,1.2,length(fwidth(textile)));
        diffuseColor.rgb*=.91+.21*knit*fine;
      `,
      )
  }
  return material
}

// All of the switch faces and gauntlet badges share the steering batch. The
// white swatch on the bottom left preserves the unprinted wheel hardware.
export function switchLegends(color) {
  const el = document.createElement('canvas')
  el.width = el.height = 512
  const c = el.getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, 512, 512)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const labels = ['N', 'P', 'R', 'OK', '+', '−', '↑', '↓']
  const paint = ['#e52b31', '#317ada', '#e4eb37', '#3fb66f', '#e52b31', '#efb224', '#3378ce', '#efb224']
  labels.forEach((t, i) => {
    const x = (i % 4) * 128,
      y = Math.floor(i / 4) * 128
    c.fillStyle = paint[i] || '#161a1e'
    c.fillRect(x, y, 128, 128)
    const bevel = c.createRadialGradient(x + 58, y + 54, 1, x + 64, y + 64, 65)
    bevel.addColorStop(0, '#ffffff14')
    bevel.addColorStop(0.73, '#ffffff00')
    bevel.addColorStop(0.85, '#ffffff50')
    bevel.addColorStop(0.96, '#020207af')
    c.fillStyle = bevel
    c.fillRect(x, y, 128, 128)
    c.fillStyle = i === 2 || i === 5 || i === 7 ? '#171c22' : '#fcfff9'
    c.font = '900 ' + (i === 3 ? 56 : 73) + 'px Arial'
    if (i < 6) c.fillText(t, x + 64, y + 68)
    else {
      const up = i === 6 ? -1 : 1
      c.beginPath()
      c.moveTo(x + 64, y + 64 + up * 31)
      c.lineTo(x + 29, y + 64 - up * 21)
      c.lineTo(x + 99, y + 64 - up * 21)
      c.fill()
    }
  })
  for (const [i, mark] of ['BIAS', 'MAP', 'MODE'].entries()) {
    const x = i * 128
    c.fillStyle = '#171a20'
    c.fillRect(x, 256, 128, 128)
    c.fillStyle = '#e8e9e6'
    c.font = '900 20px Arial'
    c.fillText(mark, x + 64, 270)
  }
  c.fillStyle = '#181b22'
  c.fillRect(128, 384, 384, 128)
  c.fillStyle = '#e3e4df'
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 35; j++) c.fillRect(133 + 11 * j, 391 + i * 111, 6, 4)
  }
  badge(c, teamPaint(color).trim, 320, 448, 238, 79)
  const legends = new T.CanvasTexture(el)
  legends.colorSpace = T.SRGBColorSpace
  legends.anisotropy = 4
  return legends
}

const { cos, sin, abs } = Math
export function buildCockpit({ detail, add, arm, ball, box, body, pipe }) {
  // Sweep both sides in one arc to keep a continuous highlight over the
  // centre post. The sponsor ribbon follows the tube, visible on both faces.
  const rail = new T.CatmullRomCurve3(
    [
      [-0.209, 0.719, 0.282],
      [-0.265, 0.818, 0.187],
      [-0.275, 0.893, 0.037],
      [-0.235, 0.913, -0.173],
      [-0.151, 0.923, -0.32],
      [-0.081, 0.927, -0.379],
      [0, 0.929, -0.404],
      [0.081, 0.927, -0.379],
      [0.151, 0.923, -0.32],
      [0.235, 0.913, -0.173],
      [0.275, 0.893, 0.037],
      [0.265, 0.818, 0.187],
      [0.209, 0.719, 0.282],
    ].map(V),
  )
  const at = (t, a, r) => {
    const point = rail.getPointAt(t)
    const tangent = rail.getTangentAt(t)
    const inner = new T.Vector3(-tangent.z, 0, tangent.x).normalize()
    const top = inner.clone().cross(tangent).normalize()
    return point
      .addScaledVector(inner, cos(a) * r)
      .addScaledVector(top, sin(a) * r)
      .toArray()
  }
  add('carbon', new T.TubeGeometry(rail, detail ? 64 : 20, 0.0265, detail ? 16 : 6), carbon)
  add(
    5,
    surface(detail ? 64 : 18, 4, (u, v) => at(u, 1.73 + 0.49 * v, 0.0278)),
  )
  if (detail) {
    for (const side of [-1, 1]) {
      add(
        'paint',
        surface(
          40,
          8,
          (u, v) => at(0.233 + 0.534 * u, side === 1 ? 0.8 - v * 1.72 : Math.PI - 0.81 + v * 1.69, 0.0272),
          (u, v) => uvPanel('halo', side === 1 ? u : 1 - u, v),
        ),
      )
    }
    for (const end of [0, 0.975]) {
      add(
        'carbon',
        surface(3, 12, (u, v) => at(end + 0.025 * u, v * TAU, 0.031)),
        dark,
      )
    }
  }
  // Keep the central support separate from the helmet. The driver can
  // dial down its occlusion on a flat screen with a single eye point.
  if (detail) {
    add(
      'pillar',
      surface(18, 24, (u, v) => {
        const a = v * TAU
        const foot = 0.011 * Math.exp(-u * 17)
        const joint = 0.014 * Math.pow(u, 10)
        const x = 0.012 + 0.003 * u + foot + joint
        const r = 0.026 + 0.004 * u + foot
        return [Math.sin(a) * x, 0.624 + 0.299 * u, -0.524 + 0.117 * u + Math.cos(a) * r]
      }),
      carbon,
    )
  } else arm('carbon', [0, 0.629, -0.524], [0, 0.922, -0.406], 0.016, carbon, 0.024)
  // Closed helmet shell with a curved, flush gold visor and a dark rim.
  // Hiding this batch gives the eye camera its binocular sightline.
  ball('carbon', [0, 0.569, 0.08], [0.208, 0.117, 0.16], carbon)
  if (detail) {
    for (const s of [-1, 1]) {
      // Padded shoulders, sewn harness webbing and double-slot adjusters.
      ball(0, [s * 0.15, 0.577, 0.045], [0.069, 0.098, 0.121], '#d8d8d8')
      const harness = (t, u, lift = 0) => {
        const a = 0.1 + t * 1.76
        return [
          s * (0.129 + t * 0.018 + u * 0.022),
          0.566 + 0.117 * cos(a) + lift,
          0.057 - 0.151 * sin(a) - lift,
        ]
      }
      add(
        'carbon',
        surface(15, 5, (u, v) => harness(u, v * 2 - 1)),
        '#15171f',
      )
      for (const seam of [-0.81, 0.81])
        pipe(
          'carbon',
          Array.from({ length: 11 }, (_, i) => harness(i / 10, seam, 0.0007)),
          0.00067,
          '#b5b3a6',
        )
      for (const t of [0.45, 0.52])
        arm('metal', harness(t, -1.11, 0.002), harness(t, 1.11, 0.002), 0.0024, silver)
    }
  }
  body(
    'driver',
    [
      [-0.086, 0.022, 0.727, 0.802],
      [-0.073, 0.076, 0.701, 0.827],
      [-0.041, 0.099, 0.694, 0.873],
      [0.002, 0.119, 0.69, 0.918],
      [0.077, 0.137, 0.683, 0.951],
      [0.136, 0.129, 0.68, 0.942],
      [0.204, 0.088, 0.705, 0.898],
      [0.238, 0.033, 0.758, 0.849],
      [0.24, 0.005, 0.791, 0.8],
    ],
    0.78,
    'helmet',
    0,
    '#ffffff',
  )
  for (const rim of [true, false]) {
    add(
      rim ? 'driver' : 'visor',
      surface(20, 4, (u, v) => {
        const th = (u - 0.5) * (rim ? 3.29 : 3.08),
          r = rim ? 1 : 1.018
        const h = (rim ? 0.089 : 0.067) * (1 - 0.32 * Math.pow(abs(2 * u - 1), 4))
        return [
          r * 0.138 * sin(th),
          0.814 + (0.5 - v) * h + 0.015 * (1 - cos(th)),
          0.067 - r * 0.165 * cos(th) + 0.004 * (2 * v - 1) ** 2,
        ]
      }),
      rim ? '#0c111a' : '#886b3c',
    )
  }
  // A sun strip on the curved visor. Keep this in the driver's own
  // batch so it disappears with the helmet in the onboard view.
  if (detail)
    add(
      'driverPrint',
      surface(
        28,
        2,
        (u, v) => {
          const a = (u - 0.5) * 2.77
          return [0.1415 * sin(a), 0.857 - v * 0.018 + 0.009 * (1 - cos(a)), 0.067 - 0.1705 * cos(a)]
        },
        (u, v) => uvPanel('brow', 1 - u, v),
      ),
    )
  pipe(
    'driver',
    [
      [-0.127, 0.882, 0.134],
      [-0.111, 0.877, -0.009],
      [0, 0.875, -0.074],
      [0.111, 0.877, -0.009],
      [0.127, 0.882, 0.134],
    ],
    0.005,
    '#171d26',
  )
  pipe(
    'driver',
    [
      [-0.129, 0.766, 0.162],
      [-0.113, 0.761, -0.011],
      [0, 0.756, -0.084],
      [0.113, 0.761, -0.011],
      [0.129, 0.766, 0.162],
    ],
    0.004,
    '#1c222e',
  )
  for (const s of [-1, 1]) {
    arm('driver', [s * 0.127, 0.826, 0.074], [s * 0.144, 0.826, 0.074], 0.015, silver)
    if (detail) {
      // Visor pivots, tear-off tab, vents and chin strip.
      arm('driver', [s * 0.14, 0.826, 0.074], [s * 0.146, 0.826, 0.074], 0.009, black)
      ball('driver', [s * 0.116, 0.82, -0.028], [0.009, 0.009, 0.008], silver)
      for (let j = 0; j < 3; j++)
        arm(
          'driver',
          [s * (0.023 + j * 0.011), 0.74, -0.087],
          [s * (0.027 + j * 0.011), 0.726, -0.083],
          0.003,
          black,
        )
      // Articulated racing gloves. The knuckles wrap the far side of the rim,
      // with the thumb draped over its inner edge and seams across the cuff.
      const glove = body(
        'fabric',
        [
          [-0.296, 0.019, 0.594, 0.649, s * 0.142],
          [-0.279, 0.032, 0.591, 0.666, s * 0.157],
          [-0.25, 0.034, 0.584, 0.671, s * 0.16],
          [-0.218, 0.032, 0.582, 0.662, s * 0.159],
          [-0.189, 0.032, 0.567, 0.642, s * 0.154],
          [-0.177, 0.02, 0.576, 0.623, s * 0.149],
        ],
        0.71,
        0,
        0,
        0xf5f6fe,
      )
      for (const [a, b] of [
        [0.51, 0.68],
        [0.77, 0.93],
      ]) {
        add(
          'steering',
          surface(9, 2, (u, v) =>
            glove(-0.274 + 0.066 * u, s * (a + (b - a) * v + 0.062 * sin(u * Math.PI)), 0.0012),
          ),
          '#30323b',
        )
      }
      for (let k = 0; k < 4; k++) {
        const y = 0.657 - k * 0.017
        arm('steering', [s * 0.154, y, -0.288], [s * 0.12, y - 0.005, -0.268], 0.01, '#282a31', 0.01)
        arm('fabric', [s * 0.158, y, -0.279], [s * 0.168, y - 0.003, -0.225], 0.011, 0xf3f4f9, 0.01)
        pipe(
          'steering',
          [
            [s * 0.166, y, -0.279],
            [s * 0.183, y - 0.003, -0.244],
            [s * 0.185, y - 0.008, -0.221],
          ],
          0.0012,
          '#d9dbe1',
        )
      }
      pipe(
        'steering',
        [
          [s * 0.177, 0.636, -0.199],
          [s * 0.147, 0.644, -0.196],
          [s * 0.124, 0.638, -0.202],
          [s * 0.108, 0.625, -0.221],
        ],
        0.013,
        '#212228',
      )
      pipe(
        'fabric',
        [
          [s * 0.176, 0.625, -0.201],
          [s * 0.15, 0.634, -0.197],
          [s * 0.126, 0.626, -0.203],
          [s * 0.111, 0.614, -0.219],
        ],
        0.011,
        0xf3f4f8,
      )
      ball('steering', [s * 0.108, 0.625, -0.221], [0.012, 0.0128, 0.012], '#25282f')
      ball('steering', [s * 0.177, 0.636, -0.199], [0.009, 0.012, 0.011], '#25282f')
      pipe(
        'steering',
        [
          [s * 0.177, 0.641, -0.187],
          [s * 0.15, 0.649, -0.184],
          [s * 0.124, 0.642, -0.19],
          [s * 0.107, 0.628, -0.21],
        ],
        0.00065,
        '#64656d',
      )
      arm('steering', [s * 0.151, 0.608, -0.19], [s * 0.152, 0.596, -0.17], 0.038, dark, 0.039, 18)
      arm('fabric', [s * 0.152, 0.595, -0.171], [s * 0.15, 0.589, -0.16], 0.039, 0xf4f5fc, 0.037, 18)
      add(
        'label',
        surface(
          16,
          3,
          (u, v) => {
            const a = (u - 0.5) * 2.37,
              r = 0.0388 + 0.001 * v
            return [
              s * (0.151 + 0.001 * v) + r * sin(a),
              0.608 - 0.012 * v + 0.858 * r * cos(a),
              -0.19 + 0.02 * v + 0.515 * r * cos(a),
            ]
          },
          (u, v) => [0.257 + u * 0.735, 0.244 - v * 0.24],
        ),
      )
      // Metal shift paddles and small rotary encoder surrounds.
      arm('steering', [s * 0.067, 0.62, -0.304], [s * 0.151, 0.603, -0.307], 0.009, '#777d83', 0.015)
      for (let k = 0; k < 3; k++) {
        const x = s * (0.085 + k * 0.0165)
        for (let j = 0; j < 2; j++) {
          const y = 0.669 - 0.003 * k - 0.0185 * j,
            z = -0.239 + 0.002 * k + 0.005 * j
          const code =
            s < 0
              ? [
                  [0, 1, 2],
                  [3, 5, 4],
                ][j][k]
              : [
                  [4, 6, 7],
                  [3, 5, 1],
                ][j][k]
          const cap = (a, b) => [x + 0.0076 * a, y + 0.0076 * b, z - 0.00183 * b]
          arm('steering', [x, y, -0.27], [x, y, z - 0.004], 0.0094, '#4c4e58', 0.0089, 12)
          arm('steering', [x, y, z - 0.009], [x, y, z - 0.002], 0.0079, '#141519', 0.008, 12)
          add(
            'label',
            surface(
              14,
              1,
              (u, v) => cap(sin(u * TAU) * v, cos(u * TAU) * v),
              (u, v) => [
                ((code % 4) + 0.5 + 0.476 * sin(u * TAU) * v) / 4,
                1 - (Math.floor(code / 4) + 0.5 - 0.476 * cos(u * TAU) * v) / 4,
              ],
            ),
          )
        }
      }
    }
  }
  if (detail) {
    for (let i = -1; i < 2; i++) {
      const x = i * 0.05
      add(
        'label',
        surface(
          1,
          1,
          (u, v) => [x + (u - 0.5) * 0.034, 0.596 - 0.007 * v, -0.223 + 0.002 * v],
          (u, v) => [(i + 1.01 + 0.98 * u) * 0.25, 1 - (257 + 24 * v) / 512],
        ),
      )
      arm('steering', [x, 0.568, -0.255], [x, 0.572, -0.219], 0.019, '#14161b', 0.015, 22)
      arm(
        'steering',
        [x, 0.571, -0.223],
        [x, 0.575, -0.215],
        0.013,
        ['#fb4538', '#ebcb38', '#3576da'][i + 1],
        0.012,
        22,
      )
      arm('steering', [x, 0.576, -0.214], [x + 0.007, 0.584, -0.215], 0.002, '#f2f1ee')
      for (let k = 1; k <= 12; k++) {
        const t = (k * TAU) / 13
        arm(
          'steering',
          [x + 0.016 * sin(t), 0.572 + 0.016 * cos(t), -0.217],
          [x + 0.019 * sin(t), 0.572 + 0.019 * cos(t), -0.217],
          0.0007,
          '#eee9dd',
          0.0007,
          4,
        )
      }
    }
    // Rounded composite wheel shell with a small rolled bevel on both faces.
    const wheelProfile = [
      [0, -0.026],
      [0.94, -0.026],
      [1, -0.019],
      [1, 0.019],
      [0.975, 0.025],
      [0.9, 0.026],
      [0, 0.026],
    ]
    const rounded = (n) => Math.sign(n) * Math.abs(n) ** 0.33
    const wheel = surface(48, 6, (u, v, i, j) => {
      const [r, z] = wheelProfile[j]
      return [0.1495 * rounded(cos(u * TAU)) * r, 0.077 * rounded(sin(u * TAU)) * r, z]
    })
    add('steering', wheel.rotateX(-0.245).translate(0, 0.617, -0.279), '#1b1f28')
    box('steering', [0, 0.639, -0.254], [0.16, 0.096, 0.012], black, -0.245)
    box('steering', [0, 0.685, -0.261], [0.208, 0.016, 0.012], black, -0.245)
    for (let i = -9; i <= 9; i++) {
      const x = Math.abs(i) < 8 ? i * 0.0098 : Math.sign(i) * (0.083 + (Math.abs(i) - 8) * 0.011)
      arm('steering', [x, 0.685, -0.26], [x, 0.6865, -0.257], 0.0045, '#4b5257', 0.0045, 10)
    }
    for (const s of [-1, 1]) {
      arm('steering', [s * 0.104, 0.605, -0.268], [s * 0.104, 0.611, -0.24], 0.014, '#50545b')
      arm('steering', [s * 0.104, 0.611, -0.239], [s * 0.104, 0.613, -0.231], 0.012, '#16191f')
      arm('steering', [s * 0.107, 0.614, -0.23], [s * 0.113, 0.621, -0.23], 0.002, '#efe5d7')
      pipe(
        'steering',
        [
          [s * 0.102, 0.675, -0.271],
          [s * 0.115, 0.684, -0.261],
          [s * 0.138, 0.685, -0.256],
          [s * 0.145, 0.669, -0.255],
          [s * 0.145, 0.58, -0.235],
          [s * 0.136, 0.555, -0.227],
          [s * 0.115, 0.554, -0.228],
          [s * 0.098, 0.568, -0.25],
        ],
        0.015,
        black,
      )
    }
  }
}
