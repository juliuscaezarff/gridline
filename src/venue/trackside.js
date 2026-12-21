import * as T from 'three'
import { locate, sample } from '../circuits/sepang/track.js'

const point = (s, d, h) => {
  const { x, y, z } = locate(s, d, h)
  return [x, y, z]
}
const profile = [
  [0, 0.074],
  [0.032, 0.023],
  [0.064, 0.002],
  [0.096, 0.007],
  [0.147, 0.072],
  [0.174, 0.072],
  [0.223, 0.005],
  [0.263, 0.003],
  [0.298, 0.031],
  [0.32, 0.074],
]
// The folded sections catch the sky and track at different angles. The
// innermost crest touches the same limit as the physical barrier.
export function guardrail(steel, s, e, side, covered, bound) {
  const key = side < 0 ? 'left' : 'right'
  const x = side * (bound ? bound(s) : sample(s)[key]),
    y = side * (bound ? bound(e) : sample(e)[key])
  const wall = (low, high, near, far, shade) => {
    const a = x + near * side,
      b = x + far * side
    steel.quad(
      point(s, a, low),
      point(e, y + side * near, low),
      point(e, y + side * far, high),
      point(s, b, high),
      shade,
      [s / 8, low / 0.96, e / 8, high / 0.96],
    )
  }
  if (covered || Math.min(Math.abs(x), Math.abs(y)) > 19) wall(0, 0.96, 0.065, 0.065, 0xaaaeb2)
  else
    for (let j = 0; j < 3; j++) {
      for (let i = 1; i < profile.length; i++) {
        const [low, near] = profile[i - 1],
          [high, far] = profile[i]
        wall(low + 0.32 * j, high + 0.32 * j, near, far, i === 5 ? 0xc2c6cc : 0xffffff)
      }
    }
  wall(0.96, 0.974, 0.074, 0.2, 0xc6c8ca)
  wall(0.974, 0.93, 0.2, 0.24, 0x969b9e)
}

export function galvanised(paint) {
  let seed = 66340
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  const rail = paint(2048, 256, (c, w, h) => {
    c.fillStyle = '#babfc2'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 19000; i++) {
      c.fillStyle = i % 3 ? '#2429380c' : '#f0f5fa13'
      c.fillRect(random() * w, random() * h, random() ** 4 * 110 + 1, random() * 2 + 1)
    }
    for (let row = 0; row < 3; row++) {
      const top = (h * row) / 3
      const gradient = c.createLinearGradient(0, top, 0, top + h / 3)
      for (const [i, col] of [
        [0, '#0f141a97'],
        [0.16, '#ffffff0a'],
        [0.51, '#171d258b'],
        [0.76, '#fafbfe3a'],
        [1, '#1217209b'],
      ])
        gradient.addColorStop(i, col)
      c.fillStyle = gradient
      c.fillRect(0, top, w, h / 3)
      for (let j = 0; j < 4; j++) {
        for (const dx of j % 2 ? [-25, -9, 8, 26] : [-5, 5]) {
          const x = j * 512 + dx + 49,
            y = top + h / 6
          const g = c.createRadialGradient(x - 1.5, y - 2, 0.05, x, y, 4.6)
          g.addColorStop(0, '#fafcfe')
          g.addColorStop(0.45, '#869097')
          g.addColorStop(0.66, '#31323a')
          g.addColorStop(1, '#54575a')
          c.fillStyle = g
          c.beginPath()
          c.arc(x, y, 4.8, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
    for (let i = 0; i < 2; i++) {
      c.fillStyle = '#202734d4'
      c.fillRect(41 + i * 1024, 0, 3, h)
      c.fillStyle = '#ffffffc4'
      c.fillRect(44 + i * 1024, 0, 1, h)
    }
    // Abrasion from grazing wheels, at tyre height.
    for (let i = 0; i < 95; i++) {
      c.fillStyle = i % 3 ? '#191f2827' : '#35424d1c'
      c.fillRect(890 + random() * 340, 142 + random() * 14, random() * 450, 1 + random())
    }
    const base = c.createLinearGradient(0, 175, 0, 256)
    base.addColorStop(0, '#14151e00')
    base.addColorStop(1, '#161921dd')
    c.fillStyle = base
    c.fillRect(0, 175, w, h - 175)
  })
  return new T.MeshStandardMaterial({
    map: rail,
    side: T.DoubleSide,
    vertexColors: true,
    metalness: 0.47,
    roughness: 0.46,
  })
}

export function catchFence(fence, posts, s, e, side, bound) {
  const key = side < 0 ? 'left' : 'right'
  const v = (a, x, h) => point(a, ((bound ? bound(a) : sample(a)[key]) + x) * side, h)
  fence.quad(v(s, 0.2, 0.92), v(e, 0.2, 0.92), v(e, 0.2, 3.32), v(s, 0.2, 3.32), 0xffffff, [
    s / 4,
    0,
    e / 4,
    1,
  ])
  fence.quad(v(s, 0.2, 3.32), v(e, 0.2, 3.32), v(e, -0.17, 3.86), v(s, -0.17, 3.86), 0x9babb6, [
    s / 4,
    0.02,
    e / 4,
    0.3,
  ])
  if (s % 4 === 0) {
    posts.beam(v(s, 0.24, 0.25), v(s, 0.24, 3.36), 0.087, 0x525e67, 0.115)
    posts.beam(v(s, 0.24, 3.32), v(s, -0.13, 3.88), 0.074, 0x5c676d, 0.082)
    posts.beam(v(s, 0.24, 1.8), v(s, 0.53, 0.83), 0.04, 0x434950)
  }
}

export function kerb(lines, s, e, side, inside) {
  const top = inside ? 0.068 : 0.041
  const v = (a, x, h) => point(a, (sample(a).width + (x - 5.8) * 1.18) * side, h)
  for (let j = 0; j < 2; j++) {
    const a = s + (e - s) * j * 0.5,
      b = s + (e - s) * (j + 1) * 0.5
    const rear = top + (inside ? 0.022 : 0.004)
    const shade = s % 4 === 0 ? 0xfffdfa : 0xd71523
    lines.quad(v(a, 5.81, 0.011), v(b, 5.81, 0.011), v(b, 6.02, 0.042), v(a, 6.02, 0.041), shade)
    lines.quad(v(a, 6.02, 0.041), v(b, 6.02, 0.042), v(b, 6.72, rear), v(a, 6.72, top), shade)
    lines.quad(v(a, 6.72, top), v(b, 6.72, rear), v(b, 6.97, 0.029), v(a, 6.97, 0.029), 0x827a70)
    if (inside) lines.quad(v(b, 6.02, 0.042), v(b, 6.72, rear), v(b, 6.72, top), v(b, 6.02, 0.038), 0x62554e)
  }
}
