import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, TURNS, sample, locate, surfaceAt } from '../../src/circuit/track.js'
import { racingLine } from '../../src/circuit/line.js'

const route = Array.from({ length: LENGTH }, (_, s) => sample(s))
test('Sepang has full-width overtaking zones, a clean timing seam and 22 metres of relief', () => {
  const widths = route.map((p) => 2 * p.width)
  const levels = route.map((p) => p.y)
  assert.equal(Math.min(...widths), 16)
  assert.equal(Math.max(...widths), 22)
  assert.equal(Math.max(...levels) - Math.min(...levels), 22)
  assert.equal(sample(0).width, 9.5)
  assert.ok(TURNS[0].s > 250 && TURNS[14].s - TURNS[13].end > 790)
  for (const [s, p] of route.entries()) {
    const q = route[(s + 1) % LENGTH]
    const dist = Math.hypot(p.x - q.x, p.z - q.z)
    assert.ok(Math.abs(dist - 1) < 0.002, 'sample spacing at ' + s)
    assert.ok(Math.abs(q.y - p.y) < 0.09, 'slope at ' + s)
    assert.ok(Math.abs(racingLine(s)) <= p.width - 1.4, 'line at ' + s)
    for (const side of [-1, 1]) {
      const [min, pad, edge] = side < 0 ? [p.paintL, p.trapL, p.left] : [p.paintR, p.trapR, p.right]
      assert.ok(p.width < min && min <= edge && pad >= min)
      assert.ok(edge > p.width + 2)
    }
  }
})
test('the racing surface, kerb, escape road, grass, and gravel act in sequence', () => {
  const p = sample(365)
  assert.deepEqual(
    [0, p.width + 0.3, 14, 20, 44].map((d) => surfaceAt(p, -d)),
    ['asphalt', 'kerb', 'paint', 'grass', 'gravel'],
  )
  assert.equal(surfaceAt(sample(0), 12.9), 'paint')
})
test('no rail from a neighbouring section crosses the road or its runoff', () => {
  // Sample each barrier against the drivable corridors of all other bends.
  const cell = 65,
    bins = new Map()
  const id = (x, z) => Math.floor(x / cell) * 1000 + Math.floor(z / cell)
  for (const [s, p] of route.entries()) {
    const key = id(p.x, p.z)
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key).push({ ...p, s, rx: Math.cos(p.angle), rz: Math.sin(p.angle) })
  }
  for (const [s, p] of route.entries())
    for (const d of [-p.left, p.right]) {
      const v = locate(s, d)
      for (const x of [-cell, 0, cell])
        for (const z of [-cell, 0, cell]) {
          for (const q of bins.get(id(v.x + x, v.z + z)) || []) {
            const diff = Math.abs(s - q.s)
            if (Math.min(diff, LENGTH - diff) < 70) continue
            const dx = v.x - q.x,
              dz = v.z - q.z
            if (Math.abs(dx * q.rz - dz * q.rx) > 0.51) continue
            const across = dx * q.rx + dz * q.rz
            assert.ok(
              Math.abs(across) > (across < 0 ? q.left : q.right) + 0.8,
              'barrier clearance at ' + s + ' near ' + q.s,
            )
          }
        }
    }
})
