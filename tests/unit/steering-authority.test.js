import assert from 'node:assert/strict'
import test from 'node:test'
import { LENGTH, sample } from '../../src/circuit/track.js'
import { ENTRY, PIT_IN, FAST_LANE } from '../../src/circuit/pitlane.js'
import { DT, play, race } from '../../src/race/race.js'
import { assistedInput, gearInfo, lock, makeCar, steeringAssist, step } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, combineInput, keyOutput, keyState } from '../../src/ui/input-profile.js'

const power = { gas: 1, brake: 0 }
const rolling = (s, v = 35) => ({ ...makeCar(0), s, v, d: 0, gear: gearInfo(v).gear })

test('every metre keeps the entire steering range, including light inputs and the last bit of lock', () => {
  const c = rolling(0)
  for (let s = 0; s < LENGTH; s++) {
    const { k, width } = sample(s)
    c.s = s
    for (const side of [-1, 1]) {
      assert.equal(steeringAssist(c, 0), 0)
      for (const d of [0, -width, width, side * (width + 3)]) {
        c.d = d
        c.off = Math.abs(d) > width
        let previous = 0,
          last = 0
        for (const amount of [
          0.0001, 0.02, 0.1, 0.2, 0.3, 0.5, 0.64, 0.649, 0.65, 0.7, 0.9, 0.99, 0.9999, 1,
        ]) {
          const out = side * steeringAssist(c, side * amount)
          assert.ok(out >= amount && out <= amount + 0.03 && out <= 1)
          // No threshold jump, flat region, or lost analog precision.
          const slope = (out - last) / (amount - previous)
          assert.ok(slope >= 0.89 && slope <= 1.31)
          if (k * side <= 0.002 || amount >= 0.65 || c.off) assert.equal(out, amount)
          previous = amount
          last = out
        }
      }
    }
  }
})

test('a light turn-in adds a little real steering in both directions, even with no throttle', () => {
  for (const [s, side] of [
    [320, 1],
    [475, -1],
  ]) {
    const c = rolling(s, 15)
    const control = structuredClone(c)
    const input = Object.freeze({ gas: 0, brake: 0, steer: 0.2 * side })
    const addition = side * (steeringAssist(c, input.steer) - input.steer)
    assert.ok(addition > 0.02 && addition < 0.03)
    for (let tick = 0; tick < 30; tick++) {
      step(c, input, DT, { difficulty: 'beginner', cars: [c] })
      step(control, input, DT, { difficulty: 'intermediate', cars: [control] })
      assert.ok(!c.throttle && !c.brake && !control.throttle && !control.brake)
    }
    assert.ok(side * (c.steer - control.steer) > 0.005)
    assert.ok(side * (c.d - control.d) > 0.04)
  }
})

const idle = { left: 0, right: 0, gas: 0, brake: 0 }
test('a deliberate hold leaves the road and hits the wall on keys, stick and touch', (t) => {
  // 992 m, 126 km/h and a Standard left key used to stay within 4.6 m
  // for 150 ticks. The same loss occurred at the next three left starts.
  for (const s of [992, 1392, 2556, 2734, 1339, 2435]) {
    for (const side of [-1, 1])
      for (const device of ['keys', 'stick', 'touch']) {
        // Exercise the bare physics reproduction, active race and timed
        // qualifying paths with the same starting position and speed.
        const session = race([{ id: 'you' }], 1, { difficulty: 'beginner', qualifying: device === 'touch' })
        session.tick = 300
        const c = Object.assign(session.cars[0], rolling(s), { start: 'away', lap: 1 })
        let keys = keyState(),
          off,
          tick = 0
        const touch = { ...idle, gas: 1, [side < 0 ? 'left' : 'right']: 0.75 }
        while (tick < 150 && !c.hits) {
          keys = advanceKeys(keys, { left: side < 0, right: side > 0, gas: true }, DT, c.v)
          const input =
            device === 'keys'
              ? { ...keyOutput(keys), brake: 0 }
              : device === 'stick'
                ? { ...power, steer: steeringAxis(side) }
                : combineInput({ mode: 'auto', keys: idle, touch, shaped: keyOutput(keyState()), away: true })
          const command = assistedInput({ ...c }, input, DT, session)
          assert.ok(side * command.steer >= side * input.steer)
          if (device !== 'keys' || tick >= 25)
            assert.equal(command.steer, device === 'touch' ? side * 0.75 : side)
          const target = command.steer * lock(c.v)
          const rack = c.steer + (target - c.steer) * (1 - Math.exp(-8.1 * DT))
          if (device === 'keys') step(c, input, DT, session)
          else play(session, { you: input })
          assert.ok(Math.abs(c.steer - rack) < 1e-12)
          tick++
          if (c.off && side * c.d > sample(c.s).width) off ??= tick
        }
        assert.ok(off < tick && c.invalid && c.hits && c.damage.some(Boolean), `${s} ${side} ${device}`)
        if (device === 'keys') t.diagnostic(`${s} m, side ${side}: off at tick ${off}, impact at ${tick}`)
      }
  }
})

test('the driver can abort on the pit taper and retains steering until the entry line', () => {
  const r = race([{ id: 'you' }], Infinity, { difficulty: 'beginner' })
  const [c] = r.cars
  Object.assign(c, rolling(ENTRY + 2, 20))
  for (const steer of [1, 0.51, 0.5, 0.2, 0, -0.2, -1]) {
    assert.equal(assistedInput(c, { ...power, steer }, DT, r).steer, steer)
    play(r, { you: { ...power, steer } })
    assert.ok(!c.inPits)
  }
  assert.equal(c.pitEntry, false)
  Object.assign(c, rolling(PIT_IN - 0.5, 20), { d: FAST_LANE })
  play(r, { you: { ...power, steer: -1 } })
  assert.ok(c.steer < 0 && !c.inPits)
  play(r, { you: { ...power, steer: -1 } })
  assert.ok(c.inPits && c.s >= PIT_IN && !c.penalty)
})
