import test from 'node:test'
import assert from 'node:assert/strict'
import { snapshots } from '../../src/trackday/motion.js'

const pose = (id, s, hdg = 0) => ({ id, s, hdg, d: 1, v: 25, steer: 0, throttle: 1, brake: 0, rpm: 3000 })
const dt = 1 / 60

test('20 Hz packets interpolate by id across the angle seam without changing authoritative cars', () => {
  const view = snapshots(dt)
  const a = { frame: 0, cars: [pose('one', 0, Math.PI - 0.1), pose('two', 20)] }
  const b = { frame: 3, cars: [pose('two', 22), pose('one', 2, -Math.PI + 0.1)] }
  const originals = structuredClone([a, b])
  view.push(a)
  assert.equal(view.sample(0.1), a)
  view.push(b)
  const { cars } = view.sample(0.025)
  assert.equal(cars[0].s, 21)
  assert.equal(cars[1].s, 1)
  assert.ok(Math.abs(cars[1].hdg - Math.PI) < 1e-8)
  assert.equal(view.sample(0.1), b)
  assert.equal(view.sample(1), b)
  assert.deepEqual([a, b], originals)
})

test('old packets, resets, long gaps and the flag never animate a car backwards through the grid', () => {
  const view = snapshots(dt)
  view.push({ frame: 6, cars: [pose('one', 200)] })
  view.push({ frame: 9, cars: [pose('one', 20)] })
  view.push({ frame: 8, cars: [pose('one', 250)] })
  assert.equal(view.sample(dt).cars[0].s, 20)
  const resumed = { frame: 90, cars: [pose('one', 35)] }
  view.push(resumed)
  assert.equal(view.sample(0), resumed)
  const result = { ...resumed, done: true }
  view.push(result)
  assert.equal(view.sample(0), result)
})

test('20 Hz contact arrives immediately with smooth rack and revs, repair cuts even short resets', () => {
  const view = snapshots(dt)
  const a = { ...pose('one', 200), steer: 0.03, rpm: 11900, hits: 0, repair: 0, ghost: 0 }
  const b = { ...a, s: 203, steer: 0.015, rpm: 10100, hits: 1, impact: 0.9, hitSide: 1 }
  const c = { ...b, v: 0, repair: 0.02, impact: 0 }
  const d = { ...a, s: 203, d: 3.3, steer: 0, rpm: 4200, v: 0, hits: 1, ghost: 1.6 }
  for (const [i, car] of [a, b, c, d].entries()) view.push({ frame: 3 * i, cars: [Object.freeze(car)] })
  const hit = view.sample(dt).cars[0]
  assert.equal(hit.hits, 1)
  assert.equal(hit.impact, 0.9)
  assert.ok(hit.s > 200 && hit.s < 202)
  assert.ok(hit.steer > 0.015 && hit.steer < 0.03)
  assert.ok(hit.rpm > 10100 && hit.rpm < 11900)
  assert.equal(view.sample(0.04).cars[0], c)
  assert.equal(view.sample(0.05).cars[0], d)
})
