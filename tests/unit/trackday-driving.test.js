import test from 'node:test'
import assert from 'node:assert/strict'
import { checkLap } from '../../server/leaderboard-rules.js'
import { LENGTH, sample } from '../../src/circuit/track.js'
import { FAST_LANE, PIT_IN, HAND_BACK } from '../../src/circuit/pitlane.js'
import { undamaged } from '../../src/sim/damage.js'
import { cars } from '../../src/trackday/roster.js'
import { DT, race, play } from '../../src/trackday/race.js'
import { driver } from '../support/trackday-driver.js'
import { reference, replay } from '../support/trackday-oracle.js'

const gas = { steer: 0, gas: 1, brake: 0 }
const brake = { steer: 0, gas: 0, brake: 1 }
const released = { steer: 0, gas: 0, brake: 0 }

// Put GP and the selected road car in identical situations. Use separate
// arrays even for damage and tyres, then compare every field on every tick.
function scenario(carId, difficulty, initial = [{}], laps = 1) {
  const players = initial.map((_, i) => ({ id: 'p' + i, carId: i ? 'venue' : carId, name: 'Test ' + i }))
  const state = race(players, { difficulty, laps })
  const gp = reference(state)
  for (const session of [state, gp]) {
    session.tick = 0
    session.cars.forEach((car, i) => Object.assign(car, structuredClone(initial[i])))
  }
  function tick(...inputs) {
    const controls = Object.fromEntries(inputs.map((input, i) => ['p' + i, { ...input }]))
    const original = structuredClone(controls)
    play(state, controls)
    replay(gp, state, original)
    for (const input of Object.values(controls)) if ('reset' in input) assert.equal(input.reset, false)
  }
  return { state, gp, cars: state.cars, tick }
}

