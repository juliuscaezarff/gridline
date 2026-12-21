import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket } from 'ws'
import { driverMix, raceMix, reportRace } from '../../src/net/race-count.js'
import { openStats } from '../../server/stats.js'
import {
  MAX_HEADER,
  MODES,
  VALUES,
  createMix,
  fromHeader,
  fromMessage,
  metrics,
} from '../../server/gameplay-mix.js'

const whitelist = new Set(metrics)
// The stats store's own name rule.
const storeName = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/

// A recorder whose bumps land in a plain object.
function recorder() {
  const totals = {}
  const mix = createMix({
    bumpAll(counts) {
      for (const [name, by] of counts) totals[name] = (totals[name] ?? 0) + by
      return true
    },
    log() {},
  })
  return { mix, totals }
}
// Sum each dimension of one mode: { difficulty: 3, laps: 3, ... }.
function sums(totals, mode) {
  const out = Object.fromEntries(MODES[mode].map((d) => [d, 0]))
  for (const [name, total] of Object.entries(totals)) {
    const [, m, d] = name.split('.')
    if (m === mode) out[d] += total
  }
  return out
}
const header = (fields) => new URLSearchParams(fields).toString()
const full = {
  difficulty: 'beginner',
  laps: '1',
  qualifying: 'off',
  gearbox: 'manual',
  input: 'keyboard',
  device: 'desktop',
}

test('the browser reports only coarse menu and layout choices, with no persistent identifier', (t) => {
  const app = { dataset: { input: 'touch' }, hasAttribute: () => false }
  t.after(() => {
    delete globalThis.matchMedia
    delete globalThis.screen
  })
  globalThis.matchMedia = () => ({ matches: true })
  globalThis.screen = { width: 844, height: 390 }
  assert.deepEqual(driverMix(app), { input: 'touch', device: 'mobile' })
  globalThis.screen = { width: 600, height: 1024 }
  app.dataset.input = 'keys'
  assert.deepEqual(driverMix(app), { input: 'keyboard', device: 'tablet' })
  app.hasAttribute = (name) => name === 'data-gamepad'
  globalThis.matchMedia = () => ({ matches: false })
  const settings = {
    practice: true,
    manual: true,
    laps: 5,
    qualifying: true,
    difficulty: 'hard',
    name: 'Racer',
  }
  assert.deepEqual(raceMix(settings, app), {
    input: 'controller',
    device: 'desktop',
    gearbox: 'manual',
    difficulty: 'hard',
  })
  globalThis.matchMedia = () => {
    throw Error('Unavailable')
  }
  assert.deepEqual(raceMix(settings, app), { gearbox: 'manual', difficulty: 'hard' })
})

test('a failed browser report cannot interrupt a start', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw Error('Offline')
  })
  assert.doesNotThrow(() => reportRace('solo', full))
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, '/api/raced')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.deepEqual(options.headers, { 'X-Race': 'solo', 'X-Mix': header(full) })
})

test('gameplay tracking has its own start time and keeps it after a restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-mix-start-'))
  t.after(() => removeTempAfterTests(dir))
  const file = join(dir, 'players.sqlite')
  const db = new DatabaseSync(file)
  try {
    db.exec(
      "CREATE TABLE stats_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO stats_notes VALUES ('since', '2026-01-01T00:00:00.000Z')",
    )
    const read = () => db.prepare("SELECT value FROM stats_notes WHERE key = 'mix-since'").get().value
    const before = Date.now()
    const store = openStats(file)
    assert.equal(store.since, Date.parse('2026-01-01T00:00:00.000Z'))
    const start = read()
    assert.ok(Date.parse(start) >= before && Date.parse(start) <= Date.now())
    store.close()
    openStats(file).close()
    assert.equal(read(), start)
  } finally {
    db.close()
  }
})

