import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'

async function testServer(t) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env: { ...process.env, PORT: '0', NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  })
  const [ready] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const port = /Gridline listening on (\d+)/.exec(ready.toString())?.[1]
  assert.ok(Number(port) > 0)
  const addr = '127.0.0.1:' + port
  assert.equal(await (await fetch('http://' + addr + '/health')).text(), 'ok')
  return 'ws://' + addr + '/race'
}

async function connect(t, url, perMessageDeflate = true) {
  const ws = new WebSocket(url, { perMessageDeflate })
  const queue = []
  ws.on('message', (raw) => queue.push(JSON.parse(raw)))
  t.after(() => ws.terminate())
  await once(ws, 'open', { signal: AbortSignal.timeout(1500) })
  assert.equal(ws.extensions, perMessageDeflate ? 'permessage-deflate' : '')
  return {
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, ...fields }))
    },
    async next(type) {
      if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(1500) })
      const msg = queue.shift()
      assert.equal(msg.type, type, JSON.stringify(msg))
      return msg
    },
    async leave(drop = false) {
      const closed = once(ws, 'close')
      if (drop) ws.terminate()
      else ws.close(1000)
      await closed
    },
  }
}

test(
  'only the host sets race difficulty, locked from lights through reconnect',
  { timeout: 10000 },
  async (t) => {
    const url = await testServer(t)
    const host = await connect(t, url)
    const guest = await connect(t, url, false)
    host.send('create', { reconnect: true })
    const { code, difficulty, returnKey, you } = await host.next('lobby')
    assert.equal(difficulty, 'intermediate')
    const checkLobby = async (expected) => {
      for (const peer of [host, guest]) assert.equal((await peer.next('lobby')).difficulty, expected)
    }
    guest.send('join', { code, difficulty: 'hard' })
    await checkLobby('intermediate')
    for (const level of ['hard', 'intermediate', 'beginner']) {
      host.send('settings', { difficulty: level })
      await checkLobby(level)
    }
    for (const invalid of [null, 1, '__proto__', ['hard'], {}, 'extreme']) {
      host.send('settings', { difficulty: invalid })
      await checkLobby('beginner')
    }
    guest.send('settings', { difficulty: 'hard' })
    guest.send('ping', { t: 45 })
    assert.equal((await guest.next('pong')).t, 45)
    host.send('settings', { fill: false, laps: 3 })
    await checkLobby('beginner')
    host.send('settings', { fill: true })
    await checkLobby('beginner')
    host.send('start', { difficulty: 'hard' })
    const start = await host.next('race')
    assert.equal(start.difficulty, 'beginner')
    assert.equal(start.cars.filter((c) => c.bot).length, 6)
    assert.deepEqual(await guest.next('race'), start)
    host.send('settings', { difficulty: 'hard' })
    guest.send('input', { gas: 1, clutch: true })
    guest.send('input', { difficulty: 'hard', bot: true, id: start.cars[2].id, gas: 1, red: true })
    let next
    do next = await guest.next('race')
    while (!next.cars[1].penalty)
    assert.equal(next.difficulty, 'beginner')
    assert.equal(next.cars[2].penalty, 0)
    await host.leave(true)
    do next = await guest.next('race')
    while (!next.cars[0].bot)
    const back = await connect(t, url)
    back.send('resume', { code, returnKey, difficulty: 'hard' })
    const resumed = await back.next('race')
    assert.equal(resumed.cars[0].id, you)
    assert.equal(resumed.cars[0].bot, false)
    assert.equal(resumed.difficulty, 'beginner')
    do next = await guest.next('race')
    while (next.cars[0].bot)
    assert.deepEqual(next, resumed)
  },
)

