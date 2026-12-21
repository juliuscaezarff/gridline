import assert from 'node:assert/strict'
import test from 'node:test'
import { controlHistory } from '../../src/net/prediction.js'
import { DT, neutral, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { gearInfo, makeCar, step, wheelSurface } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, keyOutput, keyState } from '../../src/ui/input-profile.js'
import { driverInput } from '../support/driver.js'

const intermediate = { difficulty: 'intermediate' }
const deg = 180 / Math.PI
const rolling = (s, kmh) => ({ ...makeCar(0), s, d: 0, v: kmh / 3.6, gear: gearInfo(kmh / 3.6).gear })

// Forces record the surface before the car moves. Check the new contact
// patches too, including the final tick when no later step will sample them.
const onAsphalt = (c) =>
  c.surface === 'asphalt' && [0, 1, 2, 3].every((i) => wheelSurface(c, i) === 'asphalt')

// Fixed holds, including the unwind and the straight after the bend. A car
// that simply runs wide, spins back onto the road or stops cannot pass.
function turn(t, c, ticks, release, command) {
  let rotation = 0,
    slip = 0,
    heading = 0,
    yaw = 0,
    skid = 0,
    lock = 0,
    settled = 0
  for (let i = 0; i < ticks; i++) {
    const input = Object.freeze(command(i, c))
    const before = { ...c }
    step(c, input, DT, intermediate)
    rotation += (before.yaw + c.yaw) * DT * 0.5 * deg
    slip = Math.max(slip, Math.abs(c.slip) * deg)
    heading = Math.max(heading, Math.abs(c.hdg) * deg)
    yaw = Math.max(yaw, Math.abs(c.yaw))
    skid = Math.max(skid, c.skid)
    lock = Math.max(lock, c.lockup)
    if (Math.abs(c.yaw) > 0.1 || Math.abs(c.slip) * deg > 2) settled = i + 1
    assert.ok(c.s > before.s && !c.off && !c.hits && onAsphalt(c), 'left asphalt at tick ' + i)
    assert.ok(!c.autoBrake && !c.spin)
    // Compare the actual rack, pedals and transmission from the same
    // starting state, including the instant the driver changes direction.
    step(before, input, DT)
    for (const k of ['steer', 'throttle', 'brake', 'gear']) assert.equal(c[k], before[k], k)
  }
  const recovery = Math.max(0, settled - release) * DT
  t.diagnostic(
    `turn ${rotation.toFixed(1)}°, peak slip ${slip.toFixed(2)}°, heading error ${heading.toFixed(1)}°, yaw ${yaw.toFixed(2)} rad/s, settled in ${recovery.toFixed(2)} s, exit ${(3.6 * c.v).toFixed(1)} km/h`,
  )
  assert.ok(recovery < 0.4)
  assert.ok(slip < 8 && heading < 18 && yaw < 1.2)
  assert.ok(Math.abs(c.yaw) < 0.05 && Math.abs(c.slip) < 0.01 && Math.abs(c.hdg) * deg < 5)
  return { rotation, skid, lock }
}

test('Intermediate keys brake into Turn 6, lift, accelerate, release and turn again through the exit', (t) => {
  const c = rolling(1850, 162)
  let keys = keyState()
  const result = turn(t, c, 255, 178, (i) => {
    keys = advanceKeys(keys, { right: i < 70 || (i >= 100 && i < 178), gas: i >= 48 }, DT, c.v)
    return { ...keyOutput(keys), brake: +(i < 28) }
  })
  assert.ok(result.lock > 0.9 && result.skid > 0.9)
  assert.ok(result.rotation > 70 && result.rotation < 80)
  assert.ok(c.s > 2010 && c.v * 3.6 > 185 && Math.abs(c.d) < 3)
})

test('overlapping the brake and accelerator with the left key down still allows a clean Turn 12', (t) => {
  const c = { ...rolling(3522, 150), throttle: 1 }
  let keys = keyState()
  const result = turn(t, c, 236, 120, (i) => {
    keys = advanceKeys(keys, { left: i < 120, gas: i < 10 || i >= 61 }, DT, c.v)
    return { ...keyOutput(keys), brake: +(i < 36) }
  })
  assert.ok(result.rotation < -60 && result.lock > 0.9)
  assert.ok(c.s > 3650 && c.v * 3.6 > 165)
})