test('the whitelist is fixed: 75 names, each a valid stats metric', () => {
  assert.equal(metrics.length, 28 + 28 + 19)
  assert.equal(whitelist.size, metrics.length)
  for (const name of metrics) {
    assert.ok(storeName.test(name) && name.length <= 64, name)
    assert.ok(!name.startsWith('peak.'))
  }
  for (const name of [
    'mix.solo.difficulty.beginner',
    'mix.online.laps.3',
    'mix.online.qualifying.on',
    'mix.solo.gearbox.automatic',
    'mix.practice.input.controller',
    'mix.practice.device.unknown',
    'mix.solo.device.other',
  ])
    assert.ok(whitelist.has(name), name)
  for (const name of ['mix.practice.laps.1', 'mix.practice.qualifying.on', 'mix.solo-finish.difficulty.hard'])
    assert.ok(!whitelist.has(name), name)
  assert.deepEqual(VALUES.difficulty, ['beginner', 'intermediate', 'hard'])
})

test('a report header maps to listed values, unknown when missing and other when wrong', () => {
  assert.deepEqual(fromHeader('solo', header(full)), full)
  assert.deepEqual(
    fromHeader('solo', undefined),
    Object.fromEntries(MODES.solo.map((d) => [d, 'unknown'])),
    'old clients send no header',
  )
  assert.deepEqual(fromHeader('practice', header({ ...full, difficulty: 'hard' })), {
    difficulty: 'hard',
    gearbox: 'manual',
    input: 'keyboard',
    device: 'desktop',
  })
  assert.deepEqual(fromHeader('solo', 'difficulty=hard&laps=7&qualifying=ON&gearbox='), {
    difficulty: 'hard',
    laps: 'other',
    qualifying: 'other',
    gearbox: 'other',
    input: 'unknown',
    device: 'unknown',
  })
  assert.equal(fromHeader('solo', 'difficulty=hard&difficulty=hard').difficulty, 'other', 'a repeated key')
  const long = header(full) + '&pad=' + 'x'.repeat(MAX_HEADER)
  assert.deepEqual(
    fromHeader('solo', long),
    Object.fromEntries(MODES.solo.map((d) => [d, 'other'])),
    'an oversized header is discarded whole',
  )
})

// Tokens that have broken naive parsers: prototype keys, separators, case,
// encodings, whitespace and long values.
const tricky = [
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'hasOwnProperty',
  'beginner.x',
  'beginner ',
  ' hard',
  'HARD',
  'Hard',
  'mix.solo',
  '..',
  '.',
  '1.0',
  '01',
  '3 ',
  '-1',
  'on;off',
  'manual,automatic',
  '%00',
  '%2e',
  '%E2%80%AE',
  'ünïcödé',
  '🏎️',
  '\u0000',
  '',
  'x'.repeat(300),
  ...Object.values(VALUES).flat(),
  'unknown',
  'other',
]
function randomToken(random) {
  if (random() < 0.6) return tricky[Math.floor(random() * tricky.length)]
  const length = Math.floor(random() * 24)
  return Array.from({ length }, () => String.fromCharCode(Math.floor(random() * 0x2fff))).join('')
}
// A small seeded generator, so a failure replays.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
const keys = [...new Set(Object.values(MODES).flat()), '__proto__', 'constructor', 'kind', 'mix', 'x']
function fuzzedHeader(random) {
  const pairs = Array.from({ length: Math.floor(random() * 9) }, () => {
    const key = random() < 0.8 ? keys[Math.floor(random() * keys.length)] : randomToken(random)
    return random() < 0.5
      ? `${encodeURIComponent(key)}=${encodeURIComponent(randomToken(random))}`
      : `${key}=${randomToken(random)}`
  })
  return pairs.join(random() < 0.9 ? '&' : ';')
}

