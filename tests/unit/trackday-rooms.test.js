import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocket } from 'ws'
import { createTrackdayServer } from '../../server/trackday.js'
import { driver } from '../support/trackday-driver.js'
import { reference, replay } from '../support/trackday-oracle.js'
import { gameCard } from '../../server/social.js'
import { trackdayLink } from '../../src/trackday/link.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const create = { type: 'create', carId: 'i20', name: '  Ａlice   Apex  ' }
const joinRoom = (code) => ({ type: 'join', code, carId: 'vitara', name: 'Guest' })
const deadline = () => ({ signal: AbortSignal.timeout(3000) })

test('Track Day carries the circuit through the lobby and race', async (t) => {
  const { link } = await server(t)
  const host = link({ ...create, circuitId: 'sepang' })
  const lobby = await host.next('lobby')
  assert.equal(lobby.circuitId, 'sepang')
  host.client.send({ type: 'settings', laps: 1, difficulty: 'hard', circuitId: 'unavailable' })
  assert.match((await host.next('error')).message, /circuit/i)
  host.client.send({ type: 'start' })
  assert.equal((await host.next('race')).circuitId, 'sepang')
})

async function server(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'trackday-'))
  const child = spawn(
    process.execPath,
    ['--import', pathToFileURL(join(root, 'tests/support/trackday-race.mjs')).href, join(root, 'server.js')],
    {
      cwd: dir,
      env: { PORT: '0', NODE_ENV: 'production', PLAYER_DATA_DIR: dir, ...options },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  const original = globalThis.WebSocket
  const location = globalThis.location
  t.after(async () => {
    globalThis.WebSocket = original
    if (location) globalThis.location = location
    else delete globalThis.location
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await rm(dir, { recursive: true, force: true })
  })
  const [line] = await once(child.stdout, 'data', deadline())
  const port = /listening on (\d+)/.exec(line)[1]
  const origin = 'http://127.0.0.1:' + port
  const base = 'ws://127.0.0.1:' + port
  globalThis.location = new URL('/trackday', origin)
  let socket
  globalThis.WebSocket = class extends WebSocket {
    constructor(url) {
      super(url)
      socket = this
      t.after(() => this.terminate())
    }
  }

  function link(initial) {
    const box = inbox()
    const losses = []
    const client = trackdayLink(initial, { receive: box.push, lost: (reason) => losses.push(reason) })
    const ws = socket
    assert.equal(ws.url, base + '/trackday/race')
    assert.equal(client.ready, false)
    return {
      client,
      ws,
      losses,
      ...box,
      async leave() {
        const closed = once(ws, 'close')
        client.close()
        await closed
        assert.equal(client.ready, false)
        assert.deepEqual(losses, [])
      },
    }
  }

  async function connect(path = '/trackday/race') {
    const ws = new WebSocket(base + path)
    t.after(() => ws.terminate())
    const box = inbox()
    ws.on('message', (raw) => box.push(JSON.parse(raw)))
    await once(ws, 'open', deadline())
    return { ws, ...box, send: (m) => ws.send(JSON.stringify(m)) }
  }
  return { dir, origin, link, connect }
}

function inbox() {
  const events = new EventEmitter()
  const queue = []
  function push(message) {
    queue.push(message)
    events.emit('message')
  }
  async function next(type) {
    if (!queue.length) await once(events, 'message', deadline())
    const message = queue.shift()
    assert.equal(message.type, type, JSON.stringify(message))
    return message
  }
  async function until(predicate) {
    for (let i = 0; i < 50; i++) {
      const state = await next('race')
      if (predicate(state)) return state
    }
    assert.fail('Expected race update within 50 snapshots')
  }
  return { push, next, until }
}

test('two links agree from lobby to flag, rematch with clean cars and leave no GP records', async (t) => {
  const { dir, origin, link } = await server(t)
  const host = link({ ...create, laps: 5, performance: 'stock', id: 'mine', driver: 2, reconnect: true })
  const { code, you } = await host.next('lobby')
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/)
  assert.ok(host.client.ready && typeof you === 'string' && you && you !== 'mine')
  globalThis.location = new URL('/trackday?room=' + code, origin)
  const guest = link(joinRoom(location.searchParams.get('room')))
  const joined = await guest.next('lobby')
  const other = joined.you
  assert.notEqual(other, you)
  const players = [
    { id: you, carId: 'i20', name: 'Alice Apex' },
    { id: other, carId: 'vitara', name: 'Guest' },
  ]
  const lobby = {
    type: 'lobby',
    code,
    host: you,
    players,
    laps: 1,
    difficulty: 'intermediate',
    circuitId: 'sepang',
  }
  assert.deepEqual(joined, { ...lobby, you: other })
  assert.deepEqual(await host.next('lobby'), { ...lobby, you })
  async function both() {
    assert.deepEqual(await host.next('lobby'), { ...lobby, you })
    assert.deepEqual(await guest.next('lobby'), { ...lobby, you: other })
  }
  for (const type of ['settings', 'start']) {
    guest.client.send({ type, laps: 5, difficulty: 'hard', host: other })
    assert.match((await guest.next('error')).message, /host/)
  }
  guest.client.send({ type: 'choose', carId: 'i20', id: you, name: '<bad>' })
  players[1] = { id: other, carId: 'i20', name: 'Driver' }
  await both()
  host.client.send({ type: 'choose', carId: 'venue', name: 'Host' })
  players[0] = { id: you, carId: 'venue', name: 'Host' }
  await both()
  for (const bad of [
    { laps: '3', difficulty: 'hard' },
    { laps: 5, difficulty: 'turbo' },
    { laps: 0, difficulty: 'hard' },
    { laps: 1, difficulty: ['hard'] },
    { laps: 1, difficulty: '__proto__' },
    { laps: 3, performance: 'stock' },
  ]) {
    host.client.send({ type: 'settings', ...bad })
    await host.next('error')
  }
  guest.client.send({ type: 'choose', carId: 'xcent', name: 'Guest' })
  players[1] = { id: other, carId: 'xcent', name: 'Guest' }
  await both()
  const settings = { laps: 3, difficulty: 'hard' }
  host.client.send({ type: 'settings', ...settings })
  Object.assign(lobby, settings)
  await both()
  host.client.send({ type: 'start', laps: 1, done: true })
  async function shared() {
    const state = await host.next('race')
    assert.deepEqual(await guest.next('race'), state)
    assert.equal(state.host, you)
    assert.equal(state.tick, state.frame - 7)
    assert.equal(state.laps, 3)
    assert.equal(state.difficulty, 'hard')
    assert.deepEqual(
      state.cars.map(({ id, carId, name }) => ({ id, carId, name })),
      players,
    )
    return state
  }
  for (const frame of [0, 3, 6, 7]) assert.equal((await shared()).frame, frame)
  host.client.send({ type: 'input', gas: 1, steer: -0.5 })
  guest.client.send({ type: 'input', gas: 0.5, headlights: true })
  let state
  do {
    state = await shared()
    assert.ok(state.frame < 100)
    if (!state.done) assert.equal(state.frame % 3, 0)
  } while (!state.done)
  assert.ok(state.cars.every((car) => car.finish > 0 && !car.dnf))
  assert.ok(state.cars[0].finish < state.cars[1].finish)
  guest.client.send({ type: 'again' })
  assert.match((await guest.next('error')).message, /host/)
  host.client.send({ type: 'input', gas: 1 })
  host.client.send({ type: 'again' })
  await both()
  guest.client.send({ type: 'input', gas: 1 })
  host.client.send({ type: 'start' })
  assert.equal((await shared()).frame, 0)
  do state = await shared()
  while (state.tick < 6)
  assert.ok(state.cars.every((car) => !car.finish && !car.dnf && !car.s && !car.throttle && !car.headlights))
  const db = new DatabaseSync(join(dir, 'players.sqlite'), { readOnly: true })
  try {
    assert.deepEqual(db.prepare('SELECT * FROM stats_slots').all(), [])
    assert.deepEqual(db.prepare('SELECT * FROM races').all(), [])
  } finally {
    db.close()
  }
  for (const board of ['beginner', 'intermediate', 'hard']) {
    const res = await fetch(origin + '/api/leaderboard?board=' + board)
    assert.equal(res.status, 200)
    assert.equal((await res.json()).total, 0)
  }
  await host.leave()
  await guest.leave()
  const retry = link(joinRoom(code))
  assert.match((await retry.next('error')).message, /not found/)
})

