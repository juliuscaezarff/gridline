import test from 'node:test'
import assert from 'node:assert/strict'
import { HALF_WIDTH, LENGTH, sample } from '../../src/circuit/track.js'
import { botInput, collisions, cornerSpeed, gearInfo, makeCar, resetCar, step } from '../../src/sim/sim.js'

const dt = 1 / 60
const coast = { gas: 0, brake: 0, steer: 0 }
const throttle = { ...coast, gas: 1 }
const brake = { ...coast, brake: 1 }

function drive(car, controls, frames) {
  for (let i = 0; i < frames; i++) step(car, controls, dt)
  return car
}

test('the grid and a recovery retain the correct race position and setup', () => {
  const c = makeCar(3)
  assert.equal(c.s, -26)
  assert.equal(c.d, 2.65)
  Object.assign(c, { s: LENGTH + 3, lap: 2, v: 40, d: -6, hdg: 0.7, setup: 1, draft: 1 })
  resetCar(c)
  assert.equal(c.s, LENGTH + 3)
  assert.equal(c.lap, 2)
  assert.equal(c.setup, 1)
  assert.ok(c.d < 0 && c.d > -HALF_WIDTH)
  assert.deepEqual([c.hdg, c.v, c.draft], [0, 0, 0])
})

test('a short steering tap turns symmetrically and release centres only the tyres', () => {
  for (const steer of [1, -1]) {
    const c = { ...makeCar(0), s: 0, d: 0, v: 40 }
    drive(c, { ...coast, steer }, 6)
    assert.ok(c.steer * steer > 0)
    drive(c, coast, 42)
    assert.ok(Math.abs(c.steer) < 0.001)
    assert.ok(c.hdg * steer > 0.02 && c.hdg * steer < 0.1)
    assert.ok(c.d * steer > 0.5 && c.d * steer < 2)
  }
})

test('throttle alone cannot steer through the first bend or wall-ride at race speed', () => {
  const c = makeCar(0)
  drive(c, throttle, 530)
  assert.equal(c.off, true)
  assert.equal(c.surface, 'gravel')
  assert.ok(c.d < -30 && c.d > -50)
  assert.equal(c.hits, 0)
  drive(c, throttle, 30)
  assert.equal(c.wrecked, true)
  assert.equal(c.damage[0], 1)
  assert.ok(c.damage[3] >= 0.6)
  drive(c, throttle, 288)
  assert.ok(c.v < 5)
  assert.ok(c.s < 355)
})

test('downforce costs straight-line speed and improves braking', () => {
  function speeds(controls) {
    return [1, 0, 2].map((setup) => drive({ ...makeCar(0), setup, s: -50, d: 0, v: 60 }, controls, 60).v)
  }
  const [high, balanced, low] = speeds(throttle)
  assert.ok(high < balanced && balanced < low)
  const [slow, mid, fast] = speeds(brake)
  assert.ok(slow < mid && mid < fast && fast < 41)
  assert.equal(gearInfo(0).gear, 1)
  assert.equal(gearInfo(90).gear, 8)
  assert.ok(cornerSpeed(11) < cornerSpeed(49))
})

test('braking after turning in at speed can overload the tyres', () => {
  const c = { ...makeCar(0), s: -50, d: 0, v: 60 }
  drive(c, { ...coast, steer: 1 }, 20)
  drive(c, brake, 15)
  assert.ok(c.skid > 0.5)
  assert.ok(c.lockup > 0.5)
  assert.ok(Math.abs(c.slip) > 0.06)
})

test('slipstream and contact cross the timing line without changing lap ownership', () => {
  const leader = { ...makeCar(0), s: 3, v: 48 }
  const tail = { ...leader, i: 1, s: LENGTH - 12, v: 54 }
  collisions([leader, tail], dt)
  assert.equal(leader.draft, 0)
  assert.ok(tail.draft > 0.5)
  const clean = { ...tail, draft: 0 }
  step(tail, throttle, dt)
  step(clean, throttle, dt)
  assert.ok(tail.v > clean.v)
  tail.s = LENGTH - 1
  collisions([leader, tail], dt)
  assert.ok(leader.v > 48 && tail.v < 54 && tail.impact > 0)
  assert.ok(leader.s < 5 && tail.s > LENGTH - 2)
  tail.s = leader.s
  tail.d = leader.d + 1
  collisions([leader, tail], dt)
  assert.ok(tail.d - leader.d >= 2)
})

test('eight drivers can overtake and complete two Sepang laps within track limits', () => {
  const cars = Array.from({ length: 8 }, (_, i) => makeCar(i))
  const order = []
  for (let tick = 0; tick < 300 / dt && order.length < cars.length; tick++) {
    for (const c of cars) {
      step(c, botInput(c, cars, dt), dt)
      assert.ok(Math.abs(c.d) < sample(c.s).width)
      if (c.s >= 2 * LENGTH && !order.includes(c.i)) order.push(c.i)
    }
    collisions(cars, dt)
  }
  assert.equal(order.length, 8)
  assert.notDeepEqual(
    order,
    cars.map((c) => c.i),
  )
})

test('a stationary pole sitter can be passed without a push', () => {
  const grid = Array.from({ length: 8 }, (_, i) => makeCar(i))
  for (let tick = 0; tick < 20 / dt; tick++) {
    for (const c of grid) step(c, c.i ? botInput(c, grid, dt) : coast, dt)
    collisions(grid, dt)
  }
  assert.equal(grid[0].s, -5)
  assert.ok(grid.slice(1).every((c) => c.s > 0))
})

test('a full lap is possible using only discrete 150 ms keyboard inputs', () => {
  const c = makeCar(0),
    residual = { ...coast },
    keys = { ...coast }
  // Quantize a reference lap to actual keys, carrying fractional demands over
  // so a half steering request becomes alternating taps and releases.
  for (let tick = 0; tick < 150 / dt && c.s < LENGTH; tick++) {
    if (tick % 9 === 0) {
      const target = botInput(c, [c], 9 * dt)
      for (const key of Object.keys(keys)) {
        residual[key] += target[key]
        keys[key] = Math.round(residual[key])
        residual[key] -= keys[key]
      }
    }
    step(c, keys, dt)
    assert.equal(c.impact, 0)
  }
  assert.ok(c.s >= LENGTH)
})

test('a coasting car loses more speed on the climb than on the descent', () => {
  const speed = (s) => drive({ ...makeCar(0), s, d: 0, v: 20 }, coast, 15).v
  assert.ok(speed(1100) < speed(425))
})