test('fuzzed headers only ever bump whitelisted names, one per dimension', () => {
  const random = seeded(2026)
  const { mix, totals } = recorder()
  const runs = 4000
  for (let i = 0; i < runs; i++) {
    mix.reported(i % 4 ? 'solo' : 'practice', fuzzedHeader(random))
    mix.reported('solo-finish', fuzzedHeader(random))
    mix.reported('online', header(full))
  }
  for (const name of Object.keys(totals)) assert.ok(whitelist.has(name), name)
  for (const total of Object.values(sums(totals, 'solo'))) assert.equal(total, runs * 0.75)
  for (const total of Object.values(sums(totals, 'practice'))) assert.equal(total, runs * 0.25)
  assert.ok(totals['mix.solo.difficulty.other'] > 0 && totals['mix.solo.difficulty.unknown'] > 0)
  assert.equal(sums(totals, 'online').difficulty, 0, 'the browser cannot report an online race')
})

test('fuzzed online driver fields only map to listed values', () => {
  const random = seeded(7)
  const odd = [null, 1, true, 'touch', ['touch'], [], () => {}, { input: ['touch'] }, { device: {} }]
  for (const sent of odd) {
    const { input, device } = fromMessage(sent)
    assert.ok(VALUES.input.includes(input) || ['unknown', 'other'].includes(input), String(sent))
    assert.ok(VALUES.device.includes(device) || ['unknown', 'other'].includes(device), String(sent))
  }
  assert.deepEqual(fromMessage(undefined), { input: 'unknown', device: 'unknown' })
  assert.deepEqual(fromMessage({}), { input: 'unknown', device: 'unknown' })
  assert.deepEqual(fromMessage(null), { input: 'other', device: 'other' })
  assert.deepEqual(fromMessage({ input: 'controller', device: 'tablet' }), {
    input: 'controller',
    device: 'tablet',
  })
  const { mix, totals } = recorder()
  for (let i = 0; i < 500; i++) {
    const player = { manual: random() < 0.5 }
    mix.remember(player, { mix: { input: randomToken(random), device: randomToken(random) } })
    const room = {
      state: {},
      difficulty: randomToken(random),
      laps: random() < 0.5 ? randomToken(random) : Math.floor(random() * 7),
      qualifying: random() < 0.3 ? 'yes' : random() < 0.5,
    }
    mix.online(room, [player, { manual: 'true' }])
  }
  for (const name of Object.keys(totals)) assert.ok(whitelist.has(name), name)
  const online = sums(totals, 'online')
  assert.deepEqual(online, {
    difficulty: 500,
    laps: 500,
    qualifying: 500,
    gearbox: 1000,
    input: 1000,
    device: 1000,
  })
})

test('an online race records once: duplicate start, reconnect and rematch', () => {
  const { mix, totals } = recorder()
  const host = { id: 'h', manual: true }
  const guest = { id: 'g', manual: false }
  mix.remember(host, { type: 'create', mix: { input: 'controller', device: 'desktop' } })
  mix.remember(guest, { type: 'join', mix: { input: 'touch', device: 'mobile' } })
  // A garage change makes a new player object. Without a mix it keeps the old one.
  const changed = { ...guest, driver: 4 }
  mix.remember(changed, { type: 'choose', driver: 4 }, guest)
  const room = { laps: 3, qualifying: true, difficulty: 'hard', state: { cars: [] } }
  const players = [host, changed]
  mix.online(room, players)
  const once = {
    'mix.online.difficulty.hard': 1,
    'mix.online.laps.3': 1,
    'mix.online.qualifying.on': 1,
    'mix.online.gearbox.manual': 1,
    'mix.online.gearbox.automatic': 1,
    'mix.online.input.controller': 1,
    'mix.online.input.touch': 1,
    'mix.online.device.desktop': 1,
    'mix.online.device.mobile': 1,
  }
  assert.deepEqual(totals, once)
  // A second start message, or a resumed seat (same player object, new socket).
  mix.online(room, players)
  mix.online(room, [changed])
  assert.deepEqual(totals, once)
  // The rematch is a new race with a new state: it counts once more, with
  // the reconnected driver's mix intact.
  room.state = null
  mix.online(room, players)
  assert.deepEqual(totals, once, 'no race, no record')
  room.state = { cars: [] }
  mix.online(room, players)
  mix.online(room, players)
  assert.deepEqual(totals, Object.fromEntries(Object.entries(once).map(([k, v]) => [k, v * 2])))
})