test('links and typed codes cannot cross games, even while a GP seat is reserved', async (t) => {
  const { dir, origin, link, connect } = await server(t)
  // Stage just the two HTML entries so the production invite dispatcher runs without a build.
  await mkdir(join(dir, 'dist'))
  await copyFile(join(root, 'trackday.html'), join(dir, 'dist/trackday.html'))
  const index = await readFile(join(root, 'index.html'), 'utf8')
  await writeFile(join(dir, 'dist/index.html'), index.replace('<!-- Social preview -->', gameCard))
  const road = link(create)
  const street = await road.next('lobby')
  const gp = await connect('/race?client=gp')
  gp.send({ type: 'create', driver: 4, reconnect: true })
  const formula = await gp.next('lobby')
  assert.notEqual(formula.code, street.code)
  assert.equal(formula.players[0].driver, 4)
  assert.ok(formula.returnKey)
  assert.equal(gp.ws.extensions, 'permessage-deflate')
  for (const code of [formula.code, street.code]) {
    const a = await (await fetch(origin + '/?room=' + code)).text()
    const b = await (await fetch(origin + '/trackday?room=' + code)).text()
    assert.match(a, /Race me at Sepang — Gridline/)
    assert.doesNotMatch(a, /trackday/i)
    assert.match(b, /<title>Gridline Track Day<\/title>/)
    assert.doesNotMatch(b, /Race me at Sepang/)
    assert.ok(!a.includes(code) && !b.includes(code))
  }
  const visitor = await connect('/race')
  visitor.send({ type: 'join', code: street.code, via: 'invite' })
  assert.match((await visitor.next('error')).message, /not found/)
  const guest = link(joinRoom(formula.code))
  assert.match((await guest.next('error')).message, /not found/)
  gp.send({ type: 'start' })
  await gp.next('race')
  const dropped = once(gp.ws, 'close')
  gp.ws.terminate()
  await dropped
  guest.client.send(joinRoom(formula.code.toLowerCase()))
  assert.match((await guest.next('error')).message, /not found/)
  guest.client.send({ type: 'resume', code: formula.code, returnKey: formula.returnKey })
  await guest.next('error')
  visitor.send({ type: 'join', code: street.code.toLowerCase() })
  assert.match((await visitor.next('error')).message, /not found/)
  visitor.send({ type: 'resume', code: formula.code, returnKey: formula.returnKey })
  const back = await visitor.next('race')
  assert.equal(back.host, formula.you)
  assert.equal(back.cars[0].driver, 4)
  guest.client.send(joinRoom('  ' + street.code.toLowerCase() + '  '))
  assert.equal((await guest.next('lobby')).host, street.you)
  for (const path of ['/trackday', '/race/', '/trackday/race/other', '/other?path=/race'])
    await assert.rejects(connect(path), /socket hang up|ECONNRESET/)
  road.client.send({ type: 'start' })
  assert.equal((await road.next('lobby')).players.length, 2)
  assert.equal((await road.next('race')).cars.length, 2)
  assert.equal((await visitor.next('race')).host, formula.you)
})

