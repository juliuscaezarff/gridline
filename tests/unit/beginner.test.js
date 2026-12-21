import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, neutral, play, race } from '../../src/race/race.js'
import { entry, grid } from '../../src/race/roster.js'
import { LENGTH, TURNS, sample } from '../../src/circuit/track.js'
import { ENTRY, EXIT, FAST_LANE } from '../../src/circuit/pitlane.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { FLOOR, REAR_WING } from '../../src/sim/damage.js'
import { assistedInput, condition, cornerSpeed, wheelSurface } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { beginnerDriver } from '../support/beginner-driver.js'

const power = Object.freeze({ gas: 1, brake: 0, steer: 0 })
const beginner = { difficulty: 'beginner' }
function practice(values = {}, difficulty = 'beginner') {
  const r = race([entry('you')], Infinity, { difficulty })
  Object.assign(r.cars[0], values)
  return r
}
// The command physics will receive this tick. The assist is a pure function
// of the car, the session and the input, so a copy gives the exact result.
const applied = (r, c, input) => assistedInput(structuredClone(c), input, DT, r, 0)

// Where the driver actually turns in: the first point after the previous
// corner where the road bends the corner's way by at least half its 1/r for
// 10 m. Named boards can sit far before the tight part (Turn 11).
const turnIns = TURNS.map((turn, i) => {
  for (let s = Math.max(turn.s - 100, i ? TURNS[i - 1].end : 0); s < turn.end; s++) {
    if ([0, 2, 4, 6, 8, 10].every((x) => sample(s + x).k * turn.dir >= 0.5 / turn.r)) return s
  }
})
const heavy = (turn) => cornerSpeed(turn.r) < 130 / 3.6

// Drive one practice lap and check every assisted command on the way.
function lap(difficulty, driver, setup = 0) {
  const r = practice({ setup }, difficulty)
  const [c] = r.cars
  const turns = TURNS.map(() => ({ min: Infinity, approach: null }))
  let off = null
  while (!c.last && r.tick < 200 / DT) {
    const input = driver(c)
    if (difficulty === 'beginner') {
      const out = applied(r, c, input)
      assert.equal(Math.sign(out.steer), Math.sign(input.steer))
      assert.ok(Math.abs(out.steer) >= Math.abs(input.steer))
      assert.ok(out.gas <= input.gas && out.brake >= input.brake)
    }
    const before = c.s
    play(r, { you: input })
    for (const [i, turn] of TURNS.entries()) {
      if (before < turn.s && c.s >= turn.s) turns[i].entry = c.v
      if (c.s >= turn.s && c.s < turn.end) turns[i].min = Math.min(turns[i].min, c.v)
      if (c.s > turn.s - 400 && c.s < turn.s && c.autoBrake && c.brake > 0.1) turns[i].braked = true
      const at = turnIns[i]
      if (c.s > at - 400 && c.s < at && c.autoBrake && c.brake > 0.1) turns[i].approach ??= c.s
      if (before < at && c.s >= at) turns[i].turnIn = c.v
    }
    if ((c.off || c.hits) && !off) {
      off = { s: c.s, d: c.d }
      break
    }
  }
  return { r, c, off, turns }
}
const where = (run) =>
  run.off ? `left the track at ${run.off.s.toFixed(0)} m` : `lap ${run.c.last.toFixed(3)} s`

test('with no steering the car brakes for Turn 1 but runs straight off the road', () => {
  const r = practice()
  const [c] = r.cars
  let braked = false,
    off = null
  while (r.tick < 40 / DT && !off) {
    assert.equal(applied(r, c, power).steer, 0)
    play(r, { you: power })
    assert.equal(c.steer, 0)
    braked ||= c.autoBrake && c.brake > 0.1 && c.s < TURNS[0].s
    if (c.off) off = { s: c.s, d: c.d }
  }
  assert.ok(braked)
  assert.ok(off && off.s > TURNS[0].s && off.s < TURNS[0].end && Math.abs(off.d) > sample(off.s).width)
})

