import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { surface, TAU } from '../car/car-geometry.js'
import { texture, tyreAccent } from '../car/car-livery.js'
import { teamPaint, aspect } from '../car/team-paint.js'
import { mark } from '../car/brands.js'
import { wheelGeometry, wheelMaterial } from '../car/car-tyres.js'

const { sin, cos, abs, pow } = Math
const dark = '#171921',
  metal = '#91979c',
  rubber = '#0c0e13'
const V = (x, y, z) => new T.Vector3(x, y, z)
const yAxis = V(0, 1, 0)
const whiteUV = [0.03, 0.05]
const teamUV = [0.48, 0.05]

// A single suit sheet per team, with separate islands for articulated limbs.
// All crew members reuse it, including the helmet markings, cuffs and boots.
function uniform(driver) {
  const base = driver.color,
    teamKit = teamPaint(driver.color),
    accent = tyreAccent(base)
  const light = new T.Color(base).getHSL({}).l > 0.57
  const contrast = light ? '#13171e' : '#fff'
  const pin = base === accent ? '#f4f0e5' : accent
  return texture(1024, (c) => {
    const rect = (x, y, w, h, fill) => {
      c.fillStyle = fill
      c.fillRect(x, y, w, h)
    }
    // Counter the compression of the cylindrical uniform texture.
    const logo = (id, x, y, w, h, ink, stretch = 3.2) => {
      const height = Math.min(h, w / (aspect(id) * stretch))
      mark(c, id, x, y, aspect(id) * stretch * height, height, ink)
    }
    const word = (text, x, y, width, height, ink) => {
      c.save()
      c.translate(x, y)
      c.font = 'italic 900 100px Arial, sans-serif'
      c.scale(width / c.measureText(text).width, height / 72)
      c.fillStyle = ink
      c.textAlign = 'center'
      c.fillText(text, 0, 36)
      c.restore()
    }
    function island(row, fill, draw) {
      c.save()
      c.translate(0, row * 256)
      rect(0, 0, 2048, 256, fill)
      c.beginPath()
      c.rect(0, 1, 2048, 254)
      c.clip()
      draw()
      c.restore()
    }
    const team = driver.team.toUpperCase()
    island(0, base, () => {
      rect(0, 0, 2048, 17, dark)
      rect(0, 18, 2048, 3, pin)
      rect(0, 209, 2048, 53, dark)
      rect(0, 196, 2048, 6, pin)
      for (const x of [510, 1538]) {
        rect(x - 137, 0, 274, 256, dark)
        rect(x - 114, 34, 228, 196, '#222730')
        rect(x - 92, 45, 184, 4, pin)
        word('PIT', x, 84, 126, 18, '#fdf9eb')
        for (let k = 0; k < 7; k++) rect(x - 85, 120 + 9 * k, 170, 2, '#101217')
      }
      for (const x of [256, 840, 1208, 1792]) {
        logo(x < 512 || x === 1208 ? teamKit.emblem : teamKit.centre, x, 51, 246, 34, contrast)
        rect(x - 124, 73, 248, 2, contrast)
      }
      for (const x of [0, 2048, 1024]) {
        word(team, x, 116, 560, 30, contrast)
        word('R A C I N G', x, 144, 247, 11, contrast)
        rect(x - 123, 219, 246, 22, '#252934')
        word('CREW', x, 230, 160, 14, '#e5e8e9')
      }
      for (const x of [791, 1257]) {
        rect(x - 69, 154, 138, 25, dark)
        logo(teamKit.trim, x, 167, 121, 19, 'white')
      }
      rect(1017, 0, 14, 206, '#14182074')
      rect(1023, 0, 3, 206, '#ebe7e474')
      rect(1009, 31, 30, 15, '#767b7c')
    })
    for (const row of [1, 2])
      island(row, base, () => {
        const upper = row === 1
        rect(0, 0, 2048, upper ? 54 : 18, dark)
        rect(0, upper ? 52 : 16, 2048, 5, pin)
        rect(0, upper ? 218 : 190, 2048, 70, dark)
        rect(0, upper ? 209 : 179, 2048, 3, pin)
        for (const x of [512, 1536]) {
          rect(x - 217, 88, 434, 51, '#171b25')
          logo(upper ? teamKit.centre : teamKit.partner, x, 112, 387, 42, 'white', 5.5)
          logo(upper ? teamKit.flank : teamKit.trim, x, 160, 338, 21, contrast, 5.5)
          for (let j = 0; j < 10; j++) rect(x - 185, 194 + j * 4, 370, 1, '#efefef4a')
        }
        for (const x of [0, 1024]) rect(x, 0, 9, 256, '#14141460')
      })
    for (const row of [3, 4])
      island(row, dark, () => {
        rect(0, 0, 2048, 16, '#090a0d')
        rect(0, 237, 2048, 20, '#08090b')
        for (const x of [512, 1536]) {
          rect(x - 170, 0, 340, 256, base)
          rect(x - 144, 0, 288, 256, '#05070d52')
          rect(x + 92, 0, 20, 256, pin)
          if (row === 3) logo(teamKit.partner, x - 21, 89, 222, 30, contrast, 4)
        }
        for (let i = 0; i < 4; i++) rect(780, 30 + i * 11, 488, 3, '#f9f9f928')
        if (row === 4) rect(0, 172, 2048, 13, base)
      })
    island(5, base, () => {
      rect(0, 0, 2048, 49, dark)
      rect(0, 45, 2048, 6, pin)
      rect(0, 66, 2048, 35, '#181c23')
      word(team, 1024, 83, 608, 24, 'white')
      for (const x of [375, 1673]) {
        rect(x - 55, 0, 110, 256, dark)
        rect(x + 56, 0, 28, 256, pin)
      }
      for (const x of [0, 2048]) {
        logo(teamKit.centre, x, 107, 526, 44, contrast)
        word(String(driver.num), x, 161, 174, 43, contrast)
      }
      rect(0, 208, 2048, 5, pin)
      rect(0, 228, 2048, 32, dark)
      logo(teamKit.flank, 1024, 192, 245, 20, contrast)
    })
    island(6, dark, () => {
      for (const x of [512, 1536]) {
        rect(x - 290, 72, 580, 103, base)
        logo(teamKit.trim, x, 123, 477, 70, contrast, 2.6)
        rect(x - 282, 178, 564, 7, '#f8f6e9')
      }
      rect(0, 218, 2048, 29, '#414348')
      rect(0, 245, 2048, 11, '#0e0f12')
    })
    island(7, 'white', () => rect(514, 0, 1080, 256, base))
  })
}

