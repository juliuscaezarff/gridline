import { test } from 'node:test'
import assert from 'node:assert/strict'
import { driverInput, shiftForSpeed } from '../support/driver.js'
import { play, race, order, officialTime, DT, neutral } from '../../src/race/race.js'
import { lightCount, startingInput } from '../../src/race/start.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { entry, grid } from '../../src/race/roster.js'
import { LENGTH } from '../../src/circuit/track.js'
import { clock, results } from '../../src/ui/interface.js'
const gas = { gas: 1, brake: 0, steer: 0 }
const arm = { ...gas, clutch: true }
const single = (difficulty) => race([entry('me')], 1, { difficulty })

test('the grid holds the five lamps without announcing lights-out', () => {
  const r = single()
  const lit = new Set()
  for (let i = 0; r.tick < 0; i++) {
    assert.ok(i < 430)
    lit.add(lightCount(r.tick))
    play(r, { me: arm })
    assert.equal(r.cars[0].s, -5)
  }
  assert.deepEqual([...lit], [0, 1, 2, 3, 4, 5])
  assert.equal(lightCount(r.tick), 0)
  assert.equal(JSON.stringify(r).includes('hold'), false)
  for (let i = 0; i < 18; i++) play(r, { me: arm })
  assert.equal(r.cars[0].v, 0)
  assert.ok(r.cars[0].rev > 0.99)
  play(r, { me: gas })
  assert.ok(r.cars[0].v > 0)
  assert.equal(r.cars[0].penalty, 0)
  assert.equal(r.cars[0].reaction, 0.3)
})
test('solo P4 and human-only grids require one clutch cycle at every difficulty and in either gearbox', () => {
  for (const difficulty of ['beginner', 'intermediate', 'hard'])
    for (const manual of [true, false])
      for (const solo of [true, false]) {
        const entries = grid([entry('me', { manual })], solo)
        if (solo) entries.splice(3, 0, entries.shift())
        else entries.push(entry('other', { driver: 1 }))
        const r = race(entries, 1, { difficulty })
        const c = r.cars.find((car) => car.id === 'me')
        const slot = c.s
        for (const input of [gas, neutral, gas, neutral]) play(r, { me: input })
        while (r.tick < 45) play(r, { me: gas })
        for (const input of [neutral, gas, neutral, gas]) play(r, { me: input })
        assert.deepEqual([c.start, c.s, c.v, c.rev, c.penalty, c.reaction], ['grid', slot, 0, 0, 0, null])
        for (let i = 0; i < 30; i++) play(r, { me: arm })
        assert.ok(c.rev > 0.95 && c.s === slot && !c.penalty)
        const reaction = r.tick * DT
        play(r, { me: gas })
        assert.ok(c.s > slot && c.v > 0 && c.start === 'away')
        assert.equal(c.reaction, reaction)
        assert.equal(c.penalty, 0)
      }
})
test('after a clutch tap only Hard drives away on red when the driver presses gas', () => {
  for (const difficulty of ['beginner', 'intermediate', 'hard']) {
    const r = single(difficulty)
    const [c] = r.cars
    play(r, { me: { ...neutral, clutch: true } })
    play(r, { me: neutral })
    assert.deepEqual([r.tick, c.start, c.s, c.v, c.penalty], [-310, 'ready', -5, 0, 0])
    let steps = 0
    while (r.tick < 0) {
      play(r, { me: gas })
      steps++
      if (difficulty === 'hard') {
        assert.ok(c.s > -5 && c.v > 0, 'Hard must move on the first powered step')
        assert.equal(c.penalty, 5)
        assert.ok(Math.abs(c.reaction + steps * DT) < 1e-9)
      } else assert.deepEqual([c.start, c.s, c.v, c.penalty, c.reaction], ['ready', -5, 0, 0, null])
    }
    play(r, { me: gas })
    assert.ok(c.start === 'away' && c.s > -5 && c.v > 0)
    assert.equal(c.penalty, difficulty === 'hard' ? 5 : 0)
    if (difficulty !== 'hard') assert.equal(c.reaction, 0)
  }
})
test('Hard times a dry or braked launch through the variable fifth light and a deliberate delay', (t) => {
  t.mock.method(Math, 'random', () => 0.5)
  for (const release of [neutral, { ...gas, brake: 1 }, { ...gas, gas: 0.025 }]) {
    for (const early of [true, false]) {
      const r = single('hard')
      const [c] = r.cars
      play(r, { me: arm })
      play(r, { me: release })
      while (r.tick < -1) play(r, { me: release })
      for (let i = 0; i < 12; i++) play(r, { me: release })
      assert.equal(r.tick, -1)
      if (!early) while (r.tick < 18) play(r, { me: release })
      assert.deepEqual([c.start, c.s, c.v, c.penalty, c.reaction], ['ready', -5, 0, 0, null])
      play(r, { me: gas })
      assert.ok(c.start === 'away' && c.s > -5 && c.v > 0)
      assert.equal(c.reaction, early ? -DT : 0.3)
      assert.equal(c.penalty, early ? 5 : 0)
      if (early) assert.equal(r.tick, -1)
    }
  }
})
test('a dry or braked release counts once, including after stopping and accelerating again', () => {
  for (const difficulty of ['beginner', 'intermediate', 'hard'])
    for (const release of [neutral, { ...gas, brake: 1 }, { ...gas, gas: 0.025 }]) {
      const r = single(difficulty)
      const [c] = r.cars
      play(r, { me: arm })
      play(r, { me: release })
      while (r.tick < 0) play(r, { me: difficulty === 'hard' ? release : gas })
      for (let i = 0; i < 60; i++) play(r, { me: { ...gas, brake: 1 } })
      assert.deepEqual([c.s, c.v, c.reaction, c.penalty], [-5, 0, null, 0])
      for (let i = 0; i < 60; i++) play(r, { me: gas })
      assert.ok(c.v > 5 && c.s > -5 && !c.penalty && c.reaction === 1)
      for (let i = 0; i < 120; i++) play(r, { me: { ...neutral, brake: 1 } })
      assert.equal(c.v, 0)
      for (let i = 0; i < 60; i++) play(r, { me: gas })
      assert.ok(c.v > 5 && c.start === 'away' && c.reaction === 1)
    }
})
test('a missing control, cancellation, or superseded release cannot create a ghost jump', () => {
  for (const stop of [undefined, { cancel: true }, { ...gas, cancel: true }]) {
    const r = single()
    const [c] = r.cars
    play(r, { me: arm })
    startingInput(c, gas)
    assert.equal(c.penalty, 0)
    play(r, { me: stop })
    while (r.tick < 45) play(r, { me: gas })
    assert.deepEqual([c.start, c.s, c.reaction, c.penalty], ['grid', -5, null, 0])
  }
  for (const difficulty of ['beginner', 'intermediate', 'hard']) {
    const r = single(difficulty)
    const [c] = r.cars
    for (const input of [gas, neutral, arm, gas, neutral]) startingInput(c, input)
    while (r.tick < 0) play(r, { me: difficulty === 'hard' ? neutral : gas })
    assert.deepEqual([c.s, c.v, c.penalty, c.reaction], [-5, 0, 0, null])
    play(r, { me: { ...gas, red: true } })
    assert.ok(c.v > 0 && !c.penalty && c.reaction === 0)
  }
})
test('the last red physics step counts, a stale red flag received on green does not', (t) => {
  t.mock.method(Math, 'random', () => 0)
  for (const release of [-1, 0]) {
    const r = single()
    const [c] = r.cars
    while (r.tick < release) play(r, { me: arm })
    startingInput(c, gas)
    assert.equal(c.penalty, 0)
    play(r, { me: { ...gas, red: release === 0 } })
    assert.ok(c.s > -5 && c.s < -4.99 && c.v > 0)
    assert.deepEqual([c.reaction, c.penalty], [release * DT, release === 0 ? 0 : 5])
  }
})
test('a light trigger squeeze on the final red step that fails to move the car is clean', (t) => {
  t.mock.method(Math, 'random', () => 0)
  const r = single()
  const [c] = r.cars
  while (r.tick < -1) play(r, { me: { ...neutral, clutch: true } })
  play(r, { me: { ...gas, gas: 0.07 } })
  assert.deepEqual([r.tick, c.s, c.v, c.penalty, c.reaction], [0, -5, 0, 0, null])
  play(r, { me: gas })
  assert.ok(c.s > -5 && !c.penalty && c.reaction === 0)
})
test('a solo P4 jump carries steering and speed through GO while seven AI follow their normal reaction delay', (t) => {
  t.mock.method(Math, 'random', () => 0.2)
  const seats = grid([entry('me', { manual: true })], true)
  seats.splice(3, 0, seats.shift())
  const r = race(seats, 1, { difficulty: 'intermediate' })
  const c = r.cars[3]
  const ai = r.cars.filter((car) => car.bot)
  while (r.tick < -60) play(r, { me: r.tick < -120 ? gas : arm })
  while (r.tick < 1) {
    const { s, v } = c
    play(r, { me: { ...gas, gas: 0.6, steer: -0.12 } })
    assert.ok(c.s > s && c.v > v && c.penalty === 5)
    assert.ok(ai.every((car) => car.s === -5 - car.i * 7 && !car.v && !car.penalty))
  }
  assert.ok(c.s > -23 && c.d < 2.6 && c.v > 5 && !c.hits)
  while (r.tick < 30) play(r, { me: { ...neutral, brake: 1 } })
  for (const car of ai) assert.equal(car.reaction, (12 + ((car.i * 7 + 3) % 14)) * DT)
})
test('steering and throttle stay live through the secret hold and GO, the line never awards a short best', (t) => {
  t.mock.method(Math, 'random', () => 0.99)
  const r = race([entry('me'), entry('other', { driver: 1 })], 3)
  const [c, other] = r.cars
  while (r.tick < -96) play(r, { me: arm })
  let elapsed = 0,
    held = 0
  while (r.tick < 0) {
    const { s, v } = c
    if (r.tick === -1) held++
    play(r, { me: { ...gas, steer: elapsed < 20 ? 0.2 : 0, shift: shiftForSpeed(c) }, other: gas })
    elapsed++
    assert.ok(c.v > v && c.s > s && c.s - s < c.v * DT + 0.001)
    assert.equal(c.penalty, 5)
    if (r.tick < 0) assert.deepEqual([c.lap, c.split, c.finish, c.best, r.firstHuman], [0, 0, 0, 0, 0])
    assert.deepEqual([other.s, other.v, other.penalty], [-12, 0, 0])
  }
  assert.ok(held > 100 && Math.abs(c.reaction + elapsed * DT) < 1e-9)
  assert.ok(c.d > -2.5 && c.s > 25 && c.v > 20 && c.invalid)
  assert.deepEqual([c.lap, c.split, c.finish, c.best], [1, 0, 0, 0])
  const atGo = c.s
  play(r, { me: arm })
  assert.ok(c.s > atGo && c.penalty === 5)
  r.tick = 6000
  Object.assign(c, { s: LENGTH - 0.1, v: 35 })
  play(r, { me: gas })
  assert.ok(c.lap === 2 && !c.best && !c.finish && !c.invalid && c.last > 100)
  r.tick = 12000
  c.s = 2 * LENGTH - 0.1
  play(r, { me: gas })
  assert.ok(c.lap === 3 && c.best > 99 && !c.finish && c.penalty === 5)
})
test('an early starter can hit a staged human or AI without displacing, damaging or launching them', () => {
  for (const bot of [true, false]) {
    const r = race([{ id: 'front', bot }, { id: 'other' }, { id: 'me' }], 1)
    const [front, , c] = r.cars
    play(r, { me: arm })
    while (r.tick < -30) play(r, { me: gas, front: gas })
    assert.ok(c.hits && c.penalty === 5 && c.s < -10 && c.s > -11)
    assert.deepEqual([front.s, front.d, front.v, front.hits, front.penalty], [-5, -2.65, 0, 0, 0])
    assert.ok(front.damage.every((n) => n === 0) && front.start !== 'away')
  }
})
test('a real one-lap jumper crosses the line on red and finishes one circuit later on the GO clock', () => {
  const r = single()
  const [c] = r.cars
  play(r, { me: arm })
  while (r.tick < 0) play(r, { me: driverInput(c, [], DT) })
  assert.ok(c.s > 0 && c.invalid && !c.best && !c.finish)
  while (!r.done && r.tick < 150 / DT) play(r, { me: driverInput(c, [], DT) })
  assert.ok(r.done && c.s >= LENGTH && c.lap === 1 && !c.hits && !c.best)
  assert.ok(c.finish > (r.tick - 1) * DT && c.finish <= r.tick * DT)
  assert.equal(officialTime(c), c.finish + 5)
  assert.ok(results(r, c, false).includes('<strong>+5 s</strong> ' + clock(c.finish + 5)))
})
test('penalty changes the classification and a closing AI can still take the win', () => {
  const r = race([{ id: 'p' }, { id: 'b', bot: true }], 1)
  play(r, { p: arm })
  play(r, { p: gas })
  assert.ok(r.cars[0].v > 0 && r.cars[0].penalty === 5)
  r.tick = 6000
  const [p, b] = r.cars
  for (const c of [p, b]) Object.assign(c, { start: 'away', lap: 1, split: 2, v: 38, d: 0 })
  p.s = LENGTH - 0.1
  b.s = LENGTH - 35
  play(r, { p: gas })
  assert.ok(p.finish && !r.done)
  for (let i = 0; i < 200 && !r.done; i++) play(r, {})
  assert.equal(r.done, true)
  assert.ok(b.finish > p.finish && officialTime(b) < officialTime(p))
  assert.equal(r.cars.slice().sort(order)[0], b)
  assert.equal(p.last, p.finish - 2)
})
test('practice starts directly and a controller has a dead zone, progressive centre and full lock', () => {
  const r = race([{ id: 'p' }], Infinity)
  play(r, { p: gas })
  assert.ok(r.cars[0].v > 0)
  assert.equal(steeringAxis(0.05), 0)
  assert.ok(steeringAxis(0.5) < 0.4)
  assert.equal(steeringAxis(-0.7), -steeringAxis(0.7))
  assert.equal(steeringAxis(1), 1)
})
