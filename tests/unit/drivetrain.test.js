import assert from 'node:assert/strict'
import test from 'node:test'
import { makeCar, resetCar, engineSpeed, gearInfo, step } from '../../src/sim/sim.js'
import { transmission } from '../../src/sim/transmission.js'
import { DT, play, race } from '../../src/race/race.js'

const rolling = (values = {}) => ({ ...makeCar(0), d: 0, ...values })
const power = { gas: 1, steer: 0, brake: 0 }

test('a rolling car selects a usable gear and holds it through the auto shift hysteresis band', () => {
  const c = rolling({ v: 50 })
  step(c, power, DT)
  assert.equal(c.gear, gearInfo(50).gear)
  assert.equal(c.limiter, false)
  assert.equal(c.shiftTime, 0)
  c.v = 52.1
  transmission(c, 0, DT)
  assert.equal(c.gear, 4)
  c.v = 51
  for (let i = 0; i < 20; i++) transmission(c, 0, DT)
  assert.equal(c.gear, 4)
  assert.equal(gearInfo(c.v).gear, 3)
  assert.equal(engineSpeed({ ...c, spin: 0 }), gearInfo(51, 4).rpm)
  c.v = 45
  transmission(c, 0, DT)
  assert.equal(c.gear, 3)
  assert.ok(c.shiftTime < 0)
})

test('manual paddles select a single gear, briefly unload the axle and ignore overlapping commands', () => {
  const c = rolling({ manual: true, v: 31.5, throttle: 1 })
  const initial = engineSpeed(c)
  const shifting = transmission(c, 1, DT)
  assert.equal(c.gear, 2)
  assert.ok(shifting.torque < 0.7)
  assert.ok(c.shiftTime > 0)
  assert.equal(engineSpeed(c), initial)
  transmission(c, 1, DT)
  assert.equal(c.gear, 2)
  let settled
  for (let i = 0; i < 10; i++) settled = transmission(c, 0, DT)
  assert.equal(c.shiftTime, 0)
  assert.equal(c.gear, 2)
  assert.equal(settled.torque, 1)
  assert.ok(engineSpeed(c) < initial - 2000)
  const control = rolling({ manual: true, v: 31.5, throttle: 1 })
  const changed = { ...control }
  step(control, power, DT)
  step(changed, { ...power, shift: 1 }, DT)
  assert.equal(changed.gear, 2)
  assert.ok(changed.v < control.v)
})

test('unsafe downshifts are blocked and accepted downshifts blip then settle at the selected ratio', () => {
  const c = rolling({ manual: true, gear: 3, v: 46 })
  transmission(c, -1, DT)
  assert.equal(c.gear, 3)
  assert.equal(c.shiftTime, 0)
  c.v = 38
  const initial = engineSpeed(c)
  const taller = transmission(c, 0, DT)
  transmission(c, -1, DT)
  assert.equal(c.gear, 2)
  assert.equal(engineSpeed(c), initial)
  let peak = initial
  for (let i = 0; i < 12; i++) {
    transmission(c, 0, DT)
    peak = Math.max(peak, engineSpeed(c))
  }
  const shorter = transmission(c, 0, DT)
  assert.ok(shorter.overrun > taller.overrun)
  assert.ok(peak > engineSpeed(c) + 250)
  assert.equal(engineSpeed(c), gearInfo(c.v, 2).rpm)
  assert.ok(engineSpeed(c) > initial + 1600)
})

test('the limiter cuts drive in a held gear, a short shift costs torque and restarts preserve manual mode', () => {
  const c = rolling({ manual: true, v: 33.4 })
  assert.equal(transmission(c, 0, DT).torque, 0)
  assert.equal(c.limiter, true)
  assert.equal(c.gear, 1)
  assert.equal(engineSpeed(c), 13600)
  assert.ok(transmission(c, 1, DT).torque > 0)
  assert.equal(c.limiter, false)
  const low = transmission(rolling({ manual: true, v: 20 }), 0, DT)
  const high = transmission(rolling({ manual: true, v: 20, gear: 5 }), 0, DT)
  assert.ok(high.torque < low.torque * 0.6)
  resetCar(c)
  assert.equal(c.manual, true)
  assert.equal(c.shiftTime, 0)
  assert.equal(c.gear, 1)
  assert.equal(engineSpeed(c), 4200)
})

test('automatic shifts cover all eight gears and take over when a manual driver disconnects', () => {
  const c = rolling({ manual: true, bot: true })
  const used = new Set()
  for (let i = 0; i < 540; i++) {
    c.v = i / 6
    transmission(c, -1, DT)
    used.add(c.gear)
    assert.equal(c.limiter, false)
  }
  assert.deepEqual([...used], [1, 2, 3, 4, 5, 6, 7, 8])
  c.bot = false
  transmission(c, 1, DT)
  assert.equal(c.gear, 8)
  c.gear = 1
  c.v = 0
  transmission(c, -1, DT)
  assert.equal(c.gear, 1)
  c.wrecked = true
  transmission(c, 1, DT)
  assert.equal(c.gear, 1)
})

test('a grid launch can free-rev, while a stationary car idles with a high gear selected', () => {
  const c = rolling({ start: 'clutch', rev: 1, throttle: 1, manual: true })
  assert.equal(engineSpeed(c), 12800)
  Object.assign(c, { start: 'away', rev: 0, throttle: 0, gear: 6 })
  assert.equal(engineSpeed(c), 4200)
  assert.equal(transmission(c, 0, DT).overrun, 0.44)
  assert.equal(c.gear, 6)
})

test('a held throttle reaches the limiter until a fresh paddle input, which is consumed only once', () => {
  const r = race([{ id: 'driver', manual: true }], Infinity)
  const c = r.cars[0]
  const controls = { driver: { ...power, shift: 0 } }
  let sawLimit = false
  for (let i = 0; i < 220; i++) {
    play(r, controls)
    if (c.limiter) sawLimit = true
  }
  assert.ok(sawLimit)
  assert.equal(c.gear, 1)
  assert.ok(c.v > 32 && c.v < 34)
  // Reuse the last controls for longer than the selector lockout, just
  // as the server does between packets. Only the rising edge shifts.
  controls.driver.shift = 1
  for (let i = 0; i < 16; i++) play(r, controls)
  assert.equal(c.gear, 2)
  assert.equal(c.limiter, false)
  assert.ok(c.v > 34)
  controls.driver.shift = -1
  play(r, controls)
  assert.equal(c.gear, 2)
})
