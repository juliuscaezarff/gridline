import test from 'node:test'
import assert from 'node:assert/strict'
import { driverInput } from '../support/driver.js'
import { entry, grid } from '../../src/race/roster.js'
import { race, play, DT, officialTime, rolling } from '../../src/race/race.js'
import { gearInfo, makeCar } from '../../src/sim/sim.js'
import { lightCount } from '../../src/race/start.js'
import { results } from '../../src/ui/interface.js'
import { LENGTH } from '../../src/circuit/track.js'
import {
  IDLE_SECONDS,
  LINEUP_SECONDS,
  ROLL_SECONDS,
  SESSION_SECONDS,
  sessionTime,
} from '../../src/race/qualifying.js'

const gas = { gas: 1, steer: 0, brake: 0 }
const qualify = { qualifying: true }

test('a guest on pole still waits for the original host to start a rematch', () => {
  const r = race([entry('guest'), entry('host', { driver: 1 })], 1)
  r.host = 'host'
  assert.doesNotMatch(results(r, r.cars[0], true), /data-a="again"/)
  assert.match(results(r, r.cars[1], true), /data-a="again"/)
})
const solo = () => {
  const seats = grid([entry('you', { driver: 9, setup: 1, bias: 58 })], true)
  seats.splice(3, 0, seats.shift())
  return seats
}
function runLap(r, control) {
  while (r.phase === 'qualifying' && r.tick < (SESSION_SECONDS + ROLL_SECONDS) / DT) play(r, control())
  assert.equal(r.phase, 'lineup')
  assert.equal(r.tick, 0)
  assert.equal(r.firstHuman, 0)
  assert.equal(r.done, false)
  for (const [i, c] of r.cars.entries()) {
    const fresh = makeCar(i)
    assert.deepEqual([c.i, c.s, c.d], [i, fresh.s, fresh.d])
    assert.deepEqual(c.damage, fresh.damage)
    assert.deepEqual(c.tyreWear, fresh.tyreWear)
    assert.equal(c.start, 'grid')
    assert.equal(c.gear, 1)
    assert.equal(c.reaction, null)
    for (const key of ['v', 'penalty', 'wear', 'hits', 'repair', 'finish', 'last', 'best', 'lap', 'split'])
      assert.equal(c[key], 0)
    assert.ok(!c.invalid && !c.inputId && !c.heldFor)
  }
}

test('qualifying is opt-in, independent of race length and ignored for practice', () => {
  const quick = race(solo(), 5)
  assert.equal(quick.phase, 'race')
  assert.ok(quick.tick < 0 && quick.cars.every((c) => c.start === 'grid' && !c.qualifying))
  assert.equal(quick.cars[3].id, 'you')
  const practice = race([entry('you')], Infinity, qualify)
  assert.equal(practice.phase, 'practice')
  assert.equal(practice.tick, 0)
  assert.equal(practice.cars[0].s, -5)
  assert.equal(practice.cars[0].v, 0)
  assert.equal(practice.cars[0].start, 'away')
})

test('all drivers roll exactly 180 m in three seconds, with held controls live only at GO', () => {
  for (const difficulty of ['beginner', 'intermediate', 'hard']) {
    const seats = [entry('you', { manual: true }), entry('guest', { driver: 1 })]
    for (const fill of [false, true]) {
      const r = race(grid(seats, fill), 1, { ...qualify, difficulty })
      const [manual, auto] = r.cars
      const initial = structuredClone(r.cars)
      const controls = {
        you: { ...gas, steer: -1, clutch: true, red: true },
        guest: { gas: 0, brake: 1, steer: 1 },
      }
      for (let tick = 0; tick < 180; tick++) {
        assert.equal(r.tick, tick)
        assert.ok(rolling(r))
        assert.equal(sessionTime(tick * DT), 0)
        // Try a paddle and recovery even on the final automatic step.
        Object.assign(controls.you, { shift: 1, reset: true })
        play(r, controls)
        for (const c of r.cars) {
          const expected = { ...initial[c.i], s: tick + 1 - 180 }
          if (tick === 179) Object.assign(expected, { lap: 1, split: 3 })
          assert.deepEqual(c, expected)
        }
      }
      assert.equal(rolling(r), false)
      assert.equal(r.tick * DT, 3)
      assert.equal(sessionTime(r.tick * DT), 0)
      assert.equal(manual.gear, 4)
      play(r, controls)
      assert.ok(manual.steer < 0 && manual.throttle > 0 && manual.s > 0)
      assert.ok(!manual.invalid && !manual.repair && !manual.penalty && !manual.shiftTime)
      assert.equal(manual.gear, 4)
      assert.ok(auto.steer > 0 && auto.brake > 0 && auto.v < manual.v)
      controls.you.shift = 1
      play(r, controls)
      assert.equal(manual.gear, 5)
      assert.ok(manual.shiftTime > 0)
      assert.equal(controls.you.shift, 0)
    }
  }
})