test('steer and unwind on keys or a stick for a clean Beginner lap, with no manual braking', (t) => {
  for (const keyboard of [false, true]) {
    const device = keyboard ? 'keys' : 'stick'
    for (const setup of [0, 1, 2]) {
      const run = lap('beginner', beginnerDriver({ keyboard }), setup)
      assert.equal(run.off, null, `${device} setup ${setup} ${where(run)}`)
      assert.ok(run.c.best === run.c.last && run.c.s >= LENGTH && !run.c.hits)
      t.diagnostic(`Beginner ${device}, setup ${setup}: ${where(run)}`)
    }
    const unassisted = lap('intermediate', beginnerDriver({ keyboard }))
    assert.ok(unassisted.off)
    t.diagnostic(`Intermediate ${device}: ${where(unassisted)}`)
    // Without any correction on the straights, record how far each gets.
    const pure = ['beginner', 'intermediate'].map((level) =>
      lap(level, beginnerDriver({ keyboard, bendsOnly: true })),
    )
    assert.ok(pure[0].off.s > pure[1].off.s * 3)
    t.diagnostic(`Corners only ${device}: Beginner ${where(pure[0])}, Intermediate ${where(pure[1])}`)
  }
})

test('drivers can choose separate lines through both opening turns', () => {
  for (const keyboard of [false, true]) {
    function offsets(lane) {
      const r = practice()
      const [c] = r.cars
      const drive = beginnerDriver({ keyboard, lane })
      const positions = []
      for (const station of [350, 495, TURNS[1].end]) {
        while (c.s < station && r.tick < 30 / DT) {
          play(r, { you: drive(c) })
          assert.ok(!c.off && !c.hits && !c.invalid)
        }
        assert.ok(c.s >= station)
        positions.push(c.d)
      }
      return positions
    }
    const left = offsets(-2.5)
    const right = offsets(2.5)
    for (let i = 0; i < left.length; i++) assert.ok(right[i] - left[i] > 2, `${left} vs ${right}`)
  }
})

test('the braking assist slows a full-throttle car below each corner speed and never adds throttle', (t) => {
  const run = lap('beginner', beginnerDriver())
  assert.equal(run.off, null)
  // Speed limits at turn-in come from the local road curvature there, not
  // from the assist's own plan. A car that braked late, or only at the
  // board, would cross the turn-in point well above it, as Intermediate does.
  const limit = (i, car) => cornerSpeed(1 / Math.abs(sample(turnIns[i]).k)) * condition(car)
  const safe = (turn) => cornerSpeed(turn.r) * condition(run.c)
  for (const [i, turn] of TURNS.entries()) {
    const { entry, min, braked, approach, turnIn } = run.turns[i]
    assert.ok(min < safe(turn), turn.name)
    if (heavy(turn)) {
      assert.ok(braked && approach < turnIns[i], turn.name)
      assert.ok(turnIn < limit(i, run.c), turn.name)
    }
    t.diagnostic(
      `${turn.name}: turn-in ${turnIns[i]} m at ${(turnIn * 3.6).toFixed(0)} km/h` +
        (heavy(turn)
          ? ` (limit ${(limit(i, run.c) * 3.6).toFixed(0)}, braking from ${approach?.toFixed(0)} m)`
          : '') +
        `, minimum ${(min * 3.6).toFixed(0)} vs ${(safe(turn) * 3.6).toFixed(0)}, at the board ${(entry * 3.6).toFixed(0)}`,
    )
  }
  // The same driver without the assist reaches Turn 1 far above the limit.
  const late = lap('intermediate', beginnerDriver())
  const reached = late.turns[0].turnIn
  assert.ok(reached > limit(0, late.c) * 1.5)
  t.diagnostic(`Intermediate reaches Turn 1 turn-in at ${(reached * 3.6).toFixed(0)} km/h`)
  // A light throttle is never raised, and a firmer brake always wins.
  const r = practice({ s: 226, d: -3, v: 65 })
  const [c] = r.cars
  for (const input of [
    { gas: 0.3, brake: 0, steer: 0 },
    { gas: 1, brake: 1, steer: 0 },
    { gas: 0, brake: 0.2, steer: 0.4 },
  ]) {
    const out = applied(r, c, input)
    assert.ok(out.gas <= input.gas && out.brake >= input.brake)
  }
  assert.ok(applied(r, c, power).brake > 0.5)
  assert.equal(applied(r, c, { gas: 1, brake: 1 }).brake, 1)
})

