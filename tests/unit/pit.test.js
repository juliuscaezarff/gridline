import test from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, sample } from '../../src/circuit/track.js'
import { DT, play, race, neutral, officialTime } from '../../src/race/race.js'
import { botInput, step, makeCar, resetCar, collisions, wheelSurface } from '../../src/sim/sim.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { ARM, TYRE, REAR_WING, FLOOR } from '../../src/sim/damage.js'
import {
  PIT_IN,
  PIT_LEFT,
  PIT_OUT,
  PIT_SPEED,
  BOX_X,
  ENTRY,
  EXIT,
  FAST_LANE,
  boxStation,
  boxDistance,
  pitStation,
  HAND_BACK,
  outerEdge,
  occupied,
} from '../../src/circuit/pitlane.js'
import { rails } from '../../src/sim/contact.js'
import { pitMotion } from '../../src/venue/pit-crew.js'
import { pitInput } from '../support/pit-input.js'
import { driverInput, shiftForSpeed } from '../support/driver.js'

const pedal = { gas: 1, brake: 0, steer: 0 }
const roll = (props = {}) =>
  Object.assign(
    makeCar(0),
    { driver: 0, id: 'p', s: PIT_IN - 1, d: FAST_LANE, v: 21, penalty: 0, lap: 1, start: 'away' },
    props,
  )
const box = (props = {}) => roll({ inPits: true, d: BOX_X, s: 31, v: 6, ...props })
const almost = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)

