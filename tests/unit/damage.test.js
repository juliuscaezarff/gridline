import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCar, step, collisions } from '../../src/sim/sim.js'
import { rails } from '../../src/sim/contact.js'
import { strike, flat, ARM, TYRE, damageReport } from '../../src/sim/damage.js'
import { race, play, DT } from '../../src/race/race.js'
const brake = { gas: 0, brake: 1, steer: 0 },
  gas = { gas: 1, brake: 0, steer: 0 }
const car = (values = {}) => Object.assign(makeCar(0), { s: 0, d: 0 }, values)
test('the struck wing fails progressively, opposite side stays intact, snapshot stays immutable', () => {
  const c = car()
  const intact = c.damage
  strike(c, 4.5, -1, 1)
  const partial = c.damage
  assert.ok(partial[0] > 0 && partial[0] < 1)
  assert.equal(partial[1], 0)
  strike(c, 6, -1, 1)
  assert.equal(c.damage[0], 1)
  assert.equal(c.damage[1], 0)
  assert.ok(partial[0] < 1)
  assert.equal(Math.max(...intact), 0)
  assert.ok(damageReport(c).includes('Left front wing lost'))
})
test('contact depends on normal velocity, car orientation and side, including rear strikes', () => {
  const scrape = car({ v: 70, d: 12.05, hdg: 0.012 })
  rails(scrape)
  assert.equal(Math.max(...scrape.damage), 0)
  assert.ok(scrape.v > 68)
  const severe = car({ v: 48, d: 11.9, hdg: 0.44 })
  rails(severe)
  assert.equal(severe.wrecked, true)
  assert.equal(severe.hitSide, 1)
  assert.equal(severe.damage[ARM + 1], 1)
  assert.ok(severe.damage[ARM] < 0.4)
  assert.ok(severe.d < 11.1)
  for (let i = 0; i < 240; i++) step(severe, gas, DT)
  assert.equal(severe.v, 0)
  const tail = car({ v: 22, d: -13.9, hdg: 0.34, slip: -1.15 })
  rails(tail)
  assert.equal(tail.damage[2], 1)
  assert.ok(tail.damage[TYRE + 2] >= flat)
  assert.equal(tail.damage[1], 0)
})
test('closing on another car can shed the nose and rear wings, equal speed overlap cannot', () => {
  for (const closing of [0, 15]) {
    const front = car({ v: 30, s: 3, i: 1 }),
      back = car({ v: 30 + closing, s: -2 })
    collisions([front, back], DT)
    assert.equal(front.damage[2], closing ? 1 : 0)
    assert.equal(back.damage[0], closing ? 1 : 0)
    assert.equal(back.damage[1], closing ? 1 : 0)
    assert.ok(front.s - back.s > 5.1)
  }
})
test('a puncture adds drag and pulls toward the flat, wing damage increases understeer', () => {
  const left = car({ v: 45 }),
    right = car({ v: 45 }),
    clean = car({ v: 45 })
  left.damage[TYRE] = right.damage[TYRE + 1] = 0.9
  for (const c of [left, clean, right]) for (let i = 0; i < 19; i++) step(c, gas, DT)
  assert.ok(left.v < clean.v && right.v < clean.v)
  assert.ok(left.d < 0 && right.d > 0)
  const noWing = car({ v: 65 }),
    healthy = car({ v: 65 })
  noWing.damage[0] = noWing.damage[1] = 1
  for (const c of [noWing, healthy]) for (let i = 0; i < 22; i++) step(c, { ...gas, gas: 0, steer: 0.9 }, DT)
  assert.ok(noWing.yaw < healthy.yaw)
  assert.ok(noWing.d < healthy.d)
})
test('repairs tie up the car, keep race progress and penalty, clear damage and invalidate the lap', () => {
  const r = race([{ id: 'a' }], 1),
    c = r.cars[0]
  r.tick = 150
  Object.assign(c, { s: 171, lap: 1, penalty: 5, start: 'away' })
  strike(c, 19, -1, 1)
  play(r, { a: { ...gas, reset: true } })
  assert.ok(c.repair > 10)
  for (let i = 0; i < 180; i++) play(r, { a: { ...gas, reset: true } })
  assert.equal(c.s, 171)
  assert.equal(c.wrecked, true)
  for (let i = 0; i < 1500 && c.repair; i++) play(r, { a: gas })
  assert.deepEqual([c.s, c.lap, c.penalty, c.wrecked, c.invalid, c.repair], [171, 1, 5, false, true, 0])
  assert.equal(Math.max(...c.damage), 0)
  assert.ok(c.ghost > 0)
})
test('a hard stop from 276 to 132 km/h, brake release and reduced lock with a progressive pedal', () => {
  for (const b of [0.82, 1]) {
    const c = car({ v: 276 / 3.6, s: -45 })
    let i = 0,
      maxLock = 0,
      decel = 0
    while (c.v > 132 / 3.6 && i < 300) {
      step(c, { ...brake, brake: b }, DT)
      maxLock = Math.max(maxLock, c.lockup)
      decel = Math.max(decel, -c.ax / 9.81)
      i++
    }
    assert.ok(c.s + 45 > 79 && c.s + 45 < 100)
    assert.ok(i * DT > 1.4 && i * DT < 1.85)
    assert.ok(decel > 3 && decel < 4.45)
    assert.ok(b === 1 ? maxLock > 0.8 : maxLock < 0.25)
    for (let j = 0; j < 30; j++) step(c, { ...gas, gas: 0 }, DT)
    assert.ok(c.lockup < 0.02)
  }
})