test('in a bend the assist follows the driver: away from it untouched, more input turns harder', () => {
  // The middle of Turn 1 (right) and Turn 2 (left) at Beginner speed.
  for (const [turn, station] of [
    [TURNS[0], 349.5],
    [TURNS[1], 495],
  ]) {
    const r = practice({ s: station, d: 0, v: 0.8 * cornerSpeed(turn.r) })
    const [c] = r.cars
    const out = (steer, car = c) => applied(r, car, { ...power, steer }).steer
    const into = (stick) => out(turn.dir * steeringAxis(stick)) * turn.dir
    // Continuous from zero: no input, no steering; a whisker stays small.
    assert.equal(out(0), 0)
    assert.ok(into(0.065) > 0 && into(0.065) < 0.03, `${turn.name} ${into(0.065)}`)
    // 15%, 30%, 60% and full stick each turn clearly harder than the last.
    const turns = [0.15, 0.3, 0.6, 1].map(into)
    for (const [i, value] of turns.entries())
      assert.ok(value > 0 && (!i || value > turns[i - 1] + 0.01), `${turn.name} ${turns}`)
    // Steering away from the bend, or countersteer in a slide, is the driver's own.
    for (const steer of [-0.3, -1]) assert.equal(out(steer * turn.dir), steer * turn.dir)
    const sliding = { ...c, v: 30, slip: 0.15 * turn.dir, yaw: 0.6 * turn.dir }
    for (const steer of [-1, -0.5, -0.1, 0.1, 0.5, 1]) assert.equal(out(steer, sliding), steer)
  }
})

test('a parked car waits for input and a held throttle command survives a brake intervention', () => {
  const r = practice()
  const [c] = r.cars
  for (let i = 0; i < 60; i++) play(r, {})
  assert.ok(!c.steer && !c.throttle && !c.brake && !c.v)
  const drive = beginnerDriver()
  let slowed = false
  while (c.s <= TURNS[1].end && r.tick < 30 / DT) {
    play(r, { you: drive(c) })
    slowed ||= c.autoBrake && c.throttle < 0.1
  }
  assert.ok(slowed && c.s > TURNS[1].end && c.throttle > 0.1 && !c.off)
})

test('the same inputs replay to identical states', () => {
  const r = practice()
  const copy = structuredClone(r)
  const drivers = [beginnerDriver(), beginnerDriver()]
  for (const [i, session] of [r, copy].entries())
    while (session.tick < 40 / DT) play(session, { you: drivers[i](session.cars[0]) })
  assert.ok(r.cars[0].s > TURNS[3].end)
  assert.deepEqual(copy, r)
})

test('the solo grid allows a late launch and missed braking points in traffic', (t) => {
  const seats = grid([entry('you')], true)
  seats.splice(3, 0, seats.shift())
  const r = race(seats, 1, beginner)
  const c = r.cars[3]
  const drive = beginnerDriver({ lane: c.d })
  // A late launch still needs one clutch cycle before the car moves.
  while (!r.done && r.tick < 180 / DT) {
    const input = drive(c)
    play(r, r.tick < 30 ? {} : { you: r.tick < 36 ? { ...input, clutch: true } : input })
  }
  // Racing seven AI cars, light contact can happen. It must not cost a repair.
  assert.ok(r.done && c.finish && c.best && !c.invalid && !c.repair && !c.penalty && c.hits <= 1)
  assert.ok(Math.max(...c.damage) < 0.2)
  t.diagnostic(
    `P4 late start: finish ${c.finish.toFixed(3)} s, best ${c.best.toFixed(3)} s, contacts ${c.hits}`,
  )
})

