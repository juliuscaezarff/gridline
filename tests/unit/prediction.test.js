import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controlHistory, present, raceView } from '../../src/net/prediction.js'
import { play, race, DT } from '../../src/race/race.js'
import { step } from '../../src/sim/sim.js'
import { entry } from '../../src/race/roster.js'
import { guidance } from '../../src/sim/guidance.js'
import { LENGTH } from '../../src/circuit/track.js'
const roll = (values = {}) =>
  Object.assign(
    race([entry('driver', { manual: true })], 1).cars[0],
    { start: 'away', s: 0, d: 0, v: 28 },
    values,
  )
const input = { gas: 0.75, steer: 0, brake: 0 }
test('a paused room can resume on the last real tick without replaying a digit or GO', () => {
  const server = race([entry('driver')], 1, { qualifying: true })
  for (const tick of [54, 114, 234]) {
    while (server.tick < tick) play(server, {})
    const view = raceView(server)
    present(view, view.cars[0], server, controlHistory(), 170, 0, DT, input)
    assert.equal(view.tick, tick + 10)
    view.cars[0].manual = true
    const resumed = raceView(server, view)
    assert.equal(resumed.tick, view.tick)
    assert.equal(resumed.cars[0].manual, server.cars[0].manual)
    if (tick < 180) {
      assert.equal(resumed.cars[0].s, view.cars[0].s)
      assert.ok(resumed.cars[0].s > server.cars[0].s)
    } else assert.deepEqual(resumed.cars, server.cars)
    assert.equal(server.tick, tick)
  }
  const lineup = { ...server, phase: 'lineup', tick: 0 }
  assert.deepEqual(raceView(lineup, server), lineup)
  assert.deepEqual(raceView(server, lineup), server)
})

test('the rolling view moves between packets, waits for GO and discards pre-line paddle edges', () => {
  const history = controlHistory()
  const held = { ...input, steer: 1, brake: 0.25 }
  const server = race([entry('driver', { manual: true }), entry('guest')], 1, { qualifying: true })
  const view = structuredClone(server)
  const [local] = view.cars
  const id = history.record(held, 0)
  const packet = () => {
    const snapshot = structuredClone(server)
    Object.assign(snapshot.cars[0], { inputId: id, heldFor: server.tick })
    for (const c of snapshot.cars) Object.freeze(c)
    return snapshot
  }
  const draw = (snapshot, now, at) => present(view, local, snapshot, history, now, at, DT, held)
  const initial = packet()
  draw(initial, 0, 0)
  draw(initial, 25, 0)
  assert.equal(local.s, -178.5)
  draw(initial, 75, 0)
  const previous = local.s
  for (let i = 0; i < 3; i++) play(server, {})
  draw(packet(), 80, 80) // a late packet must not rewind the car
  assert.ok(local.s >= previous)
  assert.equal(initial.cars[0].s, -180)
  while (server.tick < 177) play(server, {})
  const late = packet()
  const paddle = history.record({ ...held, shift: 1 }, 2960)
  draw(late, 2990, 2950)
  draw(late, 3100, 2950)
  const waiting = structuredClone(view)
  draw(late, 3520, 2950)
  assert.deepEqual(view, waiting)
  assert.equal(view.tick, 179)
  for (const c of view.cars) {
    assert.deepEqual([c.s, c.v, c.d, c.gear, c.lap, c.split], [-1, 60, 0, 4, 0, 0])
    assert.ok(!c.steer && !c.throttle && !c.brake && !c.shiftTime && !c.wear)
  }
  while (server.tick < 180) play(server, {})
  const go = packet()
  draw(go, 3530, 3530)
  assert.equal(view.tick, 180)
  assert.deepEqual(view.cars, go.cars)
  assert.ok(history.record(held, 3531) > paddle)
  draw(late, 3540, 3540)
  assert.equal(view.tick, 180)
  assert.equal(local.s, 0)
  play(server, { driver: held })
  draw(packet(), 3550, 3550)
  assert.ok(local.s > 0 && local.steer > 0 && local.throttle > 0)
  assert.equal(local.gear, 4)
  assert.equal(local.split, 3)
  while (server.tick < 234) play(server, {})
  draw(packet(), 4550, 4425)
  const afterGo = view.tick
  assert.ok(afterGo >= 240)
  for (let n = 0; n < 3; n++) play(server, {})
  draw(packet(), 4560, 4560)
  assert.equal(view.tick, afterGo)
})
test('unacknowledged inputs at 100 ms latency preserve their time and each paddle press exactly once', () => {
  const history = controlHistory(),
    car = roll()
  car.inputId = history.record(input, 0)
  step(car, input, DT)
  car.heldFor = 1
  const applied = structuredClone(car)
  const shift = { ...input, steer: -0.5, shift: 1 }
  const coast = { ...input, gas: 0 }
  const nextId = history.record(shift, 2 * DT * 1000)
  history.record(coast, 4 * DT * 1000)
  const first = history.replay(car, 7 * DT * 1000, 0)
  const second = history.replay(car, 7 * DT * 1000, 0)
  assert.ok(Math.abs(first.seconds - 0.1) < 1e-6)
  assert.deepEqual(first, second)
  assert.deepEqual(car, applied)
  const truth = { ...car }
  step(truth, input, DT)
  step(truth, shift, DT)
  const confirmed = { ...truth, inputId: nextId, heldFor: 1 }
  step(truth, { ...shift, shift: 0 }, DT)
  for (let i = 0; i < 3; i++) step(truth, coast, DT)
  const after = history.replay(confirmed, 7 * DT * 1000, 0)
  for (const state of [first.pose, after.pose]) {
    assert.equal(state.gear, 2)
    for (const k of ['s', 'd', 'hdg', 'shiftTime', 'v', 'steer'])
      assert.ok(Math.abs(state[k] - truth[k]) < 1e-6, k)
  }
  history.clear()
  assert.equal(history.replay(car, 300, 0.06).pose, car)
})
test('Intermediate predicts the same rear grip as the server under power in a turn', () => {
  const server = race([entry('driver')], 1, { difficulty: 'intermediate' })
  server.tick = 300
  const [car] = server.cars
  const history = controlHistory()
  const turn = { gas: 1, steer: 0.6, brake: 0 }
  const heldFor = 24
  Object.assign(car, { start: 'away', s: 365, d: 0, v: 52 / 3.6, inputId: history.record(turn, 0), heldFor })
  for (let i = 0; i < heldFor; i++) play(server, { driver: turn })
  const packet = structuredClone(server)
  const view = raceView(packet)
  // Present one 100 ms frame while the server advances six physics ticks.
  for (let i = 0; i < 6; i++) play(server, { driver: turn })
  const [local] = view.cars
  const received = heldFor * DT * 1000
  present(view, local, packet, history, received + 100, received, 0.1, turn)
  assert.equal(car.spin, 0)
  assert.equal(local.spin, 0)
  assert.deepEqual(local.wheelSlip, car.wheelSlip)
  for (const key of ['v', 'yaw', 'slip', 'steer']) assert.ok(Math.abs(local[key] - car[key]) < 1e-8, key)
})

