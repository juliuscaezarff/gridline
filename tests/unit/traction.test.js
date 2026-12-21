import assert from 'node:assert/strict'
import test from 'node:test'
import { controlHistory } from '../../src/net/prediction.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { makeCar, step } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, keyOutput, keyState } from '../../src/ui/input-profile.js'
import { driverInput } from '../support/driver.js'

const intermediate = { difficulty: 'intermediate' }
// Angle of travel at the rear axle, 46% of the 3.6 m wheelbase behind
// the centre of mass. The wheels can slide sideways with zero spin.
function rearAngle(c) {
  const across = c.v * Math.sin(c.slip) - 1.656 * c.yaw
  return Math.abs(Math.atan2(across, Math.max(10, c.v * Math.cos(c.slip)))) * (180 / Math.PI)
}

test('progressive keyboard turns limit rear slip under power in both directions', (t) => {
  // Turn, station, entry speed, direction, minimum speed after 1.5 s.
  for (const [turn, s, kmh, dir, exit] of [
    [1, 353, 65, 1, 71],
    [2, 478, 56, -1, 67],
    [5, 1587, 115, -1, 120],
    [6, 1850, 115, 1, 118],
    [7, 2275, 72, 1, 76],
    [8, 2388, 76, 1, 79],
  ]) {
    const c = { ...makeCar(0), s, d: 0, v: kmh / 3.6 }
    let keys = keyState(),
      peak = 0,
      skid = 0
    for (let i = 0; i < 90; i++) {
      keys = advanceKeys(keys, { left: dir < 0, right: dir > 0, gas: i >= 15 }, DT, c.v)
      step(c, { ...keyOutput(keys), brake: 0 }, DT, intermediate)
      peak = Math.max(peak, rearAngle(c))
      skid = Math.max(skid, c.skid)
      assert.ok(c.steer * dir > 0 && !c.brake && !c.autoBrake)
      assert.ok(!c.spin && !c.lockup && c.wheelSlip.every((x) => x === 0))
      assert.ok(c.surface === 'asphalt' && !c.off && !c.hits)
    }
    t.diagnostic(
      `T${turn} rear ${peak.toFixed(2)}°, skid ${skid.toFixed(2)}, exit ${(3.6 * c.v).toFixed(1)} km/h`,
    )
    assert.ok(peak < 4.8, `T${turn} slid ${peak}°`)
    assert.ok(skid > 0.1 && skid < 0.4) // Front scrub still reaches the driver.
    assert.ok(c.throttle > 0.99 && 3.6 * c.v > exit)
  }
})

test('moderate stick, partial trigger and a manual upshift match unassisted driving below the limit', () => {
  for (const [s, kmh, dir] of [
    [2275, 72, 1],
    [478, 56, -1],
  ]) {
    const c = { ...makeCar(0), s, d: 0, v: kmh / 3.6, manual: true }
    const raw = structuredClone(c)
    for (let i = 0; i < 60; i++) {
      const stick = Math.max(0, Math.min(1, (i + 1) / 16, (54 - i) / 12))
      const input = Object.freeze({
        steer: steeringAxis(dir * 0.75 * stick),
        gas: i >= 15 ? 0.45 : 0,
        brake: 0,
        shift: i === 30 ? 1 : 0,
      })
      step(c, input, DT, intermediate)
      step(raw, input, DT)
      assert.deepEqual(c, raw)
    }
    assert.ok(c.gear === 2 && !c.off && !c.hits)
  }
})

test('brake, turn, squeeze the trigger and unwind on fresh and worn tyres', () => {
  // Minimum exit speeds (km/h) keep a broad torque cut from passing
  // simply by slowing the car throughout the corner.
  for (const [s, kmh, dir, exit55, exit60, exit100, worn60] of [
    [398, 84, 1, 101, 97, 101, 89],
    [449, 74, -1, 95, 92, 95, 81],
    [2252, 91, 1, 100, 94, 99, 86],
    [2363, 94, 1, 101, 93, 99, 85],
  ]) {
    for (const [axis, gas, worn, minExit] of [
      [0.96, 0.55, false, exit55],
      [1, 0.6, false, exit60],
      [1, 1, false, exit100],
      [1, 0.6, true, worn60],
    ]) {
      const c = { ...makeCar(0), s, d: 0, v: kmh / 3.6 }
      if (worn) {
        c.tyreWear.fill(0.7)
        c.surfaceHeat.fill(0.6)
      }
      let peak = 0,
        speedAtRelease
      for (let i = 0; i < 150; i++) {
        // 0.4 s braking, 16 ticks of turn-in. Start opening the throttle
        // after 0.7 s and finish squeezing it while centring the stick.
        const stick = Math.max(0, Math.min(1, (i - 23) / 16, (110 - i) / 14))
        const input = {
          steer: steeringAxis(dir * axis * stick),
          brake: i < 24 ? 0.68 : 0,
          gas: i < 42 ? 0 : Math.min(1, gas + Math.max(0, i - 96) / 20),
        }
        step(c, input, DT, intermediate)
        peak = Math.max(peak, rearAngle(c))
        assert.ok(!c.off && !c.hits && c.surface === 'asphalt')
        assert.ok(!c.autoBrake && !c.spin && !c.lockup && c.steer * dir >= 0)
        if (i === 23) assert.ok(c.brake > 0.67 && !c.throttle)
        if (i === 95) {
          speedAtRelease = c.v
          assert.ok(Math.abs(c.throttle - gas) < 1e-4 && c.brake < 1e-6)
        }
        if (i >= 118) assert.ok(rearAngle(c) < 2)
      }
      assert.ok(peak < (worn ? 5 : 4.7), `${s} m, ${gas} trigger, rear ${peak}°`)
      assert.ok(3.6 * c.v >= minExit, `${s} m, ${gas} trigger, exit ${3.6 * c.v} km/h`)
      assert.ok(c.v > speedAtRelease + 4 && c.throttle > 0.99)
      assert.ok(rearAngle(c) < 0.2 && Math.abs(c.yaw) < 0.05)
    }
  }
})