test('an online driver from an older game version records unknown input and device', () => {
  const { mix, totals } = recorder()
  const old = { manual: false }
  mix.remember(old, { type: 'join', code: 'ABCDE', driver: 1 })
  mix.online({ laps: 1, qualifying: false, difficulty: 'intermediate', state: {} }, [old, { manual: true }])
  assert.deepEqual(totals, {
    'mix.online.difficulty.intermediate': 1,
    'mix.online.laps.1': 1,
    'mix.online.qualifying.off': 1,
    'mix.online.gearbox.automatic': 1,
    'mix.online.gearbox.manual': 1,
    'mix.online.input.unknown': 2,
    'mix.online.device.unknown': 2,
  })
})

test('a failing stats store never reaches the caller', () => {
  const logged = []
  const mix = createMix({
    bumpAll() {
      throw Error('database is locked')
    },
    log: (...args) => logged.push(args),
  })
  assert.doesNotThrow(() => mix.reported('solo', header(full)))
  assert.doesNotThrow(() => mix.remember({}, { mix: { input: 'touch' } }))
  assert.doesNotThrow(() => mix.online({ state: {}, laps: 1 }, [{}]))
  assert.doesNotThrow(() => mix.online(null, null))
  assert.equal(logged.length, 2)
})

// Spawned servers: the real routes and the real stats store.
function harness(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-mix-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
  delete env.ADMIN_PASSWORD
  let child
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  t.after(async () => {
    await stop()
    removeTempAfterTests(dir)
  })
  return {
    stop,
    file: join(dir, 'players.sqlite'),
    async start(args = []) {
      child = spawn(process.execPath, [...args, 'server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
      const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
      return '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
    },
    report() {
      const run = spawnSync(process.execPath, ['server/race-count.js'], { env, encoding: 'utf8' })
      assert.equal(run.status, 0, run.stderr)
      return run.stdout
    },
    // { metric: all-time total } for every mix row in the stats store.
    mix() {
      const db = new DatabaseSync(join(dir, 'players.sqlite'), { readOnly: true })
      try {
        return Object.fromEntries(
          db
            .prepare(
              "SELECT metric, SUM(total) AS total FROM stats_slots WHERE metric LIKE 'mix.%' GROUP BY metric",
            )
            .all()
            .map((r) => [r.metric, r.total]),
        )
      } finally {
        db.close()
      }
    },
  }
}

function raced(addr, kind, { mix, method = 'POST', site = 'same-origin' } = {}) {
  const headers = { 'Sec-Fetch-Site': site }
  if (kind !== undefined) headers['X-Race'] = kind
  if (mix !== undefined) headers['X-Mix'] = mix
  return fetch('http://' + addr + '/api/raced', { method, headers })
}

async function driver(t, addr) {
  const ws = new WebSocket('ws://' + addr + '/race')
  const queue = []
  ws.on('message', (raw) => queue.push(JSON.parse(raw)))
  t.after(() => ws.terminate())
  await once(ws, 'open', { signal: AbortSignal.timeout(1500) })
  return {
    ws,
    send: (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields })),
    async next(type) {
      for (;;) {
        if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(2000) })
        const msg = queue.shift()
        if (msg.type === type) return msg
      }
    },
    drop() {
      const closed = once(ws, 'close')
      ws.terminate()
      return closed
    },
  }
}

const counted = (out) =>
  / since \S+ \S+ UTC \(counted: (\d+) solo, (\d+) multiplayer\)/.exec(out).slice(1).map(Number)