test('prediction holds lights, penalties and repairs until confirmation, and cannot mutate authoritative snapshots', () => {
  const h = controlHistory()
  const inputId = h.record(input, 10)
  const r = race([entry('driver'), entry('guest')], 1)
  const packet = structuredClone(r)
  packet.tick = -1
  Object.assign(packet.cars[0], { inputId, heldFor: 1, start: 'clutch' })
  const original = structuredClone(packet)
  for (let i = 0; i < 40; i++) present(r, r.cars[0], packet, h, 124 + 16 * i, 103, DT, input)
  assert.equal(r.tick, -1)
  assert.equal(r.cars[0].s, -5)
  assert.equal(r.cars[0].penalty, 0)
  assert.deepEqual(packet, original)
  packet.tick = 60
  Object.assign(packet.cars[0], { start: 'away', penalty: 5, repair: 2, invalid: true, s: 300, v: 0 })
  present(r, r.cars[0], packet, h, 1020, 970, DT, input)
  assert.equal(r.cars[0].s, 300)
  assert.equal(r.cars[0].repair, 2)
  assert.equal(r.cars[0].penalty, 5)
  assert.equal(r.cars[0].v, 0)
  assert.equal(r.cars[0].invalid, true)
})
test('a Hard clutch tap waits for the server to confirm the first powered step, early or legal', () => {
  for (const tick of [-30, 18]) {
    const server = race([entry('driver')], 1, { difficulty: 'hard' })
    play(server, { driver: { clutch: true } })
    while (server.tick < tick) play(server, { driver: { gas: 0 } })
    const history = controlHistory()
    const [car] = server.cars
    car.inputId = history.record({ gas: 0 }, 0)
    const view = raceView(server)
    const [local] = view.cars
    const gasId = history.record(input, 50)
    present(view, local, structuredClone(server), history, 100, 0, DT, input)
    assert.deepEqual([local.start, local.s, local.penalty, local.reaction], ['ready', -5, 0, null])
    play(server, { driver: input })
    Object.assign(car, { inputId: gasId, heldFor: 1 })
    present(view, local, structuredClone(server), history, 120, 120, DT, input)
    assert.ok(local.start === 'away' && local.s > -5 && local.v > 0)
    assert.deepEqual([local.s, local.v], [car.s, car.v])
    assert.deepEqual([local.penalty, local.reaction], tick < 0 ? [5, -DT] : [0, 0.3])
  }
})
test('a confirmed jump keeps moving in both views through repeated fifth-light packets and GO', () => {
  for (const driver of [0, 1]) {
    const h = controlHistory()
    const r = race([entry('driver'), entry('guest')], 1)
    const local = r.cars[driver]
    const control = driver === 0 ? { ...input, steer: 0.1 } : input
    const packet = structuredClone(r)
    Object.assign(packet.cars[0], { start: 'away', penalty: 5, reaction: -1, s: -1, v: 12 })
    let previous = -5
    for (let i = 0; i <= 16; i++) {
      const at = 50 * i
      packet.frame = 312 + 3 * i
      packet.tick = i === 16 ? 0 : -1
      packet.cars[0].s = -1 + i * 0.6
      Object.assign(packet.cars[driver], { inputId: h.record(control, at), heldFor: 1 })
      const snapshot = structuredClone(packet)
      for (let frame = 0; frame < 3; frame++) {
        present(r, local, snapshot, h, at + 42 + frame * 1000 * DT, at + 42, DT, control)
        assert.ok(r.cars[0].s > previous && r.cars[0].s < snapshot.cars[0].s + 1.5)
        previous = r.cars[0].s
        assert.equal(r.cars[0].penalty, 5)
        assert.equal(r.cars[1].s, -12)
        if (i < 16) assert.equal(r.tick, -1)
      }
      assert.deepEqual(snapshot, packet)
    }
    assert.ok(r.tick >= 0 && r.cars[0].v > 10 && r.cars[1].penalty === 0)
  }
})
test('a projected barrier contact does not invent damage or a jump in position', () => {
  const h = controlHistory()
  const c = roll({ d: 11.3, v: 51, hdg: 0.35, heldFor: 1, inputId: h.record(input, 0) })
  const ahead = h.replay(c, 132, 0.04)
  assert.equal(ahead.pose.hits, 0)
  assert.equal(ahead.pose.wrecked, false)
  assert.equal(Math.max(...ahead.pose.damage), 0)
  assert.equal(ahead.pose.s, c.s)
})

