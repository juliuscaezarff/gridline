// Two ordinary clients, no time acceleration or privileged commands.
// Enter controls at the snapshot rate and compare the full authoritative
// snapshots before and after changing the host's connection on the grid.
import { WebSocket } from 'ws'
import { once, on } from 'node:events'
import assert from 'node:assert/strict'
import { botInput, gearInfo } from '../../src/sim/sim.js'
import { lightCount } from '../../src/race/start.js'
import { officialTime, order } from '../../src/race/race.js'
import { clock, results } from '../../src/ui/interface.js'
import { LENGTH } from '../../src/circuit/track.js'

const endpoint = new URL('/race', process.env.URL || 'http://localhost:5173')
endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
const sockets = []
const signal = AbortSignal.timeout(340000)

async function connect() {
  const ws = new WebSocket(endpoint, { perMessageDeflate: false })
  sockets.push(ws)
  const messages = on(ws, 'message', { signal, close: ['close'] })
  await once(ws, 'open', { signal })
  return {
    drop: () => ws.terminate(),
    send: (type, fields) => ws.send(JSON.stringify({ type, ...fields })),
    async next(type = 'race') {
      const packet = await messages.next()
      assert.ok(!packet.done, 'Socket closed early')
      const msg = JSON.parse(packet.value[0])
      assert.equal(msg.type, type)
      return msg
    },
  }
}
function drive(client, car, state) {
  const rivals = state.phase === 'qualifying' ? [] : state.cars.filter((c) => c !== car && !c.finish)
  const input = botInput(car, rivals, 0.05)
  const cautious = botInput({ ...car, v: car.v * 1.1 }, rivals, 0.08)
  input.gas = Math.min(input.gas, cautious.gas)
  input.brake = Math.max(input.brake, cautious.brake)
  if (car.manual) input.shift = Math.sign(gearInfo(car.v).gear - car.gear)
  // Tag each command with its source tick so a missed braking or steering
  // update can be distinguished from a repeatable handling problem.
  client.send('input', { ...input, phase: state.phase, inputId: state.tick + 1 })
}

