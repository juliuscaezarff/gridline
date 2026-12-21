import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH } from '../../src/circuit/track.js'
import { DT, neutral, play, race, rolling } from '../../src/race/race.js'
import { entry, grid } from '../../src/race/roster.js'
import { lock, makeCar, step } from '../../src/sim/sim.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { BOX_X, FAST_LANE, PIT_IN, HAND_BACK, PIT_SPEED, boxDistance } from '../../src/circuit/pitlane.js'
import { cockpitPanel } from '../../src/ui/interface.js'
import { instruments } from '../../src/car/instruments.js'

const hard = { difficulty: 'hard' }
const power = { ...neutral, gas: 1 }
const brake = { ...neutral, brake: 1 }
function practice({ manual, ...props } = {}) {
  const r = race([entry('you', { manual })], Infinity, hard)
  Object.assign(r.cars[0], props)
  return r
}

test('Hard keeps each driver’s gearbox through rolling qualifying and a reordered grid', () => {
  const seats = grid([entry('auto'), entry('manual', { driver: 1, manual: true })], true)
  const original = structuredClone(seats)
  const r = race(seats, 1, { ...hard, qualifying: true })
  assert.ok(r.cars.every((c) => c.manual === (c.id === 'manual') && c.gear === 4))
  while (rolling(r)) play(r, { manual: { ...power, shift: 1 } })
  assert.ok(r.cars.every((c) => c.gear === 4))
  for (let i = 0; i < 48; i++) play(r, { auto: power, manual: power })
  assert.deepEqual(
    r.cars.slice(0, 2).map((c) => c.gear),
    [5, 4],
  )
  r.cars[1].last = 99
  for (const c of r.cars) c.finish = 100
  play(r, {})
  assert.equal(r.phase, 'lineup')
  assert.equal(r.cars[0].id, 'manual')
  assert.ok(r.cars.every((c) => c.manual === (c.id === 'manual') && c.gear === 1))
  assert.deepEqual(seats, original)
  for (const difficulty of ['intermediate', 'beginner', 'hard']) {
    const [auto, manual] = race(seats, 1, { difficulty }).cars
    assert.equal(auto.manual, false)
    assert.ok(manual.manual)
  }
})

test('Hard Automatic upshifts under power and downshifts on the brakes without paddle input', () => {
  for (const manual of [undefined, false]) {
    const r = practice({ manual })
    const [c] = r.cars
    assert.equal(c.manual, false)
    const gears = [c.gear]
    for (let i = 0; i < 540; i++) {
      play(r, { you: i < 300 ? power : brake })
      if (c.gear !== gears.at(-1)) gears.push(c.gear)
      if (i === 299) assert.ok(c.gear === 3 && c.v > 48)
      assert.ok(!c.limiter)
    }
    assert.deepEqual(gears, [1, 2, 3, 2, 1])
    assert.equal(c.v, 0)
  }
})

test('Hard Manual holds the selected ratio through the limiter, braking and rest, with over-rev protection', () => {
  const r = practice({ manual: true })
  const [c] = r.cars
  let limited = false
  for (let i = 0; i < 300; i++) {
    play(r, { you: power })
    limited ||= c.limiter
    assert.equal(c.gear, 1)
  }
  assert.ok(limited && c.v > 32)
  play(r, { you: { ...power, shift: 1 } })
  for (let i = 0; i < 42; i++) play(r, { you: power })
  assert.ok(c.gear === 2 && c.v > 35)
  play(r, { you: { ...power, shift: -1 } })
  assert.equal(c.gear, 2)
  for (let i = 0; i < 240; i++) play(r, { you: brake })
  assert.equal(c.v, 0)
  assert.equal(c.gear, 2)
  play(r, { you: { ...neutral, shift: -1 } })
  assert.equal(c.gear, 1)
})

test('Hard prediction and wheel match the server gearbox across the first shift point', () => {
  for (const manual of [false, true]) {
    const state = practice({ manual, v: 30.9, throttle: 1 })
    const [c] = state.cars
    const history = controlHistory()
    c.inputId = history.record(power, 0)
    const packet = structuredClone(state)
    const server = structuredClone(state)
    for (let i = 0; i < 6; i++) play(server, { you: power })
    present(state, c, packet, history, 100, 0, 0.1, power)
    assert.equal(c.gear, manual ? 1 : 2)
    assert.equal(c.gear, server.cars[0].gear)
    assert.equal(c.manual, manual)
    const text = []
    instruments({ getContext: () => ({ fillText: (word) => text.push(word), fillRect() {} }) }, c)
    assert.ok(text.includes(manual ? 'MAN' : 'AUTO'))
  }
})

