import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH } from '../../src/circuit/track.js'
import { order, play, race, serviceDuration } from '../../src/race/race.js'
import { ARM, FLOOR, TYRE, strike } from '../../src/sim/damage.js'
import { makeCar } from '../../src/sim/sim.js'
import { aids, condition, faults, gripCue, pitCue } from '../../src/trackday/feedback.js'
import { labelPoint, point } from '../../src/trackday/map.js'
import { gap } from '../../src/trackday/standings.js'
import { results } from '../../src/trackday/view.js'

test('Sepang wraps negative grid stations and full laps, heading follows the car', () => {
  assert.deepEqual(point(-12), point(LENGTH - 12))
  assert.deepEqual(point(0), point(5 * LENGTH))
  assert.equal(point(0, Math.PI).heading - point(0).heading, 180)
  assert.ok(point(40).x < point(0).x && point(40).y < point(0).y)
  for (let s = -5; s <= LENGTH; s += 10) {
    const placed = [point(s)]
    for (let i = 1; i < 8; i++) {
      const tag = labelPoint(point(s - i * 7), placed)
      for (const p of placed) assert.ok(Math.hypot(tag.x - p.x, tag.y - p.y) >= 23)
      placed.push(tag)
    }
  }
})

test('distance to the leader includes lapped cars, times require two finishers', () => {
  const leader = { s: LENGTH + 3 }
  assert.equal(gap(leader, leader), 'Leader')
  assert.equal(gap({ s: LENGTH - 5 }, leader), '+8 m')
  assert.equal(gap({ s: 0 }, leader), '+5546 m')
  leader.finish = 125
  assert.equal(gap({ s: LENGTH - 5 }, leader), '+8 m')
  assert.equal(gap({ finish: 126.125 }, leader), '+1.125 s')
  assert.equal(gap({ dnf: true }, leader), 'DNF')
})

test('GP strike, recovery and rejoin follow the actual service clock', () => {
  for (const laps of [1, Infinity]) {
    const state = race([{ id: 'solo' }], laps)
    state.tick = 150
    const [car] = state.cars
    Object.assign(car, { s: 171, lap: 1, start: 'away' })
    assert.equal(faults(car), null)
    strike(car, 19, -1, 1)
    assert.equal(gripCue(car, true), 'Front left impact')
    const report = faults(car, laps === Infinity)
    assert.match(report.title, /Wrecked/)
    assert.match(report.effect, /FL suspension broken/)
    assert.equal(report.action, 'Recover · ' + serviceDuration(car, laps === Infinity) + ' s')
    assert.equal(aids(car, 'beginner'), '')
    play(state, { solo: { reset: true } })
    assert.match(faults(car).action, /Repairs/)
    assert.ok(car.invalid)
    for (let i = 0; i < 1500 && car.repair; i++) play(state, {})
    assert.equal(faults(car), null)
    assert.match(gripCue(car), /Rejoining/)
    assert.ok(car.invalid)
  }
})

test('GP component faults use road bodywork, grip and handling consequences', () => {
  for (const [part, label, effect] of [
    [0, /Left front damage/, /front grip/],
    [2, /Rear damage/, /rear grip/],
    [TYRE + 2, /RL puncture/, /grip/],
    [ARM + 1, /FR suspension bent/, /Steering/],
    [FLOOR, /Floor damage/, /drag/],
  ]) {
    const car = makeCar(0)
    car.damage[part] = 0.7
    const result = faults(car)
    assert.match(result.title, label)
    assert.match(result.effect, effect)
  }
  assert.notEqual(condition(0.6, TYRE), condition(0.6, ARM))
})

test('assist, tyre and auto pit cues defer to service and handover', () => {
  const car = makeCar(0)
  assert.equal(aids(car, 'beginner'), 'Brake + steer assist')
  car.autoBrake = true
  assert.equal(aids(car, 'beginner'), 'Auto brake')
  assert.equal(aids(car, 'intermediate'), 'Traction + stability')
  assert.equal(aids(car, 'hard'), 'Aids off')
  car.spin = 0.5
  assert.equal(gripCue(car), 'Wheelspin')
  Object.assign(car, { s: -500, d: 12, v: 40 })
  assert.match(pitCue(car, []), /Brake · Pit in 59 m/)
  assert.doesNotMatch(pitCue(car, [], true), /Brake/)
  Object.assign(car, { s: -100, inPits: true })
  assert.equal(aids(car, 'beginner'), '')
  assert.match(pitCue(car, []), /136 m/)
  car.pitService = 2.45
  assert.match(pitCue(car, []), /2.45 s/)
  Object.assign(car, { s: 202, pitService: 0, pitServed: true })
  assert.equal(pitCue(car, []), 'Take over in 38 m')
  Object.assign(car, { inPits: false, pitHandover: 1 })
  assert.match(pitCue(car, []), /You drive/)
})

test('a pit penalty reverses classified order without changing lap times or awarding a DNF', () => {
  const first = {
    id: 'a',
    carId: 'i20',
    name: 'First',
    finish: 150.125,
    penalty: 5,
    last: 149.125,
    best: 149.125,
  }
  const winner = { id: 'b', carId: 'venue', name: 'Second', finish: 153, penalty: 0 }
  const retired = { id: 'c', carId: 'xcent', name: 'Retired', finish: 0, dnf: true }
  const state = { cars: [first, winner, retired] }
  const html = results(state, 'a', order)
  assert.ok(html.indexOf('Second') < html.indexOf('First'))
  assert.match(
    html,
    /Second[\s\S]*2:33.000[\s\S]*First[\s\S]*2:35.125[\s\S]*\+5 s penalty[\s\S]*Retired[\s\S]*DNF/,
  )
  assert.equal(gap(first, winner), '+2.125 s')
  assert.equal(gap(winner, winner), '2:33.000')
  assert.equal(first.last, 149.125)
  assert.equal(first.best, 149.125)
  delete first.penalty
  assert.match(results({ cars: [first] }, 'a', order), /2:30.125/)
})