// Cross sections are [height, half-width, half-depth, fore-aft offset].
// The small asymmetric folds on elbows and knees break up the suit silhouette.
function contour(rows, row = -1, fold = 0, sides = 16, profile = 1) {
  const signed = (v) => Math.sign(v) * pow(abs(v), profile)
  const min = rows[0][0],
    span = rows.at(-1)[0] - min
  const geo = surface(
    rows.length - 1,
    sides,
    (_, u, i) => {
      const [y, w, d, z = 0] = rows[i]
      const a = (u - 0.5) * TAU
      const crease = fold * sin(i * 2.33 + sin(a * 3) * 1.33) * sin((Math.PI * (y - min)) / span)
      return [signed(sin(a)) * (w + crease), y, z + signed(cos(a)) * (d + crease)]
    },
    (_, u, i) => (row < 0 ? whiteUV : [u, 1 - (row + 0.98 - (0.96 * (rows[i][0] - min)) / span) / 8]),
  )
  return geo
}
function tint(geometry, colour = 'white', uv = whiteUV) {
  const value = new T.Color(colour),
    a = geometry.attributes.uv
  const rgb = new Float32Array(a.count * 3)
  for (let i = 0; i < a.count; i++) {
    value.toArray(rgb, i * 3)
    if (uv) a.setXY(i, uv[0], uv[1])
  }
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
  return geometry
}
function sphere(x, y, z, w, h, d, colour, uv = whiteUV, n = 12) {
  return tint(new T.SphereGeometry(1, n, Math.ceil(n * 0.62)).scale(w, h, d).translate(x, y, z), colour, uv)
}
function rod(a, b, r, color, r2 = r, n = 9) {
  const A = V(...a),
    B = V(...b)
  const q = new T.Quaternion().setFromUnitVectors(yAxis, B.clone().sub(A).normalize())
  return tint(
    new T.CylinderGeometry(r2, r, A.distanceTo(B), n)
      .applyQuaternion(q)
      .translate(...A.lerp(B, 0.5).toArray()),
    color,
  )
}
function panel(x, y, z, w, h, d, color, uv = whiteUV) {
  return tint(new T.BoxGeometry(w, h, d).translate(x, y, z), color, uv)
}
function suit(geo) {
  // Bake the shadow in folds and along the ribcage once, independent of
  // whether the user's device can draw detailed dynamic shadows.
  tint(geo, 'white', null)
  const { uv, color, position } = geo.attributes
  for (let i = 0; i < uv.count; i++) {
    const row = Math.floor((1 - uv.getY(i)) * 8)
    if (row > 4) continue
    const angle = uv.getX(i) * TAU
    const shade = 0.907 + 0.082 * sin(position.getY(i) * 82 + 1.8 * sin(angle * 3))
    const occlusion = row === 0 ? 0.68 + 0.32 * abs(cos(angle)) : 1
    const value = shade * occlusion
    color.setXYZ(i, value, value, value)
  }
  return geo
}
function helmet() {
  const shell = suit(
    contour(
      [
        [-0.156, 0.072, 0.093, 0.01],
        [-0.144, 0.112, 0.134, 0.012],
        [-0.119, 0.136, 0.16, 0.023],
        [-0.093, 0.143, 0.166, 0.014],
        [-0.066, 0.148, 0.162, 0],
        [0.008, 0.148, 0.169, -0.002],
        [0.057, 0.143, 0.163, -0.003],
        [0.09, 0.127, 0.147, -0.004],
        [0.119, 0.103, 0.117, -0.006],
        [0.143, 0.064, 0.077, -0.006],
        [0.153, 0.012, 0.023, -0.006],
        [0.154, 0.001, 0.002, -0.006],
      ],
      5,
      0,
      26,
      0.91,
    ),
  )
  const parts = [shell]
  for (const s of [-1, 1]) {
    parts.push(sphere(0.143 * s, -0.017, -0.012, 0.028, 0.066, 0.055, rubber))
    parts.push(sphere(0.159 * s, -0.017, -0.012, 0.017, 0.052, 0.045, '#363a42'))
    parts.push(sphere(0.168 * s, -0.011, -0.012, 0.013, 0.032, 0.033, 'white', teamUV))
    parts.push(rod([s * 0.101, 0.084, 0.045], [s * 0.117, 0.069, 0.041], 0.008, dark))
    for (let j = 0; j < 3; j++)
      parts.push(
        rod(
          [s * (0.019 + j * 0.015), -0.104, 0.187 - j * 0.004],
          [s * (0.024 + j * 0.015), -0.085, 0.183 - j * 0.004],
          0.004,
          rubber,
        ),
      )
  }
  parts.push(rod([0.155, -0.043, 0.017], [0.119, -0.097, 0.152], 0.005, dark))
  parts.push(rod([0.119, -0.097, 0.152], [0.058, -0.097, 0.185], 0.005, dark))
  parts.push(sphere(0.056, -0.098, 0.185, 0.021, 0.011, 0.011, rubber))
  return mergeGeometries(parts)
}
function visor(lip) {
  return tint(
    surface(24, 6, (u, v) => {
      const a = (u - 0.5) * (lip ? 2.74 : 2.54)
      const h = (lip ? 0.061 : 0.048) * (1 - 0.28 * (2 * u - 1) ** 4)
      const k = lip ? 1 : 1.018
      return [
        0.152 * k * sin(a),
        -0.018 + (v * 2 - 1) * h + 0.016 * (1 - cos(a)),
        0.181 * k * cos(a) + 0.006 * sin(v * Math.PI),
      ]
    }),
    lip ? '#0a0d14' : '#86694c',
  )
}