test('Hard leaves steering, throttle, wheelspin and brake lock-up to the driver at a corner', () => {
  const r = practice({ s: 225, v: 70, gear: 5 })
  const [c] = r.cars
  for (let i = 0; i < 30; i++) play(r, { you: power })
  assert.equal(c.steer, 0)
  assert.ok(!c.brake && !c.autoBrake && c.throttle > 0.99)
  for (const steer of [-1, 1]) {
    const turn = practice({ s: 365, d: 0, v: 52 / 3.6 })
    const [car] = turn.cars
    let spin = 0
    for (let i = 0; i < 60; i++) {
      const before = car.steer
      const target = steer * lock(car.v)
      play(turn, { you: { ...power, steer } })
      assert.ok(Math.abs(car.steer - (before + (target - before) * (1 - Math.exp(-8.1 * DT)))) < 1e-9)
      spin = Math.max(spin, car.spin)
    }
    assert.ok(spin > 0.6 && car.throttle > 0.99 && !car.brake)
  }
  const stop = practice({ s: 0, v: 50, gear: 3 })
  for (let i = 0; i < 45; i++) play(stop, { you: brake })
  assert.ok(stop.cars[0].brake > 0.99 && stop.cars[0].lockup > 0.5)
})

test('the Beginner stability correction never damps a Hard slide', () => {
  function slide(difficulty) {
    const c = { ...makeCar(0), s: 0, d: 0, v: 45, gear: 3, manual: true, yaw: 0.8, slip: 0.19 }
    step(c, neutral, DT, difficulty && { difficulty, cars: [c] })
    assert.equal(c.steer, 0)
    assert.equal(c.brake, 0)
    return { yaw: c.yaw, slip: c.slip }
  }
  const raw = slide()
  assert.deepEqual(slide('hard'), raw)
  assert.deepEqual(slide('intermediate'), raw)
  const assisted = slide('beginner')
  assert.ok(assisted.yaw < raw.yaw && assisted.slip < raw.slip)
})

test('only Hard humans lose the low-speed reduction in gravel resistance', () => {
  function drag(difficulty, bot, gas) {
    const [grass, gravel] = [-24, -36].map((d) => {
      const c = { ...makeCar(0), bot, s: 4000, d, v: 4, throttle: gas }
      step(c, { ...neutral, gas }, DT, { difficulty })
      return c.v
    })
    return grass - gravel
  }
  const coast = drag('hard', false, 0)
  assert.ok(coast > 0)
  assert.ok(Math.abs(drag('hard', false, 0.4) - coast) < 1e-9)
  assert.ok(drag('intermediate', false, 0.4) < coast)
  assert.equal(drag('hard', true, 0.4), drag('intermediate', false, 0.4))
})

test('Hard measures entry speeding once per visit, even with gas held across the lap line', () => {
  const r = practice({ manual: true, s: PIT_IN - 0.1, d: FAST_LANE, v: 21, penalty: 5 })
  const [c] = r.cars
  for (const visit of [0, 1, 2]) {
    if (visit) Object.assign(c, { s: LENGTH * visit + PIT_IN - 0.1, d: FAST_LANE, v: 35 })
    play(r, { you: power })
    assert.ok(c.inPits && !c.pitHandover)
    assert.equal(c.pitSpeeding, visit > 0)
    for (let i = 0; i < 3000 && c.inPits; i++) play(r, { you: power })
    assert.ok(c.s >= HAND_BACK + LENGTH * visit && !c.inPits && !c.pitSpeeding && !c.pitServed)
    assert.equal(c.penalty, 5 + 5 * visit)
    assert.equal(c.lap, visit + 1)
    assert.ok(c.manual && c.gear === 1 && c.v === PIT_SPEED)
  }
})