test('solo and practice reports add one value per dimension to a stored race', async (t) => {
  const h = harness(t)
  const addr = await h.start()
  assert.equal((await raced(addr, 'solo', { mix: header(full) })).status, 204)
  const practice = { ...full, difficulty: 'intermediate', input: 'touch', device: 'tablet', laps: '3' }
  assert.equal((await raced(addr, 'practice', { mix: header(practice) })).status, 204)
  assert.equal((await raced(addr, 'solo-finish', { mix: header(full) })).status, 204)
  assert.deepEqual(h.mix(), {
    'mix.solo.difficulty.beginner': 1,
    'mix.solo.laps.1': 1,
    'mix.solo.qualifying.off': 1,
    'mix.solo.gearbox.manual': 1,
    'mix.solo.input.keyboard': 1,
    'mix.solo.device.desktop': 1,
    'mix.practice.difficulty.intermediate': 1,
    'mix.practice.gearbox.manual': 1,
    'mix.practice.input.touch': 1,
    'mix.practice.device.tablet': 1,
  })
  const out = h.report()
  assert.deepEqual(counted(out), [1, 0])
  assert.match(out, /^Finished since then: 1 \(1 solo, 0 multiplayer\)$/m)
  assert.match(out, /^Practice sessions since then: 1$/m)
})

test('an old client without a mix still counts its race, with every dimension unknown', async (t) => {
  const h = harness(t)
  const addr = await h.start()
  for (const kind of ['solo', 'practice', 'solo-finish'])
    assert.equal((await raced(addr, kind)).status, 204, kind)
  assert.deepEqual(h.mix(), {
    'mix.solo.difficulty.unknown': 1,
    'mix.solo.laps.unknown': 1,
    'mix.solo.qualifying.unknown': 1,
    'mix.solo.gearbox.unknown': 1,
    'mix.solo.input.unknown': 1,
    'mix.solo.device.unknown': 1,
    'mix.practice.difficulty.unknown': 1,
    'mix.practice.gearbox.unknown': 1,
    'mix.practice.input.unknown': 1,
    'mix.practice.device.unknown': 1,
  })
  assert.deepEqual(counted(h.report()), [1, 0])
})

test('refused, oversized and fuzzed reports never create a name outside the whitelist', async (t) => {
  const h = harness(t)
  const addr = await h.start()
  const good = header(full)
  assert.equal((await raced(addr, 'solo', { mix: good, method: 'GET' })).status, 405)
  assert.equal((await raced(addr, 'solo', { mix: good, site: 'cross-site' })).status, 403)
  assert.equal((await raced(addr, 'solo', { mix: good, site: 'same-site' })).status, 403)
  for (const bad of [undefined, '', 'online', 'mix.solo', '__proto__'])
    assert.equal((await raced(addr, bad, { mix: good })).status, 400, String(bad))
  assert.deepEqual(h.mix(), {}, 'a refused request records nothing')
  // Bigger than Node's header limit: refused before the route runs.
  const huge = await raced(addr, 'solo', { mix: 'difficulty=' + 'x'.repeat(20000) }).then(
    (r) => r.status,
    () => 'closed',
  )
  assert.ok(huge === 431 || huge === 'closed', String(huge))
  assert.deepEqual(h.mix(), {})
  // Over the mix limit: the race counts and the mix is discarded as other.
  assert.equal((await raced(addr, 'solo', { mix: good + '&pad=' + 'x'.repeat(MAX_HEADER) })).status, 204)
  assert.deepEqual(h.mix(), Object.fromEntries(MODES.solo.map((d) => [`mix.solo.${d}.other`, 1])))
  const random = seeded(99)
  let solo = 1
  for (let i = 0; i < 150; i++) {
    // fetch() refuses control characters in header values, as browsers do.
    const fuzz = fuzzedHeader(random).replace(/[^\x20-\x7e]/g, (c) => encodeURIComponent(c))
    const kind = i % 3 ? 'solo' : 'practice'
    assert.equal((await raced(addr, kind, { mix: fuzz })).status, 204, fuzz)
    if (kind === 'solo') solo++
  }
  const rows = h.mix()
  for (const name of Object.keys(rows)) assert.ok(whitelist.has(name), name)
  for (const total of Object.values(sums(rows, 'solo'))) assert.equal(total, solo)
  for (const total of Object.values(sums(rows, 'practice'))) assert.equal(total, 50)
  assert.deepEqual(counted(h.report()), [solo, 0])
})