test('a sliding rear tyre cannot regain drive just because its lateral force has peaked', () => {
  // With zero body slip and a centred rack, changing yaw changes tyre
  // angles without projecting any lateral force into forward acceleration.
  for (const dir of [-1, 1]) {
    function speed(angle) {
      const v = 20
      const yaw = (dir * v * Math.tan(angle)) / 1.656
      const c = { ...makeCar(0), s: 0, d: 0, v, yaw, ay: dir * 15, throttle: 1 }
      step(c, { steer: 0, gas: 1, brake: 0 }, DT, intermediate)
      return c.v
    }
    const peak = speed(0.105)
    assert.ok(speed(0.05) > peak)
    assert.ok(speed(0.16) <= peak + 1e-9)
  }
})

test('a powered slide settles on unwind and replays from the same race or qualifying packet', () => {
  for (const qualifying of [false, true])
    for (const dir of [-1, 1])
      for (const gas of [0.6, 1]) {
        const server = race([entry('driver', { manual: true })], 1, { ...intermediate, qualifying })
        server.tick = 300
        const history = controlHistory()
        const control = { steer: 0, gas, brake: 0 }
        const [car] = server.cars
        Object.assign(car, {
          s: 0,
          d: 0,
          start: 'away',
          lap: 1,
          v: 105 / 3.6,
          gear: 2,
          ay: dir * 18,
          yaw: dir * 0.8,
          slip: -dir * 0.09,
          steer: dir * 0.11,
          throttle: gas,
          inputId: history.record(control, 0),
          heldFor: 0,
        })
        assert.ok(rearAngle(car) > 7)
        const packet = structuredClone(server)
        const snapshot = structuredClone(packet)
        for (let i = 1; i <= 45; i++) {
          play(server, { driver: control })
          assert.ok(!car.spin && !car.brake && !car.off && !car.hits)
          if (i === 6) {
            const { pose } = history.replay(packet.cars[0], 100, 0.1, packet.tick, 0, packet)
            for (const k of ['v', 's', 'd', 'steer', 'yaw', 'slip', 'ax', 'ay'])
              assert.ok(Math.abs(pose[k] - car[k]) < 1e-8, k)
            assert.deepEqual(packet, snapshot)
          }
          if (i >= 32) assert.ok(rearAngle(car) < 2)
        }
        assert.ok(car.v > 105 / 3.6 && car.gear === 2 && Math.abs(car.yaw) < 0.05)
      }
})

test('a scripted Intermediate keyboard driver completes clean laps at two paces', (t) => {
  // Only the reference pace changes. Both use an Intermediate human seat.
  for (const pace of ['intermediate', 'hard']) {
    const state = race([entry('driver')], 1, intermediate)
    const [car] = state.cars
    while (state.tick < 0) play(state, { driver: { clutch: true } })
    // Sample the reference driver every 50 ms. Send only key holds, with
    // a small dead band and a little lead for the keyboard's steering ramp.
    let keys = keyState(),
      held,
      peak = 0,
      scrubbing = 0
    while (!state.done && state.tick < 150 / DT) {
      if (state.tick % 3 === 0) {
        const { steer, gas, brake } = driverInput(car, [car], DT, pace)
        const current = keyOutput(keys).steer
        held = {
          left: steer < -0.03 && steer < current + 0.06,
          right: steer > 0.03 && steer > current - 0.06,
          gas: gas > 0.15,
          brake: brake > 0.14,
        }
      }
      keys = advanceKeys(keys, held, DT, car.v, 1, car.start === 'away')
      play(state, { driver: { ...keyOutput(keys), brake: +held.brake } })
      assert.ok(!car.off && !car.hits && !car.spin && !car.invalid)
      if (held.gas && !car.finish) {
        const rear = rearAngle(car)
        peak = Math.max(peak, rear)
        if (rear > 4.33) scrubbing += DT // Rear scrub starts at 72% of 0.105 rad.
      }
    }
    t.diagnostic(
      `${pace} pace · ${car.last.toFixed(3)} s, peak powered rear slip ${peak.toFixed(2)}°, scrub ${scrubbing.toFixed(2)} s`,
    )
    assert.ok(state.done && car.best && !car.penalty)
    assert.ok(peak < 5.4 && scrubbing < 0.4)
  }
})
