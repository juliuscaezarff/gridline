import * as T from 'three'
import { Batch } from './venue-batch.js'
import { PIT_IN, PIT_OUT, PIT_LEFT, ENTRY, EXIT, pitStation } from '../circuits/sepang/pitlane.js'

const white = 0xeeeae0,
  amber = 0xffb62c
// The two lane markings follow the centres of the physical openings and
// the 5 m wide strip between the pit wall and the working lane.
export function pitBlend(lines, s, e, strip) {
  const entry = pitStation(s) < 0
  const t = (station) => {
    const a = pitStation(station)
    return entry
      ? T.MathUtils.smoothstep(a, ENTRY, PIT_IN - 12)
      : 1 - T.MathUtils.smoothstep(a, PIT_OUT + 6, EXIT)
  }
  const left = (a) => (entry ? 6.64 : 5.37) + (PIT_LEFT - (entry ? 6.64 : 5.37)) * t(a)
  const right = (a) => (entry ? 10.27 : 10.71) + (21.27 - (entry ? 10.27 : 10.71)) * t(a)
  const x = left(s),
    y = left(e)
  strip(lines, s, e, x - 0.079, x + 0.079, 0.013, white, undefined, y - 0.079, y + 0.079)
  strip(
    lines,
    s,
    e,
    right(s) - 0.09,
    right(s) + 0.09,
    0.013,
    white,
    undefined,
    right(e) - 0.09,
    right(e) + 0.09,
  )
  const a = pitStation(s)
  // Cross-hatching on the nose of the closed wedge between the lanes.
  if (x > 10.32 && s % 6 === 0) {
    const dir = entry ? -1 : 1
    const start = entry ? e : s
    strip(lines, start, start + dir * 2.1, 10, 10.29, 0.016, white, undefined, x - 0.53, x - 0.24)
  }
  if (!entry || (a !== -517 && a !== -473)) return
  const center = (u) => (left(u) + right(u)) / 2
  const mark = (a, b, c, d, s0, s1) =>
    strip(
      lines,
      s0,
      s1,
      center(s0) + a,
      center(s0) + b,
      0.016,
      white,
      undefined,
      center(s1) + c,
      center(s1) + d,
    )
  mark(-0.18, 0.18, -0.18, 0.18, s - 4, s + 0.18)
  mark(-0.94, 0.94, -0.028, 0.028, s, s + 2.5)
}

export function pitDividers(scene, steel, paint) {
  const panels = new Batch()
  const sign = paint(1024, 320, (ctx, w, h) => {
    ctx.fillStyle = '#132b32'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#eef1e9'
    ctx.lineWidth = 9
    ctx.strokeRect(16, 16, w - 32, h - 32)
    ctx.font = 'italic 900 175px Arial'
    ctx.fillStyle = '#f7fbf6'
    ctx.fillText('PIT IN', 55, 223)
    ctx.lineWidth = 38
    ctx.beginPath()
    ctx.moveTo(677, 160)
    ctx.lineTo(930, 160)
    ctx.moveTo(837, 68)
    ctx.lineTo(930, 160)
    ctx.lineTo(837, 252)
    ctx.stroke()
  })
  // Contiguous reinforced back face of the wall, including across s=0.
  for (let s = PIT_IN; s < PIT_OUT; s += 6) {
    const next = Math.min(PIT_OUT, s + 6),
      mid = -(s + next) / 2
    steel.box(15.92, 0.428, mid, 0.36, 0.848, next - s, 0xb5b3a9)
    steel.box(15.92, 0.88, mid, 0.36, 0.05, next - s, 0xe6e5de)
    steel.box(15.92, 0.71, mid, 0.374, 0.06, next - s, 0x72716f)
    for (const y of [0.24, 0.65]) steel.box(16.105, y, -s - 0.15, 0.018, 0.05, 0.065, 0x676b68)
  }
  for (const [s, dir] of [
    [PIT_IN, 1],
    [PIT_OUT, -1],
  ]) {
    const z = -s
    const mid = (13 + PIT_LEFT) / 2
    for (let i = 0; i < 4; i++) {
      steel.box(mid, 0.48, z - dir * (i * 0.56 + 0.28), 3.086, 0.96, 0.544, i % 2 ? 0x292a30 : amber)
      steel.box(mid, 0.975, z - dir * (i * 0.56 + 0.28), 3.08, 0.047, 0.54, 0x3a3c40)
    }
    for (let i = 0; i < 5; i++) {
      const x = 13.02 + i * 0.557
      steel.quad(
        [x, 0.035, z + dir * 0.01],
        [x + 0.258, 0.035, z + dir * 0.01],
        [x + 0.552, 0.95, z + dir * 0.01],
        [x + 0.294, 0.95, z + dir * 0.01],
        0x171a21,
      )
    }
  }
  // Direction markers sit above the splitter and outside the fast lane.
  for (const [x, z, y] of [
    [14.42, -PIT_IN - 1.72, 3.71],
    [32.9, -ENTRY + 3, 2.06],
  ]) {
    steel.box(x, y * 0.5, z, 0.108, y, 0.11, 0x848a8e)
    steel.box(x, y, z, 3.4, 1.06, 0.098, 0x1f252d)
    panels.quad(
      [x - 1.69, y - 0.51, z + 0.055],
      [x + 1.69, y - 0.51, z + 0.055],
      [x + 1.69, y + 0.51, z + 0.055],
      [x - 1.69, y + 0.51, z + 0.055],
      0xffffff,
    )
  }
  panels.build(scene, new T.MeshLambertMaterial({ map: sign, side: T.DoubleSide }))
}