test('both tapers meet the track rail and wheels stay on pit asphalt across the lap seam', () => {
  almost(outerEdge(ENTRY), sample(ENTRY).right)
  almost(outerEdge(EXIT), sample(EXIT).right)
  for (const n of [0, 1, 5]) {
    for (const station of [PIT_IN - 15, PIT_IN, -0.3, 0, 1, PIT_OUT, PIT_OUT + 45]) {
      const c = roll({ s: n * LENGTH + station })
      almost(pitStation(c.s), station)
      for (let i = 0; i < 4; i++) assert.equal(wheelSurface(c, i), 'asphalt')
    }
  }
})
test('entry needs a timely lift, a single speeding penalty stacks with the jump start and survives recovery', () => {
  const c = roll({ penalty: 5, v: 41 })
  for (let i = 0; i < 8; i++) step(c, pedal, DT)
  assert.ok(c.inPits && c.v > 35 && c.limiting && c.pitSpeeding)
  assert.equal(c.penalty, 10)
  for (let i = 0; i < 730; i++) step(c, pedal, DT)
  assert.equal(c.penalty, 10)
  almost(c.v, PIT_SPEED)
  assert.ok(c.limiting)
  resetCar(c)
  assert.equal(c.inPits, false)
  assert.equal(c.penalty, 10)
  assert.equal(officialTime({ ...c, finish: 125 }), 135)
  const clean = roll({ v: 21 })
  for (let i = 0; i < 540; i++) step(clean, pedal, DT)
  assert.equal(clean.penalty, 0)
  assert.equal(clean.hits, 0)
  assert.ok(clean.limiting && !clean.pitSpeeding && clean.inPits)
})
test('the splitter is solid head-on, from the track and from inside the pit lane', () => {
  const nose = roll({ s: PIT_IN - 4.05, d: 14.41, v: 74 })
  for (let i = 0; i < 5; i++) step(nose, pedal, DT)
  assert.ok(nose.wrecked && nose.damage[0] === 1 && nose.damage[1] === 1)
  assert.ok(nose.s <= PIT_IN - 2.74 && !nose.inPits && nose.v === 0)
  const main = roll({ s: 15, d: 11.78, hdg: 0.51, v: 21 })
  const pit = box({ d: 17.44, hdg: -0.51, v: 21 })
  for (const c of [main, pit]) rails(c)
  assert.ok(main.d < 12 && main.hits && main.hitSide === 1 && !main.inPits)
  assert.ok(pit.d > PIT_LEFT + 1 && pit.hits && pit.hitSide === -1 && pit.inPits)
})
const levels = ['beginner', 'intermediate', 'hard']
const conflict = () => ({ gas: 1, brake: 1, steer: -1, shift: 1, reset: true, clutch: true })
for (const [difficulty, manual] of [
  ['beginner', false],
  ['intermediate', false],
  ['hard', false],
  ['hard', true],
])
  test(`zero controls from legal entry to handover at all eleven boxes on ${difficulty} ${manual ? 'Manual' : 'Automatic'}`, () => {
    for (let i = 0; i < 11; i++) {
      const state = race([{ driver: i * 2 + 1, id: 'p', manual }], 3, { difficulty }),
        c = state.cars[0]
      state.tick = 5700
      Object.assign(c, { s: LENGTH - 605, d: 5, lap: 1, start: 'away', v: 29 })
      c.wear = 0.6
      c.tyreWear.fill(0.6)
      if (i % 2) c.damage[0] = 1
      let input
      for (let f = 0; f < 700 && !c.inPits; f++) {
        if (f % 3 === 0) input = pitInput(c)
        play(state, { p: input })
      }
      assert.ok(c.inPits && pitStation(c.s) >= PIT_IN && pitStation(c.s) < PIT_IN + 0.5)
      assert.ok(c.v <= PIT_SPEED)
      let serviced = 0,
        release = false
      for (let f = 0; f < 3000 && c.inPits; f++) {
        const { s, d, v } = c
        if (c.pitService) {
          serviced++
          assert.equal(d, BOX_X)
          assert.equal(s, LENGTH + boxStation(i))
          assert.equal(v, 0)
          assert.equal(c.damage[0], i % 2)
          assert.ok(c.wear > 0.5)
        }
        play(state, {})
        if (c.pitServed && !release) {
          assert.equal(c.wear, 0)
          release = true
        }
        assert.ok(c.s >= s && Math.hypot(c.s - s, c.d - d) <= PIT_SPEED * DT + 0.001)
        assert.ok(Math.abs(c.v - v) <= 14 * DT && c.v <= PIT_SPEED)
        if (pitStation(c.s) <= PIT_OUT) assert.ok(c.d > PIT_LEFT + 1)
      }
      assert.ok(release && !c.inPits && !c.pitServed && c.pitHandover)
      assert.ok(c.s >= LENGTH + HAND_BACK && c.s < LENGTH + EXIT && c.d <= 8)
      for (let j = 0; j < 4; j++) assert.equal(wheelSurface(c, j), 'asphalt')
      assert.equal(c.hits, 0)
      assert.equal(c.penalty, 0)
      assert.equal(c.lap, 2)
      assert.ok(!c.invalid && c.last > 110 && c.best > 110)
      assert.equal(c.damage[0], 0)
      assert.equal(serviced, i % 2 ? 459 : 159)
      assert.equal(c.gear, 1)
      assert.equal(c.manual, manual)
      play(state, { p: { ...pedal, steer: -0.5, shift: 1 } })
      assert.ok(c.steer < 0 && c.throttle > 0.22)
      assert.equal(c.gear, manual ? 2 : 1)
      if (difficulty === 'hard' && !manual) {
        for (let tick = 0; tick < 90 && c.gear === 1; tick++) play(state, { p: pedal })
        assert.equal(c.gear, 2)
      }
    }
  })

