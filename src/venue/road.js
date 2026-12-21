import * as T from 'three'
import { mergeLane, outerEdge, divided } from '../circuits/sepang/pitlane.js'
import { pitBlend, pitDividers } from './pit-apron.js'
import { roadSurface, weathered, verge } from './surfaces.js'
import { catchFence, guardrail, galvanised, kerb } from './trackside.js'
import { Batch } from './venue-batch.js'
import { LENGTH, TURNS, locate, sample } from '../circuits/sepang/track.js'
const vec = (s, d, h = 0) => {
  const p = locate(s, d, h)
  return [p.x, p.y, p.z]
}
const white = 0xffffff
export function paint(w, h, draw) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  draw(el.getContext('2d'), w, h)
  const t = new T.CanvasTexture(el)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = t.wrapT = T.RepeatWrapping
  return t
}
export function addRoad(scene, asphalt, normal, grit, grass, pebbles) {
  const road = new Batch(),
    lines = new Batch(),
    verges = new Batch(),
    traps = new Batch(),
    wall = new Batch(),
    fence = new Batch(),
    posts = new Batch(),
    signs = new Batch(),
    ads = new Batch(),
    steel = new Batch(),
    painted = new Batch()
  function strip(batch, s, e, x1, x2, h, color, uv, y1 = x1, y2 = x2) {
    batch.quad(vec(s, x1, h), vec(s, x2, h), vec(e, y2, h), vec(e, y1, h), color, uv)
  }
  const mesh = paint(512, 256, (c) => {
    c.strokeStyle = '#34393d'
    c.lineWidth = 1.45
    for (let i = -256; i < 780; i += 13) {
      c.beginPath()
      c.moveTo(i, 0)
      c.lineTo(i + 220, 256)
      c.moveTo(i, 0)
      c.lineTo(i - 220, 256)
      c.stroke()
    }
    c.fillStyle = '#41484b'
    c.fillRect(0, 0, 8, 256)
    c.fillRect(0, 0, 512, 6)
    c.fillRect(0, 130, 512, 4)
  })
  const ad = paint(1536, 1024, (g, w) => {
    const arr = [
      ['#046e6a', '#f8fffe', 'S E P A N G', '900 89px Arial'],
      ['#172a45', '#ffffff', 'GRIDLINE', 'italic 900 94px Arial'],
      ['#ebb233', '#1f263a', 'APEX   //   RACING', 'italic 900 81px Arial'],
      ['#f4f4ec', '#0c736d', 'Malaysia', 'italic 900 103px Georgia'],
      ['#0c3943', '#e1d19d', 'P A C I F I C', 'bold 83px Georgia'],
      ['#b30c22', '#ffffff', 'GRIDLINE', 'italic 900 90px Arial'],
      ['#e6e9e9', '#283248', 'AEROWORKS', 'bold 85px Arial'],
      ['#11332d', '#fae29c', 'S E L A N G O R', 'bold 72px Georgia'],
    ]
    arr.forEach(([bg, ink, name, font], i) => {
      const y = i * 128
      g.fillStyle = bg
      g.fillRect(0, y, w, 128)
      g.fillStyle = ink
      g.font = font
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(name, w * 0.5, y + 69, 1170)
      for (const side of [-1, 1]) {
        g.save()
        g.translate(w * (0.5 + side * 0.416), y + 66)
        g.rotate(i % 2 ? 0.31 : 0)
        for (let n = 0; n < 4; n++) g.fillRect(n * 20 - 35, -28, 10, 56)
        g.restore()
      }
    })
  })
  const panel = (i, u, v) => [u, 1 - (i + 1) * 0.125 + 0.002, v, 1 - i * 0.125 - 0.002]
  for (let s = 0; s < LENGTH; s += 2) {
    const e = Math.min(s + 2, LENGTH),
      a = sample(s),
      b = sample(e)
    const inPits = divided(s)
    const t = TURNS.find((t) => s > t.s - 5 && s < t.end + 10)
    const u = a.width,
      v = b.width
    road.quad(vec(s, -u), vec(s, u), vec(e, v), vec(e, -v), white, [-u, s, u, e])
    for (const side of [-1, 1]) {
      const left = side < 0,
        limit = left ? 'left' : 'right',
        green = left ? 'paintL' : 'paintR',
        trap = left ? 'trapL' : 'trapR'
      const apron = a[green],
        gravel = Math.min(a[trap], a[limit]),
        barrier = a[limit]
      const curb = left ? a.kerbL : a.kerbR
      const inner = curb && t?.dir === side
      const band = (batch, x1, x2, y1, y2, h, col) =>
        strip(batch, s, e, x1 * side, x2 * side, h, col, undefined, y1 * side, y2 * side)
      band(lines, u - 0.153, u + 0.026, v - 0.153, v + 0.026, 0.009, 0xfffef8)
      if (!left && mergeLane(s)) {
        const x = outerEdge(s),
          y = outerEdge(e)
        strip(road, s, e, u, x + 0.04, 0, white, [u, s, x, e], v, y + 0.04)
        pitBlend(lines, s, e, strip)
        guardrail(wall, s, e, side, false, outerEdge)
        catchFence(fence, posts, s, e, side, outerEdge)
        continue
      }
      if (curb) kerb(lines, s, e, side, inner)
      const colour = inPits ? 0x43454a : curb || apron - u > 1.5 ? 0x228677 : 0x767f80
      band(painted, u - 0.004, apron, v - 0.004, b[green], -0.005, colour)
      if (curb && !inner && apron - u > 3.25) {
        const k = s % 8 < 4 ? 0.09 : 0.19
        band(lines, apron - 0.35 - k, apron - 0.18, b[green] - 0.35 - k, b[green] - 0.18, 0.005, 0xeee9de)
      }
      const border = Math.min(b[trap], b[limit])
      if (inPits) band(painted, apron, barrier + 0.2, b[green], b[limit] + 0.2, -0.008, 0x414347)
      else {
        band(verges, apron, gravel, b[green], border, -0.011, white)
        if (gravel < barrier || border < b[limit])
          band(traps, gravel, barrier + 0.13, border, b[limit] + 0.13, -0.008, white)
      }
      const sponsored = (inPits || barrier > 24 || s % 208 < 120) && Math.abs(b[limit] - barrier) < 1.32
      const colours = barrier > 31
      guardrail(wall, s, e, side, sponsored || colours)
      if (!(inPits && !left)) catchFence(fence, posts, s, e, side)
      if (sponsored || colours) {
        const bay = Math.floor(s / 160)
        const i = inPits ? (side < 0 ? 0 : 3) : [1, 0, 3, 6, 4, 0, 5, 7, 2][(bay + (left ? 0 : 2)) % 9]
        const billboard = sponsored && (!colours || s % 80 < 51)
        const face = billboard ? ads : lines
        const tint = billboard ? white : s % 12 >= 6 ? 0xb52224 : 0xf0efe9
        const h = inPits ? 1.05 : colours ? 1.24 : 0.97
        const x = side * (barrier - 0.023),
          y = side * (b[limit] - 0.023)
        face.quad(
          vec(s, x, 0.005),
          vec(e, y, 0.005),
          vec(e, y, h),
          vec(s, x, h),
          tint,
          panel(i, (-side * s) / 12, (-side * e) / 12),
        )
        lines.quad(
          vec(s, x, h),
          vec(e, y, h),
          vec(e, y + side * 0.32, h),
          vec(s, x + side * 0.32, h),
          0x797d7e,
        )
        if (colours) {
          for (const py of [0.42, 0.85])
            lines.quad(
              vec(s, x - side * 0.005, py),
              vec(e, y - side * 0.005, py),
              vec(e, y - side * 0.005, py + 0.019),
              vec(s, x - side * 0.005, py + 0.019),
              0x595d61,
            )
        }
      }
    }
  }
  // Starting grid and pit lane blend lines.
  for (let i = 0; i < 22; i++) {
    const d = i % 2 ? 2.65 : -2.65,
      s = -2 - i * 7
    strip(lines, s, s + 0.14, d - 1.38, d + 1.38, 0.017, white)
    for (const a of [-1.38, 1.26]) strip(lines, s - 1.55, s, d + a, d + a + 0.12, 0.016, white)
    strip(lines, s - 5.5, s - 5.37, d - 0.79, d + 0.79, 0.018, 0xeee134)
  }
  for (let i = -23; i < 23; i++)
    for (let j = 0; j < 2; j++)
      strip(lines, j * 0.41, (j + 1) * 0.41, i * 0.41, (i + 1) * 0.41, 0.02, (i + j) % 2 ? 0x202329 : white)
  pitDividers(scene, steel, paint)
  // Place boards ahead of braking zones, on the outside of the turn.
  const board = paint(512, 800, (c) => {
    c.fillStyle = '#e7ebec'
    c.fillRect(0, 0, 512, 800)
    c.fillStyle = '#11161c'
    c.textAlign = 'center'
    c.font = '900 159px Arial'
    for (let i = 0; i < 4; i++) c.fillText((4 - i) * 50, 256, 200 * i + 157)
  })
  for (const t of TURNS) {
    if ([2, 3, 6, 8, 10, 13].includes(t.n)) continue
    for (const n of [50, 100, 150, 200]) {
      const s = t.s - n
      if (s < (TURNS[t.n - 2]?.end ?? 0) + 17 && t.n !== 14) continue
      if (t.n === 14 && n > 100) continue
      const p = sample(s),
        side = -t.dir
      const barrier = side < 0 ? p.left : p.right
      const x = side * Math.min(barrier - 0.58, p.width + 2.21)
      const level = barrier - p.width < 6 ? 1.72 : 0.41
      const b = n / 200
      signs.quad(
        vec(s, x - 1.18, level),
        vec(s, x + 1.18, level),
        vec(s, x + 1.18, level + 1.07),
        vec(s, x - 1.18, level + 1.07),
        white,
        [0.004, b - 0.245, 0.996, b - 0.005],
      )
      for (const k of [-0.93, 0.93])
        steel.beam(vec(s + 0.04, x + k, -0.12), vec(s + 0.04, x + k, level + 1.01), 0.082, 0x8c979b)
    }
  }
  // Flagship bridges are deep, framed structures with maintenance walks.
  for (const [s, i] of [
    [184, 0],
    [1068, 2],
    [1458, 1],
    [2132, 4],
    [2648, 3],
    [3420, 6],
    [4125, 0],
    [4672, 1],
    [5070, 7],
  ]) {
    const section = sample(s)
    const l = -(section.left + 0.55),
      r = (mergeLane(s) ? outerEdge(s) : section.right) + 0.55
    const post = (a, b, w, col = 0x637384) => steel.beam(a, b, w, col)
    for (const x of [l, r]) {
      for (const t of [s, s + 2]) {
        post(vec(t, x, -1), vec(t, x, 8.28), 0.41)
        post(vec(t, x, 0.24), vec(t, x, 1.95), 0.79, 0x48545a)
      }
      for (let k = 0; k < 4; k++) post(vec(s, x, k * 1.92), vec(s + 2, x, k * 1.92 + 1.92), 0.16)
    }
    for (const h of [5.88, 8.26]) for (const t of [s, s + 2]) post(vec(t, l, h), vec(t, r, h), 0.18)
    const panels = Math.max(1, Math.round((r - l) / 21))
    for (let j = 0; j < panels; j++) {
      const a = l + (j * (r - l)) / panels,
        b = l + ((j + 1) * (r - l)) / panels
      for (const k of [s - 0.12, s + 2.12]) {
        ads.quad(
          vec(k, a, 5.88),
          vec(k, b, 5.88),
          vec(k, b, 8.31),
          vec(k, a, 8.31),
          white,
          panel(i, k < s ? 0 : 1, k < s ? 1 : 0),
        )
      }
    }
    for (let x = l; x < r; x += 2.5) {
      post(vec(s, x, 8.26), vec(s, x, 9.26), 0.058)
      post(vec(s, x, 5.88), vec(s + 2, Math.min(r, x + 2.5), 5.88), 0.095)
    }
    for (const h of [8.86, 9.26]) post(vec(s, l, h), vec(s, r, h), 0.058)
    steel.quad(vec(s, l, 8.32), vec(s, r, 8.32), vec(s + 2, r, 8.32), vec(s + 2, l, 8.32), 0x9c9e9e)
  }
  const common = { vertexColors: true, side: T.DoubleSide }
  const flat = (map) => new T.MeshLambertMaterial({ ...common, map })
  roadSurface(scene, road, asphalt, normal, grit)
  lines.build(scene, weathered(grit, 0.62), false)
  painted.build(scene, weathered(grit, 0.81), false)
  verges.build(scene, verge(grass, true), false)
  traps.build(scene, verge(pebbles), false)
  wall.build(scene, galvanised(paint), false)
  posts.build(scene, weathered(grit, 0.56, true), false)
  steel.build(scene, weathered(grit, 0.34, true))
  fence.build(
    scene,
    new T.MeshLambertMaterial({ ...common, map: mesh, transparent: true, opacity: 0.72, depthWrite: false }),
    false,
  )
  signs.build(scene, flat(board), false)
  ads.build(scene, flat(ad), false)
}