test('lifting mid-turn on keys allows power to return before or after the steering key is released', (t) => {
  function lift(car, side, ticks, release, liftAt, powerAt) {
    // The accelerator is already held down on approach.
    car.throttle = 1
    let keys = { ...keyState(), g: 1 }
    const result = turn(t, car, ticks, release, (i) => {
      keys = advanceKeys(keys, { [side]: i < release, gas: i < liftAt || i >= powerAt }, DT, car.v)
      return { ...keyOutput(keys), brake: 0 }
    })
    assert.ok(result.skid > 0.8 && !result.lock)
    return result.rotation
  }

  const right = rolling(1856, 144)
  assert.ok(lift(right, 'right', 245, 140, 32, 78) > 65)
  assert.ok(right.s > 2020 && right.v * 3.6 > 190)

  const left = rolling(3522, 126)
  assert.ok(lift(left, 'left', 236, 110, 25, 124) < -60)
  assert.ok(left.s > 3650 && left.v * 3.6 > 165)
})

test('direct touch arrows hold a right under braking and a left while coasting', (t) => {
  const right = rolling(2252, 126)
  const braking = turn(t, right, 190, 95, (i) => ({
    steer: +(i < 95),
    brake: i < 25 ? 0.55 : 0,
    gas: +(i >= 50),
  }))
  assert.ok(braking.rotation > 60 && braking.skid > 0.5 && !braking.lock)
  assert.ok(right.s > 2340 && right.v * 3.6 > 145)

  const left = rolling(3534, 135)
  const coast = turn(t, left, 236, 90, (i) => ({
    steer: i < 90 ? -1 : 0,
    brake: 0,
    gas: +(i >= 94),
  }))
  assert.ok(coast.rotation < -55 && coast.skid > 0.5)
  assert.ok(left.s > 3670 && left.v * 3.6 > 180)
})

test('a stick turn survives both full braking into Turn 8 and lifting mid-turn in Turn 12', (t) => {
  const stick = (i, end) => steeringAxis(0.97 * Math.max(0, Math.min(1, (i + 1) / 9, (end - i) / 9)))
  const right = rolling(2360, 138.6)
  const braking = turn(t, right, 200, 109, (i) => ({
    steer: stick(i, 110),
    brake: +(i < 18),
    gas: +(i >= 43),
  }))
  assert.ok(braking.rotation > 58 && braking.lock > 0.8)
  assert.ok(right.s > 2460 && right.v * 3.6 > 155)

  const left = { ...rolling(3522, 135), throttle: 1 }
  const lift = turn(t, left, 236, 124, (i) => ({
    steer: -stick(i, 125),
    brake: 0,
    gas: +(i < 25 || i >= 94),
  }))
  assert.ok(lift.rotation < -60 && lift.skid > 0.5)
  assert.ok(left.s > 3670 && left.v * 3.6 > 180)
})

