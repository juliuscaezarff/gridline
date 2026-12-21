import assert from 'node:assert/strict'
import test from 'node:test'
import { LENGTH, TURNS, locate, sample } from '../../src/circuit/track.js'
import { controlHistory } from '../../src/net/prediction.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { FLOOR, REAR_WING } from '../../src/sim/damage.js'
import { assistedInput, botInput, condition, cornerSpeed, gearInfo, makeCar } from '../../src/sim/sim.js'
import { beginnerDriver, keyTurn, stickTurn } from '../support/beginner-driver.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, keyOutput } from '../../src/ui/input-profile.js'

const power = Object.freeze({ gas: 1, steer: 0, brake: 0 })
const beginner = { difficulty: 'beginner' }
const command = (c, cars = [c], age = 0) =>
  assistedInput(c, power, DT, { ...beginner, phase: 'race', cars }, age)
// The sustained half-curvature turn-ins measured in beginner.test.js.
const bends = [
  { ...TURNS[0], at: 305 },
  { ...TURNS[14], at: 4813 },
]

test('on a clear approach a Beginner lifts and brakes later than each AI pace', (t) => {
  for (const { n, at } of bends) {
    for (const v of [60, 65, 70]) {
      function onset(i) {
        let lift
        for (let distance = 200; distance >= 0; distance -= 0.5) {
          const c = { ...makeCar(i ?? 0), v, s: at - distance, d: 0 }
          const input = i === undefined ? command(c) : botInput(c, [c], DT, 'beginner')
          if (input.gas < 0.99) lift ??= distance
          if (input.brake > 0.1) return { lift, brake: distance }
        }
        assert.fail('no braking before turn ' + n)
      }
      const player = onset()
      const bots = [0, 1, 2, 3, 4].map(onset)
      const gap = Math.min(...bots.map((bot) => bot.brake)) - player.brake
      assert.ok(gap >= 15 && gap <= 30, 'braking advantage ' + gap)
      assert.ok(player.lift > player.brake && bots.every((bot) => bot.lift - player.lift > 12))
      t.diagnostic(`T${n}, ${v * 3.6} km/h, lift ${player.lift} m, brake ${player.brake} m, gain ${gap} m`)
    }
  }
})

for (const turn of bends) {
  const keyboard = turn.dir > 0
  for (const [start, turnAt] of [
    [3, 18],
    [12, 12],
    [18, 24],
  ]) {
    test(`Beginner passes a live AI at T${turn.n} with ${keyboard ? 'keys' : 'a stick'}, turning ${turnAt} m early`, (t) => {
      const seats = [entry('you'), { id: 'rival', bot: true, driver: 2 }]
      const r = race(keyboard ? seats.reverse() : seats, 1, beginner)
      r.tick = 900
      const c = r.cars.find((x) => !x.bot)
      const rival = r.cars.find((x) => x.bot)
      // On the same straight at 198 km/h, two car lengths behind. Only
      // play() advances either car from here, including drafting and contact.
      for (const x of r.cars)
        Object.assign(x, {
          start: 'away',
          lap: 1,
          d: 0,
          s: turn.at - 225 + (x.bot ? 10 : 0),
          v: 55,
          throttle: 1,
          gear: gearInfo(55).gear,
        })

      let keys = { g: 1, h: 0 }
      let first, brake, turnIn, pass, exit, turningAt, correction
      const lead = () => c.s - rival.s
      for (let frame = 0; frame < 20 / DT && rival.s < turn.end; frame++) {
        // Move inside for 0.4 s, centre, then straighten up before braking.
        // Vary both the move and the turn-in. No brake or accelerator lift.
        const turning = c.s > turn.at - turnAt
        const elapsed = frame - start
        const move =
          elapsed >= 0 && elapsed < 24 ? 1 : elapsed >= 42 && elapsed < (keyboard ? 64 : 63) ? -1 : 0
        // Begin turning at the chosen mark. After the first 100 ms,
        // check the inside lane and unwind or tighten every 100 ms.
        if (turning) {
          turningAt ??= frame
          // Once clear, follow the next stretch until the rival exits too.
          const lane = c.s < turn.end ? 3.8 * turn.dir : 0
          if (frame === turningAt) correction = turn.dir * (keyboard ? 1 : 0.45)
          else if ((frame - turningAt) % 6 === 0)
            correction = keyboard ? keyTurn(c, lane) : stickTurn(c, lane)
        }
        const direction = turning ? correction : turn.dir * move * (keyboard ? 1 : 0.6)
        keys = advanceKeys(keys, { gas: true, left: direction < 0, right: direction > 0 }, DT, c.v)
        const input = keyboard
          ? { ...power, ...keyOutput(keys) }
          : { ...power, steer: steeringAxis(direction) }
        play(r, { you: input })
        for (const x of r.cars) {
          assert.ok(!x.off && !x.invalid && !x.penalty && !x.hits && !x.repair && !x.ghost && !x.inPits)
          assert.ok(
            Math.abs(x.d) < sample(x.s).width - 1.5,
            `P${x.i} at ${x.s} m, offset ${x.d}, lead ${lead()}`,
          )
        }
        // Even low-energy overlaps can separate the cars without adding a
        // hit. Keep more than the diagonal of a 5.15 x 2.05 m contact hull.
        const a = locate(c.s, c.d),
          b = locate(rival.s, rival.d)
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 5.6)
        if (rival.brake > 0.1 && !first) {
          assert.ok(lead() < -8 && Math.abs(c.v - rival.v) < 2)
          assert.ok(c.throttle > 0.95 && !c.autoBrake && !c.brake)
          first = rival.s
        }
        if (c.brake > 0.1 && !brake) {
          assert.ok(c.autoBrake && c.d * turn.dir > 2.5 && lead() < -5)
          brake = c.s
        }
        if (lead() >= 0 && !pass) {
          assert.ok((c.d - rival.d) * turn.dir > 4 && c.s > brake)
          pass = c.s
        }
        if (c.s >= turn.at) turnIn ??= c.v
        if (c.s >= turn.at + 50) assert.ok(lead() > 8)
        if (c.s >= turn.end) exit ??= lead()
      }
      assert.ok(rival.s >= turn.end && exit > 10 && pass < turn.at)
      assert.ok(brake - first >= 15)
      assert.ok(turnIn < cornerSpeed(1 / Math.abs(sample(turn.at).k)) * condition(c))
      t.diagnostic(
        `Braked ${(brake - first).toFixed(1)} m later, turn-in ${(turnIn * 3.6).toFixed(1)} km/h, exit lead ${exit.toFixed(1)} m`,
      )
    })
  }
}