function kit() {
  const body = mergeGeometries([
    suit(
      contour(
        [
          [-0.102, 0.095, 0.089],
          [-0.077, 0.157, 0.12],
          [-0.045, 0.174, 0.127],
          [0.014, 0.182, 0.126],
          [0.065, 0.163, 0.119],
          [0.088, 0.156, 0.117],
          [0.115, 0.164, 0.118],
          [0.16, 0.162, 0.12],
          [0.195, 0.165, 0.12],
          [0.237, 0.17, 0.122],
          [0.296, 0.179, 0.132],
          [0.368, 0.195, 0.134],
          [0.428, 0.213, 0.132],
          [0.474, 0.22, 0.12],
          [0.497, 0.213, 0.109],
          [0.511, 0.19, 0.101],
          [0.53, 0.129, 0.09],
          [0.547, 0.08, 0.079],
          [0.553, 0.022, 0.03],
        ],
        0,
        0.0055,
        24,
        0.8,
      ),
    ),
    rod([0, 0.51, 0], [0, 0.609, 0.009], 0.093, dark, 0.073, 16),
    rod([0, 0.528, 0.004], [0, 0.546, 0.004], 0.096, '#11151a', 0.091, 16),
    panel(0.158, 0.16, 0.02, 0.049, 0.126, 0.073, '#17181d'),
    rod([0.16, 0.192, 0.02], [0.171, 0.314, 0.03], 0.006, rubber),
  ])
  // Limb origins are the upper joint. Positive Y runs towards the lower one.
  function limb(rows, row, ripples = 0.004) {
    const length = rows.at(-1)[0] - rows[0][0]
    return suit(
      contour(rows, row, ripples, 14, 0.89)
        .scale(1, -1, 1)
        .translate(0, rows[0][0] + length * 0.86, 0),
    )
  }
  const upper = limb(
    [
      [-0.045, 0.046, 0.044],
      [-0.023, 0.064, 0.063],
      [0.008, 0.068, 0.065],
      [0.036, 0.066, 0.068],
      [0.071, 0.073, 0.071],
      [0.094, 0.072, 0.074],
      [0.138, 0.074, 0.08],
      [0.197, 0.079, 0.081],
      [0.249, 0.084, 0.088],
      [0.303, 0.085, 0.084],
      [0.329, 0.078, 0.073],
      [0.355, 0.066, 0.066],
      [0.382, 0.027, 0.03],
      [0.384, 0.002, 0.002],
    ],
    1,
  )
  const lower = limb(
    [
      [-0.042, 0.034, 0.039],
      [0, 0.044, 0.045],
      [0.026, 0.048, 0.05],
      [0.044, 0.047, 0.045],
      [0.074, 0.051, 0.052],
      [0.118, 0.056, 0.056],
      [0.169, 0.061, 0.062],
      [0.198, 0.064, 0.062],
      [0.232, 0.061, 0.062],
      [0.261, 0.067, 0.068],
      [0.295, 0.065, 0.066],
      [0.311, 0.056, 0.053],
      [0.324, 0.024, 0.027],
      [0.325, 0.001, 0.001],
    ],
    2,
  )
  const thigh = limb(
    [
      [-0.063, 0.044, 0.048],
      [-0.042, 0.075, 0.075],
      [0, 0.082, 0.084],
      [0.042, 0.085, 0.086],
      [0.071, 0.081, 0.086],
      [0.126, 0.083, 0.092],
      [0.211, 0.09, 0.097],
      [0.287, 0.098, 0.106],
      [0.368, 0.106, 0.11],
      [0.416, 0.105, 0.115],
      [0.451, 0.095, 0.107],
      [0.498, 0.061, 0.064],
    ],
    3,
    0.006,
  )
  const shin = limb(
    [
      [-0.051, 0.041, 0.045],
      [-0.004, 0.054, 0.052],
      [0.025, 0.055, 0.058],
      [0.051, 0.061, 0.062],
      [0.093, 0.057, 0.059],
      [0.145, 0.061, 0.062],
      [0.226, 0.076, 0.079],
      [0.299, 0.081, 0.083],
      [0.362, 0.074, 0.078],
      [0.408, 0.078, 0.081],
      [0.462, 0.077, 0.073],
      [0.498, 0.045, 0.042],
    ],
    4,
  )
  const shoe = suit(
    contour(
      [
        [-0.079, 0.052, 0.141, 0.059],
        [-0.073, 0.059, 0.151, 0.061],
        [-0.056, 0.065, 0.153, 0.059],
        [-0.035, 0.063, 0.151, 0.058],
        [-0.008, 0.061, 0.123, 0.035],
        [0.009, 0.061, 0.091, 0.016],
        [0.035, 0.059, 0.067, 0],
        [0.081, 0.054, 0.056, 0],
        [0.105, 0.04, 0.044],
      ],
      6,
      0,
      14,
      0.72,
    ),
  )
  const boot = [shoe]
  for (let k = 0; k < 4; k++)
    boot.push(
      rod(
        [-0.035, 0.024 - 0.006 * k, 0.066 + 0.019 * k],
        [0.035, 0.024 - 0.006 * k, 0.068 + 0.019 * k],
        0.003,
        '#868586',
      ),
    )
  const glove = [
    sphere(0, 0.036, 0, 0.047, 0.071, 0.038, rubber),
    rod([0, -0.018, 0], [0, 0.016, 0], 0.049, dark, 0.047, 12),
  ]
  for (const sign of [-1, 1]) glove.push(panel(0, 0.026, 0.038 * sign, 0.046, 0.034, 0.006, 'white', teamUV))
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.019
    glove.push(rod([x, 0.065, 0.007], [x, 0.116 - 0.004 * abs(i - 1), -0.013], 0.011, '#232630', 0.009, 7))
    glove.push(sphere(x, 0.112, -0.015, 0.0095, 0.01, 0.012, rubber, whiteUV, 8))
  }
  glove.push(rod([-0.036, 0.018, 0.002], [-0.052, 0.079, -0.017], 0.015, '#2a2c33', 0.011))
  return {
    body,
    head: mergeGeometries([helmet(), visor(true)]),
    visor: visor(false),
    upper,
    lower,
    thigh,
    shin,
    shoe: mergeGeometries(boot),
    glove: mergeGeometries(glove),
  }
}