test('Hard ignores third gear, steering, brake, shifts and recovery only during the automatic visit', () => {
  const r = practice({ manual: true, s: -29, d: FAST_LANE, inPits: true, gear: 3 })
  const [c] = r.cars
  const peer = {
    ...makeCar(1),
    id: 'peer',
    driver: 1,
    s: 36,
    d: BOX_X,
    inPits: true,
    pitService: 7.65,
    pitTotal: 7.65,
    start: 'away',
  }
  r.cars.push(peer)
  let waited = false,
    ticks = 0
  for (let i = 0; i < 2000 && c.inPits; i++) {
    const input = { gas: 1, brake: 1, steer: -1, shift: 1, reset: true }
    play(r, { you: input })
    assert.equal(input.shift, 0)
    assert.equal(input.reset, false)
    assert.ok(!c.repair && !c.hits && c.gear === 1 && c.manual)
    if (peer.pitService && c.v === 0) waited = true
    if (c.pitService) {
      assert.deepEqual([c.s, c.d, c.hdg, c.steer, c.v], [36, BOX_X, 0, 0, 0])
      assert.ok(!peer.pitService && !c.pitApproach)
      ticks++
    }
  }
  assert.ok(waited && c.pitHandover)
  assert.equal(ticks, 159)
  play(r, { you: { ...power, steer: 1, shift: 1 } })
  assert.ok(c.v > PIT_SPEED && c.gear === 2 && c.steer > 0 && !c.limiting)
})

test('the steering wheel reports automatic control, work and the actual handover distance on Hard', () => {
  const r = practice({ s: 35, d: BOX_X, inPits: true })
  const [c] = r.cars
  const text = []
  const screen = { getContext: () => ({ fillText: (word) => text.push(word), fillRect() {} }) }
  instruments(screen, c)
  assert.ok(text.includes('BOX') && text.includes('1m') && text.includes('AUTO PIT'))
  for (let i = 0; i < 120 && !c.pitService; i++) play(r, {})
  text.length = 0
  instruments(screen, c)
  assert.ok(text.includes('HOLD') && text.includes('STOP') && text.includes('2.65'))
  while (c.pitService) play(r, {})
  text.length = 0
  instruments(screen, c)
  assert.ok(text.includes('EXIT') && text.includes(HAND_BACK - 36 + 'm'))
})

test('Hard presentation follows the automatic path between packets without predicting service, penalties or handover', () => {
  for (const props of [
    { s: -300, d: FAST_LANE },
    { s: 35.99, d: BOX_X, v: 0.4 },
    { s: HAND_BACK - 0.5, d: 7, pitServed: true },
  ]) {
    const r = practice({ v: PIT_SPEED, throttle: 1, inPits: true, ...props })
    const [c] = r.cars
    const history = controlHistory()
    const input = { ...power, steer: 1, shift: 1 }
    c.inputId = history.record(input, 0)
    const packet = structuredClone(r)
    const original = structuredClone(packet)
    const truth = structuredClone(r)
    for (let i = 0; i < 6 && truth.cars[0].inPits && !truth.cars[0].pitService; i++)
      play(truth, { you: { ...input } })
    present(r, c, packet, history, 100, 0, 0.1, input)
    assert.ok(c.s > props.s && Math.abs(c.s - truth.cars[0].s) < 1e-6)
    assert.ok(!c.pitService && !c.penalty && c.inPits && !c.pitHandover)
    assert.deepEqual(packet, original)
    present(r, c, truth, history, 100, 100, DT, input)
    assert.equal(c.pitHandover, truth.cars[0].pitHandover)
    assert.equal(c.pitService, truth.cars[0].pitService)
    if (c.pitService) assert.equal(boxDistance(c), 0)
  }
  const r = practice({ s: PIT_IN - 0.1, d: FAST_LANE, v: 32 })
  const [c] = r.cars
  const history = controlHistory()
  c.inputId = history.record(power, 0)
  const packet = structuredClone(r)
  present(r, c, packet, history, 100, 0, 0.1, power)
  assert.ok(!c.penalty && !c.inPits)
  play(packet, { you: power })
  present(r, c, packet, history, 100, 100, DT, power)
  assert.ok(c.penalty === 5 && c.inPits)
})

test('Hard cockpit settings report Off even with a saved On preference or minimal HUD', () => {
  for (const minimal of [false, true]) {
    for (const showLine of [false, true]) {
      const panel = cockpitPanel({ minimal, showLine, lineAvailable: false })
      assert.match(panel, /data-a="racing-line"[^>]*aria-pressed="false"[^>]* disabled>/)
      assert.match(panel, /Unavailable on Hard/)
      const other = cockpitPanel({ minimal, showLine, lineAvailable: true })
      assert.ok(other.includes(`data-a="racing-line" aria-pressed="${showLine}"`))
      assert.doesNotMatch(other, /Unavailable on Hard| disabled>/)
    }
  }
})