test('one isolated 5,543 m flying lap per driver seeds the physical grid and a fresh start', (t) => {
  const r = race(solo(), 3, qualify)
  const originals = r.cars
  assert.equal(r.phase, 'qualifying')
  assert.equal(r.laps, 3)
  for (const c of originals) {
    assert.equal(c.start, 'away')
    assert.equal(c.s, -180)
    assert.equal(c.d, 0)
    assert.equal(c.v, 60)
    assert.equal(c.gear, gearInfo(c.v).gear)
    assert.equal(c.lap, 0)
    assert.equal(c.split, 0)
  }
  const me = originals[3]
  let crossings = 0
  let previous = me.s
  let lineTime = 0
  let finished
  runLap(r, () => {
    if (previous < 0 && me.s >= 0) {
      crossings++
      lineTime = r.tick * DT - (me.s / (me.s - previous)) * DT
      assert.ok(Math.abs(me.split - lineTime) < 1e-8)
      assert.equal(lineTime, 3)
      assert.equal(me.s, 0)
      assert.equal(me.v, 60)
    }
    if (previous < LENGTH && me.s >= LENGTH) {
      crossings++
      const end = r.tick * DT - ((me.s - LENGTH) / (me.s - previous)) * DT
      assert.equal(me.last, Math.round((end - lineTime) * 1000) / 1000)
      finished = structuredClone(me)
    }
    previous = me.s
    return { you: driverInput(me, [], DT) }
  })
  assert.equal(crossings, 2)
  assert.deepEqual(me, finished)
  t.diagnostic(`GO at ${me.split} s, finish at ${me.finish} s, timed ${me.last} s over ${LENGTH} m`)
  for (const c of originals) {
    assert.ok(c.s >= LENGTH && c.s < LENGTH + 2)
    assert.equal(c.lap, 1)
    assert.ok(c.last > 90 && c.finish > c.last && c.split > 0)
    assert.ok(!c.invalid && !c.hits && !c.draft && !c.best)
    assert.ok(c.wear > 0.1)
  }
  assert.deepEqual(
    r.cars.map((c) => c.id),
    originals
      .slice()
      .sort((a, b) => a.last - b.last)
      .map((c) => c.id),
  )
  const leader = r.cars[0]
  assert.deepEqual(
    [leader.id, leader.driver, leader.setup, leader.bias, leader.s, leader.d],
    ['you', 9, 1, 58, -5, -2.65],
  )
  assert.equal(leader.qualifying.time, me.last)
  const result = structuredClone(leader.qualifying)
  for (let i = 0; i < LINEUP_SECONDS / DT; i++) {
    assert.equal(r.phase, 'lineup')
    play(r, { you: { ...gas, reset: true } })
  }
  assert.equal(r.phase, 'race')
  assert.equal(r.tick, -312)
  const lights = new Set()
  while (r.tick < 0) {
    lights.add(lightCount(r.tick))
    play(r, { you: { ...gas, clutch: true } })
    assert.equal(leader.s, -5)
    assert.equal(leader.penalty, 0)
  }
  assert.deepEqual([...lights], [0, 1, 2, 3, 4, 5])
  for (let i = 0; i < 120; i++) play(r, { you: gas })
  assert.ok(leader.s > 0 && leader.v > 10)
  assert.equal(leader.lap, 1)
  assert.equal(leader.best, 0)
  assert.deepEqual(leader.qualifying, result)
})

