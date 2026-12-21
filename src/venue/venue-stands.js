import { band, graphite, rail, silver, steel, steward, upright, watcher, white } from './venue-finish.js'

// The two banks follow independent straights, tapering towards the final
// corner. Depth is measured from the seating lip towards the central mall.
const start = -135,
  end = 435,
  count = 28
const span = (end - start) / count
const back = (z) => -157 + (z + 211) * 0.099
const mainBank = (d, h, z) => [-19.6 - d, h, z]
const rearBank = (d, h, z) => [back(z) + 22 + d, h, z]
const enamel = 0x294149,
  light = 0xededda,
  dark = 0x263238
const green = [0x379467, 0x92b760, 0xe6efdd, 0x1a8668]

function tier(section, point, from, to, bay, rows, depth, base, rise) {
  const { body, detail, random } = section
  const pitch = 0.81
  const seat = green[(bay + (base > 7 ? 2 : 0)) % 4]
  for (let row = 0; row < rows; row++) {
    const d = depth + pitch * row
    const y = base + rise * row
    body.quad(
      point(d, y, from),
      point(d, y, to),
      point(d + pitch, y, to),
      point(d + pitch, y, from),
      row % 4 ? 0x58756b : 0x8c928e,
    )
    body.quad(point(d, y - rise, from), point(d, y - rise, to), point(d, y, to), point(d, y, from), seat)
    // Stagger the two groups of fans on each side of the access stairs.
    for (const left of [true, false]) {
      const middle = (from + to) / 2
      const a = left ? from + 0.55 : middle + 0.69,
        b = left ? middle - 0.69 : to - 0.55
      if (random() < (base > 7 ? 0.075 : 0.028)) continue
      watcher(
        section,
        point(d + 0.38, y, a),
        point(d + 0.38, y, b),
        1.06 + random() * 0.13,
        base > 7 ? 0.83 : 1.08,
      )
    }
    for (const t of [from, to]) {
      if (Math.abs(t - start) > 0.01 && Math.abs(t - end) > 0.01 && Math.abs(t - 553) > 0.01) continue
      body.quad(
        point(d, y, t),
        point(d + pitch, y, t),
        point(d + pitch, base - rise, t),
        point(d, base - rise, t),
        0x9b9d99,
      )
    }
  }
  for (const t of [from + 0.43, (from + to) * 0.5, to - 0.43]) {
    const top = point(depth + pitch * rows, base + rise * rows + 0.82, t)
    detail.beam(point(depth, base + 0.82, t), top, 0.066, white)
    for (let j = 0; j <= rows; j += 4) {
      const d = depth + j * pitch,
        y = base + rise * j
      upright(detail, point(d, y - 0.13, t), 0.98, 0.079, silver)
    }
  }
}