test('human-only qualifying gives equal inputs equal times, then resets for a fresh assisted start', () => {
  const r = race([entry('you'), entry('guest', { driver: 1 })], 1, { ...beginner, qualifying: true })
  let drivers = [beginnerDriver(), beginnerDriver()]
  const car = (id) => r.cars.find((c) => c.id === id)
  const controls = () => ({ you: drivers[0](car('you')), guest: drivers[1](car('guest')) })
  while (r.phase === 'qualifying' && r.tick < 180 / DT) play(r, controls())
  assert.equal(r.phase, 'lineup')
  assert.equal(r.aiField, false)
  const [you, guest] = ['you', 'guest'].map(car)
  assert.ok(you.qualifying.time > 0 && !you.qualifying.invalid)
  assert.deepEqual(guest.qualifying, you.qualifying)
  while (r.phase === 'lineup') play(r, {})
  while (r.tick < 20) play(r, {})
  for (const c of r.cars) assert.ok(!c.v && !c.throttle && !c.penalty && c.start === 'grid')
  // Both drivers complete one clutch cycle after GO, then drive.
  const launch = { ...power, clutch: true }
  for (let i = 0; i < 6; i++) play(r, { you: launch, guest: launch })
  drivers = r.cars.map((c) => beginnerDriver({ lane: c.d }))
  const braked = new Set()
  while (r.tick < 30 / DT) {
    play(r, controls())
    for (const c of r.cars) if (c.autoBrake && c.s < TURNS[0].s) braked.add(c.id)
  }
  assert.equal(braked.size, 2)
  for (const c of r.cars) assert.ok(c.s > TURNS[1].end && !c.off && !c.invalid && !c.hits)
})

test('steering on a straight is the driver’s own, and a released key leaves the car pointing where it was', () => {
  const drive = (steer, gas, ticks) => {
    const r = practice({ s: -240, v: 45, d: 0 })
    const [c] = r.cars
    for (let i = 0; i < ticks; i++) {
      const input = { ...power, steer, gas }
      assert.equal(applied(r, c, input).steer, steer)
      play(r, { you: input })
    }
    assert.ok(c.throttle <= gas)
    return r
  }
  const partial = drive(0.4, 0.5, 35).cars[0]
  const full = drive(1, 1, 35).cars[0]
  assert.ok(partial.d > 0.3 && partial.d < full.d && partial.v < full.v)
  assert.ok(drive(-1, 1, 35).cars[0].d < -1)
  const r = drive(1, 1, 12)
  const [c] = r.cars
  for (let i = 0; i < 40; i++) play(r, { you: neutral })
  const heading = c.hdg,
    offset = c.d
  for (let i = 0; i < 60; i++) play(r, { you: neutral })
  // No self-centring: the rack is straight and the car keeps its heading.
  assert.ok(Math.abs(c.steer) < 1e-6 && Math.abs(c.hdg - heading) < 0.002)
  assert.ok(heading > 0.01 && c.d > offset + 1 && !c.hits)
})

test('full brake overrides a held accelerator and stops without locking the wheels', (t) => {
  function stop(difficulty) {
    const r = practice({ v: 50, s: 0, d: 0 }, difficulty)
    const [c] = r.cars
    let lock = 0
    while (c.v && r.tick < 6 / DT) {
      play(r, { you: { ...power, gas: difficulty === 'beginner' ? 1 : 0, brake: 1 } })
      lock = Math.max(lock, c.lockup)
      assert.ok(!c.throttle && !c.autoBrake)
    }
    assert.equal(c.v, 0)
    return { distance: c.s, lock }
  }
  const assisted = stop('beginner')
  const manual = stop('intermediate')
  assert.ok(!assisted.lock && manual.lock > 0.9)
  assert.ok(assisted.distance < manual.distance - 5)
  t.diagnostic(
    `180 km/h stop, assisted ${assisted.distance.toFixed(1)} m, unassisted ${manual.distance.toFixed(1)} m`,
  )
})

test('full power and a steering reversal on grass rejoin without a spin or erasing track limits', () => {
  const r = practice({ s: 365, d: 14.5, v: 52 / 3.6, hdg: -0.08, lap: 1 })
  const [c] = r.cars
  assert.equal(wheelSurface(c, 2), 'grass')
  for (let i = 0; i < 180; i++) {
    // The driver steers back towards the road, then follows the bend.
    const steer = i < 12 ? -1 : i < 24 ? 1 : c.d < 9 ? 1 : 0
    play(r, { you: { ...power, steer } })
    assert.ok(!c.spin && !c.hits && Math.abs(c.slip) < 0.12)
  }
  assert.ok(!c.off && Math.abs(c.d) < sample(c.s).width && c.invalid)
})