test('a driver can pit on consecutive laps after qualifying and finish the race', () => {
  // Start with a fresh weekend. Drive all the way round the circuit and
  // through the final hairpin, with no edits to the car or the race clock.
  for (const [difficulty, driver] of [
    ['beginner', 20],
    ['intermediate', 2],
    ['hard', 0],
  ]) {
    const state = race([{ id: 'p', driver }], 3, { difficulty, qualifying: true })
    const marks = []
    let exits = 0,
      serviceTicks = 0
    for (let frame = 0; frame < 600 / DT && !state.done; frame++) {
      const [car] = state.cars
      if (state.phase !== 'race' || state.tick < 0) {
        play(state, { p: { ...neutral, brake: 1 } })
        continue
      }
      const line = car.lap * LENGTH
      if (car.inPits) {
        play(state, {})
        if (car.pitService) {
          serviceTicks++
          if (car.pitService === car.pitTotal) marks.push(car.s)
        }
        if (!car.inPits) {
          assert.ok(car.pitHandover && car.gear === 1)
          exits++
        }
      } else if (car.start === 'grid') play(state, { p: { ...neutral, clutch: true } })
      else if (car.lap > 0 && car.lap < 3 && car.s > line - 594 && car.s < line)
        play(state, { p: { ...pitInput(car), shift: shiftForSpeed(car) } })
      else play(state, { p: driverInput(car, state.cars, DT) })
    }
    const [car] = state.cars
    assert.deepEqual(
      marks,
      [1, 2].map((lap) => lap * LENGTH + boxStation(driver / 2)),
    )
    assert.equal(serviceTicks, 318)
    assert.equal(exits, 2)
    assert.ok(state.done && car.finish && car.best && car.lap === 3)
    assert.ok(!car.hits && !car.penalty && !car.repair)
  }
})

test('only forward pit entry commits, including off-centre entries with conflicting controls', () => {
  for (const difficulty of levels) {
    for (const [d, hdg, v] of [
      [17.6, 0.16, 6],
      [18.9, -0.13, 21],
      [25.3, 0.18, 16],
      [22, -0.21, 41],
    ]) {
      const state = race([{ driver: 20, id: 'p' }], Infinity, { difficulty })
      const c = state.cars[0]
      Object.assign(c, { d, hdg, v, s: PIT_IN - 0.05, gear: 3 })
      play(state, { p: neutral })
      assert.ok(c.inPits)
      let stopped = 0
      for (let i = 0; i < 2700 && c.inPits; i++) {
        const before = c.s
        play(state, { p: i % 2 ? conflict() : pedal })
        if (c.pitService) stopped++
        assert.ok(c.s >= before && c.s - before < 0.71)
        assert.ok(!c.repair && !c.ghost && !c.hits)
        if (c.v <= PIT_SPEED) assert.equal(c.gear, 1)
      }
      assert.equal(stopped, 159)
      assert.ok(c.pitHandover && !c.inPits)
      assert.equal(c.penalty, v > PIT_SPEED ? 5 : 0)
    }
    for (const [s, d, hdg] of [
      [PIT_IN - 20, 19, 0],
      [PIT_IN - 0.05, 9, 0],
      [-0.05, 1, 0],
      [PIT_OUT + 0.1, 19, Math.PI],
    ]) {
      const c = roll({ s, d, hdg })
      step(c, neutral, DT, { difficulty, cars: [c] })
      assert.ok(!c.inPits && !c.penalty)
    }
    // An approach can still be abandoned before the divider.
    const c = roll({ s: ENTRY + 15, d: 12, hdg: -0.08, pitEntry: true })
    for (let i = 0; i < 420 && pitStation(c.s) < PIT_IN; i++) step(c, neutral, DT, { difficulty, cars: [c] })
    assert.ok(pitStation(c.s) >= PIT_IN && c.d < 10 && !c.inPits && !c.hits)
  }
})