function canopy(section, point, from, to) {
  const { body, canvas, detail } = section
  const interval = to - from
  // A ribbed tensile leaf. Three smaller scallops divide the leading edge
  // of each vaulted bay. The fabric draws tight at the steel fork tips.
  const leaf = (u, t) => {
    const scallop = Math.abs(Math.sin(u * 3 * Math.PI))
    const bow = Math.sin(Math.PI * u)
    const lip = -1.66 + scallop ** 0.67 * 1.28
    const d = lip + (21.65 - lip) * t
    const h =
      20.18 + bow * 2.59 * (1 - 0.25 * t) + 1.74 * Math.sin(t * Math.PI) - 0.81 * scallop * (1 - t) ** 4
    return point(d, h, from + interval * u)
  }
  const lower = (p, h) => [p[0], p[1] - h, p[2]]
  const ribs = [0, 0.11, 0.32, 0.53, 0.74, 1]
  for (let i = 0; i < 12; i++) {
    const u = i / 12,
      v = (i + 1) / 12
    for (let j = 1; j < ribs.length; j++) {
      const a = ribs[j - 1],
        b = ribs[j]
      canvas.quad(leaf(u, a), leaf(v, a), leaf(v, b), leaf(u, b), i % 3 ? 0xf1eddb : 0xe9e5d5, [u, a, v, b])
      const thickness = j === 1 ? 0.2 : j % 2 ? 0.28 : 0.11
      rail(
        detail,
        lower(leaf(u, a), thickness * 0.45),
        lower(leaf(v, a), thickness * 0.45),
        thickness,
        j % 2 ? enamel : steel,
      )
      if (j === 1 || j === 3) {
        const p = (k, t) => lower(leaf(k, t), thickness)
        detail.quad(p(u, a), p(v, a), p(v, a + 0.009), p(u, a + 0.009), enamel)
      }
    }
  }
  for (const u of [0, 1 / 3, 2 / 3, ...(to > end - 0.01 ? [1] : [])]) {
    for (let j = 1; j < ribs.length; j++) {
      const a = ribs[j - 1],
        b = ribs[j]
      const p = leaf(u, a),
        q = leaf(u, b)
      const thickness = (t) => (u === 0 || u === 1 ? 0.23 + 1.27 * Math.sin(t * 2.14) : 0.22)
      body.quad(p, q, lower(q, thickness(b)), lower(p, thickness(a)), dark)
      if (u === 0) detail.beam(lower(p, thickness(a)), lower(q, thickness(b)), 0.14, silver, 0.43)
    }
    for (const side of [-1, 1]) {
      if (u === 0 && side < 0) continue
      if (u === 1 && side > 0) continue
      const a = leaf(u, 0.15)
      const b = leaf(u + side * 0.145, 0.012)
      detail.quad(a, b, lower(b, 0.18), lower(a, 0.69), enamel)
    }
    detail.beam(leaf(u, 0), leaf(u, 0.11), 0.12, dark)
  }
  if (to > end - 0.01) body.beam(point(15.55, 13, to), point(15.55, 28.14, to), 0.51, enamel)
  const spine = point(15.55, 19.21, from)
  body.beam(point(15.55, 14.1, from), spine, 1.18, graphite)
  for (const dir of [-1, 1]) {
    const t = from + interval * 0.37 * dir
    if (t < start || t > end) continue
    body.beam(spine, point(15.55, 23.34, t), 0.36, enamel)
  }
  const tip = point(15.55, 28.14, from)
  body.beam(spine, tip, 0.26, enamel)
  body.beam(tip, leaf(0.5, 0.56), 0.19, enamel)
  body.beam(leaf(0.5, 0.56), point(15.55, 28.14, to), 0.19, enamel)
  detail.beam(tip, leaf(0, 0.13), 0.097, enamel)
  detail.beam(tip, leaf(0, 1), 0.097, enamel)
  detail.beam(tip, leaf(1, 0.74), 0.065, steel)
  // A pair of lights hang just below the leading support.
  detail.beam(leaf(0, 0.12), lower(leaf(0, 0.12), 0.82), 0.1, steel)
  const [x, y, z] = lower(leaf(0, 0.12), 0.9)
  detail.box(x, y, z, 0.62, 0.31, 1.04, graphite)
  detail.box(x, y - 0.16, z, 0.48, 0.065, 0.96, light)
}

function bank(section, point, first, last) {
  const { body, detail, signs } = section
  const main = point === mainBank
  for (let j = first; j < last; j++) {
    const a = start + j * span,
      b = a + span
    const wall = (d, y, h, col) =>
      body.quad(point(d, y, a), point(d, y, b), point(d, h, b), point(d, h, a), col)
    const deck = (d, t, h, col) =>
      body.quad(point(d, h, a), point(d, h, b), point(t, h, b), point(t, h, a), col)
    const bar = (d, h, size, col) => rail(detail, point(d, h, a), point(d, h, b), size, col)
    const banner = (d, y, h, row) => {
      const [l, r] = main ? [b, a] : [a, b]
      signs.quad(point(d, y, l), point(d, y, r), point(d, h, r), point(d, h, l), white, band(row))
    }
    wall(0, -0.15, 2.31, 0xc8cac7)
    wall(10, 0, 8.21, 0x586361)
    deck(-0.24, 0.16, 2.32, white)
    wall(18.91, -0.18, 16.6, steel)
    deck(9.88, 10, 7.64, silver)
    deck(18.69, 18.91, 16.2, silver)
    for (const t of [a, b]) {
      if (Math.abs(t - start) > 0.01 && Math.abs(t - end) > 0.01) continue
      body.quad(point(0, -0.17, t), point(10, -0.17, t), point(10, 2.03, t), point(0, 2.03, t), steel)
      body.quad(point(10, 0, t), point(18.91, 0, t), point(18.91, 8.95, t), point(10, 8.95, t), graphite)
    }
    tier(section, point, a, b, j, 12, 0.14, 2.39, 0.477)
    deck(4.85, 19.23, 8.53, dark)
    wall(4.85, 8.41, 9.42, 0xd7dad6)
    deck(4.85, 19.23, 9.45, 0xbfc8c8)
    for (const t of [a, b - 0.85]) {
      body.beam(point(12, 2, t), point(12, 12.4, t), 0.71, silver)
      body.beam(point(12, 5.6, t), point(5.3, 8.74, t), 0.42, steel)
    }
    tier(section, point, a, b, j, 14, 7.38, 9.98, 0.477)
    canopy(section, point, a, b)
    for (const h of [2.92, 3.43]) bar(-0.12, h, 0.069, steel)
    for (const h of [10.06, 10.51, 16.48]) bar(h > 11 ? 18.93 : 4.92, h, 0.082, steel)
    for (let n = 0; n < 8; n++) {
      const t = a + (n * span) / 8
      upright(detail, point(-0.12, 2.27, t), 1.16, 0.05, silver)
      upright(detail, point(4.92, 9.22, t), 1.33, 0.061, steel)
    }
    banner(4.78, 8.76, 10.25, j % 7 === 2 ? 4 : j % 4 === 3 ? 2 : 1)
    if (j % 4 === 1 || j % 4 === 3) banner(-0.07, 0.62, 2.16, j % 4 === 1 ? 2 : 4)
    bar(4.79, 8.69, 0.17, graphite)
    if (j % 3 === 1) steward(section, point(-1, 0, b - 6)[0], 0, b - 6, 6, main ? -0.81 : 0.9)
  }
}

