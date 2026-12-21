import * as T from 'three'
import { Batch } from './venue-batch.js'
import { verge } from './surfaces.js'
import { sample, locate, LENGTH } from '../circuits/sepang/track.js'
import { terraceAt } from './terraces.js'
import { planting } from './vegetation.js'

// Generate the rolling estate around the circuit. The minimum over adjacent
// road elevations prevents a bank from cutting into a lower part of the lap.
export function park(scene, grass, forest, mobile) {
  const grid = 7,
    cols = 249,
    rows = 259
  const terrain = new T.PlaneGeometry((cols - 1) * grid, (rows - 1) * grid, cols - 1, rows - 1)
  terrain.rotateX(-Math.PI * 0.5)
  terrain.translate(0, 0, 235)
  const pos = terrain.attributes.position,
    shade = []
  const clearance = new Float32Array(pos.count).fill(140)
  const nearest = new Float32Array(pos.count).fill(Infinity)
  const datum = new Float32Array(pos.count).fill(-1)
  const border = new Float32Array(pos.count)
  const ox = -(cols - 1) * grid * 0.5,
    oz = 235 - (rows - 1) * grid * 0.5
  for (let s = 0; s < LENGTH; s += 4) {
    const p = sample(s)
    const a = Math.round((p.x - ox) / grid),
      b = Math.round((p.z - oz) / grid)
    const rx = Math.cos(p.angle),
      rz = Math.sin(p.angle)
    for (let i = Math.max(a - 30, 0); i <= Math.min(a + 30, cols - 1); i++)
      for (let j = Math.max(b - 30, 0); j <= Math.min(b + 30, rows - 1); j++) {
        const k = j * cols + i
        const dx = pos.getX(k) - p.x,
          dz = pos.getZ(k) - p.z
        const dist = Math.sqrt(dx * dx + dz * dz)
        const side = dx * rx + dz * rz
        const limit = side < 0 ? p.left : p.right
        if (dist < nearest[k]) {
          nearest[k] = dist
          datum[k] = p.y
          border[k] = limit
        }
        clearance[k] = Math.min(clearance[k], p.y - 0.49 + Math.max(0, dist - limit - 5) * 0.44)
      }
  }
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k),
      z = pos.getZ(k)
    const n = Math.sin(x * 0.035 + z * 0.009) * Math.sin(z * 0.03) + 0.76 * Math.sin(z * 0.018 - x * 0.012)
    const dist = nearest[k] - border[k]
    const slope = T.MathUtils.smoothstep(dist, 6, 74)
    const h = (datum[k] - 0.41) * (1 - T.MathUtils.smoothstep(dist, 102, 191)) + slope * (6.3 + 4.1 * n)
    const spectator = terraceAt(x, z, 7)
    const pitLane = x > 8 && x < 65 && z > -285 && z < 570
    pos.setY(k, Math.min(clearance[k], spectator ? spectator.y - 0.33 : h, pitLane ? -0.38 : Infinity))
    const c = new T.Color(0xdbe7ba).multiplyScalar(0.97 + n * 0.17)
    c.toArray(shade, k * 3)
  }
  terrain.setAttribute('color', new T.Float32BufferAttribute(shade, 3))
  terrain.computeVertexNormals()
  const earth = new T.Mesh(terrain, verge(grass, true))
  earth.receiveShadow = true
  scene.add(earth)
  const trees = new Batch(),
    palms = planting(scene)
  let seed = 65123
  const rnd = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296
  // The crowns and trunks have different spans in the tree atlas. Split
  // the cutouts under the canopy to keep neighbouring fronds out of the air.
  const species = [
    [
      0,
      255,
      0.72,
      [
        [34, 149, 0, 231],
        [149, 163, 0, 233],
        [163, 260, 0, 255],
        [260, 354, 90, 168],
      ],
    ],
    [
      231,
      425,
      0.548,
      [
        [0, 142, 232, 425],
        [142, 162, 238, 410],
        [162, 194, 261, 388],
        [194, 354, 268, 355],
      ],
    ],
    [
      390,
      770,
      1.28,
      [
        [50, 138, 427, 760],
        [138, 163, 422, 761],
        [163, 197, 407, 762],
        [197, 226, 388, 753],
        [226, 354, 525, 648],
      ],
    ],
    [
      767,
      1081,
      0.9,
      [
        [8, 133, 768, 1081],
        [133, 191, 776, 1081],
        [191, 295, 770, 1081],
        [295, 354, 864, 967],
      ],
    ],
  ]
  function tree(x, y, z, at, h, facing) {
    const [l, r, ratio, bands] = species[at]
    const tint = new T.Color(0.77 + rnd() * 0.36, 0.72 + rnd() * 0.36, 0.69 + rnd() * 0.33)
    const w = ratio * h * (0.8 + rnd() * 0.32) * (rnd() > 0.5 ? 1 : -1)
    for (const a of [facing, facing + Math.PI * 0.5]) {
      const ca = Math.cos(a) * w,
        sa = Math.sin(a) * w
      const p = (u, v) => {
        const fraction = (u - l) / (r - l) - 0.5
        return [x + ca * fraction, y + (h * (354 - v)) / (354 - bands[0][0]), z + sa * fraction]
      }
      for (const [top, bottom, left, right] of bands) {
        trees.quad(p(left, bottom), p(right, bottom), p(right, top), p(left, top), tint, [
          left / 1082,
          1 - bottom / 356,
          right / 1082,
          1 - top / 356,
        ])
      }
    }
  }
  const nearPit = (x, z) => z > -285 && z < 598 && x > -157 + (z + 211) * 0.099 - 16 && x < 71
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k),
      z = pos.getZ(k)
    const dist = nearest[k] - border[k]
    if (dist < 28 || dist > 335 || nearPit(x, z) || terraceAt(x, z, 14) || rnd() > (mobile ? 0.1 : 0.165))
      continue
    const t = Math.floor(rnd() * 4)
    tree(
      x + rnd() * 4 - 2,
      pos.getY(k) - 1.25,
      z + rnd() * 4 - 2,
      t,
      (t < 2 ? 9 : 12) + 12 * rnd(),
      rnd() * 6.28,
    )
  }
  for (let s = 0; s < LENGTH; s += 16 + rnd() * 21) {
    const p = sample(s),
      side = rnd() < 0.5 ? -1 : 1
    const off = (side < 0 ? p.left : p.right) + 5 + rnd() * 6
    const a = locate(s, off * side)
    if (nearPit(a.x, a.z) || terraceAt(a.x, a.z, 15)) continue
    const gridX = Math.round((a.x - ox) / grid),
      gridZ = Math.round((a.z - oz) / grid)
    const k = gridX + gridZ * cols
    if (nearest[k] < border[k] + 2) continue
    if (rnd() < 0.32) palms.palm({ x: a.x, y: pos.getY(k) - 1.95, z: a.z }, 11 + rnd() * 7)
    else tree(a.x, pos.getY(k) - 1.48, a.z, Math.floor(rnd() * 2), 11 + rnd() * 7, p.angle + 0.74 * side)
  }
  trees.build(
    scene,
    new T.MeshLambertMaterial({
      map: forest,
      side: T.DoubleSide,
      vertexColors: true,
      alphaTest: 0.54,
      alphaToCoverage: true,
    }),
    false,
  )
  palms.build()
}