test('a possible local impact cannot rewind an unrelated opponent', () => {
  const view = (d) => {
    const h = controlHistory()
    const r = race([entry('driver'), entry('guest')], 1)
    r.tick = 120
    Object.assign(r.cars[0], { start: 'away', d, v: 51, hdg: 0.35, heldFor: 1, inputId: h.record(input, 0) })
    Object.assign(r.cars[1], { start: 'away', v: 40 })
    const packet = structuredClone(r)
    present(r, r.cars[0], packet, h, 132, 92, DT, input)
    assert.equal(r.cars[0].hits, 0)
    assert.deepEqual(r.cars[0].damage, packet.cars[0].damage)
    return r.cars[1]
  }
  assert.deepEqual(view(11.3), view(0))
})

test('a delayed acknowledgement shortens travel without delaying steering, neutral or paddles', () => {
  const h = controlHistory()
  const id = h.record(input, 0)
  const first = roll({ inputId: id, heldFor: 1 })
  h.replay(first, 40, 0, 1, 40)
  const secondId = h.record({ ...input, steer: 0.8 }, 35)
  h.record({ ...input, steer: -0.9, shift: 1 }, 70)
  h.record({}, 130)
  const car = roll({ inputId: secondId, heldFor: 1, throttle: 0.75 })
  const original = structuredClone(car)
  const full = h.replay(car, 180, 0.02)
  const current = h.replay(car, 180, 0.02, 7, 160)
  assert.ok(current.seconds < full.seconds && current.pose.s < full.pose.s)
  assert.ok(Math.abs(current.seconds - (0.18 - 7 * DT)) < 1e-6)
  assert.ok(current.pose.steer < 0 && current.pose.throttle < 0.2)
  assert.equal(current.pose.gear, 2)
  for (const key of ['steer', 'throttle', 'v', 'yaw', 'slip', 'gear', 'shiftTime', 'wheelSlip'])
    assert.deepEqual(current.pose[key], full.pose[key], key)
  assert.deepEqual(h.replay(car, 180, 0.02, 7, 160), current)
  assert.deepEqual(car, original)
})

test('old paddles, evicted samples and pre-rebind acknowledgements cannot drive a new car', () => {
  const h = controlHistory()
  const first = roll({ inputId: h.record(input, 0), heldFor: 1 })
  h.record({ ...input, shift: 1 }, 20)
  h.record({}, 40)
  const late = h.replay(first, 300, 0.18)
  assert.equal(late.seconds, 0.23)
  assert.equal(late.pose.gear, 1)
  assert.equal(late.pose.throttle, 0)
  h.clear()
  const rebound = roll({ inputId: h.record({}, 320), heldFor: 1 })
  assert.equal(h.replay(first, 400, 0.08).pose, first)
  assert.equal(h.replay(rebound, 400, 0.08).pose.throttle, 0)
  for (let n = 1; n <= 36; n++) h.record(input, 320 + n * 34)
  assert.equal(h.replay(rebound, 1600, 0.1).pose, rebound)
})