// The curved southern bank and circular press deck share a single tapered
// core. Its crown is a radial blossom with individually tensioned petals.
function hibiscus(section) {
  const { body, detail, canvas, glazing, signs } = section
  const x = -39.3,
    z = 553
  const polar = (a, r, y, scale = 1) => [x + Math.sin(a) * r, y, z + Math.cos(a) * r * scale]
  const shell = (batch, a, b, r, s, h, k, col, uv) =>
    batch.quad(polar(a, r, h), polar(b, r, h), polar(b, s, k), polar(a, s, k), col, uv)
  for (let j = 0; j < 48; j++) {
    const a = (Math.PI * j) / 24,
      b = (Math.PI * (j + 1)) / 24
    shell(body, a, b, 5.7, 5.7, -0.14, 8.63, graphite)
    shell(body, a, b, 9.14, 9.14, 8.63, 9.51, white)
    shell(body, a, b, 5.64, 9.14, 8.63, 8.63, steel)
    shell(glazing, a, b, 7.45, 7.45, 9.45, 13.37, white, [(j % 6) / 6, 0, ((j % 6) + 1) / 6, 1])
    shell(body, a, b, 8.42, 8.42, 13.36, 13.97, white)
    shell(body, a, b, 8.42, 3.3, 13.97, 13.97, steel)
    shell(body, a, b, 3.54, 3.54, 13.86, 19.72, graphite)
    shell(body, a, b, 2.17, 0.48, 20.44, 32.45, steel)
    if (j % 3 === 0) body.beam(polar(a, 6.3, 14), polar(a, 2.6, 20.54), 0.41, steel)
    if (j % 6 === 0) {
      const pos = (angle, h) => polar(angle, 9.23, h)
      for (let k = 0; k < 6; k++) {
        const u = a + (b - a) * k,
          v = u + b - a
        const [, v0, , v1] = band(1)
        signs.quad(pos(u, 8.58), pos(v, 8.58), pos(v, 9.56), pos(u, 9.56), white, [
          k / 6,
          v0,
          (k + 1) / 6,
          v1,
        ])
      }
    }
  }
  for (let j = -8; j < 8; j++) {
    const a = (j * Math.PI) / 16,
      b = ((j + 1) * Math.PI) / 16
    shell(body, a, b, 19.6, 19.6, -0.8, 2.39, silver)
    shell(body, a, b, 19.71, 19.71, 2.33, 2.44, white)
    shell(detail, a, b, 19.64, 19.64, 2.94, 3.01, steel)
    shell(detail, a, b, 19.64, 19.64, 3.41, 3.48, steel)
    upright(detail, polar(a, 19.64, 2.36), 1.12, 0.11, silver)
    const [, v, , w] = band(j < -4 || j >= 4 ? 1 : 4)
    const u = ((j + 8) % 4) / 4
    shell(signs, a, b, 19.69, 19.69, 0.48, 2.1, white, [u, v, u + 0.25, w])
    for (let i = 0; i < 12; i++) {
      const r = 19.6 - i * 0.81,
        y = 2.39 + i * 0.477
      shell(body, a, b, r, r - 0.81, y, y, green[((i % 2) + Math.abs(j)) % 4])
      if (i > 0) shell(body, a, b, r, r, y - 0.478, y, 0x718173)
      watcher(section, polar(a, r - 0.35, y), polar(b, r - 0.35, y), 1.14, 0.9)
    }
    if (j % 3 === 0) detail.beam(polar(a, 19.76, 3.38), polar(a, 9.98, 9.08), 0.105, silver)
  }
  for (let j = 0; j < 18; j++) {
    const flower = (f, t) => {
      const a = ((j + f) * Math.PI) / 9
      const arch = Math.sin(f * Math.PI)
      const r = 2 + 19.64 * t - 1.16 * arch * t ** 4
      const h = 21.42 + 3.34 * (1 - t) ** 3 + arch * 1.87 * t - 0.77 * Math.sin(Math.PI * t)
      return polar(a, r, h, 1.27)
    }
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 5; k++) {
        const u = i / 4,
          v = (i + 1) / 4,
          t = k / 5,
          q = (k + 1) / 5
        canvas.quad(flower(u, t), flower(v, t), flower(v, q), flower(u, q), 0xfcf4de, [u, t, v, q])
        if (k === 4) rail(detail, flower(u, 1), flower(v, 1), 0.22, steel)
        if (i === 0) body.beam(flower(0, t), flower(0, q), 0.26, graphite, 0.4)
      }
    body.beam(polar(0, 0, 32.36), flower(0, 0.9), 0.084, steel)
    body.beam(polar((j * Math.PI) / 9, 3.28, 14.42), flower(0, 0.53), 0.42, dark)
  }
  body.beam([x, 13, z], [x, 39.31, z], 0.66, steel)
  detail.box(x, 39.5, z, 0.4, 0.35, 0.4, 0xe62423)
}