for (const difficulty of ['beginner', 'intermediate', 'hard']) {
  test(difficulty + ' matches GP throughout a clean lap on all four bodies', (t) => {
    for (const { id } of cars) {
      const {
        state,
        cars: [c],
        tick,
      } = scenario(id, difficulty)
      let input,
        left = false,
        right = false,
        braking = false,
        top = 0
      while (!state.done && state.tick < 180 / DT) {
        if (state.tick % 3 === 0) input = driver(c)
        tick(input)
        left ||= c.steer < -0.05
        right ||= c.steer > 0.05
        braking ||= c.brake > 0.5
        top = Math.max(top, c.v)
      }
      assert.ok(left && right && braking && top > 80 && c.wear > 0.1)
      assert.ok(state.done && !c.dnf && !c.hits && c.best > 116 && c.finish > c.best)
      assert.deepEqual(c.validLap, { number: 1, time: c.best })
      const lap = checkLap({
        board: state.difficulty,
        ms: Math.round(c.validLap.time * 1000),
        invalid: false,
        gearbox: c.manual ? 'manual' : 'automatic',
        input: 'controller',
        nickname: c.name,
      })
      assert.ok(lap.ok && lap.board === difficulty && lap.gearbox === 'automatic')
      t.diagnostic(id + ' ' + c.best.toFixed(3) + ' s, ' + (top * 3.6).toFixed(1) + ' km/h')
    }
  })

  test(difficulty + ' reproduces GP braking, missed Turn 1, gravel and hard wall recovery', () => {
    for (const { id } of cars) {
      const stop = scenario(id, difficulty, [{ s: 50, v: 50, lap: 1 }])
      const [stopped] = stop.cars
      for (let i = 0; i < 300 && stopped.v; i++) stop.tick(brake)
      assert.equal(stopped.v, 0)
      assert.ok(Math.abs(stopped.s - 50 - (difficulty === 'beginner' ? 71.79 : 82.15)) < 0.01)

      const wide = scenario(id, difficulty)
      const [miss] = wide.cars
      let assisted = false
      for (let i = 0; i < 1200 && !miss.invalid; i++) {
        wide.tick(gas)
        assisted ||= miss.autoBrake
      }
      assert.equal(assisted, difficulty === 'beginner')
      assert.ok(miss.invalid && miss.off && miss.d < -sample(miss.s).width && miss.s < 400)

      const gravel = scenario(id, difficulty, [{ s: 365, d: -40, lap: 1 }])
      for (let i = 0; i < 180; i++) gravel.tick(gas)
      const [trapped] = gravel.cars
      assert.equal(trapped.surface, 'gravel')
      assert.ok(trapped.invalid)
      assert.ok(Math.abs(trapped.v - (difficulty === 'hard' ? 3.95 : 6.69)) < 0.01)

      const wall = scenario(id, difficulty, [{ s: 10, lap: 1, d: 11.9, v: 48, hdg: 0.44, penalty: 5 }])
      const [c] = wall.cars
      wall.tick(gas)
      assert.deepEqual([c.hitSide, c.hitEnd, c.hits, c.impact, c.wrecked], [1, 1, 1, 1, true])
      assert.ok(c.v < 36 && c.damage[1] === 1)
      for (let i = 0; i < 240; i++) wall.tick(gas)
      assert.equal(c.v, 0)
      const { s, damage } = c
      wall.tick({ ...gas, reset: true })
      assert.equal(c.repair, 15 - DT)
      for (let i = 1; i < 899; i++) wall.tick({ ...gas, reset: i === 77 })
      assert.ok(c.repair > 0 && c.wrecked && !c.ghost && c.invalid)
      assert.deepEqual(c.damage, damage)
      wall.tick(gas)
      assert.deepEqual([c.s, c.v, c.repair, c.ghost, c.penalty, c.invalid], [s, 0, 0, 1.6, 5, true])
      assert.ok(!c.wrecked && c.d === 3.3 && !c.hdg)
      assert.deepEqual(c.damage, undamaged())
      for (let i = 0; i < 97; i++) wall.tick(gas)
      assert.ok(!c.ghost && c.v > 0 && c.invalid)
    }
  })

  test(difficulty + ' matches GP drafting, two-car damage and disabled cars across the lap seam', () => {
    for (const { id } of cars) {
      const {
        cars: [a, b],
        tick,
      } = scenario(
        id,
        difficulty,
        [
          { s: 14, d: 0, v: 35, lap: 1 },
          { s: LENGTH - 5, d: 0, v: 65, lap: 1 },
        ],
        3,
      )
      tick(gas, gas)
      assert.ok(b.draft > 0.8 && b.draft < 1)
      assert.equal(b.autoBrake, difficulty === 'beginner')
      for (let i = 0; i < 60 && !a.hits; i++) tick(brake, gas)
      assert.ok(a.hits && b.hits && a.wrecked && b.wrecked)
      assert.ok(a.damage[2] && b.damage[0] && b.damage[1])
      assert.deepEqual([a.hitEnd, b.hitEnd], [-1, 1])
      assert.ok(a.v > 35 && b.v < 50 && a.lap === 1 && b.lap === 2)
      for (let i = 0; i < 300; i++) tick(gas, gas)
      assert.equal(a.v, 0)
      assert.equal(b.v, 0)
    }
  })

  test(difficulty + ' honors GP pit entry, penalty, automatic service and handover despite reset', () => {
    const damage = undamaged()
    damage[0] = 1
    const {
      state,
      gp,
      cars: [c],
      tick,
    } = scenario('xcent', difficulty, [{ s: LENGTH + PIT_IN - 0.1, d: FAST_LANE, lap: 1, v: 32, damage }], 3)
    state.tick = gp.tick = 120 / DT
    tick(released)
    assert.ok(c.inPits && c.pitSpeeding && c.penalty === 5)
    let service = 0
    for (let i = 0; i < 3000 && c.inPits; i++) {
      if (c.pitService) service++
      tick({ ...gas, steer: -1, reset: true })
      assert.ok(!c.repair && !c.invalid)
    }
    assert.equal(service, 459)
    assert.ok(!c.inPits && c.pitHandover && c.s >= LENGTH + HAND_BACK && c.gear === 1)
    assert.equal(c.penalty, 5)
    assert.deepEqual(c.damage, undamaged())
    assert.deepEqual(c.validLap, { number: 1, time: c.last })
  })
}

test('a survivable impact reduces performance until repair', () => {
  const {
    state,
    cars: [c],
    tick,
  } = scenario('vitara', 'hard', [{ s: 10, lap: 1, d: 11.9, v: 36, hdg: 0.3 }])
  tick(gas)
  assert.ok(c.hits && c.damage[1] && !c.wrecked)
  const clean = structuredClone(state)
  clean.cars[0].damage = undamaged()
  for (let i = 0; i < 20; i++) {
    tick(gas)
    play(clean, { p0: gas })
  }
  assert.ok(c.v < clean.cars[0].v && c.yaw !== clean.cars[0].yaw)
})
