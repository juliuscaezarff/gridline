import test from 'node:test'
import assert from 'node:assert/strict'
import { makeCar, resetCar, step, lock } from '../../src/sim/sim.js'
import { defaultBias, entry } from '../../src/race/roster.js'
import { DT } from '../../src/race/race.js'

const run = (values, controls, ticks) => {
  const car = { ...makeCar(0), d: 0, s: -20, v: 50, ...values }
  const input = { gas: 0, brake: 0, steer: 0, ...controls }
  for (let i = 0; i < ticks; i++) step(car, input, DT)
  return car
}

test('the inside front can lock independently and wear faster than the outside tyre', () => {
  for (const turn of [-1, 1]) {
    const i = turn > 0 ? 1 : 0
    const c = run({}, { brake: 0.88, steer: turn * 0.4 }, 27)
    assert.ok(c.wheelSlip[i] < -0.75 && Math.abs(c.wheelSlip[1 - i]) < 0.1)
    assert.ok(c.tyreWear[i] > c.tyreWear[1 - i] * 1.8)
    assert.ok(c.surfaceHeat[i] > c.surfaceHeat[1 - i])
    const old = c.tyreWear.slice()
    const released = run(c, {}, 30)
    const cooled = run(released, {}, 30)
    assert.ok(cooled.lockup < 0.01 && cooled.heat < released.heat)
    assert.deepEqual(c.tyreWear, old)
    assert.ok(cooled.tyreWear[i] > old[i])
  }
})

test('moving bias rearward rotates the car more and shifts the risk of lock to the rear axle', () => {
  for (const bias of [NaN, 0, '58', 104, null]) assert.equal(entry('p', { bias }).bias, defaultBias)
  const pedal = { brake: 0.88, steer: 0.4 }
  const front = run(entry('p', { bias: 59.5 }), pedal, 27)
  const rear = run(entry('p', { bias: 53 }), pedal, 27)
  assert.ok(front.wheelSlip[1] < -0.9 && front.wheelSlip[3] > -0.1)
  assert.ok(rear.wheelSlip[3] < -0.8 && rear.wheelSlip[1] > -0.65)
  assert.ok(rear.yaw > front.yaw * 1.5)
  resetCar(front)
  assert.equal(front.bias, 59.5)
  for (const key of ['wheelSlip', 'tyreWear', 'surfaceHeat']) assert.deepEqual(front[key], [0, 0, 0, 0])
})

test('rolling off the throttle mid-corner preserves rear traction, full gas can induce oversteer', () => {
  const steady = run({ v: 28 }, { steer: 1, gas: 0.36 }, 36)
  const power = run({ v: 28 }, { steer: 1, gas: 1 }, 36)
  assert.ok(power.spin > 0.7 && steady.spin < 0.1)
  assert.ok(power.yaw > steady.yaw && Math.abs(power.slip) > Math.abs(steady.slip) * 1.7)
  assert.ok(power.wheelSlip[3] > 0.6 && power.wheelSlip[0] === 0)
})

test('the driver can reach hairpin lock at walking speed without moving a stationary chassis', () => {
  const still = run({ v: 0 }, { steer: 1 }, 60)
  assert.ok(still.steer > 0.5 && lock(78) < 0.05)
  assert.equal(still.s, -20)
  assert.equal(still.d, 0)
  assert.equal(still.yaw, 0)
  assert.equal(still.slip, 0)
  const rolling = run({ v: 11 }, { steer: 1 }, 30)
  const radius = rolling.v / rolling.yaw
  assert.ok(radius > 7 && radius < 12)
})

test('initial full braking with a progressive release can stop earlier than sustained lock-up', () => {
  const values = { v: 276 / 3.6, s: -70 }
  const hard = run(values, { brake: 1 }, 300)
  let trail = run(values, { brake: 1 }, 20)
  for (let i = 0; i < 280; i++)
    step(trail, { brake: 0.82 + Math.min(0.13, Math.max(0, (trail.v - 42) / 180)), gas: 0, steer: 0 }, DT)
  assert.equal(hard.v, 0)
  assert.equal(trail.v, 0)
  assert.ok(trail.s < hard.s - 4)
  assert.ok(hard.wear > trail.wear)
})
