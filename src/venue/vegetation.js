import * as T from 'three'
import { Batch } from './venue-batch.js'
import { paint } from './road.js'

// Each blade is cut from the same leaf texture. Curving the mesh in 3D
// keeps the crowns full in the side mirrors, from below and in shadow.
export function planting(scene) {
  const trunks = new Batch(),
    fronds = new Batch(),
    beds = new Batch()
  let seed = 7654
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const leafMap = paint(1024, 256, (g) => {
    g.fillStyle = '#cfc595'
    g.beginPath()
    g.moveTo(0, 124)
    g.lineTo(1024, 128)
    g.lineTo(0, 133)
    g.fill()
    for (const side of [-1, 1])
      for (let k = 0; k < 86; k++) {
        const x = 17 + k * 11.6 + 4 * rnd(),
          f = x / 1024
        const length = (0.72 + 0.27 * rnd()) * Math.sin(Math.PI * Math.pow(f, 0.81)) ** 0.76
        const y = side * (17 + 102 * length),
          end = x + 88 * length + 19 * rnd()
        g.fillStyle = ['#8b9360', '#a3a569', '#e3e29d', '#bbc17b', '#d8da96'][Math.floor(rnd() * 5)]
        g.beginPath()
        g.moveTo(x, 128)
        g.quadraticCurveTo(x + 31, 128 + y * 0.68, end, 128 + y)
        g.quadraticCurveTo(x + 39, 128 + y * 0.63, x + 11, 128)
        g.fill()
        g.beginPath()
        g.moveTo(x + 7, 128)
        g.quadraticCurveTo(x + 36, 128 + y * 0.65, end, 128 + y)
        g.strokeStyle = '#45502a8b'
        g.lineWidth = 2.2
        g.stroke()
      }
  })
  const bark = paint(256, 512, (c, w, h) => {
    c.fillStyle = '#947960'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 45; i++)
      for (let j = -1; j < 6; j++) {
        const x = 51 * j + (i % 2) * 25,
          y = i * 12
        c.fillStyle = ['#403327', '#635244', '#7c6349'][Math.floor(rnd() * 3)]
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + 24, y - 6 - rnd() * 4)
        c.lineTo(x + 51, y)
        c.lineTo(x + 24, y + 7)
        c.fill()
        c.strokeStyle = '#b49a77'
        c.lineWidth = 2
        c.stroke()
      }
  })
  const hedge = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#233a21'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 23100; i++) {
      const x = rnd() * 512,
        y = rnd() * 512,
        k = rnd()
      c.fillStyle = ['#28441c', '#455129', '#67763c', '#334623', '#56682a', '#819454'][Math.floor(rnd() * 6)]
      c.beginPath()
      c.ellipse(x, y, 2 + 4 * k, 1 + 2 * k, rnd() * Math.PI, 0, Math.PI * 2)
      c.fill()
    }
  })
  function palm(p, height) {
    const h = height || 6.2 + 6 * rnd(),
      a = rnd() * Math.PI * 2
    const tilt = 0.15 + 0.68 * rnd(),
      radius = 0.15 + 0.09 * rnd()
    const base = (f, t, r = 1) => [
      p.x + Math.cos(a) * tilt * f * f + Math.cos(t) * radius * r,
      p.y + f * h,
      p.z + Math.sin(a) * tilt * f * f + Math.sin(t) * radius * r,
    ]
    const rings = [
      [-0.035, 1.6],
      [0.054, 1.12],
      [0.42, 0.9],
      [0.83, 0.86],
      [0.97, 1.22],
      [1, 1],
    ]
    for (let i = 0; i < 8; i++) {
      const b = (i * Math.PI) / 4,
        c = b + Math.PI / 4
      for (let j = 0; j < rings.length - 1; j++) {
        const [u, r] = rings[j],
          [v, r1] = rings[j + 1]
        trunks.quad(base(u, b, r), base(u, c, r), base(v, c, r1), base(v, b, r1), 0xffffff, [
          i / 8,
          u * 3.2,
          (i + 1) / 8,
          v * 3.2,
        ])
      }
    }
    const top = base(1, 0, 0)
    for (let i = 0; i < 25; i++) {
      const angle = i * 2.4 + a,
        co = Math.cos(angle),
        si = Math.sin(angle)
      const k = i / 25,
        radius = (2.4 + rnd() * 1.56) * (0.68 + 0.32 * Math.sin(k * 3.15))
      const lift = 3.9 * k - 2.2 + 0.66 * rnd(),
        curl = 0.95 + rnd() * 0.73
      const contour = (t, side) => {
        const w = side * 0.52
        return [
          top[0] + co * radius * t - si * w,
          top[1] + lift * t + Math.sin(t * 2.88) * curl - 0.25 * Math.abs(side),
          top[2] + si * radius * t + co * w,
        ]
      }
      const tint = new T.Color(0x99b86b).multiplyScalar(0.37 + k * 0.81 + 0.15 * rnd())
      for (let j = 0; j < 5; j++) {
        const t = j / 5,
          e = t + 0.2
        fronds.quad(contour(t, -1), contour(e, -1), contour(e, 1), contour(t, 1), tint, [t, 0, e, 1])
      }
    }
  }
  function planter(x, y, z, r, height) {
    const point = (a, h, rad) => [x + Math.cos(a) * rad, y + h, z + Math.sin(a) * rad]
    for (let i = 0; i < 17; i++) {
      const a = (i * Math.PI * 2) / 17,
        b = ((i + 1) * Math.PI * 2) / 17
      const u = (i * r) / 5,
        v = ((i + 1) * r) / 5
      beds.quad(point(a, 0, r), point(b, 0, r), point(b, height, r), point(a, height, r), 0x9daf81, [
        u,
        0,
        v,
        height * 0.65,
      ])
      beds.quad(
        point(a, height, r),
        point(b, height, r),
        point(b, height + 0.24, r * 0.05),
        point(a, height + 0.24, r * 0.05),
        0xf0f6c3,
        [u, 0, v, r],
      )
    }
  }
  function build() {
    const common = { vertexColors: true, side: T.DoubleSide }
    trunks.build(scene, new T.MeshLambertMaterial({ ...common, map: bark }))
    fronds.build(
      scene,
      new T.MeshLambertMaterial({ ...common, map: leafMap, alphaTest: 0.34, alphaToCoverage: true }),
    )
    beds.build(scene, new T.MeshLambertMaterial({ ...common, map: hedge }))
  }
  return { palm, planter, build }
}