try {
  let host = await connect()
  let guest = await connect()
  host.send('create', { driver: 4, setup: 1, bias: 54.5, manual: true, reconnect: true })
  const { code, returnKey, you: owner } = await host.next('lobby')
  host.send('settings', { fill: false, qualifying: true, difficulty: 'hard' })
  await host.next('lobby')
  guest.send('join', { driver: 7, setup: 1, bias: 58, code, reconnect: true })
  const lobby = await host.next('lobby')
  const visitor = await guest.next('lobby')
  assert.ok(visitor.qualifying)
  assert.equal(visitor.difficulty, 'hard')
  assert.deepEqual(lobby.players, visitor.players)
  const pole = visitor.you
  // Changes to the shared difficulty must leave the two private choices intact.
  assert.deepEqual(
    lobby.players.map((p) => p.manual),
    [true, false],
  )
  for (const difficulty of ['beginner', 'intermediate', 'hard']) {
    host.send('settings', { difficulty })
    for (const client of [host, guest]) {
      const update = await client.next('lobby')
      assert.equal(update.difficulty, difficulty)
      assert.deepEqual(update.players, lobby.players)
    }
  }
  let lastPacket = performance.now()
  const recent = []
  const paired = async () => {
    const [a, b] = await Promise.all([host.next(), guest.next()])
    const now = performance.now()
    const gapMs = Math.round(now - lastPacket)
    lastPacket = now
    assert.deepEqual(a, b)
    assert.equal(a.host, owner)
    assert.equal(a.difficulty, 'hard')
    assert.equal(a.aiField, false)
    for (const c of a.cars) {
      assert.equal(c.manual, c.id === owner && !c.bot)
      if (c.start !== 'away' || c.finish) continue
      const { driver, s, d, v, steer, brake, throttle, heldFor } = c
      const ageTicks = c.inputId ? a.tick + 1 - c.inputId : null
      recent.push({ driver, tick: a.tick, gapMs, ageTicks, heldFor, s, d, v, steer, brake, throttle })
      if (recent.length > 120) recent.shift()
      if (c.hits || (a.phase === 'race' && c.invalid))
        console.table(recent.filter((x) => x.driver === driver))
    }
    return a
  }

  guest.send('settings', { qualifying: false, laps: 5, difficulty: 'beginner' })
  guest.send('start')
  guest.send('ping')
  await guest.next('pong')
  host.send('start')
  let state = await paired()
  assert.equal(state.phase, 'qualifying')
  assert.equal(state.laps, 1)
  assert.deepEqual(
    state.cars.map((c) => [c.id, c.s, c.d, c.v]),
    [
      [owner, -180, 0, 60],
      [pole, -180, 0, 60],
    ],
  )
  host.send('again')
  host.send('settings', { qualifying: false, difficulty: 'beginner' })
  host.send('input', { phase: 'qualifying', time: 1, s: LENGTH, finish: 1, qualifying: { time: 1 } })
  let repair = false
  const crossed = new Map()
  let maxStation = 0
  while (state.phase === 'qualifying') {
    for (const c of state.cars) {
      if (state.tick <= 180) {
        assert.deepEqual([c.s, c.d, c.v, c.gear, c.idle, c.wear], [state.tick - 180, 0, 60, 4, 0, 0])
        assert.equal(c.lap, state.tick === 180 ? 1 : 0)
        assert.equal(c.split, state.tick === 180 ? 3 : 0)
        assert.ok(!c.penalty && !c.invalid && !c.repair)
      }
      assert.equal(c.hits, 0, `Impact for driver ${c.driver} at ${c.s} m, tick ${state.tick}`)
      assert.equal(c.draft, 0)
      assert.equal(c.best, 0)
      if (c.lap) {
        assert.equal(c.lap, 1)
        if (!crossed.has(c.id)) crossed.set(c.id, c.split)
        assert.equal(c.split, crossed.get(c.id))
      }
      if (c.id === pole) {
        // Capture the approach to the reported barrier contact after Turn 14.
        if (maxStation < 4131 && c.s >= 4131)
          console.table(recent.filter((x) => x.driver === c.driver).slice(-5))
        maxStation = Math.max(maxStation, c.s)
      }
      if (c.finish) continue
      if (c.id === owner && c.lap && !repair) {
        host.send('input', { phase: state.phase, reset: true })
        repair = true
      } else if (!c.repair) drive(c.id === owner ? host : guest, c, state)
    }
    state = await paired()
  }
  assert.equal(crossed.size, 2)
  assert.ok([...crossed.values()].every((t) => t === 3))
  assert.ok(maxStation > LENGTH - 7)
  assert.ok(repair)
  assert.equal(state.phase, 'lineup')
  assert.equal(state.tick, 0)
  const grid = state.cars.map((c) => [c.id, c.i, c.s, c.d])
  assert.deepEqual(grid, [
    [pole, 0, -5, -2.65],
    [owner, 1, -12, 2.65],
  ])
  const [first, second] = state.cars
  assert.ok(!first.qualifying.invalid && first.qualifying.time > 90 && first.qualifying.time < 150)
  assert.deepEqual(second.qualifying, { time: 0, invalid: true })
  assert.deepEqual(
    state.cars.map((c) => [c.driver, c.setup, c.bias, c.manual]),
    [
      [7, 1, 58, false],
      [4, 1, 54.5, true],
    ],
  )
  for (const c of state.cars) {
    assert.equal(c.start, 'grid')
    assert.ok(!c.v && !c.finish && !c.lap && !c.split && !c.penalty && !c.wear && !c.repair)
    assert.ok(!c.damage.some(Boolean))
  }
  console.log(
    'Before lights, guest then host',
    state.cars.map((c) => [c.driver, c.qualifying, c.i, c.s, c.d]),
  )
  // Drop the host after the guest has taken pole. The room temporarily
  // passes to the guest, then both peers receive the same return snapshot.
  host.drop()
  do state = await guest.next()
  while (state.host === owner)
  assert.equal(state.host, pole)
  assert.ok(state.cars[1].bot)
  assert.equal(state.cars[1].manual, false)
  host = await connect()
  host.send('resume', { code, returnKey, driver: 0, manual: false })
  state = await host.next()
  let other
  do other = await guest.next()
  while (other.host !== owner)
  assert.deepEqual(state, other)
  assert.equal(state.host, owner)
  assert.equal(state.difficulty, 'hard')
  assert.equal(state.aiField, false)
  assert.ok(state.cars[1].manual && !state.cars[1].bot)
  // Reclaim the Automatic seat too. A conflicting request cannot change
  // either driver's confirmed lobby choice, even after a grid shuffle.
  guest.drop()
  do state = await host.next()
  while (!state.cars[0].bot)
  assert.deepEqual(
    state.cars.map((c) => c.manual),
    [false, true],
  )
  guest = await connect()
  guest.send('resume', { code, returnKey: visitor.returnKey, manual: true })
  state = await guest.next()
  do other = await host.next()
  while (other.cars[0].bot)
  assert.deepEqual(state, other)
  assert.deepEqual(
    state.cars.map((c) => c.manual),
    [false, true],
  )
  assert.ok(state.cars.every((c) => !c.bot))
  host.send('input', { phase: 'lineup', gas: 1 })
  while (state.phase === 'lineup') state = await paired()
  assert.equal(state.phase, 'race')
  assert.equal(state.tick, -312)
  guest.send('input', { phase: 'qualifying', gas: 1, clutch: true, reset: true, shift: 1 })
  const reds = new Set()
  let early = false
  while (state.tick < 0) {
    const [a, b] = state.cars
    assert.deepEqual([a.id, a.i, a.s, a.d], grid[0])
    assert.equal(a.penalty, 0)
    reds.add(lightCount(state.tick))
    if (b.start === 'away') {
      assert.ok(b.s > grid[1][2] && b.v > 0 && b.reaction < 0 && b.penalty === 5)
      early = true
    } else {
      assert.deepEqual([b.id, b.i, b.s, b.d], grid[1])
      assert.equal(b.penalty, 0)
    }
    if (state.tick < -180) assert.equal(a.start, 'grid')
    guest.send('input', { phase: 'race', gas: 1, clutch: state.tick >= -180 })
    host.send('input', { phase: 'race', gas: 0.25, clutch: state.tick >= -120 && state.tick < -60 })
    state = await paired()
  }
  assert.deepEqual([...reds], [0, 1, 2, 3, 4, 5])
  assert.equal(state.tick, 0)
  assert.ok(early && state.cars[1].s > -12 && state.cars[1].v > 0 && !state.cars[0].v)
  assert.equal(state.cars[1].penalty, 5)
  console.log(
    'At GO, guest and early host',
    state.cars.map((c) => [c.s, c.v, c.reaction, c.penalty]),
  )
  let moving = false
  let nextReport = 1800
  while (!state.done) {
    if (state.tick >= nextReport) {
      console.log(
        'Race progress (m)',
        state.cars.map((c) => Math.round(c.s)),
      )
      nextReport += 1800
    }
    for (const c of state.cars) {
      assert.ok(
        !c.hits && !c.invalid,
        `Unclean race lap for driver ${c.driver} at ${c.s} m, tick ${state.tick}`,
      )
      if (c.finish) continue
      // Brake to let the guest clear the grid, then drive away a second
      // time without another clutch cycle.
      if (state.tick < c.i * 120) {
        host.send('input', { phase: 'race', brake: 1 })
        continue
      }
      drive(c.id === owner ? host : guest, c, state)
    }
    if (!moving && state.tick > 180) {
      assert.ok(state.cars.every((c) => c.start === 'away' && c.v > 0 && c.s > grid[c.i][2]))
      assert.deepEqual(
        state.cars.map((c) => [c.id, c.driver, c.i]),
        [
          [pole, 7, 0],
          [owner, 4, 1],
        ],
      )
      console.log(
        'After launch, guest then host',
        state.cars.map((c) => [c.driver, c.i, c.s, c.d, c.v, c.penalty]),
      )
      moving = true
    }
    state = await paired()
  }
  assert.ok(moving)
  assert.ok(state.cars.every((c) => c.finish > 90 && c.best && !c.hits))
  assert.equal(officialTime(state.cars[1]), state.cars[1].finish + 5)
  assert.equal(state.cars[0].penalty, 0)
  assert.equal(state.cars.slice().sort(order)[0].id, pole)
  for (const car of state.cars) {
    const board = results(state, car, true)
    assert.ok(board.includes('<strong>+5 s</strong> ' + clock(state.cars[1].finish + 5)))
    assert.equal(board.includes('data-a="again"'), car.id === owner)
  }
  console.log(
    'Finish, penalty and official time',
    state.cars.map((c) => [c.finish, c.penalty, officialTime(c)]),
  )
  guest.send('again')
  guest.send('ping')
  await guest.next('pong')
  host.send('again')
  for (const [client, before] of [
    [host, lobby],
    [guest, visitor],
  ]) {
    const after = await client.next('lobby')
    assert.notEqual(after.returnKey, before.returnKey)
    assert.deepEqual({ ...after, returnKey: before.returnKey }, before)
  }
  host.send('settings', { qualifying: false })
  const rematch = await host.next('lobby')
  assert.equal(rematch.qualifying, false)
  assert.equal((await guest.next('lobby')).qualifying, false)
  host.send('start')
  const quick = await paired()
  assert.equal(quick.phase, 'race')
  assert.equal(quick.tick, -312)
  assert.ok(quick.cars.every((c) => c.start === 'grid' && !c.penalty && c.reaction === null))
  assert.deepEqual(
    quick.cars.map((c) => c.id),
    [owner, pole],
  )
  state = quick
  while (state.tick <= 6) {
    for (const client of [host, guest]) client.send('input', { phase: 'race', gas: 1 })
    state = await paired()
    for (const c of state.cars) assert.ok(c.start === 'grid' && c.s === -5 - c.i * 7 && !c.penalty)
  }
  for (const client of [host, guest]) client.send('input', { phase: 'race', clutch: true, gas: 1 })
  state = await paired()
  while (state.cars.some((c) => c.start !== 'clutch')) {
    assert.ok(state.tick < 40, 'Rematch must accept fresh clutch controls')
    state = await paired()
  }
  for (const client of [host, guest]) client.send('input', { phase: 'race', gas: 1 })
  while (state.tick < 45) state = await paired()
  assert.ok(state.cars.every((c) => c.start === 'away' && c.v > 0 && !c.penalty && c.reaction > 0))
  console.log('Same seats and host on rematch. Switching qualifying off restored the original grid.')
  // Identical pedals, no paddle commands. The guest changes up and back
  // down on the straight. The host stays in first, even at the limiter.
  const gears = [1]
  let limited = false
  while (state.tick < 435) {
    const pedals = state.tick < 310 ? { gas: 1 } : { brake: 1 }
    for (const client of [host, guest]) client.send('input', { phase: 'race', ...pedals })
    state = await paired()
    const [manual, auto] = state.cars
    assert.equal(manual.gear, 1)
    limited ||= manual.limiter
    if (gears.at(-1) !== auto.gear) gears.push(auto.gear)
  }
  assert.ok(limited)
  assert.deepEqual(gears, [1, 2, 3, 2, 1])
  // The substitute can change up even though this seat belongs to a
  // Manual driver. Reclaiming it restores Manual without changing ratio.
  host.drop()
  do {
    state = await guest.next()
    assert.ok(state.tick < 780, 'Substitute must accelerate and shift')
  } while (!state.cars[0].bot || state.cars[0].gear === 1)
  assert.ok(state.cars.every((c) => !c.manual))
  host = await connect()
  host.send('resume', { code, returnKey: rematch.returnKey, manual: false })
  state = await host.next()
  do other = await guest.next()
  while (other.cars[0].bot)
  assert.deepEqual(state, other)
  assert.ok(!state.cars[0].bot && state.cars[0].manual && state.cars[0].gear === 2)
  assert.ok(!state.cars[1].manual)
  while (state.cars[0].shiftTime) state = await paired()
  const shiftAt = state.tick
  host.send('input', { phase: 'race', shift: 1, brake: 1 })
  while (state.cars[0].gear === 2) {
    state = await paired()
    assert.ok(state.tick < shiftAt + 30)
  }
  assert.equal(state.cars[0].gear, 3)
  console.log(
    'Automatic gears',
    gears,
    'Manual held first, AI used second and the returning driver selected third.',
  )
} finally {
  for (const ws of sockets) ws.close()
}
