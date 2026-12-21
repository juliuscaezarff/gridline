import test from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, locate, sample } from '../../src/circuit/track.js'
import { lock } from '../../src/sim/sim.js'
import { lapTracker } from '../../src/net/leaderboard.js'
import { cars } from '../../src/trackday/roster.js'
import { DT, order, play, race } from '../../src/trackday/race.js'
import { driver } from '../support/trackday-driver.js'

const players = cars.map(({ id }, i) => ({ id: 'seat' + i, carId: id, name: 'Driver ' + i }))
const solo = (carId, settings) => race([{ id: 'solo', carId, name: 'Solo' }], settings)
const roundTrip = (state) => JSON.parse(JSON.stringify(state))

test('fresh grids, clean plates, held controls, reset pulses and a common stationary GO', () => {
  assert.equal(DT, 1 / 60)
  const entries = [
    { id: 'a', carId: 'venue', name: '   Sky  Lane ' },
    { id: 'b', carId: 'venue' },
  ]
  const state = race(entries)
  const [a, b] = state.cars
  assert.equal(state.phase, 'race')
  assert.equal(state.difficulty, 'intermediate')
  assert.ok(!('performance' in state))
  assert.equal(state.laps, 1)
  assert.equal(state.tick, -180)
  assert.equal(a.name, 'Sky Lane')
  assert.equal(b.name, 'Driver')
  assert.ok(b.s < a.s && a.s < 0)
  assert.throws(() => solo('__proto__'), RangeError)
  const grid = roundTrip(state)
  const inputs = { a: { gas: 1, steer: 1, reset: true, headlights: true }, b: { brake: 1 } }
  for (let i = 0; i < 180; i++) play(state, inputs)
  assert.equal(state.tick, 0)
  assert.equal(inputs.a.reset, false)
  assert.equal(a.headlights, true)
  assert.equal(a.s, grid.cars[0].s)
  assert.equal(a.v, 0)
  assert.equal(a.lap, 0)
  play(state, inputs)
  assert.ok(a.v > 0 && a.steer > 0 && a.s > grid.cars[0].s)
  assert.equal(b.v, 0)
  assert.ok(b.brake > 0 && b.brake < 1)
  assert.equal(b.headlights, false)
  const neutral = structuredClone(state)
  play(neutral)
  play(state, { a: { steer: Infinity, gas: NaN, brake: '1' } })
  assert.deepEqual(state, neutral)
  assert.equal(a.headlights, false)
  assert.deepEqual(roundTrip(state), state)
  assert.deepEqual(race(entries), grid)
})

// No direct state writes. Choose controls every 50 or 100 ms. Check actual
// world travel as well as unwrapped distance, including the timing seam.
function runLaps(state, laps, keys = false) {
  const c = state.cars[0]
  const times = []
  let controls,
    distance = 0,
    start = 0
  let p = locate(c.s, c.d)
  for (let i = 0; i < (300 * laps) / DT && times.length < laps; i++) {
    if (i % (keys ? 3 : 6) === 0) {
      const input = driver(c)
      if (keys) {
        const turn = Math.abs(input.steer) > (0.32 * Math.abs(c.steer)) / lock(c.v) + 0.025
        input.steer = turn ? Math.sign(input.steer) : 0
      }
      controls = { solo: input }
    }
    const before = c.s
    play(state, controls)
    const q = locate(c.s, c.d)
    const travel = Math.hypot(p.x - q.x, p.z - q.z)
    assert.ok(travel < 1.5 && c.s >= before && c.s - before < 1.5)
    assert.ok(Math.abs(c.d) < q.width)
    assert.ok(Number.isInteger(c.gear) && c.gear >= 1 && c.gear <= 8 && c.rpm >= 4200 && c.rpm <= 13600)
    distance += travel
    p = q
    if (before < 0 && c.s >= 0) {
      assert.equal(c.lap, 1)
      assert.ok(c.split > 0 && !c.finish && !state.done && !c.last && !c.best)
      start = c.split
    }
    if (c.s >= (times.length + 1) * LENGTH) {
      assert.ok(start && c.last > 105 && c.last < 180)
      times.push(c.last)
      assert.equal(c.best, Math.min(...times))
      assert.deepEqual(c.validLap, { number: times.length, time: c.last })
      const crossed = c.finish || c.split
      assert.ok(Math.abs(crossed - start - c.last) < 1e-8)
      assert.ok(crossed <= state.tick * DT && crossed > (state.tick - 1) * DT)
      start = crossed
    }
    assert.equal(state.done, state.phase === 'race' && times.length === laps)
  }
  assert.equal(times.length, laps)
  assert.ok(distance > 0.98 * laps * LENGTH && distance < 1.02 * laps * LENGTH)
  assert.deepEqual(roundTrip(state), state)
  return times
}