test('a clear lane stays open through a tight bend and closing traffic still brakes the player', () => {
  const c = { ...makeCar(0), s: 295, d: 2, v: 26 }
  const rival = { ...makeCar(1), s: 305, d: -2.5, v: 19.24, bot: true }
  const clear = command(c)
  assert.equal(clear.gas, 1)
  for (const offset of [3, 4.5, -4.5]) {
    for (const gap of [-4, 0, 1, 5, 10, 15]) {
      const car = { ...rival, s: c.s + gap, d: c.d - offset }
      assert.deepEqual(command(c, [c, car]), clear)
      assert.equal(c.autoBrake, false)
    }
  }
  // As the lane opens, move progressively from braking to lifting to
  // accelerating. A few centimetres cannot switch full brake to full gas.
  let previous = -Infinity
  for (const offset of [2.4, 2.5, 2.6, 2.7, 2.8, 2.9]) {
    const out = command(c, [c, { ...rival, d: c.d - offset }])
    const pedal = out.gas - out.brake
    assert.ok(pedal > previous)
    previous = pedal
  }
  const edge = { ...rival, d: c.d - 2.6 }
  const opening = { ...c, hdg: 0.1 }
  assert.ok(command(c, [c, edge]).brake > 0)
  assert.ok(command(opening, [opening, edge]).gas > 0.8)
  assert.ok(command(opening, [opening, { ...edge, s: c.s + 4 }]).brake > 0)
  for (const values of [
    { d: c.d },
    { d: c.d - 1.9 },
    { d: c.d, v: 0 },
    { hdg: 0.25 },
    { hdg: 0.36 },
    { d: c.d - 3.3, hdg: Math.PI / 2, v: 0 },
  ]) {
    const out = command(c, [c, { ...rival, ...values }])
    assert.ok(c.autoBrake && out.brake > 0.5 && !out.gas && !out.steer)
  }
  for (const values of [{ s: c.s - 2 }, { ghost: 1 }, { repair: 1 }, { finish: 99 }, { inPits: true }])
    assert.deepEqual(command(c, [c, { ...rival, d: c.d, ...values }]), clear)
  const ghost = { ...rival, d: c.d, v: 0 }
  assert.deepEqual(assistedInput(c, power, DT, { ...beginner, phase: 'qualifying', cars: [c, ghost] }), clear)
})

test('a stopped car across the line leaves room to stop even from the top of eighth gear', () => {
  for (const setup of [0, 1, 2]) {
    const r = race([entry('you', { setup }), entry('parked')], 3, beginner)
    r.tick = 8000
    const [c, parked] = r.cars
    Object.assign(c, { start: 'away', lap: 1, s: LENGTH - 240, d: 0, v: 90, gear: 8, throttle: 1 })
    Object.assign(parked, { start: 'away', lap: 1, s: 10, d: 0 })
    c.wear = 0.6
    c.tyreWear.fill(c.wear)
    c.damage[0] = c.damage[REAR_WING] = 0.35
    let braked
    for (let i = 0; i < 10 / DT; i++) {
      play(r, { you: power, parked: { ...power, gas: 0, brake: 1 } })
      if (c.autoBrake) braked ??= LENGTH + parked.s - c.s
      assert.ok(!c.hits && !parked.hits && !c.off)
    }
    const gap = LENGTH + parked.s - c.s
    assert.ok(braked > 150 && gap > 6 && gap < 12 && !c.v && !parked.v)
  }
})

