import * as T from 'three'
import { locate, sample } from '../circuits/sepang/track.js'
import { graphite, white, silver, steel, teal } from './venue-finish.js'

// Satellite viewing areas outside the runoffs. Distances measure along the
// tangent to each corner so the stairways and seats have regular dimensions.
export const terraces = [
  // station, side, sections, rows, roof profile
  [341, -1, 12, 20, 2],
  [833, -1, 16, 11, 0],
  [1302, -1, 12, 20, 1],
  [1750, 1, 8, 13, 0],
  [2293, -1, 14, 15, 1],
  [2396, -1, 8, 14, 1],
  [2895, 1, 8, 10, 0],
  [3239, -1, 10, 14, 2],
  [3895, -1, 11, 16, 1],
  [4888, 1, 12, 17, 2],
].map(([s, side, bays, rows, roof]) => {
  const road = sample(s)
  const centre = locate(s, side * (7 + (side < 0 ? road.left : road.right)))
  const rx = Math.cos(road.angle),
    rz = Math.sin(road.angle)
  return { ...centre, rx, rz, half: bays * 4.45, depth: rows * 0.79, side, rows, roof, bays }
})

// Flatten the earth underneath each grandstand and reserve clear sightlines
// through the trees. Use the oriented rectangle, including its end walkways.
export function terraceAt(x, z, extra) {
  return terraces.find((p) => {
    const u = x - p.x,
      v = z - p.z
    if (Math.abs(u) > 113 || Math.abs(v) > 113) return false
    const d = p.side * (u * p.rx + v * p.rz)
    return d > -extra && d < p.depth + extra && Math.abs(u * p.rz - v * p.rx) < p.half + extra
  })
}