test('a front-wing stop replaces front aero and tyres only, with no immunity or penalty reduction', () => {
  const c = box({ penalty: 5 })
  c.damage[1] = 1
  c.damage[TYRE + 2] = 0.89
  c.damage[REAR_WING] = 0.9
  c.damage[ARM + 1] = 0.45
  c.damage[FLOOR] = 0.48
  c.wear = c.heat = 0.63
  c.tyreWear.fill(c.wear)
  c.surfaceHeat.fill(c.heat)
  const before = c.damage
  const state = { ...race([], 3, { difficulty: 'intermediate' }), cars: [c] }
  state.tick = 400
  play(state, { p: pedal })
  assert.ok(c.pitApproach)
  for (let i = 0; i < 700 && !c.pitServed; i++) {
    assert.strictEqual(c.damage, before)
    play(state, { p: { ...pedal, reset: true, shift: 1 } })
  }
  assert.equal(boxDistance(c), 0)
  assert.equal(c.gear, 1)
  assert.equal(c.brake + c.throttle + c.v + c.repair + c.ghost, 0)
  assert.equal(c.penalty, 5)
  assert.deepEqual(c.damage.slice(0, 7), [0, 0, 0.9, 0, 0, 0, 0])
  assert.equal(c.damage[ARM + 1], 0.45)
  assert.equal(c.damage[FLOOR], 0.48)
  assert.equal(c.wear + c.heat + Math.max(...c.surfaceHeat, ...c.tyreWear), 0)
  assert.equal(before[1], 1)
  assert.equal(before[TYRE + 2], 0.89)
  play(state, {})
  assert.ok(c.v > 0 && c.pitServed && !c.pitService)
})
test('a wreck still requires separate recovery and clears all visit state', () => {
  const state = race([{ id: 'p', driver: 0 }], Infinity)
  const c = state.cars[0]
  Object.assign(c, { inPits: true, s: 30, d: BOX_X, wrecked: true, penalty: 5, pitSpeeding: true })
  c.damage[ARM] = 1
  for (let i = 0; i < 60; i++) play(state, { p: pedal })
  assert.ok(!c.pitService && !c.pitApproach && c.wrecked)
  play(state, { p: conflict() })
  assert.ok(c.repair)
  for (let i = 0; i < 60 && c.repair; i++) play(state, {})
  assert.ok(c.ghost && !c.inPits && !c.pitSpeeding && !c.pitJoin && !c.pitHandover && !c.wrecked)
  assert.equal(c.penalty, 5)
  assert.equal(c.s, 30)
})

test('a teammate queues off the through line and gets one stop even a lap behind', () => {
  const state = race(
    [
      { id: 'lead', driver: 20 },
      { id: 'mate', driver: 21 },
      { id: 'pass', driver: 0 },
    ],
    5,
  )
  state.tick = 8000
  const [lead, mate, pass] = state.cars
  for (const c of state.cars)
    Object.assign(c, {
      s: (c.i === 0 ? 2 : 1) * LENGTH + PIT_IN - 0.1 - c.i * 12,
      d: FAST_LANE,
      v: 21,
      lap: c.i === 0 ? 2 : 1,
      start: 'away',
    })
  lead.damage[0] = 1
  let waited = false,
    passed = false
  const ticks = [0, 0, 0]
  for (let t = 0; t < 4000; t++) {
    const input = {}
    for (const c of state.cars) {
      if (c.pitHandover) c.finish = state.tick * DT
      else if (!c.inPits) input[c.id] = { ...pedal, gas: 0.2 }
    }
    if (state.cars.every((c) => c.finish)) break
    play(state, input)
    assert.ok(!(lead.pitService && mate.pitService))
    if (occupied(mate, state.cars) && mate.v === 0 && lead.pitService) waited = true
    if (lead.pitService && pitStation(pass.s) > pitStation(lead.s)) passed = true
    for (const c of state.cars) {
      if (c.pitService) ticks[c.i]++
      assert.ok(!c.hits && !c.penalty && !c.repair)
    }
  }
  assert.ok(waited && passed && state.cars.every((c) => c.finish))
  assert.deepEqual(ticks, [459, 159, 159])
})