test('traction control limits sideslip during a full-throttle turn in first gear', () => {
  function turn(difficulty) {
    const r = practice({ s: 365, d: 0, v: 52 / 3.6 }, difficulty)
    const [c] = r.cars
    let peak = 0
    for (let i = 0; i < 60; i++) {
      play(r, { you: { ...power, steer: 1 } })
      peak = Math.max(peak, Math.abs(c.slip))
    }
    return peak
  }
  assert.ok(turn('hard') > 0.3)
  assert.ok(turn('intermediate') < 0.1)
  assert.ok(turn('beginner') < 0.1)
})

test('replaying held throttle and steering predicts the same corner without rewriting the packet', () => {
  for (const [values, control] of [
    [{ s: 226, d: -3, v: 65 }, power],
    [
      { s: 320, d: 2, v: 20 },
      { ...power, steer: 0.2 },
    ],
    [
      { s: 992, d: -7.8, v: 35 },
      { ...power, steer: -1 },
    ],
    [
      { s: 300, d: -2.6, v: 20, hdg: 0.02 },
      { ...power, steer: 1 },
    ],
  ]) {
    const history = controlHistory()
    const inputId = history.record(control, 0)
    const r = practice({ ...values, inputId, heldFor: 1 })
    const packet = structuredClone(r)
    const truth = structuredClone(r)
    for (let i = 0; i < 6; i++) play(truth, { you: control })
    present(r, r.cars[0], packet, history, 7000 * DT, 1000 * DT, 6 * DT, control)
    if (!control.steer) assert.ok(r.cars[0].autoBrake && r.cars[0].brake > 0.1)
    else assert.ok(r.cars[0].steer * Math.sign(control.steer) > 0.01)
    for (const key of ['s', 'd', 'hdg', 'v', 'brake', 'steer', 'throttle'])
      assert.ok(Math.abs(truth.cars[0][key] - r.cars[0][key]) < 1e-6, key)
    assert.deepEqual(packet, practice({ ...values, inputId, heldFor: 1 }))
  }
})

test('Intermediate and Hard replay keep manual control and the original car fields', () => {
  for (const level of ['intermediate', 'hard']) {
    const history = controlHistory()
    const inputId = history.record(power, 0)
    const r = practice({ s: 226, d: -3, v: 65, inputId, heldFor: 1 }, level)
    const packet = structuredClone(r)
    const [c] = r.cars
    present(r, c, packet, history, 7000 * DT, 1000 * DT, 6 * DT, power)
    assert.ok(c.s > packet.cars[0].s)
    assert.equal(c.brake, 0)
    assert.equal(c.steer, 0)
    assert.ok(!Object.hasOwn(c, 'autoBrake'))
  }
})

test('150 ms of replay keeps the gap to moving traffic and still brakes for a slower car', () => {
  for (const speed of [65, 30]) {
    const history = controlHistory()
    const r = race([entry('lead'), entry('you')], 1, beginner)
    r.tick = 500
    for (const c of r.cars)
      Object.assign(c, { s: -350 - 11 * c.i, v: c.i ? 65 : speed, d: 0, start: 'away', throttle: 1 })
    const c = r.cars[1]
    Object.assign(c, { inputId: history.record(power, 0), heldFor: 1 })
    const packet = structuredClone(r)
    present(r, c, packet, history, 10000 * DT, 1000 * DT, 9 * DT, power)
    assert.equal(c.autoBrake, speed < 65)
    assert.equal(c.brake > 0.5, speed < 65)
    assert.equal(packet.cars[0].s, -350)
  }
})