test('a driver braking hard in the same lane is protected in either grid order', () => {
  for (const slot of [0, 1]) {
    for (const [v, gap] of [
      [60, 15],
      [65, 23],
    ]) {
      const r = race([entry('a'), entry('b')], 3, beginner)
      r.tick = 300
      const c = r.cars[slot],
        lead = r.cars[1 - slot]
      for (const x of r.cars)
        Object.assign(x, {
          start: 'away',
          lap: 1,
          s: LENGTH - 195 + (x === lead ? gap : 0),
          d: 0,
          v: x === lead ? 60 : v,
          gear: gearInfo(x === lead ? 60 : v).gear,
          throttle: 1,
        })
      let automatic = false
      for (let i = 0; i < 7 / DT; i++) {
        play(r, { [c.id]: power, [lead.id]: { gas: 0, steer: 0, brake: 1 } })
        automatic ||= c.autoBrake && c.brake > 0.5
        assert.ok(!c.hits && !lead.hits && lead.s - c.s > 5.2)
      }
      assert.ok(automatic && !c.v && !lead.v)
    }
  }
})

test('replay advances lateral traffic too, without moving the snapshot or braking for a parallel car', () => {
  for (const hdg of [0, 0.25]) {
    const history = controlHistory()
    const packet = structuredClone(race([entry('you'), entry('rival')], 1, beginner))
    packet.tick = 400
    const [c, rival] = packet.cars
    Object.assign(c, { start: 'away', s: -12, d: 2, v: 26, inputId: history.record(power, 0), heldFor: 1 })
    // With 5 m lateral separation the crossing car is outside the
    // immediate path. After 150 ms of replay it is moving into it.
    Object.assign(rival, { start: 'away', s: -2, d: -3, v: 19.24, hdg })
    const original = structuredClone(packet)
    assert.equal(command({ ...c }, packet.cars).brake, 0)
    const now = 10000 * DT
    const { pose } = history.replay(c, now, 9 * DT, packet.tick, now, packet)
    assert.equal(pose.autoBrake, hdg > 0)
    assert.equal(pose.brake > 0.1, hdg > 0)
    assert.deepEqual(packet, original)
  }
})

test('full-speed approaches leave more braking room on worn tyres and damaged aero', () => {
  for (const { at, end, r } of bends) {
    for (const setup of [0, 1, 2]) {
      const approaches = []
      for (const worn of [false, true]) {
        const run = race([entry('you', { setup })], Infinity, beginner)
        const [c] = run.cars
        Object.assign(c, { s: at - 275, d: 0, v: 82, throttle: 1, gear: 7, lap: 1 })
        if (worn) {
          c.wear = 0.65
          c.tyreWear.fill(c.wear)
          c.heat = 0.4
          c.surfaceHeat.fill(c.heat)
          c.damage[0] = c.damage[REAR_WING] = c.damage[FLOOR] = 0.35
        }
        let brake,
          entrySpeed,
          minimum = Infinity
        const drive = beginnerDriver()
        while (c.s < end && run.tick < 20 / DT) {
          play(run, { you: c.s >= at - 12 ? drive(c) : power })
          if (c.brake > 0.1) brake ??= at - c.s
          if (c.s >= at) {
            entrySpeed ??= c.v
            minimum = Math.min(minimum, c.v)
          }
          assert.ok(!c.off && !c.invalid && !c.hits)
        }
        assert.ok(c.s >= end && entrySpeed < cornerSpeed(1 / Math.abs(sample(at).k)) * condition(c))
        assert.ok(minimum < cornerSpeed(r) * condition(c))
        approaches.push(brake)
      }
      assert.ok(approaches[1] > approaches[0] + 15)
    }
  }
})

test('a stationary driver can pull away beside a parked car but cannot drive into it', () => {
  for (const offset of [0, 1.95, -2.3, 2.65]) {
    const r = race([entry('you'), entry('parked')], 3, beginner)
    const [c, parked] = r.cars
    r.tick = 200
    const start = LENGTH - 330
    Object.assign(c, { start: 'away', lap: 1, s: start, d: 0 })
    Object.assign(parked, { start: 'away', lap: 1, s: start + 6, d: offset })
    for (let tick = 0; tick < 3 / DT; tick++) {
      play(r, { you: power, parked: { ...power, gas: 0, brake: 1 } })
      assert.ok(!c.hits && !parked.hits && !c.off && !c.steer)
      assert.equal(parked.s, start + 6)
    }
    if (Math.abs(offset) < 2.05) assert.ok(c.autoBrake && !c.v && c.s === start)
    else assert.ok(c.s > parked.s + 5.2 && c.v > 0)
  }
})