test('cockpit, mirrors and remote service use the same motion clock, without client-side release', () => {
  const pose = (t) => pitMotion({ pitService: 7.65 - t, pitTotal: 7.65 })
  assert.equal(pose(0).lift, 0)
  assert.ok(pose(0.4).lift > 0.066 && pose(0.84).wheels > 0.8)
  assert.ok(pose(1.11).hideWheels && !pose(1.11).freshWheels)
  assert.ok(!pose(1.41).hideWheels && pose(1.41).freshWheels)
  assert.ok(!pose(5.5).wing && pose(5.65).wing)
  assert.equal(pose(7.5).lift, 0)
  const h = controlHistory(),
    r = race([{ id: 'p' }], 3),
    c = r.cars[0]
  Object.assign(c, box({ inputId: h.record(pedal, 0), pitService: 0.12, pitTotal: 2.65, s: 36, v: 0 }))
  const snapshot = structuredClone(r)
  present(r, c, snapshot, h, 700, 520, DT, pedal)
  assert.equal(c.pitService, 0.12)
  assert.equal(c.v, 0)
  assert.equal(c.s, 36)
  const rival = box({ i: 1, v: 38, s: 31.35 })
  collisions([c, rival], DT)
  assert.equal(c.hits + c.v, 0)
  assert.ok(rival.hits && rival.v === 0 && rival.s < 31 && rival.damage[0] === 1)
  assert.equal(c.s, 36)
})
test('computer takeover drives a disconnected car out of the pits without crossing the wall', () => {
  const c = box({ s: 36, v: 0, pitServed: true, bot: true })
  for (let i = 0; i < 1200 && c.s < 250; i++) step(c, botInput(c, [c], DT), DT)
  assert.ok(c.s >= 250)
  assert.ok(c.d < 9 && !c.inPits)
  assert.equal(c.hits, 0)
})

test('side-by-side entries form one line and a team waits to release into passing traffic', () => {
  const state = race(
    [
      { id: 'a', driver: 20 },
      { id: 'b', driver: 0 },
    ],
    3,
  )
  state.tick = 5400
  const [a, b] = state.cars
  for (const c of state.cars)
    Object.assign(c, { s: LENGTH + PIT_IN - 0.2, d: c.i ? 25 : 18, v: 21, start: 'away', lap: 1 })
  let stops = [0, 0]
  for (let t = 0; t < 3000; t++) {
    const before = state.cars.map((c) => [c.s, c.d, c.v])
    play(state, {})
    for (const c of state.cars) {
      if (c.finish) continue
      if (c.pitService) stops[c.i]++
      const [s, d, v] = before[c.i]
      assert.ok(c.s >= s && Math.hypot(c.s - s, c.d - d) <= ((v + c.v) * DT) / 2 + 0.002)
      assert.ok(!c.hits && (c.inPits || c.pitHandover))
      if (c.pitHandover) c.finish = state.tick * DT
    }
    if (a.finish && b.finish) break
  }
  assert.deepEqual(stops, [159, 159])
  assert.ok(a.finish && b.finish)

  // A different team is about to pass the box as service ends.
  const held = race(
    [
      { id: 'a', driver: 20 },
      { id: 'b', driver: 0 },
    ],
    3,
  )
  held.tick = 5400
  const [first, fast] = held.cars
  const mark = LENGTH + boxStation(10)
  Object.assign(first, { s: mark, d: BOX_X, pitService: DT, pitTotal: 2.65 })
  Object.assign(fast, { s: mark - 19, d: FAST_LANE, v: PIT_SPEED })
  for (const c of held.cars) Object.assign(c, { start: 'away', lap: 1, inPits: true })
  play(held, {})
  assert.ok(first.pitWaiting && first.pitServed)
  for (let t = 0; t < 100 && first.pitWaiting; t++) {
    assert.equal(first.s, mark)
    play(held, {})
  }
  assert.ok(!first.pitWaiting && first.v > 0 && fast.s > mark + 7)
  assert.ok(!first.hits && !fast.hits)
})

