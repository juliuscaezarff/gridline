import { LENGTH, sample, wrap } from './track.js'

// Minimise bends in the path while keeping a margin at both road edges. Fit
// the long arcs first, then the tighter ones. The result is also the line of
// rubber on the tarmac and the reference for computer drivers.
const count = Math.ceil(LENGTH / 3),
  step = LENGTH / count
const nodes = Array.from({ length: count }, (_, i) => {
  const p = sample(i * step)
  return { ...p, cx: p.x, cz: p.z, dx: Math.cos(p.angle), dz: Math.sin(p.angle), d: 0 }
})
const get = (i) => nodes[(i + count) % count]
export function arc(a, b, c) {
  const ux = b.x - a.x,
    uz = b.z - a.z,
    vx = c.x - b.x,
    vz = c.z - b.z
  const lengthA = Math.sqrt(ux * ux + uz * uz),
    lengthB = Math.sqrt(vx * vx + vz * vz)
  return (2 * (ux * vz - uz * vx)) / (lengthA * lengthB * Math.sqrt((ux + vx) ** 2 + (uz + vz) ** 2))
}
const curvature = new Float64Array(count)
const cap = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
// Equalise geometric curvature on successive segments. Variable distances
// between nodes matter most when the racing line takes a longer approach
// than the centreline and clips a very tight apex.
for (const w of [9, 5, 3, 2, 1]) {
  for (let pass = 0; pass < 51; pass++) {
    for (let i = 0; i < count; i++) curvature[i] = arc(get(i - w), nodes[i], get(i + w))
    for (let i = 0; i < count; i++) {
      const n = nodes[i],
        a = get(i - w),
        b = get(i + w)
      const target = (curvature[(i + count - w) % count] + curvature[(i + w) % count]) * 0.5
      const err = curvature[i] - target
      const len2 = Math.min((a.x - n.x) ** 2 + (a.z - n.z) ** 2, (b.x - n.x) ** 2 + (b.z - n.z) ** 2)
      const limit = n.width - 1.56
      n.d = cap(n.d * 0.9996 + err * len2 * 0.182, -limit, limit)
      n.x = n.cx + n.dx * n.d
      n.z = n.cz + n.dz * n.d
    }
  }
}
export function racingLine(s) {
  const k = wrap(s) / step,
    i = Math.floor(k)
  const a = get(i),
    b = get(i + 1)
  return a.d + (b.d - a.d) * (k - i)
}