test(
  'private race handles driver conflicts, host transfer, shared controls and room cleanup',
  { timeout: 17500 },
  async (t) => {
    const url = await testServer(t)
    // The new host negotiates compression, while the guest uses plain
    // messages. Compare every snapshot across both connections.
    const [owner, host, guest] = await Promise.all([connect(t, url), connect(t, url), connect(t, url, false)])
    owner.send('create', { driver: 2 })
    const { code } = await owner.next('lobby')
    assert.match(code, /^[A-Z2-9]{5}$/)
    host.send('join', { code: code.toLowerCase(), driver: 4, setup: 1, bias: 58, manual: true })
    const joined = await host.next('lobby')
    assert.deepEqual((await owner.next('lobby')).players, joined.players)
    host.send('choose', { driver: 2 })
    assert.match((await host.next('error')).message, /already/)
    await owner.leave()
    const migrated = await host.next('lobby')
    assert.equal(migrated.players[0].id, joined.you)
    assert.equal(migrated.players[0].driver, 4)
    host.send('settings', { laps: 3, fill: false })
    const setup = await host.next('lobby')
    assert.equal(setup.laps, 3)
    assert.equal(setup.fill, false)
    host.send('start')
    assert.match((await host.next('error')).message, /Invite/)

    guest.send('join', { code, driver: 6, setup: 2, bias: 202, manual: 1 })
    const pair = await guest.next('lobby')
    assert.deepEqual((await host.next('lobby')).players, pair.players)
    assert.notEqual(joined.you, pair.you)
    guest.send('start')
    guest.send('ping', { t: 123 })
    assert.equal((await guest.next('pong')).t, 123)
    host.send('start')
    const initial = await host.next('race')
    assert.deepEqual(await guest.next('race'), initial)
    assert.ok(initial.tick < 0)
    assert.equal(initial.aiField, false)
    assert.deepEqual(
      initial.cars.map((c) => [c.id, c.setup, c.v, c.bias]),
      [
        [joined.you, 1, 0, 58],
        [pair.you, 2, 0, 56.3],
      ],
    )

    const late = await connect(t, url)
    late.send('join', { code })
    assert.match((await late.next('error')).message, /started/)
    assert.equal(initial.cars[0].manual, true)
    assert.equal(initial.cars[1].manual, false)
    let shifted = false,
      seq = 0,
      jumped = false
    let state = initial
    while (state.tick < 78) {
      if (state.tick >= -150) {
        if (state.tick >= 42 && !shifted) {
          host.send('input', { gas: 1, shift: 1, inputId: ++seq })
          shifted = true
        }
        host.send('input', {
          gas: 1,
          clutch: state.tick >= 6 && state.tick < 18,
          red: true, // A delayed client view cannot overrule the server's GO.
          penalty: 5,
          bias: 54.5,
          gear: 8,
          shift: 3,
          inputId: ++seq,
          heldFor: 455,
        })
        guest.send('input', {
          gas: 0.55,
          clutch: state.tick < -120,
          steer: state.tick < -100 ? 0.2 : 0,
          penalty: 0,
          start: 'away',
        })
      }
      const previous = state
      state = await host.next('race')
      assert.deepEqual(await guest.next('race'), state)
      assert.ok(state.frame > previous.frame)
      if (state.tick <= 18) {
        const a = state.cars[0]
        assert.deepEqual([a.s, a.v, a.reaction, a.penalty], [-5, 0, null, 0])
      }
      const b = state.cars[1]
      if (state.tick < 0 && b.s > -11) jumped = true
      if (b.start === 'away') {
        assert.ok(b.s > previous.cars[1].s && b.v > 0)
        assert.equal(b.penalty, 5)
      } else assert.deepEqual([b.s, b.v, b.penalty], [-12, 0, 0])
      if (state.tick === 0) assert.ok(jumped && b.v > 5 && b.d > 2.65)
    }
    const [a, b] = state.cars
    assert.equal(a.penalty, 0)
    assert.equal(a.bias, 58)
    assert.equal(a.gear, 2)
    assert.equal(b.gear, 1)
    assert.ok(a.inputId > 0 && a.inputId <= seq && a.inputId >= seq - 2)
    assert.ok(a.heldFor > 0 && a.heldFor < 10)
    assert.equal(b.penalty, 5)
    assert.ok(jumped && a.v > 0 && b.v > 0 && b.reaction < 0 && a.reaction > 0)
    assert.ok(a.s > initial.cars[0].s && b.s > initial.cars[1].s)
    assert.ok(b.d > initial.cars[1].d)
    await host.leave()
    while (!state.cars[0].bot) state = await guest.next('race')
    assert.equal(state.cars[0].manual, false)
    assert.equal(state.cars[1].bot, false)
    await guest.leave()
    late.send('join', { code })
    assert.match((await late.next('error')).message, /not found/)
  },
)