test('partial braking, countersteer and the Turn 6 exit replay in every Intermediate session', () => {
  for (const phase of ['practice', 'qualifying', 'race']) {
    const state = race([entry('driver')], phase === 'practice' ? Infinity : 1, {
      ...intermediate,
      qualifying: phase === 'qualifying',
    })
    state.tick = 300
    const [car] = state.cars
    Object.assign(car, rolling(1850, 135), { start: 'away', lap: 1 })
    const history = controlHistory()
    let packet,
      peak = 0,
      skid = 0
    for (let i = 0; i < 276; i++) {
      // Unwind after 70 ticks, correct to the left for half a second,
      // then turn right again and straighten for the exit.
      let steer = 0.8 * Math.max(0, Math.min(1, (i + 1) / 14, (80 - i) / 10))
      if (i >= 80 && i < 110) steer = -0.8
      if (i >= 130 && i < 211) steer = 1
      const command = {
        steer,
        brake: i < 45 ? 0.6 : 0,
        gas: +(i >= 53),
      }
      car.inputId = history.record(command, i * DT * 1000)
      car.heldFor = 0
      if (i % 6 === 0) packet = structuredClone(state)
      play(state, { driver: command })
      peak = Math.max(peak, Math.abs(car.slip) * deg)
      skid = Math.max(skid, car.skid)
      assert.ok(!car.spin && !car.lockup && !car.autoBrake && !car.off && !car.hits && onAsphalt(car))
      if (i < 53) assert.equal(car.throttle, 0)
      if (i === 109) assert.ok(car.steer < 0 && car.yaw < 0)
      if (i % 6 === 5) {
        const original = structuredClone(packet)
        const now = (i + 1) * DT * 1000
        const { pose } = history.replay(packet.cars[0], now, 0.1, packet.tick, now - 100, packet)
        for (const k of ['s', 'd', 'hdg', 'v', 'slip', 'yaw', 'steer', 'brake', 'throttle'])
          assert.ok(Math.abs(pose[k] - car[k]) < 1e-8, phase + ' ' + k)
        assert.deepEqual(packet, original)
      }
    }
    assert.ok(peak < 7 && skid > 0.5 && Math.abs(car.slip) * deg < 2)
    assert.ok(car.s > 2000 && car.v * 3.6 > 160 && Math.abs(car.d) < 2 && Math.abs(car.hdg) * deg < 3)
  }
})

test('stability removes only outward rotation, leaving driver corrections and contact intact', () => {
  for (const sign of [-1, 1]) {
    const c = { ...rolling(0, 135), yaw: sign, slip: -sign * 0.15, manual: true }
    const input = Object.freeze({ ...neutral, steer: -sign, shift: 1 })
    const assisted = { ...c }
    const unassisted = { ...c }
    step(assisted, input, DT, intermediate)
    step(unassisted, input, DT)
    assert.ok(assisted.yaw * sign > 0 && assisted.yaw * sign < unassisted.yaw * sign)
    for (const k of ['v', 'slip', 'skid', 'steer', 'throttle', 'brake', 'gear'])
      assert.equal(assisted[k], unassisted[k], k)
    assert.ok(assisted.steer * sign < 0 && assisted.gear === 3 && !assisted.brake && !assisted.throttle)

    for (const overrides of [
      { slip: -sign * 0.02 },
      { v: 50, slip: -sign * 0.07 }, // Normal scrub in a fast sweeper.
      { yaw: -sign * 0.5 }, // Already rotating towards the direction of travel.
      { bot: true },
      { impact: 0.5 },
      { wrecked: true },
    ]) {
      const car = { ...c, ...overrides }
      const raw = { ...car }
      step(car, input, DT, intermediate)
      step(raw, input, DT)
      assert.deepEqual(car, raw)
    }
  }
})

test('a delayed analog driver can link every corner including both hairpins at two paces', (t) => {
  // A test driver reacts one sample late. The seat stays Intermediate.
  // On the base both runs reach 45° body slip on asphalt in Turn 5.
  for (const [pace, interval, limit] of [
    ['intermediate', 6, 130],
    ['hard', 3, 122],
  ]) {
    const state = race([entry('driver')], 1, intermediate)
    const [car] = state.cars
    while (state.tick < 0) play(state, { driver: { clutch: true } })
    let pending,
      held,
      peak = 0
    while (!state.done && state.tick * DT < limit) {
      if (state.tick % interval === 0) {
        const next = driverInput(car, [car], DT, pace)
        held = pending || next
        pending = next
      }
      play(state, { driver: held })
      peak = Math.max(peak, Math.abs(car.slip) * deg)
      assert.ok(!car.hits && !car.off && !car.invalid && onAsphalt(car))
      assert.ok(peak < 11, 'slide at ' + car.s)
    }
    assert.ok(state.done && car.best && !car.penalty)
    t.diagnostic(`${pace} pace, ${car.last.toFixed(3)} s, peak slip ${peak.toFixed(2)}°`)
  }
})