test('bad packets cannot claim a seat or change another car, pulses persist and held controls expire', async (t) => {
  const { connect, link } = await server(t)
  const host = await connect()
  for (const raw of ['{', 'null', '5', '[]', '{}', Buffer.from(JSON.stringify(create))]) host.ws.send(raw)
  for (const carId of [undefined, 'Ferrari', 'I20', ['venue'], '__proto__']) {
    host.send({ ...create, carId })
    assert.match((await host.next('error')).message, /car/)
  }
  for (const difficulty of [null, 1, 'Hard', 'toString', ['beginner'], {}]) {
    host.send({ ...create, difficulty })
    assert.match((await host.next('error')).message, /difficulty/)
  }
  host.send({ ...create, name: '<bad>' })
  const { code, you, players } = await host.next('lobby')
  assert.deepEqual(players, [{ id: you, name: 'Driver', carId: 'i20' }])
  const guest = link(joinRoom('123'))
  await guest.next('error')
  guest.client.send({ ...joinRoom(code), carId: 'bad' })
  await guest.next('error')
  guest.client.send(joinRoom(code))
  const { you: other } = await guest.next('lobby')
  await host.next('lobby')
  host.send({ type: 'choose', carId: 'unknown' })
  await host.next('error')
  host.send({ type: 'start' })
  host.send({ type: 'again' })
  host.send({ type: 'settings', laps: 5, difficulty: 'hard' })
  guest.client.send({ type: 'choose', carId: 'venue' })
  await host.until((s) => s.tick === 0)
  host.ws.send('{"type":"input","gas":1e309,"brake":9,"steer":-9,"reset":true,"headlights":true}')
  host.send({ type: 'input', id: other, brake: 2, steer: -5, gas: '1', reset: false, headlights: true })
  guest.client.send({
    type: 'input',
    id: you,
    steer: 2,
    gas: 0.04,
    brake: -5,
    reset: 1,
    headlights: 'true',
    finish: 1,
    s: 100,
  })
  const held = await host.until((s) => s.cars[1].throttle > 0 && s.cars[0].headlights)
  const [a, b] = held.cars
  assert.deepEqual([held.laps, held.difficulty], [1, 'intermediate'])
  assert.deepEqual([a.carId, a.steer, a.throttle, a.brake, a.resets], ['i20', -1, 0, 1, 1])
  assert.deepEqual([b.carId, b.steer, b.throttle, b.brake, b.resets], ['vitara', 1, 0.04, 0, 0])
  assert.ok(!b.headlights && !b.finish && b.s < 5)
  const neutral = await host.until((s) => s.cars.every((c) => !c.brake && !c.throttle))
  assert.ok(neutral.cars.every((c) => !c.headlights && !c.steer))
  assert.equal(neutral.cars[0].resets, 1)
  host.send({ type: 'input', gas: 42 })
  assert.equal((await host.until((s) => s.cars[0].throttle > 0)).cars[0].throttle, 1)
  const flag = await host.until((s) => s.cars[0].finish)
  assert.ok(!flag.done)
  await guest.leave()
  const done = await host.until((s) => s.done)
  assert.equal(done.cars[0].finish, flag.cars[0].finish)
  assert.equal(done.cars[1].dnf, true)
  host.send({ type: 'again' })
  assert.deepEqual((await host.next('lobby')).players, players)
})