test('a cancelled, stale or timed-out grid input cannot release the clutch', { timeout: 6000 }, async (t) => {
  const url = await testServer(t)
  for (const difficulty of ['intermediate', 'hard']) await checkGrid(t, url, difficulty)
})
async function checkGrid(t, url, difficulty) {
  const host = await connect(t, url)
  host.send('create')
  await host.next('lobby')
  host.send('settings', { difficulty })
  assert.equal((await host.next('lobby')).difficulty, difficulty)
  host.send('start')
  let state = await host.next('race')
  const send = (inputId, fields = {}) => host.send('input', { gas: 1, inputId, ...fields })
  async function staged(inputId, start) {
    do {
      state = await host.next('race')
      const c = state.cars[0]
      assert.deepEqual([c.s, c.v, c.penalty, c.reaction], [-5, 0, 0, null])
    } while (state.cars[0].inputId !== inputId)
    assert.equal(state.cars[0].start, start)
  }
  send(2, { clutch: true })
  await staged(2, 'clutch')
  send(1)
  send(2)
  send(3, { phase: 'qualifying' })
  await staged(2, 'clutch')
  send(4, { cancel: true })
  send(5)
  await staged(5, 'grid')
  send(6, { clutch: true })
  await staged(6, 'clutch')
  send(7, { brake: 1 })
  await staged(7, 'ready')
  if (difficulty === 'hard') {
    // Stale gas cannot release the brake. Expiry must disarm the dry start.
    send(6)
    await staged(7, 'ready')
    await staged(undefined, 'grid')
  }
  send(8)
  await staged(8, difficulty === 'hard' ? 'grid' : 'ready')
  send(9, { clutch: true })
  await staged(9, 'clutch')
  await staged(undefined, 'grid')
  send(8, { clutch: true })
  send(10)
  await staged(10, 'grid')
  await host.leave()
}

test(
  'a brief disconnection preserves the original seat, gearbox, damage and penalty',
  { timeout: 18000 },
  async (t) => {
    const url = await testServer(t)
    const [host, guest, stranger] = await Promise.all([connect(t, url), connect(t, url), connect(t, url)])
    host.send('create', { driver: 2, manual: true, reconnect: true })
    const { code, returnKey, you } = await host.next('lobby')
    assert.ok(returnKey && returnKey !== you)
    host.send('settings', { fill: false })
    await host.next('lobby')
    guest.send('join', { code, driver: 0, reconnect: true })
    const roster = await guest.next('lobby')
    assert.ok(roster.returnKey && roster.returnKey !== returnKey)
    assert.ok(!JSON.stringify(roster).includes(returnKey))
    assert.ok(!JSON.stringify(await host.next('lobby')).includes(roster.returnKey))
    host.send('start')
    const start = await host.next('race')
    assert.ok(!JSON.stringify(start).includes(returnKey))
    host.send('input', { gas: 1, clutch: true })
    host.send('input', { gas: 1, red: true })
    let state
    do state = await host.next('race')
    while (!state.cars[0].penalty)
    await host.leave(true)
    do state = await guest.next('race')
    while (!state.cars[0].bot)
    assert.equal(state.cars[0].manual, false)
    for (const bad of [{ code }, { code, returnKey: you }, { code: 'AAAAAA', returnKey }]) {
      stranger.send('resume', bad)
      assert.match((await stranger.next('error')).message, /unavailable/)
    }
    const back = await connect(t, url, false)
    back.send('resume', { code, returnKey, driver: 11, setup: 2, penalty: 0, manual: false })
    const recovered = await back.next('race')
    const driver = recovered.cars[0]
    assert.equal(driver.id, you)
    assert.equal(driver.driver, 2)
    assert.equal(driver.manual, true)
    assert.equal(driver.setup, 0)
    assert.equal(driver.penalty, 5)
    assert.equal(driver.bot, false)
    assert.equal(driver.start, 'away')
    assert.deepEqual(driver.damage, state.cars[0].damage)
    assert.equal(recovered.cars.length, 2)
    assert.ok(driver.s > start.cars[0].s && driver.s >= state.cars[0].s && driver.v > 0)
    assert.ok(!JSON.stringify(recovered).includes(returnKey))
    // A second transport can arrive before the original TCP connection closes.
    const fresh = await connect(t, url)
    fresh.send('resume', { code, returnKey })
    assert.equal((await fresh.next('race')).cars[0].id, you)
    await fresh.leave()
    do state = await guest.next('race')
    while (!state.cars[0].bot)
    stranger.send('resume', { code, returnKey })
    assert.match((await stranger.next('error')).message, /unavailable/)
  },
)