function wrench() {
  const parts = [
    rod([0, 0, 0], [0, 0, -0.056], 0.038, '#aaaaa9', 0.047, 12),
    rod([0, 0, -0.054], [0, 0, -0.083], 0.051, '#35383a', 0.053, 12),
    rod([0, 0, -0.081], [0, 0, -0.18], 0.057, '#929495', 0.066, 12),
    rod([0, 0, -0.175], [0, 0, -0.291], 0.069, dark, 0.065, 12),
    rod([0, 0, -0.285], [0, 0, -0.31], 0.064, '#707779', 0.055, 12),
    rod([0, 0, -0.311], [0, 0, -0.328], 0.042, dark, 0.037, 10),
    rod([0, -0.046, -0.246], [0, -0.155, -0.291], 0.027, dark, 0.024, 8),
    rod([0, -0.154, -0.29], [0, -0.192, -0.293], 0.016, metal),
    panel(0, 0.064, -0.216, 0.068, 0.019, 0.081, 'white', teamUV),
  ]
  for (let k = 0; k < 5; k++)
    parts.push(rod([0, 0, -0.104 - 0.013 * k], [0, 0, -0.11 - 0.013 * k], 0.066, '#323539', 0.066, 12))
  return mergeGeometries(parts)
}

function shadowMap() {
  return texture(128, (c) => {
    const grad = c.createRadialGradient(1024, 1024, 50, 1024, 1024, 1020)
    grad.addColorStop(0, '#010107ba')
    grad.addColorStop(0.6, '#02041052')
    grad.addColorStop(1, '#00000000')
    c.fillStyle = grad
    c.fillRect(0, 0, 2048, 2048)
  })
}