test(
  'an online race records its mix once, through a second start, a reconnect and an early rematch',
  { timeout: 15000 },
  async (t) => {
    const h = harness(t)
    const addr = await h.start()
    const host = await driver(t, addr)
    const guest = await driver(t, addr)
    host.send('create', { manual: true, mix: { input: 'controller', device: 'desktop' } })
    const { code } = await host.next('lobby')
    guest.send('join', { code, reconnect: true, mix: { input: 'touch', device: 'mobile' } })
    const { returnKey } = await guest.next('lobby')
    await host.next('lobby')
    // A garage change from the same client keeps its mix.
    guest.send('choose', { driver: 9, manual: false })
    await guest.next('lobby')
    host.send('settings', { laps: 3, qualifying: true, difficulty: 'hard' })
    const settled = await guest.next('lobby')
    assert.deepEqual([settled.laps, settled.qualifying, settled.difficulty], [3, true, 'hard'])
    assert.ok(
      settled.players.every((p) => !('mix' in p)),
      'the lobby never shows a driver’s input or device',
    )
    host.send('start')
    const first = await guest.next('race')
    assert.ok(first.cars.every((c) => !('mix' in c)))
    host.send('start')
    await guest.drop()
    const back = await driver(t, addr)
    back.send('resume', { code, returnKey })
    assert.equal((await back.next('race')).phase, 'qualifying')
    host.send('again')
    host.send('start')
    host.send('ping', { t: 1 })
    await host.next('pong')
    const expected = {
      'mix.online.difficulty.hard': 1,
      'mix.online.laps.3': 1,
      'mix.online.qualifying.on': 1,
      'mix.online.gearbox.manual': 1,
      'mix.online.gearbox.automatic': 1,
      'mix.online.input.controller': 1,
      'mix.online.input.touch': 1,
      'mix.online.device.desktop': 1,
      'mix.online.device.mobile': 1,
    }
    assert.deepEqual(h.mix(), expected)
    assert.deepEqual(counted(h.report()), [0, 1])

    // An older game version and fuzzed fields share a second room. An
    // oversized message never reaches a room at all.
    const old = await driver(t, addr)
    old.send('create', { driver: 2 })
    const second = await old.next('lobby')
    const odd = await driver(t, addr)
    odd.send('join', { code: second.code, mix: { input: '__proto__', device: ['desktop'] } })
    await odd.next('lobby')
    const big = await driver(t, addr)
    const closed = once(big.ws, 'close')
    big.send('create', { mix: { input: 'touch', device: 'x'.repeat(2000) } })
    assert.equal((await closed)[0], 1009, 'a message over the size limit closes the socket')
    old.send('start')
    await old.next('race')
    assert.deepEqual(h.mix(), {
      ...expected,
      'mix.online.difficulty.intermediate': 1,
      'mix.online.laps.1': 1,
      'mix.online.qualifying.off': 1,
      'mix.online.gearbox.automatic': 3,
      'mix.online.input.unknown': 1,
      'mix.online.input.other': 1,
      'mix.online.device.unknown': 1,
      'mix.online.device.other': 1,
    })
    assert.deepEqual(counted(h.report()), [0, 2])
  },
)