test('each model repeats a full 60 Hz lap and restart exactly', (t) => {
  for (const { id } of cars) {
    const state = solo(id)
    const [lap] = runLaps(state, 1)
    assert.ok(state.cars[0].finish > lap)
    const again = solo(id)
    assert.deepEqual(runLaps(again, 1), [lap])
    assert.deepEqual(again, state)
    play(state, { solo: { reset: true } })
    assert.deepEqual(state, again)
    t.diagnostic(`${id} lap ${lap.toFixed(3)} s, flag ${state.cars[0].finish.toFixed(3)} s`)
  }
})

test('practice starts immediately and keeps timing, digital keys finish three laps and analog finishes five', () => {
  const practice = solo('i20', { laps: 0 })
  assert.equal(practice.tick, 0)
  assert.equal(practice.phase, 'practice')
  runLaps(practice, 2)
  assert.equal(practice.cars[0].lap, 3)
  assert.equal(practice.cars[0].finish, 0)
  assert.equal(practice.done, false)
  for (const laps of [3, 5]) {
    const state = solo('vitara', { laps })
    runLaps(state, laps, laps === 3)
    assert.equal(state.cars[0].lap, laps)
    assert.ok(state.cars[0].finish)
  }
})

test('a live field with four different lines classifies by crossing time, independent of grid order', (t) => {
  const state = race(players)
  let replay = roundTrip(state)
  const lanes = [-4.5, 4.5, -1.5, 1.5]
  const controls = {}
  for (let i = 0; i < 300 / DT && !state.done; i++) {
    if (i % 6 === 0) {
      state.cars.forEach((car, j) => {
        controls[car.id] = driver(car, lanes[j])
      })
    }
    play(state, controls)
    play(replay, controls)
    if (i % 3 === 2) {
      replay = roundTrip(replay)
      assert.deepEqual(replay, state)
    }
    for (const car of state.cars) assert.ok(Math.abs(car.d) < sample(car.s).width)
  }
  assert.ok(state.done)
  assert.deepEqual(replay, state)
  const result = roundTrip(state).cars.sort(order)
  assert.deepEqual(
    result.map((c) => c.carId),
    ['vitara', 'venue', 'xcent', 'i20'],
  )
  for (let i = 0; i < result.length; i++) {
    const c = result[i]
    assert.ok(c.finish > (result[i - 1]?.finish || 0) && c.s >= LENGTH && !c.dnf)
    t.diagnostic(`${i + 1}. ${c.carId} ${c.finish.toFixed(3)} s`)
  }
})

test('a backwards crossing, recross or recovery cannot skip the rest of the lap', () => {
  const state = solo('i20', { laps: 0 })
  const c = state.cars[0]
  while (!c.lap && state.tick < 300) play(state, { solo: { gas: 1 } })
  const split = c.split
  assert.ok(split > 0)
  c.hdg = Math.PI
  for (let i = 0; i < 30; i++) play(state)
  assert.ok(c.s < 0)
  const before = c.s
  const inputs = { solo: { gas: 1, reset: true, headlights: true } }
  play(state, inputs)
  assert.equal(c.s, before)
  assert.ok(c.repair > 0 && c.invalid && !c.ghost && !inputs.solo.reset)
  for (let i = 1; i < 45; i++) play(state, inputs)
  assert.equal(c.s, before)
  assert.equal(c.hdg, 0)
  assert.equal(c.v, 0)
  assert.ok(c.headlights && c.ghost === 1.6 && !c.repair)
  for (let i = 0; i < 120; i++) play(state, inputs)
  assert.ok(c.s > 0 && !c.ghost)
  assert.equal(c.lap, 1)
  assert.equal(c.split, split)
  assert.equal(c.best, 0)
  assert.equal(c.last, 0)
  assert.equal(c.validLap, undefined)
})

test('server departures, same-tick finishes and time limits give a frozen classification', () => {
  const state = race(players)
  const [a, b, c, d] = state.cars
  state.tick = 12000
  Object.assign(a, { lap: 1, split: 2, s: LENGTH - 0.2, v: 20 })
  Object.assign(b, { lap: 1, split: 2, s: LENGTH - 0.1, v: 20 })
  Object.assign(c, { s: 100, dnf: true, v: 10 })
  play(state, { [c.id]: { gas: 1 } })
  assert.ok(b.finish > 200 && b.finish < a.finish && a.finish < 200 + DT)
  assert.ok(!state.done && !c.finish && !c.v && c.s === 100)
  assert.deepEqual(state.cars.toSorted(order), [b, a, d, c])
  for (let i = 0; i < 180 / DT; i++) play(state)
  assert.ok(state.done && d.dnf && !d.finish)
  assert.deepEqual(state.cars.toSorted(order), [b, a, c, d])
  const final = roundTrip(state)
  play(state)
  assert.deepEqual(state, final)
  const grid = race(players)
  for (const car of grid.cars) car.dnf = true
  play(grid)
  assert.ok(grid.done)
  const idle = solo('venue')
  for (let i = 0; i < 603 / DT; i++) play(idle)
  assert.ok(idle.done && idle.cars[0].dnf && !idle.cars[0].finish)
})