test('an expired snapshot freezes motion through input eviction and a fresh packet resumes it', () => {
  const h = controlHistory()
  const r = structuredClone(race([entry('driver'), entry('guest')], 1))
  for (const c of r.cars) Object.assign(c, { start: 'away', v: 35 })
  r.tick = 90
  r.cars[0].inputId = h.record(input, 0)
  const packet = structuredClone(r)
  const original = structuredClone(packet)
  for (const car of packet.cars) {
    for (const array of [car.damage, car.tyreWear, car.surfaceHeat, car.wheelSlip]) Object.freeze(array)
    Object.freeze(car)
  }
  for (let i = 1; i <= 13; i++) present(r, r.cars[0], packet, h, i * DT * 1000, 0, DT, input)
  const last = structuredClone(r)
  assert.ok(r.cars.every((c, i) => c.s > packet.cars[i].s && c.s < packet.cars[i].s + 9))
  for (let n = 0; n < 40; n++) {
    const now = 245 + n * 34
    h.record({ steer: 1, shift: 1 }, now)
    present(r, r.cars[0], packet, h, now, 0, 0.034, input)
  }
  assert.deepEqual(r, last)
  assert.deepEqual(packet, original)
  const next = structuredClone(packet)
  next.tick += 98
  for (const c of next.cars) c.s += 57
  present(r, r.cars[0], next, h, 1660, 1650, DT, input)
  assert.deepEqual(r.cars, next.cars)
})

test('contact, recovery, a missing qualifier and classification take precedence over predicted motion', () => {
  const h = controlHistory()
  const r = race([entry('driver'), entry('guest')], 1)
  r.tick = 120
  for (const c of r.cars) Object.assign(c, { start: 'away', v: 40 })
  r.cars[0].inputId = h.record(input, 0)
  const packet = structuredClone(r)
  packet.cars[0].damage[0] = 0.65
  Object.assign(packet.cars[1], { hits: 1, impact: 0.55, s: -10, penalty: 5 })
  present(r, r.cars[0], packet, h, 52, 50, DT, input)
  assert.deepEqual(r.cars, packet.cars)
  const recovery = structuredClone(packet)
  Object.assign(recovery.cars[0], { ghost: 1.6, invalid: true, v: 0, d: 3.3 })
  Object.assign(recovery.cars[1], { absent: true, impact: 0 })
  present(r, r.cars[0], recovery, h, 103, 100, DT, input)
  assert.deepEqual(r.cars, recovery.cars)
  const finish = structuredClone(recovery)
  delete finish.cars[1].absent
  for (const c of finish.cars) Object.assign(c, { finish: 120 + c.i, best: 117, v: 0 })
  present(r, r.cars[0], finish, h, 165, 150, DT, input)
  assert.deepEqual(r.cars, finish.cars)
})
test('brake advice covers the pit straight, releases after the apex and accounts for damage', () => {
  assert.equal(guidance(roll({ s: -5 })).turn.n, 1)
  assert.equal(guidance(roll({ s: LENGTH - 210 })).turn.n, 1)
  assert.equal(guidance(roll({ s: 241, v: 69 })).brake, true)
  assert.equal(guidance(roll({ s: 394, v: 10 })).turn.n, 2)
  assert.equal(guidance(roll({ s: 394, v: 10 })).brake, false)
  const healthy = roll({ s: 4580, v: 78 })
  const target = guidance(healthy)
  assert.equal(target.turn.n, 15)
  healthy.damage[0] = 1
  assert.ok(guidance(healthy).target < target.target)
  assert.ok(guidance(roll({ s: 4710, v: 85 })).brake)
})

// The keyboard profile sends a fraction such as 0.0137. Prediction keeps the
// exact recorded value, so its replay matches the server stepping that input.
test('replay steps the exact small steering value that was sent', () => {
  const history = controlHistory()
  const sent = { gas: 0.4, steer: 0.0137, brake: 0 }
  const authority = roll({ inputId: history.record(sent, 0), heldFor: 0 })
  const { pose } = history.replay(authority, 100, 0.1, -1, 0)
  const server = roll()
  for (let i = 0; i < 6; i++) step(server, sent, DT)
  const straight = roll()
  for (let i = 0; i < 6; i++) step(straight, { ...sent, steer: 0 }, DT)
  assert.ok(Math.abs(pose.steer - server.steer) < 1e-9)
  assert.ok(Math.abs(pose.d - server.d) < 1e-6)
  assert.ok(server.steer > straight.steer + 1e-4)
})