function checkExit(s, v, d, gas = 0, hdg = 0, brakeAt = Infinity) {
  const r = race(
    [
      { driver: 20, id: 'a' },
      { driver: 5, id: 'b' },
    ],
    3,
  )
  r.tick = 7200
  const [a, b] = r.cars
  Object.assign(a, {
    s: LENGTH + PIT_OUT - 40,
    lap: 2,
    start: 'away',
    v: PIT_SPEED,
    d: FAST_LANE,
    inPits: true,
    pitServed: true,
  })
  Object.assign(b, { s: LENGTH + s, lap: 2, start: 'away', v, d, hdg, gear: 3 })
  for (let i = 0; i < 700 && a.inPits; i++) {
    const { s: before, d: offset, v: speed } = a
    const clear = b.s > LENGTH + 260
    play(r, { b: { steer: 0, gas: clear ? 0 : gas, brake: clear ? 1 : i >= brakeAt ? 1 : 0 } })
    assert.ok(Math.abs(a.v - speed) <= 13 * DT + 1e-6)
    assert.ok(a.s >= before && Math.hypot(a.s - before, a.d - offset) <= ((speed + a.v) * DT) / 2 + 0.002)
    assert.ok(!a.hits && !b.hits, 'collision with traffic at ' + s)
    assert.ok(Math.abs(a.s - b.s) > 5.15 || Math.abs(a.d - b.d) > 2.05)
  }
  assert.ok(a.pitHandover && !a.inPits && a.d < 9.6, 'blocked at ' + s)
}

test('automatic exit yields to faster traffic and passes stationary or coasting cars', () => {
  for (const setup of [
    [90, 41, 7],
    [115, 30, 7],
    [100, 10, 7, 0.8],
    [130, 0, 7, 0.8],
    [-65, 60, 7],
    [-215, 90, 7],
    [50, 40, 9.5],
    [180, 10, 9.5],
    [183, 25, 7],
    [240, 0, 7],
    [215, 0, 9],
    [170, 0, FAST_LANE],
    [157, 0, 21.5],
    [202, 0, 9.5],
    [225, 3, 7],
    [205, 6, 4.5],
    [150, 10, 7],
  ])
    checkExit(...setup)
})

test('a car braking to a stop after the pit car chooses an exit leaves room to pass', () => {
  checkExit(220, 22, 7, 0, 0, 0)
  // Stay rolling until the pit car is already turning left.
  checkExit(171, 22, 7, 0, 0, 136)
  checkExit(130, 22, 7, 0, 0, 225)
  checkExit(125, 34, 8.5, 0, 0, 90)
  checkExit(160, 28, 7, 0, 0, 90)
})

test('the automatic merge anticipates a car approaching diagonally across the straight', () => {
  checkExit(-10, 55, -4.5, 0, 0.05)
})

for (const difficulty of levels)
  test(`pit entry invalidates qualifying, and a finish at the stripe outranks a later bay on ${difficulty}`, () => {
    for (const qualifying of [true, false]) {
      for (const driver of [0, 2, 20]) {
        const r = race([{ driver, id: 'p' }], 1, { qualifying, difficulty })
        r.tick = 5500
        const [c] = r.cars
        Object.assign(c, { s: LENGTH + PIT_IN - 0.1, lap: 1, start: 'away', v: 21, d: FAST_LANE })
        play(r, {})
        assert.equal(!!c.invalid, qualifying)
        for (let i = 0; i < 2000 && !c.finish; i++) play(r, {})
        assert.ok(c.finish && c.lap === 1 && c.last > 90 && !c.penalty && c.s >= LENGTH && c.s < LENGTH + 0.4)
        if (qualifying) {
          assert.equal(r.phase, 'lineup')
          assert.deepEqual(r.cars[0].qualifying, { time: 0, invalid: true })
          assert.ok(!r.cars[0].inPits && !r.cars[0].pitService && r.cars[0].start === 'grid')
        } else {
          assert.ok(r.done && c.best === c.last)
          assert.equal(c.pitServed, driver === 20)
        }
      }
    }
  })