test('the race totals print the same with and without mix reports', { timeout: 15000 }, async (t) => {
  async function run(withMix) {
    const h = harness(t)
    const addr = await h.start()
    const mix = withMix ? header(full) : undefined
    for (const kind of ['solo', 'solo', 'practice', 'solo-finish'])
      assert.equal((await raced(addr, kind, { mix })).status, 204)
    const host = await driver(t, addr)
    host.send('create', withMix ? { mix: { input: 'keyboard', device: 'desktop' } } : {})
    await host.next('lobby')
    host.send('start')
    await host.next('race')
    const out = h.report().replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/g, '<time>')
    await h.stop()
    return out
  }
  const [plain, mixed] = [await run(false), await run(true)]
  assert.equal(mixed, plain)
  assert.match(plain, /^Races: 3$/m)
})

test('an error midway through the mix rolls back every category but keeps the race', async (t) => {
  const h = harness(t)
  const addr = await h.start()
  const db = new DatabaseSync(h.file)
  try {
    db.exec(`CREATE TRIGGER fail_gearbox BEFORE INSERT ON stats_slots
      WHEN NEW.metric = 'mix.solo.gearbox.manual'
      BEGIN SELECT RAISE(ABORT, 'write failed'); END`)
    assert.equal((await raced(addr, 'solo', { mix: header(full) })).status, 204)
    assert.deepEqual(counted(h.report()), [1, 0])
    assert.deepEqual(h.mix(), {})
    assert.equal(db.prepare("SELECT total FROM stats_slots WHERE metric = 'races.solo'").get().total, 1)
    db.exec('DROP TRIGGER fail_gearbox')
    assert.equal((await raced(addr, 'solo', { mix: header(full) })).status, 204)
    assert.deepEqual(counted(h.report()), [2, 0])
    assert.deepEqual(
      h.mix(),
      Object.fromEntries(Object.entries(full).map(([k, v]) => [`mix.solo.${k}.${v}`, 1])),
    )
  } finally {
    db.close()
  }
})

for (const mode of ['solo', 'online']) {
  test(`${mode} starts share a slot with the race trend across midnight in India`, async (t) => {
    const h = harness(t)
    const addr = await h.start(['--import', './tests/support/mix-midnight.mjs'])
    if (mode === 'online') {
      const host = await driver(t, addr)
      host.send('create')
      await host.next('lobby')
      host.send('start')
      await host.next('race')
    } else {
      assert.equal((await raced(addr, 'solo', { mix: header(full) })).status, 204)
    }
    const db = new DatabaseSync(h.file, { readOnly: true })
    try {
      const rows = db
        .prepare("SELECT slot, metric FROM stats_slots WHERE metric LIKE 'mix.%' OR metric LIKE 'races.%'")
        .all()
      assert.equal(rows.length, 7)
      assert.ok(rows.some((row) => row.metric === 'races.' + mode))
      for (const row of rows) assert.equal(row.slot, '2026-12-16T18:00Z', row.metric)
    } finally {
      db.close()
    }
  })
}

test('concurrent admin reads share a snapshot and keep all-time and local-day windows separate', async (t) => {
  await import('../../server/admin/panels/mix.js')
  const { panel } = await import('../../server/admin/registry.js')
  const { file } = harness(t)
  const stats = openStats(file)
  t.after(() => stats.close())
  const now = Date.parse('2026-12-16T18:31:00Z')
  const recent = Date.parse('2026-12-16T18:30:00Z')
  const old = now - 60 * 86400000
  const name = 'mix.solo.device.desktop'
  assert.ok(stats.bump(name, 10, old))
  assert.ok(stats.bump(name, 3, recent))
  assert.ok(stats.bump('mix.solo.device.unlisted', 500, old))
  assert.ok(stats.bump('mix.solo.device.unlisted', 100, recent))
  const read = () => panel('mix').data({ file, stats, now })
  const [first, second] = await Promise.all([read(), read()])
  assert.equal(first.series, second.series)
  assert.deepEqual(first.totals, { [name]: 13 })
  assert.deepEqual(first.series[name], [[recent, 3]])
  assert.equal(first.series['mix.solo.device.unlisted'], undefined)
  assert.ok(stats.bump(name, 1, recent))
  assert.deepEqual((await read()).totals, { [name]: 14 })
})