test('full lobby transfers host and a fresh join can take the free seat', async (t) => {
  const { link } = await server(t)
  const host = link(create)
  const { code, you } = await host.next('lobby')
  const seats = []
  for (let i = 1; i < 8; i++) {
    const guest = link(joinRoom(code))
    const joined = await guest.next('lobby')
    assert.equal(joined.players.length, i + 1)
    assert.equal(joined.host, you)
    seats.push(guest)
  }
  const guest = seats.at(-1)
  const late = link(joinRoom(code))
  assert.match((await late.next('error')).message, /full/)
  const closed = once(host.ws, 'close')
  host.ws.terminate()
  await closed
  assert.equal(host.losses.length, 1)
  assert.equal(typeof host.losses[0], 'string')
  assert.equal(host.client.ready, false)
  const moved = await guest.next('lobby')
  assert.equal(moved.host, moved.players[0].id)
  assert.equal(moved.players.length, 7)
  assert.ok(!moved.players.some((p) => p.id === you))
  late.client.send({ type: 'join', code, id: you, carId: 'i20' })
  const restored = await late.next('lobby')
  assert.equal(restored.host, moved.host)
  assert.notEqual(restored.you, you)
  assert.equal(new Set(restored.players.map((p) => p.id)).size, 8)
})

test('in-race departure passes host, DNF cannot block the last driver and results stay frozen', async (t) => {
  const { link } = await server(t)
  const host = link(create)
  const { code, you } = await host.next('lobby')
  const guest = link(joinRoom(code))
  const { you: other } = await guest.next('lobby')
  host.client.send({ type: 'start' })
  await guest.next('race')
  const late = link(joinRoom(code))
  assert.match((await late.next('error')).message, /started/)
  host.client.send({ type: 'input', steer: 1, gas: 0.05 })
  await guest.until((s) => s.cars[0].throttle > 0)
  await host.leave()
  const moved = await guest.until((s) => s.host === other)
  assert.ok(moved.cars[0].dnf && !moved.cars[0].finish && !moved.done)
  guest.client.send({ type: 'input', gas: 1 })
  const result = await guest.until((s) => s.done)
  assert.equal(result.cars[0].throttle, 0)
  assert.ok(result.cars[1].finish)
  late.client.send(joinRoom(code))
  assert.match((await late.next('error')).message, /started/)
  guest.client.send({ type: 'again' })
  assert.deepEqual(
    (await guest.next('lobby')).players.map((p) => p.id),
    [other],
  )
  late.client.send({ type: 'join', code, id: you, carId: 'i20' })
  const rejoined = await late.next('lobby')
  assert.notEqual(rejoined.you, you)
  assert.equal(rejoined.host, other)
  await guest.next('lobby')
  guest.client.send({ type: 'start' })
  await late.next('race')
  for (const peer of [guest, late]) peer.client.send({ type: 'input', gas: 1 })
  const before = await late.until((s) => s.done)
  await guest.leave()
  const after = await late.next('race')
  assert.deepEqual(after, { ...before, host: rejoined.you })
  assert.ok(after.cars.every((c) => c.finish && !c.dnf))
})