test('Beginner can steer through the last hairpin, line up the entry and release every control', () => {
  const r = practice({ s: -800, v: 55, d: 0 })
  const [c] = r.cars
  const drive = beginnerDriver()
  let served = false,
    entered = false
  while (c.s < EXIT && r.tick < 65 / DT) {
    // Left through the last hairpin, then aim for the entry line.
    let { steer } = drive(c)
    if (c.s >= ENTRY) steer = Math.max(-1, Math.min(1, ((FAST_LANE - c.d) * 0.03 - c.hdg) * 6))
    play(r, c.inPits || served ? {} : { you: { gas: 1, brake: 0, steer } })
    entered ||= c.pitEntry
    served ||= c.pitServed
  }
  assert.ok(entered && served && c.s >= EXIT && !c.inPits && !c.hits && !c.penalty)
})

test('a small correction in a bend can be a lift, especially if the driver already eased off', (t) => {
  const r = practice({ d: 0 })
  const [c] = r.cars
  const demand = (gas) => applied(r, c, { ...power, gas })
  let samples = 0,
    clear = 0,
    coasting = 0
  for (const [i, turn] of TURNS.entries()) {
    // Use the track radius, independently of the driving plan. Sample
    // every 5 m where the road is actually turning, up to 180 km/h.
    for (let s = turnIns[i]; s < turn.end; s += 5) {
      const k = sample(s).k
      if (k * turn.dir < 0.65 / turn.r) continue
      const v = 0.9 * cornerSpeed(Math.min(turn.r, 1 / Math.abs(k)))
      if (v > 50) continue
      Object.assign(c, { s, v })
      const held = demand(1),
        lifted = demand(0)
      assert.ok(!lifted.gas && lifted.brake <= held.brake)
      samples++
      if (!held.brake) clear++
      if (!lifted.brake) coasting++
    }
  }
  t.diagnostic(`No braking on ${clear}/${samples} samples at full power, ${coasting} when coasting`)
  assert.ok(samples > 250 && clear > samples * 0.85 && coasting > samples * 0.94 && coasting > clear)
  // Lifting never cancels protection against a real overspeed.
  Object.assign(c, { s: 226, v: 65 })
  assert.ok(demand(0).brake > 0.5)
})

test('a clean, full-power Beginner lap spends less time and pressure on automatic braking', (t) => {
  const r = practice()
  const [c] = r.cars
  const drive = beginnerDriver()
  let braking = 0,
    integral = 0,
    changes = 0,
    noGas = 0,
    minimum = Infinity
  while (!c.last && r.tick < 180 / DT) {
    const input = drive(c)
    const out = applied(r, c, input)
    if (out.brake > 0.04) {
      if (!c.autoBrake) changes++
      braking += DT
    }
    integral += out.brake * DT
    if (!out.gas) noGas += DT
    if (c.s >= TURNS[0].s && c.s < TURNS[0].end) minimum = Math.min(minimum, c.v * 3.6)
    play(r, { you: input })
    assert.equal(c.autoBrake, out.brake > 0.04)
    assert.ok(!c.off && !c.hits && !c.invalid && !c.repair && !c.penalty)
  }
  assert.ok(c.last && c.best === c.last)
  t.diagnostic(
    `${changes} interventions, ${braking.toFixed(2)} s, ${integral.toFixed(2)} full-brake equivalent seconds, ${noGas.toFixed(2)} s off power, Turn 1 minimum ${minimum.toFixed(1)} km/h`,
  )
  // Previously 45 entries, 43.85 s braking, 15.44 full-brake seconds,
  // 45.48 s off power and a 57.1 km/h minimum at Turn 1.
  assert.ok(changes < 30 && braking < 38 && integral < 15 && noGas < 45)
  assert.ok(minimum > 60)
})

test('a late driver on worn tyres with damaged aero still completes a full practice lap', () => {
  for (const setup of [0, 1, 2]) {
    const r = practice({ setup, wear: 0.65, heat: 0.4 })
    const [c] = r.cars
    c.tyreWear.fill(c.wear)
    c.surfaceHeat.fill(c.heat)
    c.damage[0] = c.damage[REAR_WING] = c.damage[FLOOR] = 0.35
    const drive = beginnerDriver()
    while (!c.last && r.tick < 200 / DT) {
      play(r, { you: drive(c) })
      assert.ok(!c.off && !c.hits && !c.invalid, 'setup ' + setup + ' at ' + c.s)
    }
    assert.ok(c.best && c.best === c.last)
  }
})
