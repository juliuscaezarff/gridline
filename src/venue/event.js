import * as T from 'three'
import { Batch } from './venue-batch.js'
import { locate, sample, LENGTH } from '../circuits/sepang/track.js'
import { weathered } from './surfaces.js'
import { paint } from './road.js'
import { grandstand, terraces, terraceAt } from './terraces.js'
import { flag, graphite, white, silver, teal, steel } from './venue-finish.js'

// Build platforms using the local fence tangent. Offsets follow the asphalt
// at that station, including pit exit, wide runoff and the two hairpins.
function marshalPoint(s, side) {
  const edge = side < 0 ? 'left' : 'right'
  const at = (t) => locate(t, side * sample(t)[edge])
  const a = at(s - 1),
    b = at(s + 1),
    m = at(s)
  const yaw = Math.atan2(b.x - a.x, a.z - b.z),
    cx = Math.cos(yaw),
    sz = Math.sin(yaw)
  return (along, out, h) => [m.x + sz * along + cx * side * out, m.y + h, m.z - cx * along + sz * side * out]
}
export function raceDay(scene, grit, crowd, staff) {
  const body = new Batch(),
    officials = new Batch()
  let seed = 6753
  const random = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296
  const red = 0xcf201f
  const route = Array.from({ length: Math.ceil(LENGTH / 4) }, (_, i) => sample(i * 4))
  function person(p, x, y, h, type) {
    const a = random() * 0.75 + 0.2
    const height = 1.72 + 0.17 * random()
    const half = height * (type < 6 ? 0.265 : 0.249)
    const pt = (side, lift) => p(x + side * Math.sin(a) * half, y + side * Math.cos(a) * half, h + lift)
    const u = (type % 6) / 6
    const uv = type < 6 ? [u + 0.001, 0.526, u + 0.166, 0.999] : [u + 0.001, 0.007, u + 0.166, 0.503]
    if (random() < 0.5) [uv[0], uv[2]] = [uv[2], uv[0]]
    officials.quad(pt(-1, 0), pt(1, 0), pt(1, height), pt(-1, height), white, uv)
  }
  // Protected posts with orange coveralls, waist-high rails and shade awnings.
  for (const [s, side] of [
    [138, -1],
    [203, -1],
    [288, -1],
    [303, 1],
    [418, 1],
    [455, -1],
    [549, 1],
    [653, 1],
    [783, 1],
    [945, -1],
    [1024, 1],
    [1101, -1],
    [1224, 1],
    [1251, 1],
    [1321, -1],
    [1426, -1],
    [1476, 1],
    [1620, 1],
    [1816, 1],
    [1964, 1],
    [2069, 1],
    [2122, -1],
    [2191, 1],
    [2349, 1],
    [2424, -1],
    [2510, 1],
    [2575, 1],
    [2680, -1],
    [2746, 1],
    [2834, -1],
    [2897, -1],
    [2945, 1],
    [3015, -1],
    [3116, 1],
    [3195, 1],
    [3266, -1],
    [3387, 1],
    [3480, -1],
    [3564, -1],
    [3663, 1],
    [3830, -1],
    [3919, 1],
    [4010, 1],
    [4150, 1],
    [4296, 1],
    [4456, 1],
    [4610, 1],
    [4732, -1],
    [4805, -1],
    [4921, 1],
    [4985, 1],
  ]) {
    const p = marshalPoint(s, side)
    const [x, , z] = p(0, 3.7, 0)
    if (route.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < (q.width + 3.7) ** 2)) continue
    const platform = 0.38 + random() * 0.45
    person(p, -0.66, 1.36, platform, Math.floor(random() * 6))
    person(p, 0.42, 1.6, platform, Math.floor(random() * 6))
    if (random() < 0.55) person(p, 1.24, 1.27, platform, 6 + Math.round(random()))
    const hut = random() > 0.38
    body.quad(
      p(-1.62, 0.78, platform),
      p(1.8, 0.78, platform),
      p(1.8, 3, platform),
      p(-1.62, 3, platform),
      silver,
    )
    for (const a of [-1.61, 1.79]) {
      for (const d of [1, 2.91])
        body.beam(p(a, d, -2), p(a, d, hut ? platform + 2.66 : platform + 1.09), 0.083, silver)
      body.beam(p(a, 0.95, platform + 0.91), p(a, 2.92, platform + 0.91), 0.066, white)
    }
    for (const h of [0, 0.58, 1.06])
      body.beam(p(-1.6, 2.91, platform + h), p(1.77, 2.91, platform + h), 0.07, steel)
    if (hut) {
      body.quad(
        p(-1.91, 0.69, platform + 2.76),
        p(2.06, 0.69, platform + 2.76),
        p(2.06, 3.19, platform + 2.51),
        p(-1.91, 3.19, platform + 2.51),
        white,
      )
      body.beam(p(-1.92, 0.69, platform + 2.72), p(2.07, 0.69, platform + 2.72), 0.18, teal)
    }
    body.beam(p(-1.6, 0.98, 0), p(-1.6, 0.98, 2.99), 0.092, silver)
    for (let k = 0; k < 5; k++)
      body.beam(p(-1.6, 0.98, 2.13 + k * 0.18), p(-1.6, 0.98, 2.31 + k * 0.18), 0.16, k % 2 ? white : red)
    body.beam(p(-1.18, 1.14, platform), p(-1.18, 1.14, platform + 0.68), 0.21, red)
    body.beam(p(-1.18, 1.14, platform + 0.65), p(-1.18, 1.14, platform + 0.78), 0.12, graphite)
  }
  // Track cameras at the end of the long accelerations. A counterweight,
  // lens and harness sit above a small triangulated access tower.
  for (const [s, side] of [
    [266, -1],
    [529, 1],
    [989, -1],
    [1182, -1],
    [1576, -1],
    [2027, -1],
    [2206, -1],
    [2570, -1],
    [2819, -1],
    [3036, 1],
    [3401, -1],
    [3545, 1],
    [3790, 1],
    [4006, -1],
    [4691, 1],
    [4958, 1],
  ]) {
    const p = marshalPoint(s, side)
    const [x, , z] = p(0, 6, 0)
    if (terraceAt(x, z, 3)) continue
    const h = 7 + random() * 3
    for (const a of [-1, 1])
      for (const d of [4, 6]) {
        body.beam(p(a, d, -2), p(a, d, h + 1), 0.1, steel)
        for (let j = 0; j < 4; j++) {
          const s = j % 2 ? -1 : 1,
            t = (h * j) / 4
          body.beam(p(a * s, d, t), p(-a * s, d, t + h / 4), 0.054, silver)
        }
      }
    body.quad(p(-1.22, 3.71, h), p(1.22, 3.71, h), p(1.22, 6.29, h), p(-1.22, 6.29, h), steel)
    for (const a of [-1, 1]) body.beam(p(a, 4, h + 1.01), p(a, 6, h + 1.01), 0.052, white)
    body.beam(p(1, 6, h + 1), p(-1, 6, h + 1), 0.064, white)
    person(p, 0.46, 5.07, h, 8)
    for (const a of [-0.58, 0.58]) body.beam(p(a, 4.2, h), p(-0.42, 4.15, h + 1.17), 0.063, graphite)
    body.beam(p(0.22, 4.63, h + 1.24), p(-0.82, 3.97, h + 1.22), 0.41, 0xd4d5cb)
    body.beam(p(-0.82, 3.97, h + 1.22), p(-1.18, 3.76, h + 1.2), 0.29, graphite)
  }
  const cutout = (map, alphaTest) =>
    new T.MeshLambertMaterial({
      map,
      vertexColors: true,
      side: T.DoubleSide,
      alphaTest,
      alphaToCoverage: true,
    })
  officials.build(scene, cutout(staff, 0.8), false).name = 'Marshals'
  body.build(scene, weathered(grit, 0.29)).name = 'Track cameras and marshal posts'
  const malaysian = paint(384, 192, (g, w, h) => flag(g, 0, 0, w, h))
  const materials = {
    structure: weathered(grit, 0.21),
    flags: new T.MeshLambertMaterial({ vertexColors: true, map: malaysian, side: T.DoubleSide }),
    roofing: new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    fans: cutout(crowd, 0.38),
  }
  // Divide by sector for shadow and frustum culling.
  for (let i = 0; i < terraces.length; i += 2) {
    const batches = { structure: new Batch(), fans: new Batch(), flags: new Batch(), roofing: new Batch() }
    for (const site of terraces.slice(i, i + 2)) grandstand(site, batches, random)
    for (const [key, b] of Object.entries(batches))
      if (b.index.length) {
        b.build(scene, materials[key], key === 'roofing' || key === 'structure').name =
          'Grandstand ' + i + ' ' + key
      }
  }
}