for (const skip of ['SKIP_TO_LIMIT', 'SKIP_TO_FLAG']) {
  test(
    'room classifies parked cars at the ' + (skip === 'SKIP_TO_FLAG' ? 'flag deadline' : 'race limit'),
    async (t) => {
      const { link } = await server(t, { [skip]: '1' })
      const host = link(create)
      const { code } = await host.next('lobby')
      const guest = link(joinRoom(code))
      await guest.next('lobby')
      if (skip === 'SKIP_TO_LIMIT') {
        host.client.send({ type: 'settings', laps: 5, difficulty: 'intermediate' })
        assert.equal((await guest.next('lobby')).laps, 5)
      }
      host.client.send({ type: 'start' })
      await guest.next('race')
      if (skip === 'SKIP_TO_FLAG') host.client.send({ type: 'input', gas: 1 })
      const racing = await guest.until((s) => s.tick > 75 * 60)
      assert.ok(!racing.done && !racing.cars[1].dnf)
      if (skip === 'SKIP_TO_FLAG') assert.ok(racing.tick / 60 > racing.cars[0].finish + 75)
      else assert.ok(racing.tick > 1800 * 60)
      guest.client.send({ type: 'input', gas: 0.05 })
      const moving = await guest.until((s) => s.cars[1].s > racing.cars[1].s)
      assert.ok(!moving.done && !moving.cars[1].dnf)
      const state = await guest.until((s) => s.done)
      const [a, b] = state.cars
      assert.ok(b.dnf && !b.finish)
      if (skip === 'SKIP_TO_FLAG') {
        assert.ok(a.finish && !a.dnf)
        assert.equal(state.tick, Math.round((a.finish + 180) * 60))
      } else {
        assert.ok(a.dnf && !a.finish)
        assert.equal(state.tick, 5 * 600 * 60)
      }
    },
  )
}