test('serializing a visit and substituting the driver never changes its path or clocks', () => {
  const raceState = race(
    [
      { id: 'p', driver: 0 },
      { id: 'peer', driver: 2 },
    ],
    3,
    { difficulty: 'hard' },
  )
  raceState.tick = 6000
  const [c] = raceState.cars
  Object.assign(c, { s: LENGTH + PIT_IN - 0.1, d: 22, hdg: 0.15, v: 21, start: 'away', lap: 1 })
  play(raceState, {})
  assert.ok(c.inPits)
  let copy = JSON.parse(JSON.stringify(raceState))
  const phases = new Set()
  const snapshot = ({ s, d, v, gear, pitService, pitServed, pitHandover, lap, penalty }) => [
    s,
    d,
    v,
    gear,
    pitService,
    pitServed,
    pitHandover,
    lap,
    penalty,
  ]
  for (let i = 0; i < 2700 && c.inPits; i++) {
    if (i % 9 === 0) copy = JSON.parse(JSON.stringify(copy))
    const sub = copy.cars[0]
    sub.bot = i % 32 < 16
    sub.manual = !sub.bot
    if (sub.bot)
      phases.add(
        sub.pitJoin
          ? 'joining'
          : sub.pitApproach
            ? 'approach'
            : sub.pitService
              ? 'service'
              : sub.pitServed
                ? 'exit'
                : 'lane',
      )
    play(copy, { p: conflict() })
    play(raceState, {})
    assert.deepEqual(snapshot(c), snapshot(sub))
  }
  assert.ok(c.pitHandover && c.lap === 2)
  assert.deepEqual(phases, new Set(['joining', 'lane', 'approach', 'service', 'exit']))
})

test('bunched pit snapshots keep local and remote poses moving without advancing confirmed work', () => {
  const r = race(
    [
      { id: 'p', driver: 0 },
      { id: 'other', driver: 2 },
    ],
    3,
  )
  r.tick = 5400
  for (const car of r.cars)
    Object.assign(car, {
      s: LENGTH - 220 - 25 * car.i,
      lap: 1,
      d: FAST_LANE,
      v: PIT_SPEED,
      inPits: true,
      start: 'away',
    })
  const view = structuredClone(r)
  const history = controlHistory()
  const input = conflict()
  for (const [frames, at, now] of [
    [0, 0, 40],
    [0, 0, 110],
    [3, 112, 112],
    [6, 114, 130],
    [9, 151, 190],
  ]) {
    while (r.tick < 5400 + frames) play(r, {})
    const packet = structuredClone(r)
    const before = view.cars.map((c) => c.s)
    present(view, view.cars[0], packet, history, now, at, DT, input)
    for (const c of view.cars) {
      assert.ok(c.s >= before[c.i] && c.s >= r.cars[c.i].s && c.s - r.cars[c.i].s < 3)
      assert.ok(c.inPits && !c.pitService && !c.penalty && c.gear === 1)
    }
    assert.deepEqual(packet, structuredClone(r))
  }
  for (const c of r.cars)
    Object.assign(c, { s: LENGTH + boxStation(c.i), v: 0, d: BOX_X, pitService: 0.05, pitTotal: 2.65 })
  present(view, view.cars[0], r, history, 500, 340, DT, input)
  for (const c of view.cars) assert.ok(!c.pitServed && c.pitService === 0.05 && c.v === 0)
})