// Solve the elbow or knee in the plane of the projected bend vector. This
// keeps hands on the wrench or tyre and both feet planted through each bend.
function hinge(start, end, pole, a, b) {
  const dir = end.clone().sub(start)
  const d = Math.max(0.0001, dir.length())
  dir.multiplyScalar(1 / d)
  const along = d > a + b ? (d * a) / (a + b) : Math.min(a, Math.max(0, (a * a - b * b + d * d) / (2 * d)))
  const offset = Math.sqrt(Math.max(0, a * a - along * along))
  pole.addScaledVector(dir, -dir.dot(pole)).normalize()
  return start.clone().addScaledVector(dir, along).addScaledVector(pole, offset)
}

const rotation = (pitch, yaw, roll = 0) =>
  new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ'))
const wheelSide = (s, theta) =>
  rotation(0, s < 0 ? Math.PI : 0).multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), theta))
const leftAndRight = [-1, 1]

// One draw per type of limb or hardware for the entire crew. A single
// lazily-created pool is repainted and reused for future visits.
export function crewModels(scene, driver) {
  const group = new T.Group()
  group.name = 'Pit service'
  scene.add(group)
  const batches = {}
  const opts = { vertexColors: true, side: T.DoubleSide }
  let sheet = uniform(driver)
  const suit = new T.MeshStandardMaterial({ ...opts, map: sheet, roughness: 0.79 })
  const trim = new T.MeshStandardMaterial({ ...opts, map: sheet, roughness: 0.32, metalness: 0.24 })
  const glass = new T.MeshStandardMaterial({
    ...opts,
    roughness: 0.13,
    metalness: 0.84,
    envMapIntensity: 1.55,
  })
  const shadowMat = new T.MeshBasicMaterial({
    map: shadowMap(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetUnits: -2,
  })
  const q = new T.Quaternion(),
    matrix = new T.Matrix4(),
    scale = V(1, 1, 1)
  function pool(key, geo, material, capacity = 40) {
    const mesh = new T.InstancedMesh(geo, material, capacity)
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = key !== 'contact'
    mesh.name = 'Service ' + key
    mesh.count = 0
    batches[key] = mesh
    group.add(mesh)
  }
  for (const [key, geo] of Object.entries(kit()))
    pool(key, geo, key === 'visor' ? glass : key === 'head' ? trim : suit)
  pool('contact', new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMat, 68)
  pool('wheel', wheelGeometry(false), wheelMaterial(false, driver.color), 8)
  pool('wrench', wrench(), trim, 4)
  pool('hose', rod([0, 0, 0], [0, 1, 0], 1, '#181923', 1, 7), trim, 100)
  pool('alloy', rod([0, 0, 0], [0, 1, 0], 1, metal), trim, 52)
  pool('beam', panel(0, 0.5, 0, 1, 1, 1, 'white', teamUV), trim, 24)
  pool('roller', rod([0, 0, 0], [0, 1, 0], 1, rubber, 1, 14), trim, 24)

  function put(name, p, orientation, sy = 1, sx = 1, sz = 1) {
    const m = batches[name]
    matrix.compose(p, orientation, scale.set(sx, sy, sz))
    m.setMatrixAt(m.count++, matrix)
  }
  function link(name, a, b, r = 1, width = r) {
    const dir = b.clone().sub(a)
    const length = dir.length()
    q.setFromUnitVectors(yAxis, dir.normalize())
    put(name, a, q, length, r, width)
  }
  function shadow(p, w, d, yaw = 0) {
    put('contact', V(p.x, 0.014, p.z), rotation(0, yaw), 1, w, d)
  }
  function wheel(s, front, p, theta) {
    put('wheel', p, wheelSide(s, theta), 1, front ? 1 : 1.185)
    shadow(p, 0.52, 0.74)
  }
  function segment(name, start, end, standard, reverse = false) {
    const dir = end.clone().sub(start)
    const rel = dir.length() / standard
    q.setFromUnitVectors(yAxis, dir.normalize())
    if (reverse) q.multiply(flip)
    put(name, start, q, rel)
  }
  const flip = new T.Quaternion().setFromAxisAngle(yAxis, Math.PI)
  let time = 0
  function person(hip, yaw, lean, nod, hands, feet) {
    const phase = time * 3.6 + batches.body.count * 2.32
    lean += 0.009 * sin(phase)
    const ahead = V(sin(yaw), 0, cos(yaw)),
      across = V(cos(yaw), 0, -sin(yaw))
    const torso = rotation(lean, yaw)
    const up = yAxis.clone().applyQuaternion(torso)
    put('body', hip, torso)
    const head = hip.clone().addScaledVector(up, 0.567).addScaledVector(ahead, 0.048)
    head.y += 0.118
    const gaze = rotation(
      nod + 0.018 * sin(phase * 0.85),
      yaw + 0.053 * sin(phase * 0.54),
      0.02 * sin(phase * 0.39),
    )
    put('head', head, gaze)
    put('visor', head, gaze)
    const shoulders = hip.clone().addScaledVector(up, 0.454)
    shadow(hip, 0.83, 0.78)
    for (const side of leftAndRight) {
      const index = side < 0 ? 0 : 1
      const shoulder = shoulders.clone().addScaledVector(across, side * 0.196)
      const hand = hands[index]
      const end = hand.clone().lerp(shoulder, 0.116)
      const elbowPole = across
        .clone()
        .multiplyScalar(side * 0.62)
        .addScaledVector(ahead, -0.42)
      elbowPole.y = -0.72
      const elbow = hinge(shoulder, end, elbowPole, 0.322, 0.273)
      segment('upper', shoulder, elbow, 0.322)
      segment('lower', elbow, end, 0.273)
      const grip = hand.clone().sub(elbow).normalize()
      const wrist = hand.clone().addScaledVector(grip, -0.061)
      segment('glove', wrist, hand, 0.061, side > 0)
      const socket = hip.clone().addScaledVector(across, side * 0.107)
      const ankle = feet[index]
      const knee = hinge(socket, ankle, ahead.clone().addScaledVector(across, side * 0.46), 0.426, 0.428)
      segment('thigh', socket, knee, 0.426)
      segment('shin', knee, ankle, 0.428)
      put('shoe', ankle, rotation(0, yaw + side * 0.21))
      shadow(ankle, 0.295, 0.53, yaw)
    }
  }
  let uniformDriver = driver
  function begin(driver, x, z, reflection, dt) {
    time += Math.min(0.074, Math.max(0, dt || 0))
    if (reflection && glass.envMap !== reflection) trim.envMap = glass.envMap = reflection
    if (uniformDriver !== driver) {
      batches.wheel.material.userData.setLivery(driver.color)
      sheet.dispose()
      sheet = uniform(driver)
      suit.map = trim.map = sheet
      uniformDriver = driver
    }
    group.visible = true
    group.position.set(x, 0, z)
    for (const m of Object.values(batches)) m.count = 0
  }
  function end() {
    for (const m of Object.values(batches)) {
      m.visible = m.count > 0
      if (m.visible) m.instanceMatrix.needsUpdate = true
    }
  }
  return { group, begin, end, person, put, shadow, link, wheel }
}