test('aborted connection stays silent, oversized packets and excessive lobby broadcasts close only the sender', async (t) => {
  const { link, connect } = await server(t)
  const pending = link(create)
  // ws emits an error before close on a cancelled handshake. events.once
  // for 'close' would reject on that expected transport error.
  const aborted = once(pending.ws, 'error', deadline())
  const closed = new Promise((resolve) => pending.ws.once('close', resolve))
  pending.client.close()
  assert.match((await aborted)[0].message, /before the connection was established/)
  await closed
  assert.equal(pending.client.ready, false)
  assert.deepEqual(pending.losses, [])
  const host = link(create)
  await host.next('lobby')
  for (const [packet, count, code] of [
    ['x'.repeat(1025), 1, 1009],
    [JSON.stringify(create), 31, 1008],
  ]) {
    const { ws } = await connect()
    const disconnected = once(ws, 'close', deadline())
    for (let i = 0; i < count; i++) ws.send(packet)
    assert.equal((await disconnected)[0], code)
  }
  host.client.send({ type: 'settings', laps: 5, difficulty: 'intermediate' })
  assert.equal((await host.next('lobby')).laps, 5)
})

test('secure client ignores corrupt and regressing events, reports a stalled race only once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const original = globalThis.WebSocket
  const location = globalThis.location
  t.after(() => {
    globalThis.WebSocket = original
    if (location) globalThis.location = location
    else delete globalThis.location
  })
  globalThis.location = new URL('https://example.test:8443/trackday?room=ABCDE')
  let ws
  globalThis.WebSocket = class {
    constructor(url) {
      assert.equal(url, 'wss://example.test:8443/trackday/race')
      ws = this
    }
    send(text) {
      assert.deepEqual(JSON.parse(text), { ...create, name: 'Alice Apex' })
    }
    close() {
      this.onclose()
    }
  }
  const received = [],
    losses = []
  const link = trackdayLink(create, { receive: (m) => received.push(m), lost: (m) => losses.push(m) })
  ws.readyState = 1
  ws.onopen()
  const race = { type: 'race', frame: 3, cars: [], done: false }
  ws.onmessage({ data: JSON.stringify(race) })
  t.mock.timers.tick(4900)
  for (const data of [
    '{',
    'null',
    '{}',
    '{"type":"lobby"}',
    '{"type":"race"}',
    JSON.stringify({ ...race, frame: 0 }),
  ])
    ws.onmessage({ data })
  t.mock.timers.tick(100)
  ws.onmessage({ data: JSON.stringify({ ...race, frame: 6 }) })
  ws.onerror()
  ws.onclose()
  assert.deepEqual(received, [race])
  assert.equal(link.ready, false)
  assert.equal(losses.length, 1)
  assert.match(losses[0], /contact/)
})