test(
  'a dropped solo host can resume a held room, with no public admission',
  { timeout: 12000 },
  async (t) => {
    const url = await testServer(t)
    const host = await connect(t, url)
    host.send('create', { driver: 4, reconnect: true })
    const { code, returnKey, you } = await host.next('lobby')
    host.send('start')
    let before = await host.next('race')
    host.send('input', { gas: 1, clutch: true })
    while (before.cars[0].start !== 'clutch') before = await host.next('race')
    await host.leave(true)
    await new Promise((resolve) => setTimeout(resolve, 350))
    const visitor = await connect(t, url)
    visitor.send('join', { code })
    assert.match((await visitor.next('error')).message, /not found/)
    const next = await connect(t, url)
    next.send('resume', { code, returnKey })
    const after = await next.next('race')
    assert.ok(after.tick >= before.tick && after.tick - before.tick < 12)
    assert.equal(after.cars[0].id, you)
    assert.equal(after.cars[0].bot, false)
    next.send('input', { gas: 1, inputId: 1 })
    let sample = after
    while (sample.cars[0].inputId !== 1) sample = await next.next('race')
    assert.equal(sample.cars[0].start, 'grid')
    assert.equal(sample.cars[0].s, -5)
    assert.equal(sample.cars[0].penalty, 0)
    await next.leave()
  },
)

