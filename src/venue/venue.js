import * as T from 'three'
import { Batch } from './venue-batch.js'
import { band, graphite, silver, steel, teal, venueSections, white } from './venue-finish.js'
import { grandstands } from './venue-stands.js'
import { pitComplex } from './venue-pits.js'

function bridge({ body, detail, signs }, lamps) {
  const z = -8
  const black = 0x111a20
  body.box(-0.94, 7.61, z, 31.52, 2.45, 1.67, black)
  for (const x of [-15.93, 14.05]) {
    body.box(x, 0.68, z, 1.44, 1.42, 2.02, silver)
    for (const t of [-0.64, 0.64]) {
      const post = z + t
      body.box(x, 3.92, post, 0.64, 6.41, 0.43, graphite)
      body.beam([x, 3.68, post], [x - Math.sign(x) * 2.62, 6.61, post], 0.44, graphite)
      body.box(x, 2.73, post, 0.7, 0.46, 0.49, teal)
    }
    for (let i = 0; i < 7; i++) {
      const side = i % 2 ? -0.64 : 0.64
      detail.beam([x, 1.38 + 0.76 * i, z + side], [x, 2.14 + 0.76 * i, z - side], 0.21, steel)
    }
  }
  for (const side of [-1, 1]) {
    const l = -0.94 - 15.76 * side,
      r = -0.94 + 15.76 * side,
      face = z + 0.859 * side
    signs.quad([l, 6.41, face], [r, 6.41, face], [r, 8.82, face], [l, 8.82, face], 0xffffff, band(0))
    body.box(-0.94, 6.41, face, 31.54, 0.113, 0.15, teal)
    body.box(-0.94, 8.83, face, 31.54, 0.085, 0.14, silver)
    for (let n = -14; n <= 14; n += 2) {
      const a = -0.94 + n
      detail.box(a, 9.38, z + 0.53 * side, 0.053, 1.06, 0.053, silver)
      if (n % 4 === 0) {
        detail.box(a, 9.13, z + 0.71 * side, 0.82, 0.37, 0.26, graphite)
        detail.box(a, 9.13, z + 0.848 * side, 0.74, 0.31, 0.055, white)
      }
    }
    for (const y of [9.41, 9.89]) detail.box(-0.94, y, z + 0.53 * side, 28, 0.058, 0.065, silver)
  }
  // A smaller angled repeater on the pit-wall support is visible below
  // the halo from the second row. Both arrays share each lamp material.
  const panel = (u, y, d = 0) => [14.11 + u * 0.8 - d * 0.6, y, -6.94 + u * 0.6 + d * 0.8]
  body.beam(panel(-1.11, 2.34), panel(1.11, 2.34), 0.72, black, 0.21)
  detail.beam(panel(-1.11, 2.72), panel(1.11, 2.72), 0.063, graphite, 0.34)
  for (let i = 0; i < lamps.length; i++) {
    const center = (i - 2) * 0.432
    const p = (r, j) =>
      panel(center + r * Math.cos((j * Math.PI) / 8), 2.34 + r * Math.sin((j * Math.PI) / 8), 0.126)
    for (let k = 0; k < 16; k++) {
      detail.quad(p(0.197, k), p(0.197, k + 1), p(0.156, k + 1), p(0.156, k), steel)
      lamps[i].quad(p(0.156, k), p(0.156, k + 1), p(0, k + 1), p(0, k), 0xffffff)
    }
  }
  // Centre the five columns on the bridge so the driver on pole can
  // see the far lamp even through the narrow portrait cockpit field of view.
  body.box(-0.94, 5.55, z - 0.44, 4.75, 1.71, 0.66, graphite)
  for (let i = 0; i < lamps.length; i++) {
    const x = -0.94 + (i - 2) * 0.934
    body.box(x, 5.55, z - 0.04, 0.892, 1.6, 0.24, 0x0b0d11)
    for (const y of [5.15, 5.85]) {
      const p = (radius, j, d) => [
        x + radius * Math.cos((j * Math.PI) / 10),
        y + radius * Math.sin((j * Math.PI) / 10),
        z - 0.44 + d,
      ]
      for (let j = 0; j < 20; j++) {
        detail.quad(p(0.339, j, 0.52), p(0.339, j + 1, 0.52), p(0.298, j + 1, 0.59), p(0.298, j, 0.59), steel)
        if (j < 10)
          detail.quad(
            p(0.339, j, 0.52),
            p(0.339, j + 1, 0.52),
            p(0.339, j + 1, 0.817),
            p(0.339, j, 0.817),
            black,
          )
        lamps[i].quad(
          p(0.298, j, 0.591),
          p(0.298, j + 1, 0.591),
          p(0.249, j + 1, 0.591),
          p(0.249, j, 0.591),
          0xc3c3c3,
        )
        lamps[i].quad(
          p(0.249, j, 0.591),
          p(0.249, j + 1, 0.591),
          p(0, j + 1, 0.591),
          p(0, j, 0.591),
          0xffffff,
        )
      }
    }
  }
}

export function addVenue(scene, crowd, staff, drivers) {
  // The same eleven garages can carry event-neutral signs without a driver roster.
  const teams = drivers
    ? drivers.filter((_, i) => i % 2 === 0)
    : Array.from({ length: 11 }, () => ({ team: 'Sepang', color: '#007f79' }))
  let seed = 0x59a76f
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const section = venueSections(scene, crowd, staff, random, teams, drivers)
  grandstands(section)
  pitComplex(section, teams.length)
  const lamps = Array.from({ length: 5 }, () => new Batch())
  section('Starting gantry', (b) => bridge(b, lamps))
  const off = 0x390a08
  const lights = lamps.map((batch, i) => {
    const material = new T.MeshBasicMaterial({
      vertexColors: true,
      color: off,
      side: T.DoubleSide,
      toneMapped: false,
    })
    const mesh = batch.build(scene, material, false)
    mesh.name = 'Start light ' + (i + 1)
    return material.color
  })
  return {
    setLights(count) {
      lights.forEach((c, i) => (i < count ? c.setRGB(1.24, 0.004, 0.002) : c.setHex(off)))
    },
  }
}
