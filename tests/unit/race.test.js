import test from 'node:test'
import assert from 'node:assert/strict'
import { driverInput } from '../support/driver.js'
import { grid, entry, drivers } from '../../src/race/roster.js'
import { race, play, order, DT } from '../../src/race/race.js'
import { LENGTH, TURNS, sample } from '../../src/circuit/track.js'

test('one loop through Sepang closes at the timing line', () => {
  assert.equal(LENGTH, 5543)
  assert.equal(TURNS.length, 15)
  assert.deepEqual(sample(LENGTH), sample(0))
  assert.deepEqual(sample(-5), sample(LENGTH - 5))
})
test('all roster choices produce unique full fields', () => {
  assert.equal(drivers.length, 22)
  for (let i = 0; i < drivers.length; i++) {
    const host = entry('host', { driver: i }),
      guest = entry('guest', { driver: i }, [host])
    const cars = grid([host, guest], true)
    assert.equal(cars.length, 8)
    assert.equal(new Set(cars.map((c) => c.driver)).size, 8)
  }
})
test('grid crossing starts timing, second crossing finishes a one lap race and locks the result', () => {
  const r = race([entry('left'), entry('right', { driver: 2 })], 1)
  const controls = {}
  while (r.tick < 0) play(r, { left: { clutch: true, steer: 0, gas: 1, brake: 0 }, right: { clutch: true } })
  assert.equal(r.cars[0].s, -5)
  for (let n = 0; n < 160 / DT && !r.done; n++) {
    for (const car of r.cars)
      controls[car.id] = driverInput(
        car,
        r.cars.filter((x) => !x.finish),
        DT,
      )
    play(r, controls)
  }
  assert.equal(r.done, true)
  const [a, b] = r.cars.slice().sort(order)
  assert.ok(b.finish >= a.finish && a.finish > 80)
  assert.equal(a.best, a.last)
  assert.equal(a.lap, 1)
  const end = structuredClone(r)
  play(r, controls)
  assert.deepEqual(r, end)
})
test('timing survives a contact that moves a car across the line', () => {
  const r = race([entry('p')], 3)
  r.tick = 6600
  const car = r.cars[0]
  Object.assign(car, { s: LENGTH + 0.03, start: 'away', lap: 1, split: 1, v: 30 })
  play(r, {})
  assert.equal(car.lap, 2)
  assert.equal(car.last, 109)
  assert.equal(car.finish, 0)
})
test('after the first human finish, a stationary player has a bounded grace period', () => {
  const r = race([entry('p'), entry('q', { driver: 2 })], 1)
  r.tick = 6600
  Object.assign(r.cars[0], { s: LENGTH - 0.01, start: 'away', lap: 1, split: 1, v: 30 })
  play(r, {})
  assert.ok(!r.done && r.firstHuman)
  for (let i = 0; i < 76 / DT; i++) play(r, {})
  assert.ok(r.done)
  assert.equal(r.cars[1].finish, 0)
})