test(
  'only the host can start qualifying and an interrupted attempt resumes on the same clock',
  { timeout: 12000 },
  async (t) => {
    const url = await testServer(t)
    const [host, guest] = await Promise.all([connect(t, url), connect(t, url)])
    host.send('create', { driver: 6, setup: 2, manual: true, reconnect: true })
    const initial = await host.next('lobby')
    assert.equal(initial.qualifying, false)
    const { code, you, returnKey } = initial
    guest.send('join', { code, driver: 4 })
    await guest.next('lobby')
    await host.next('lobby')
    guest.send('settings', { qualifying: true })
    guest.send('start')
    guest.send('ping')
    await guest.next('pong')
    for (const [input, expected] of [
      ['true', false],
      [true, true],
      [false, false],
      [true, true],
    ]) {
      host.send('settings', { qualifying: input, fill: false })
      for (const client of [host, guest]) assert.equal((await client.next('lobby')).qualifying, expected)
    }
    host.send('start')
    const first = await host.next('race')
    assert.deepEqual(first, await guest.next('race'))
    assert.equal(first.phase, 'qualifying')
    assert.equal(first.host, you)
    assert.equal(first.tick, 0)
    assert.equal(first.cars[0].s, -180)
    host.send('settings', { qualifying: false })
    host.send('again')
    host.send('start')
    host.send('input', { phase: 'qualifying', gas: 1, inputId: 5, s: 5543, lap: 2, last: 1, finish: 1 })
    let snapshot
    do snapshot = await guest.next('race')
    while (snapshot.cars[0].inputId !== 5)
    assert.equal(snapshot.phase, 'qualifying')
    assert.ok(snapshot.cars[0].s < 0 && !snapshot.cars[0].finish && !snapshot.cars[0].lap)
    await host.leave(true)
    do snapshot = await guest.next('race')
    while (!snapshot.cars[0].absent)
    const away = snapshot
    while (snapshot.tick - away.tick < 12) snapshot = await guest.next('race')
    assert.equal(snapshot.cars[0].s, away.cars[0].s + snapshot.tick - away.tick)
    assert.equal(snapshot.cars[0].idle, 0)
    assert.ok(snapshot.cars[1].s > away.cars[1].s)
    const back = await connect(t, url)
    back.send('resume', { code, returnKey, driver: 2, setup: 0 })
    const returned = await back.next('race')
    assert.equal(returned.phase, 'qualifying')
    assert.equal(returned.host, you)
    assert.ok(returned.tick >= snapshot.tick)
    const c = returned.cars[0]
    assert.deepEqual([c.id, c.driver, c.setup, c.manual, c.s], [you, 6, 2, true, returned.tick - 180])
    assert.ok(!c.absent && !c.bot && !c.inputId)
    // Latch a steering angle and throttle across GO. A pending manual
    // shift and recovery must be consumed during auto drive.
    do snapshot = await guest.next('race')
    while (snapshot.tick < 162)
    back.send('input', {
      phase: 'qualifying',
      gas: 1,
      steer: -1,
      reset: true,
      shift: 1,
      clutch: true,
      inputId: 6,
    })
    do {
      snapshot = await guest.next('race')
      for (const c of snapshot.cars) {
        assert.deepEqual([c.s, c.d, c.v, c.idle, c.wear], [snapshot.tick - 180, 0, 60, 0, 0])
        assert.equal(c.split, snapshot.tick < 180 ? 0 : 3)
        assert.equal(c.lap, snapshot.tick < 180 ? 0 : 1)
      }
    } while (snapshot.tick < 180)
    assert.equal(snapshot.tick, 180)
    assert.equal(snapshot.cars[0].inputId, 6)
    const live = (await guest.next('race')).cars[0]
    assert.ok(live.s > 0 && live.steer < 0 && live.throttle > 0)
    assert.ok(!live.invalid && !live.repair && !live.penalty && live.gear === 4)
    back.send('input', { phase: 'qualifying', shift: 1, inputId: 7 })
    do snapshot = await guest.next('race')
    while (snapshot.cars[0].inputId !== 7)
    assert.equal(snapshot.cars[0].gear, 5)
    await back.leave(true)
    do snapshot = await guest.next('race')
    while (!snapshot.cars[0].absent)
    const parked = snapshot
    while (snapshot.tick - parked.tick < 12) snapshot = await guest.next('race')
    assert.equal(snapshot.cars[0].s, parked.cars[0].s)
    assert.ok(snapshot.cars[1].s > parked.cars[1].s)
    const again = await connect(t, url)
    again.send('resume', { code, returnKey })
    const restored = await again.next('race')
    assert.equal(restored.phase, 'qualifying')
    assert.equal(restored.host, you)
    assert.ok(restored.tick >= snapshot.tick)
    assert.equal(restored.cars[0].s, parked.cars[0].s)
    assert.equal(restored.cars[0].split, 3)
    assert.ok(!restored.cars[0].absent && restored.cars[0].manual)
  },
)