function mall(section) {
  const { body, detail, signs } = section
  const ground = (a, b, p, q, col, h = 0) =>
    body.quad([p(a), h, a], [p(b), h, b], [q(b), h, b], [q(a), h, a], col)
  ground(
    -157,
    553,
    () => -15.03,
    (z) => back(z) + 18.91,
    0x73777a,
  )
  ground(
    -146,
    545,
    () => -15.18,
    () => -17.38,
    0x8ca252,
    0.026,
  )
  ground(
    -146,
    545,
    (z) => back(z) + 19,
    (z) => back(z) + 20.6,
    0x809857,
    0.026,
  )
  for (const side of [mainBank, rearBank]) {
    for (let i = 0; i < 6; i++) {
      const a = end + (i * (553 - end)) / 6,
        b = end + ((i + 1) * (553 - end)) / 6
      body.quad(side(0, -0.03, a), side(0, -0.03, b), side(0, 2.33, b), side(0, 2.33, a), silver)
      const [l, r] = side === mainBank ? [b, a] : [a, b]
      if (i % 2 === 1)
        signs.quad(
          side(-0.064, 0.49, l),
          side(-0.064, 0.49, r),
          side(-0.064, 2.02, r),
          side(-0.064, 2.02, l),
          white,
          band(i === 3 ? 4 : 1),
        )
      for (const y of [2.96, 3.44]) rail(detail, side(-0.08, y, a), side(-0.08, y, b), 0.07, steel)
      for (let j = 0; j < 7; j++)
        upright(detail, side(-0.08, 2.31, a + (j * (b - a)) / 7), 1.17, 0.079, silver)
      tier(section, side, a, b, i, 12, 0.16, 2.39, 0.477)
      body.quad(side(10, 0, a), side(10, 0, b), side(10, 8.02, b), side(10, 8.02, a), steel)
    }
  }
}

export function grandstands(section) {
  section('Sepang concourse', mall)
  for (let i = 0; i < count; i += 14) {
    section('Main grandstand ' + i, (b) => bank(b, mainBank, i, i + 14))
    section('Back straight ' + i, (b) => bank(b, rearBank, i, i + 14))
  }
  section('Hibiscus tower', hibiscus)
}