test('crossings on either side of the fractional flag cutoff in the same tick classify separately', () => {
  const state = race(players.slice(0, 3))
  const [winner, early, late] = state.cars
  state.tick = 380 * 60
  winner.finish = 200.008
  Object.assign(early, { lap: 1, split: 2, s: LENGTH - 0.05, v: 20 })
  Object.assign(late, { lap: 1, split: 2, s: LENGTH - 0.25, v: 20 })
  play(state)
  assert.ok(state.done && early.finish > 380 && early.finish < 380.008 && !early.dnf)
  assert.deepEqual(early.validLap, { number: 1, time: early.last })
  assert.equal(late.validLap, undefined)
  assert.ok(late.s > LENGTH && late.dnf && !late.finish && !late.last && !late.best)
})

test('partial lap at GO and a reverse pass over the line cannot issue a clean time', () => {
  const state = solo('i20', { laps: 1 })
  const [c] = state.cars
  state.tick = -1
  c.s = 20
  play(state)
  assert.ok(c.lap === 1 && c.invalid && !c.split && !c.validLap)
  state.tick = 130 / DT
  Object.assign(c, { s: LENGTH - 0.1, v: 20 })
  play(state)
  assert.ok(state.done && c.finish && c.last && !c.best && !c.validLap)

  const practice = solo('vitara', { laps: 0 })
  const [reverse] = practice.cars
  Object.assign(reverse, { s: 0.1, v: 20, hdg: Math.PI, lap: 1, split: 1 })
  practice.tick = 130 / DT
  play(practice)
  assert.ok(reverse.s < 0 && !reverse.last && !reverse.validLap)
  reverse.hdg = 0
  play(practice)
  assert.ok(reverse.s > 0 && reverse.split === 1 && !reverse.best && !reverse.validLap)
})

test('two wheels on asphalt count, a slower clean lap updates the marker, four off do not', () => {
  const state = solo('venue', { laps: 3 })
  const [c] = state.cars
  const tracker = lapTracker()
  tracker.bind(c)
  const edge = sample(0).width
  function cross(lap, seconds, d) {
    state.tick = seconds / DT
    Object.assign(c, { s: LENGTH * lap - 0.1, v: 20, d })
    play(state)
  }
  c.lap = 1
  c.split = 1
  cross(1, 126, -edge - 0.6)
  assert.ok(c.best > 125)
  const best = c.best
  assert.deepEqual(c.validLap, { number: 1, time: best })
  assert.equal(tracker.take(state, c), best)
  cross(2, 256, 0)
  assert.equal(c.best, best)
  assert.ok(c.last > best)
  const second = { number: 2, time: c.last }
  assert.deepEqual(c.validLap, second)
  assert.equal(tracker.take(state, c), second.time)
  cross(3, 376, -edge - 0.9)
  assert.ok(state.done && c.finish && c.last < best && c.off)
  assert.equal(c.best, best)
  assert.deepEqual(c.validLap, second)
  assert.equal(tracker.take(state, c), undefined)
})

test('a late recovery costs 1.5 s, invalidates the finish and cannot issue a marker', () => {
  const state = solo('xcent')
  const [c] = state.cars
  state.tick = 120 / DT
  Object.assign(c, { s: LENGTH - 0.1, lap: 1, split: 1, v: 30 })
  const controls = { solo: { gas: 1, reset: true } }
  for (let i = 0; i < 90; i++) play(state, controls)
  assert.ok(c.invalid && !c.finish && !c.v && c.ghost === 1.6 && !c.repair)
  for (let i = 0; i < 60 && !state.done; i++) play(state, controls)
  assert.ok(state.done && c.finish > 121.5 && c.last && !c.best && !c.validLap)
})

test('a retired seat cannot cross, block traffic, give a tow or trigger Beginner brakes', () => {
  const state = race(players.slice(0, 2), { difficulty: 'beginner' })
  const [a, b] = state.cars
  state.tick = 120 / DT
  Object.assign(a, { s: LENGTH - 0.1, d: 0, lap: 1, split: 1, v: 35, dnf: true })
  Object.assign(b, { s: LENGTH - 5, d: 0, lap: 1, split: 1, v: 60 })
  const inputs = { [a.id]: { gas: 1 }, [b.id]: { gas: 1 } }
  play(state, inputs)
  assert.ok(!a.finish && !a.validLap && !a.last && !a.v && a.s === LENGTH - 0.1)
  assert.ok(!b.hits && !b.autoBrake && !b.draft)
  for (let i = 0; i < 10; i++) play(state, inputs)
  assert.ok(state.done && b.validLap && !a.validLap)
})

test('a pit speeding penalty changes classification without changing the lap or finish time', () => {
  const state = race(players.slice(0, 2))
  const [a, b] = state.cars
  state.tick = 120 / DT
  Object.assign(a, { s: LENGTH - 0.1, lap: 1, split: 1, v: 20, penalty: 5 })
  Object.assign(b, { s: LENGTH - 0.2, lap: 1, split: 1, v: 20 })
  play(state)
  assert.ok(state.done && a.finish < b.finish && a.validLap.time < b.validLap.time)
  assert.deepEqual(state.cars.toSorted(order), [b, a])
})