test(
  'two sockets match GP for a full Hard lap, rematch, wall crash, recovery and two-car wreck',
  { timeout: 30000 },
  async (t) => {
    // Advance only the wall clock. Run the production room and simulation at
    // their usual 3 ticks per packet, waiting for both drivers before advancing.
    let now = 0
    t.mock.method(performance, 'now', () => now)
    t.mock.timers.enable({ apis: ['setInterval'] })
    const rooms = createTrackdayServer()
    const http = createServer()
    http.on('upgrade', (req, socket, head) => {
      rooms.handleUpgrade(req, socket, head, (ws) => rooms.emit('connection', ws, req))
    })
    t.after(() => {
      for (const ws of rooms.clients) ws.terminate()
      rooms.close()
      http.close()
    })
    http.listen(0, '127.0.0.1')
    await once(http, 'listening')
    async function connect(initial) {
      const box = inbox()
      const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/trackday/race')
      ws.on('message', (raw) => box.push(JSON.parse(raw)))
      await once(ws, 'open', deadline())
      const send = (m) => ws.send(JSON.stringify(m))
      send(initial)
      return { send, ws, ...box }
    }
    const host = await connect({ ...create, carId: 'venue', difficulty: 'beginner', bot: true, setup: 2 })
    const { code, difficulty } = await host.next('lobby')
    assert.equal(difficulty, 'beginner')
    const guest = await connect({ ...joinRoom(code), difficulty: 'hard', manual: true, bias: 58 })
    for (const peer of [host, guest]) assert.equal((await peer.next('lobby')).difficulty, 'beginner')
    host.send({ type: 'settings', laps: 1, difficulty: 'hard' })
    const peers = [host, guest]
    const both = (type) => Promise.all(peers.map((peer) => peer.next(type)))
    const lobby = await both('lobby')
    async function shared() {
      const [a, b] = await both('race')
      assert.deepEqual(a, b)
      return a
    }
    host.send({ type: 'start' })
    const grid = await shared()
    assert.equal(grid.difficulty, 'hard')
    let state = grid
    let gp = reference(grid)
    const sockets = [...rooms.clients]
    async function packet(inputs) {
      const received = sockets.map((ws) => once(ws, 'message'))
      const controls = {}
      peers.forEach((peer, i) => {
        controls[state.cars[i].id] = inputs[i]
        peer.send({
          type: 'input',
          ...inputs[i],
          id: state.cars[1 - i].id,
          s: 6000,
          manual: true,
          shift: 1,
          setup: 1,
          damage: [],
          repair: 0,
          difficulty: 'beginner',
          finish: 1,
          validLap: { number: 1, time: 106 },
        })
      })
      await Promise.all(received)
      now += 50
      t.mock.timers.tick(50)
      const next = await shared()
      assert.equal(next.tick, next.frame - 180)
      assert.equal(next.difficulty, 'hard')
      assert.ok(next.frame > state.frame && next.frame <= state.frame + 3)
      if (!next.done) assert.equal(next.frame, state.frame + 3)
      if (next.tick >= 0) replay(gp, next, controls)
      state = next
    }
    while (!state.done && state.tick < 180 * 60) {
      await packet(state.cars.map((car, i) => driver(car, i ? 2.5 : -2.5)))
    }
    assert.ok(state.done && state.cars.every((c) => c.finish > 0 && !c.dnf && c.best > 105))
    assert.ok(state.cars[1].finish < state.cars[0].finish)
    for (const c of state.cars) assert.deepEqual(c.validLap, { number: 1, time: c.best })
    t.diagnostic('Hard finishes ' + state.cars.map((c) => c.finish.toFixed(3)).join(', '))
    host.send({ type: 'again' })
    assert.deepEqual(await both('lobby'), lobby)
    host.send({ type: 'start' })
    state = await shared()
    assert.deepEqual(state, grid)
    gp = reference(grid)

    const idle = { gas: 0, brake: 0, steer: 0 }
    const power = { ...idle, gas: 1 }
    while (!state.cars[0].hits && state.tick < 400) {
      await packet([{ ...power, steer: state.tick < 240 ? 0 : 1, headlights: true }, idle])
    }
    const [wreck] = state.cars
    assert.ok(wreck.wrecked && wreck.headlights && wreck.impact && wreck.damage.some(Boolean))
    await packet([{ ...power, reset: true }, idle])
    assert.ok(state.cars[0].repair > 10 && state.cars[0].invalid)
    while (state.cars[0].repair && state.tick < 1800) await packet([idle, idle])
    const [fixed] = state.cars
    assert.ok(!fixed.wrecked && fixed.ghost > 1.5 && fixed.invalid && !fixed.damage.some(Boolean))
    assert.equal(fixed.s, wreck.s)
    while (!state.cars[1].hits && state.tick < 2400) await packet([idle, power])
    assert.ok(state.cars.every((c) => c.wrecked && c.hits && !c.validLap))
    host.ws.close()
    const departure = await guest.next('race')
    assert.equal(departure.host, state.cars[1].id)
    assert.equal(departure.frame, state.frame)
    assert.ok(departure.cars[0].dnf && !departure.cars[0].v && !departure.done)
  },
)