test('a timed recovery immediately at GO consumes the attempt even if the remaining lap is clean', () => {
  const r = race(solo(), 1, qualify)
  const me = r.cars[3]
  while (rolling(r)) play(r, {})
  play(r, { you: { ...gas, reset: true } })
  assert.ok(me.invalid && me.repair > 1 && me.lap === 1 && me.s === 0)
  runLap(r, () => ({ you: driverInput(me, [], DT) }))
  assert.ok(me.invalid && me.finish > 0 && me.last > 90 && me.s >= LENGTH)
  assert.equal(me.best, 0)
  assert.equal(r.cars[7].id, 'you')
  assert.equal(r.cars[7].s, -54)
  assert.deepEqual(r.cars[7].qualifying, { time: 0, invalid: true })
  assert.ok(r.cars.slice(0, 7).every((c) => c.qualifying.time > 0))
})

test('track cuts and pit entry invalidate a flying lap even if they happen on the last tick', () => {
  for (const d of [-12, 19]) {
    const r = race([entry('you')], 5, qualify)
    const car = r.cars[0]
    Object.assign(car, { s: LENGTH - 0.1, d, lap: 1, split: 5, v: 20 })
    r.tick = 115 / DT
    runLap(r, () => ({ you: gas }))
    assert.ok(car.invalid && car.finish && car.last)
    assert.deepEqual(r.cars[0].qualifying, { time: 0, invalid: true })
  }
})

test('the session allows the full 180 seconds from GO, including a finish on the last step', () => {
  const r = race([entry('you')], 1, qualify)
  const car = r.cars[0]
  while (rolling(r)) play(r, {})
  r.tick = 180 / DT - 1
  Object.assign(car, { s: LENGTH - 181, v: 60 })
  play(r, { you: gas })
  assert.equal(r.phase, 'qualifying')
  assert.equal(sessionTime(r.tick * DT), 177)
  r.tick = 183 / DT - 1
  car.s = LENGTH - 0.5
  play(r, { you: gas })
  assert.equal(r.phase, 'lineup')
  assert.ok(car.finish < 183 && car.finish > 183 - DT)
  assert.equal(r.cars[0].qualifying.time, Math.round((car.finish - 3) * 1000) / 1000)
})

test('equal milliseconds, invalid laps and a missing time keep original order behind faster drivers', () => {
  const r = race(
    Array.from({ length: 5 }, (_, i) => entry('p' + i, { driver: i })),
    1,
    qualify,
  )
  while (rolling(r)) play(r, {})
  r.tick = (SESSION_SECONDS + ROLL_SECONDS) / DT - 1
  const [missing, tie1, invalid, tie2, fast] = r.cars
  for (const c of [tie1, invalid, tie2, fast])
    Object.assign(c, { s: LENGTH - 0.12, lap: 1, split: 60, v: 50 })
  tie2.split += 0.0001
  invalid.invalid = true
  invalid.split += 5
  fast.split += 0.01
  runLap(r, () => ({}))
  assert.ok(!missing.finish)
  assert.equal(tie1.last, tie2.last)
  assert.deepEqual(
    r.cars.map((c) => c.id),
    [fast.id, tie1.id, tie2.id, missing.id, invalid.id],
  )
  assert.deepEqual(
    r.cars.slice(3).map((c) => c.qualifying),
    [
      { time: 0, invalid: false },
      { time: 0, invalid: true },
    ],
  )
})

test('a stopped car or lost connection cannot stall the field or gain an AI lap', () => {
  const r = race([entry('stopped'), entry('lost', { driver: 1 })], 1, qualify)
  const [a, b] = r.cars
  b.bot = b.absent = true
  while (rolling(r)) play(r, {})
  assert.equal(b.idle, 0)
  assert.equal(b.s, 0)
  a.v = 0
  for (let i = 0; i < IDLE_SECONDS / DT - 1; i++) play(r, {})
  assert.equal(r.phase, 'qualifying')
  assert.equal(b.s, 0)
  assert.equal(b.idle, IDLE_SECONDS / DT - 1)
  play(r, {})
  assert.equal(r.phase, 'lineup')
  assert.ok(r.cars.every((c) => !c.qualifying.time && !c.qualifying.invalid))
  assert.ok(!r.cars[1].absent && r.cars[1].bot)
})