export function grandstand(site, batches, rng) {
  const { x, y, z, rx, rz, side, half, rows, depth, bays, roof } = site
  const { structure: body, fans, flags, roofing } = batches
  const p = (along, d, h) => [x + rx * d * side + rz * along, y + h, z + rz * d * side - rx * along]
  const step = (2 * half) / bays,
    outer = 1.42 + rows * 0.49
  const shell = roof === 2 ? 0xe8e2cf : 0xe4f1f3
  const top = outer + 4.8
  const tent = (u, d, t) => {
    const ridge = (roof === 2 ? 3.1 : 1.2) * Math.sin(Math.PI * t)
    const arc = roof === 2 ? Math.sin((Math.PI * d) / depth) * 0.43 : 0
    return p(u, d, top + ridge + arc - (1.34 * d) / depth)
  }
  const seats = [0x6aa1a3, 0x2a7978, 0x9fafb4, 0x53798d, 0x1d4756]
  const colour = seats[Math.floor(rng() * seats.length)]
  for (let k = 0; k < bays; k++) {
    const a = step * k - half,
      b = a + step
    body.quad(p(a, 0, -6), p(b, 0, -6), p(b, 0, 1.42), p(a, 0, 1.42), teal)
    body.quad(p(a, depth, -6), p(b, depth, -6), p(b, depth, outer + 0.3), p(a, depth, outer + 0.3), steel)
    for (let row = 0; row < rows; row++) {
      const h = 1.42 + row * 0.49,
        d = row * 0.79
      body.quad(p(a, d, h), p(b, d, h), p(b, d + 0.79, h), p(a, d + 0.79, h), colour)
      body.quad(
        p(a, d + 0.79, h),
        p(b, d + 0.79, h),
        p(b, d + 0.79, h + 0.49),
        p(a, d + 0.79, h + 0.49),
        graphite,
      )
      const v = Math.floor(rng() * 4) * 0.25,
        u = rng()
      const h2 = h + 1.12 + 0.16 * rng()
      const tint = new T.Color(white).multiplyScalar((roof ? 0.74 : 0.83) + 0.29 * rng())
      const m = k % 2 === 0 ? 0.74 : 0.12,
        n = k % 2 === 0 ? 0.12 : 0.74
      fans.quad(
        p(a + m, d + 0.3, h),
        p(b - n, d + 0.3, h),
        p(b - n, d + 0.3, h2),
        p(a + m, d + 0.3, h2),
        tint,
        [u, v + 0.012, u + 0.94, v + 0.188],
      )
    }
    body.beam(p(a, 0, 2.54), p(b, 0, 2.54), 0.059, white)
    body.beam(p(a, depth, outer + 1), p(b, depth, outer + 1), 0.09, white)
    if (roof) {
      // Each pair of sections sits below its own stretched fabric span.
      for (let i = 0; i < 4; i++) {
        const l = a + (i * step) / 4,
          r = l + step / 4,
          ta = (k % 2) * 0.5 + i / 8,
          tb = ta + 0.125
        for (let j = 0; j < 3; j++) {
          const d = -2 + ((depth + 3) * j) / 3,
            e = d + (depth + 3) / 3
          roofing.quad(tent(l, d, ta), tent(r, d, tb), tent(r, e, tb), tent(l, e, ta), shell)
        }
        const front = tent(l, -2, ta),
          end = tent(r, -2, tb)
        body.beam(front, end, 0.125, silver)
        body.quad(
          front,
          end,
          [end[0], end[1] - 0.34, end[2]],
          [front[0], front[1] - 0.34, front[2]],
          roof === 2 ? teal : graphite,
        )
      }
    }
    if (k % 2 === 0) {
      body.beam(p(a, 0, 1.24), p(a, 0, 2.61), 0.082, silver)
      body.beam(p(a, 0, 2.45), p(a, depth, outer + 1), 0.078, white)
      for (let i = 0; i < rows; i += 4)
        body.beam(p(a, i * 0.79, 1.42 + i * 0.49), p(a, i * 0.79, 2.49 + i * 0.49), 0.073, silver)
      if (roof) {
        for (const d of [1, depth - 0.2])
          body.beam(p(a, d, -4), p(a, d, top + 1.61 - d / depth), 0.236, steel)
        body.beam(p(a, 1, top + 1.5), p(a, depth - 0.2, top - 1.32), 0.118, steel)
        body.beam(p(a, depth - 0.25, top - 2.79), p(a, 1, top - 0.5), 0.106, steel)
        body.beam(p(a, 1, top - 2.29), p(a, 5, top - 0.8), 0.142, steel)
        body.beam(p(a, -2, top), p(a, depth + 1, top - 1.47), 0.18, graphite)
      }
    }
    if (k % 3 === 1) {
      const mast = roof ? top + 3.7 : outer + 5.5
      const d = depth + 0.75
      body.beam(p(a, d, -3), p(a, d, mast), 0.09, white)
      const at = (t, h) =>
        p(
          a + t * 3.6,
          d + 0.27 * Math.sin(t * 7 + half) * t,
          mast - h - 0.54 * t + 0.13 * Math.sin(t * 7 + half) * t,
        )
      for (let j = 0; j < 10; j++)
        flags.quad(at(j / 10, 1.8), at((j + 1) / 10, 1.8), at((j + 1) / 10, 0), at(j / 10, 0), white, [
          j / 10,
          0,
          (j + 1) / 10,
          1,
        ])
    }
  }
  for (const a of [-half, half]) {
    body.quad(p(a, 0, -5), p(a, depth, -5), p(a, depth, outer), p(a, 0, 1.45), silver)
    body.beam(p(a, 0, 2.45), p(a, depth, outer + 1), 0.132, steel)
    body.beam(p(a, 0, 1.33), p(a, depth, outer - 0.08), 0.216, graphite)
    if (roof) {
      body.beam(p(a, 1, -3), p(a, 1, top), 0.22, steel)
      body.beam(p(a, depth, -3), p(a, depth, top - 1.3), 0.24, steel)
    }
  }
}