// Keyboard steering sends small shaped values. JSON keeps them whole and
// the server only clamps, so the rack follows the exact fraction of lock.
test(
  'a small progressive steering value reaches the server rack unquantised',
  { timeout: 6000 },
  async (t) => {
    const { lock } = await import('../../src/sim/sim.js')
    const host = await connect(t, await testServer(t))
    host.send('create')
    await host.next('lobby')
    host.send('start')
    let state = await host.next('race'),
      inputId = 0
    host.send('input', { gas: 1, clutch: true, inputId: ++inputId })
    do state = await host.next('race')
    while (state.cars[0].start !== 'clutch')
    host.send('input', { gas: 1, inputId: ++inputId })
    do state = await host.next('race')
    while (state.cars[0].start !== 'away')
    const steer = 0.0137
    for (let i = 0; i < 40; i++) {
      host.send('input', { gas: 0.4, steer, inputId: ++inputId })
      state = await host.next('race')
    }
    // A loaded machine can deliver snapshots a few inputs behind.
    while (state.cars[0].inputId !== inputId) state = await host.next('race')
    const c = state.cars[0]
    assert.ok(c.v > 3)
    assert.ok(Math.abs(c.steer / lock(c.v) - steer) < 0.001, `${c.steer / lock(c.v)}`)
  },
)

test(
  'rooms reject bad names without rejecting seats and keep validated names on resume',
  { timeout: 10000 },
  async (t) => {
    const url = await testServer(t)
    const host = await connect(t, url)
    const guest = await connect(t, url)
    const other = await connect(t, url)
    host.send('create', { name: '<bad>', driver: 0, reconnect: true })
    const { code, returnKey, players, you } = await host.next('lobby')
    assert.equal(players[0].name, undefined)
    guest.send('join', { code, driver: 1, name: 'F.u.c.k' })
    const lobby = async (names, choiceOwner) => {
      for (const client of [host, guest]) {
        const message = await client.next('lobby')
        assert.equal(message.choiceApplied, client === choiceOwner ? true : undefined)
        assert.deepEqual(
          message.players.map((p) => p.name),
          names,
        )
        assert.deepEqual(
          message.players.map((p) => p.driver),
          [0, 1],
        )
      }
    }
    await lobby([undefined, undefined])
    host.send('choose', { driver: 0, name: '  Ａlice   Apex  ' })
    await lobby(['Alice Apex', undefined], host)
    guest.send('choose', { driver: 1, name: 'Bobby Braker' })
    await lobby(['Alice Apex', 'Bobby Braker'], guest)
    host.send('choose', { driver: 0, setup: 1 })
    await lobby([undefined, 'Bobby Braker'], host)
    host.send('choose', { driver: 0, setup: 1, name: 'Alice Apex' })
    await lobby(['Alice Apex', 'Bobby Braker'], host)
    for (const name of ['abc'.repeat(80), 'sh1t', {}, '🚗', 'AB\u202eCD']) {
      guest.send('choose', { driver: 1, name })
      await lobby(['Alice Apex', undefined], guest)
    }
    // An unrelated room and old clients that omit the field entirely.
    other.send('create')
    const legacy = await other.next('lobby')
    const friend = await connect(t, url)
    friend.send('join', { code: legacy.code })
    for (const client of [other, friend]) {
      const { players } = await client.next('lobby')
      assert.deepEqual(
        players.map((p) => p.driver),
        [0, 1],
      )
      assert.ok(players.every((p) => !Object.hasOwn(p, 'name')))
    }
    host.send('start')
    const race = await host.next('race')
    assert.equal(race.cars[0].name, 'Alice Apex')
    assert.ok(race.cars.slice(1).every((c) => !Object.hasOwn(c, 'name')))
    await host.leave(true)
    let away
    do away = await guest.next('race')
    while (!away.cars[0].bot)
    assert.equal(away.cars[0].name, 'Alice Apex')
    const back = await connect(t, url)
    back.send('resume', { code, returnKey, name: 'Different' })
    const resumed = await back.next('race')
    assert.equal(resumed.cars[0].id, you)
    assert.equal(resumed.cars[0].bot, false)
    assert.equal(resumed.cars[0].name, 'Alice Apex')
  },
)