test('a post-qualifying jump still costs five seconds and damage still requires a timed repair', () => {
  const r = race([entry('you')], 1, qualify)
  runLap(r, () => ({ you: driverInput(r.cars[0], [], DT) }))
  const c = r.cars[0]
  while (r.phase === 'lineup') play(r, {})
  play(r, { you: { ...gas, clutch: true } })
  play(r, { you: gas })
  assert.equal(c.penalty, 5)
  assert.ok(c.s > -5 && c.v > 0)
  while (r.tick < 0) play(r, {})
  play(r, { you: { ...gas, gas: 0 } })
  for (let i = 0; i < 1500 && !c.wrecked; i++) play(r, { you: gas })
  assert.ok(c.wrecked && c.hits && c.damage.some(Boolean))
  play(r, { you: { ...gas, reset: true } })
  assert.ok(c.repair > 1 && c.invalid && c.damage.some(Boolean))
  for (let i = 0; i < 12000 && !r.done; i++) play(r, { you: driverInput(c, [], DT) })
  assert.ok(r.done && c.finish > 90)
  assert.equal(c.best, 0)
  assert.equal(officialTime(c), c.finish + 5)
  assert.ok(c.qualifying.time > 90)
})

test('the selected pace applies to every qualifying slot and survives the race start', (t) => {
  let previous
  for (const difficulty of ['beginner', 'intermediate', 'hard']) {
    const options = { qualifying: true, difficulty }
    // Use an all-AI qualifying run to measure every slot, including the
    // slot occupied by the player in a normal solo race.
    const field = race(grid([], true), 1, options)
    const starters = field.cars
    runLap(field, () => ({}))
    const elapsed = starters.map((c) => c.finish)
    assert.equal(elapsed.length, 8)
    for (const car of starters) {
      assert.ok(car.last > 90 && car.finish > car.last && sessionTime(car.finish) < SESSION_SECONDS)
      assert.equal(car.split, 3)
      assert.equal(car.last, Math.round((car.finish - 3) * 1000) / 1000)
      assert.ok(!car.invalid && !car.hits && !car.repair)
      const placed = field.cars.find((c) => c.id === car.id)
      assert.equal(placed.qualifying.time, car.last)
    }

    const r = race(solo(), 1, options)
    runLap(r, () => ({ you: { ...gas, brake: 1, gas: 0 } }))
    assert.equal(r.cars[7].id, 'you')
    assert.equal(r.difficulty, difficulty)
    assert.equal(r.aiField, true)
    for (let i = 0; i < LINEUP_SECONDS / DT; i++) play(r, {})
    assert.equal(r.phase, 'race')
    assert.equal(r.difficulty, difficulty)
    assert.equal(r.aiField, true)
    // Compare the actual post-qualifying AI field with a quick race from
    // the identical grid. Do not carry over car physics or adjust clocks.
    const seats = r.cars.map(({ id, driver, setup, bot }) => ({ id, driver, setup, bot }))
    const quick = race(seats, 1, { difficulty })
    for (const session of [r, quick]) {
      while (session.tick < 25 / DT) play(session, {})
    }
    const distance = r.cars[0].s
    for (const car of r.cars.slice(0, 7)) {
      assert.ok(car.s > 400 && !car.penalty && !car.wrecked && !car.invalid)
      // Unlike the clear flying lap, the crowded race grid permits contact.
      const { qualifying, ...actual } = car
      assert.ok(qualifying.time)
      assert.deepEqual(actual, quick.cars[car.i])
    }
    if (previous) {
      for (let i = 0; i < 8; i++) assert.ok(elapsed[i] + 4 < previous.elapsed[i])
      assert.ok(distance > previous.distance + 30)
    }
    previous = { elapsed, distance }
    t.diagnostic(
      `${difficulty}: slowest with approach ${Math.max(...elapsed).toFixed(3)} s, pole after 25 s ${distance.toFixed(1)} m`,
    )
  }
})