test('four closely spaced pairs merge in the lane without touching or losing a service', () => {
  for (const spacing of [6.3, 8, 12]) {
    const entries = [20, 21, 18, 19, 0, 1, 2, 3].map((driver, id) => ({ driver, id }))
    const r = race(entries, 3)
    r.tick = 5700
    for (const car of r.cars) {
      Object.assign(car, {
        s: LENGTH + PIT_IN - 0.1 - Math.floor(car.i / 2) * spacing,
        d: car.i % 2 ? 22.2 : 18.2,
        v: 21,
        start: 'away',
        lap: 1,
      })
    }
    r.cars[0].damage[0] = 1
    const ticks = r.cars.map(() => 0)
    for (let t = 0; t < 4800 && !r.done; t++) {
      const input = {}
      for (const c of r.cars) if (!c.inPits) input[c.id] = { ...pedal, gas: 0.2 }
      const before = r.cars.map((c) => [c.s, c.d, c.v])
      play(r, input)
      for (const c of r.cars) {
        if (c.finish) continue
        const [s, d, v] = before[c.i]
        if (c.hits || c.s < s || Math.hypot(c.s - s, c.d - d) > ((v + c.v) * DT) / 2 + 0.005)
          assert.fail(
            JSON.stringify({
              t,
              spacing,
              i: c.i,
              cars: r.cars.map((x) => [pitStation(x.s), x.d, x.v, x.hits]),
            }),
          )
        if (c.pitService) ticks[c.i]++
        if (c.pitHandover) c.finish = r.tick * DT
      }
    }
    assert.deepEqual(ticks, [459, 159, 159, 159, 159, 159, 159, 159])
    assert.ok(r.cars.every((c) => c.finish))
  }
})

test('a light nudge across the pit line still commits once, including the entry speed check', () => {
  for (const v of [20, 30]) {
    const r = race(
      [
        { driver: 20, id: 'a' },
        { driver: 0, id: 'b' },
      ],
      3,
    )
    r.tick = 5700
    const [lead, following] = r.cars
    for (const c of r.cars)
      Object.assign(c, {
        s: LENGTH + PIT_IN - 0.34 - (v - 20) * DT - 5.151 * c.i,
        lap: 1,
        start: 'away',
        d: FAST_LANE,
        gear: 3,
        v: v + 2 * c.i,
      })
    play(r, {})
    assert.ok(pitStation(lead.s) >= PIT_IN && !following.inPits)
    assert.ok(lead.inPits && !lead.wrecked)
    for (let i = 0; i < 140; i++) play(r, {})
    assert.ok(lead.inPits && following.inPits)
    assert.equal(lead.penalty, v === 20 ? 0 : 5)
  }
})

test('the first confirmed pit packet cannot rewind the local view after road input replay', () => {
  for (const v of [21, 42]) {
    const r = race([{ driver: 20, id: 'p' }], 3)
    const h = controlHistory()
    r.tick = 5600
    const [c] = r.cars
    Object.assign(c, {
      s: LENGTH + PIT_IN - 0.5,
      d: FAST_LANE,
      start: 'away',
      lap: 1,
      v,
      inputId: h.record(neutral, 0),
      heldFor: 1,
    })
    const view = structuredClone(r)
    const packet = structuredClone(r)
    const [local] = view.cars
    for (const now of [150, 166, 183]) present(view, local, packet, h, now, 150, DT, neutral)
    assert.ok(!local.inPits && pitStation(local.s) > PIT_IN)
    for (let frame = 0; frame < 6; frame++) {
      for (let i = 0; i < 3; i++) play(r, {})
      const before = local.s
      const now = 200 + frame * 50
      present(view, local, structuredClone(r), h, now, now, DT, neutral)
      assert.ok(local.inPits && local.s >= before, 'rewind by ' + (before - local.s))
      assert.equal(local.penalty, v === 21 ? 0 : 5)
    }
  }
})

test('the chequered flag at a zero-station box takes priority over a new stop', () => {
  const r = race(
    [
      { driver: 2, id: 'a' },
      { driver: 4, id: 'b' },
    ],
    1,
  )
  r.tick = 6000
  const [c] = r.cars
  Object.assign(c, { s: LENGTH + PIT_IN - 0.1, d: FAST_LANE, start: 'away', lap: 1, v: 21 })
  c.damage[0] = 1
  for (let i = 0; i < 1800 && !c.finish; i++) play(r, {})
  assert.ok(!r.done && c.finish && c.s === LENGTH)
  for (let i = 0; i < 180; i++) {
    assert.ok(!c.inPits && !c.pitService && !c.pitApproach && !c.pitTotal)
    assert.ok(c.damage[0] && !c.pitServed)
    play(r, {})
  }
})
