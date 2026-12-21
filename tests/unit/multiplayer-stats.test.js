import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { multiplayerServer } from '../support/multiplayer.mjs'
import { openStats, SLOT } from '../../server/stats.js'
import { createMultiplayerStats, metrics } from '../../server/multiplayer-stats.js'
import { panel } from '../../server/admin/registry.js'
import '../../server/admin/panels/multiplayer.js'

function capture(bump) {
  return {
    bump,
    bumpAll(counts, at) {
      for (const [metric, by] of counts) bump(metric, by, at)
    },
  }
}

function recorder() {
  const events = []
  let clock = 0
  const stats = createMultiplayerStats(
    capture((metric) => events.push(metric)),
    () => clock,
  )
  return {
    stats,
    events,
    wait: (ms) => (clock += ms),
    room(humans = 2, aiField = false) {
      const room = { sockets: Array(humans), state: { aiField } }
      stats.created(room)
      return room
    },
  }
}

test('the first start consumes the lobby clock and only later starts count as rematches', () => {
  const { stats, events, room, wait } = recorder()
  const raced = room()
  const idle = room()
  stats.closed(idle)
  stats.closed(idle)
  wait(60000)
  stats.started(raced)
  stats.finished()
  wait(900000)
  stats.started(raced)
  stats.finished()
  stats.closed(raced)
  assert.deepEqual(events, [
    'multi.created',
    'multi.created',
    'multi.abandoned',
    'multi.started',
    'multi.wait.1-5',
    'multi.humans.2',
    'multi.human-only',
    'multi.finished',
    'multi.rematch',
    'multi.humans.2',
    'multi.human-only',
    'multi.finished',
  ])
})

test('minute boundaries and human buckets include an eight-human grid with AI enabled but no bots', () => {
  for (const [ms, bucket, humans, size, ai] of [
    [0, 'under1', 1, '1', true],
    [59999, 'under1', 2, '2', false],
    [60000, '1-5', 3, '3-4', true],
    [299999, '1-5', 4, '3-4', false],
    [300000, '5-15', 5, '5plus', true],
    [899999, '5-15', 7, '5plus', true],
    [900000, '15plus', 8, '5plus', false],
  ]) {
    const { stats, events, room, wait } = recorder()
    const target = room(humans, ai)
    target.fill = true
    wait(ms)
    stats.started(target)
    assert.deepEqual(events, [
      'multi.created',
      'multi.started',
      'multi.wait.' + bucket,
      'multi.humans.' + size,
      ai ? 'multi.ai' : 'multi.human-only',
    ])
  }
})

test('a start spanning a slot boundary keeps its grid, AI and wait with the start', () => {
  let now = SLOT - 2
  const times = []
  const stats = createMultiplayerStats(
    capture((metric, by, at) => {
      times.push(at)
      now++
    }),
    () => now,
  )
  const room = { sockets: [{}], state: { aiField: true } }
  stats.created(room)
  stats.started(room)
  assert.deepEqual(times, [SLOT - 2, SLOT - 1, SLOT - 1, SLOT - 1, SLOT - 1])
  // The race and mix writes can already have crossed the next boundary.
  stats.finished(2 * SLOT - 2)
  now = 2 * SLOT + 1
  stats.started(room, 2 * SLOT - 1)
  assert.deepEqual(times.slice(5), [2 * SLOT - 2, 2 * SLOT - 1, 2 * SLOT - 1, 2 * SLOT - 1])
})

test('only exact via values and fixed rejection categories can select metrics', () => {
  const { stats, events } = recorder()
  for (const via of [
    'invite',
    'code',
    undefined,
    null,
    'Invite',
    ['invite'],
    {},
    'multi.created',
    '__proto__',
    4,
  ])
    stats.joined(via)
  for (const reason of ['missing', 'full', 'started', 'other', 'constructor', 'bad.key'])
    stats.rejected(reason)
  assert.deepEqual(events, [
    'multi.join.invite',
    'multi.join.code',
    ...Array(8).fill('multi.join.unknown'),
    'multi.fail.missing',
    'multi.fail.full',
    'multi.fail.started',
    ...Array(3).fill('multi.fail.other'),
  ])
})

test('a disconnect is counted only for an active human, with no second start or join on return', () => {
  const { stats, events } = recorder()
  stats.disconnected({ phase: 'race' }, { finish: 1 })
  stats.disconnected({ phase: 'race', done: true }, {})
  stats.disconnected({ phase: 'race' }, { bot: true })
  stats.disconnected({ phase: 'lineup' }, {})
  stats.disconnected({ phase: 'qualifying' }, {})
  stats.resumed()
  stats.disconnected({ phase: 'race' }, {})
  stats.expired()
  assert.deepEqual(events, ['multi.drop', 'multi.resume', 'multi.drop', 'multi.expired'])
})

test('the panel and writer share a closed metric vocabulary', () => {
  const names = [
    'created',
    'started',
    'abandoned',
    'rematch',
    'finished',
    'ai',
    'human-only',
    'drop',
    'resume',
    'expired',
    'wait.under1',
    'wait.1-5',
    'wait.5-15',
    'wait.15plus',
    'humans.1',
    'humans.2',
    'humans.3-4',
    'humans.5plus',
    'join.invite',
    'join.code',
    'join.unknown',
    'fail.missing',
    'fail.full',
    'fail.started',
    'fail.other',
  ]
  assert.deepEqual([...metrics].sort(), names.map((name) => 'multi.' + name).sort())
})

test('a throwing writer cannot interrupt room lifecycle events', () => {
  const stats = createMultiplayerStats(
    capture(() => {
      throw Error('unavailable')
    }),
  )
  const room = { sockets: [], state: {} }
  stats.created(room)
  stats.joined('invite')
  stats.rejected('full')
  stats.started(room)
  stats.disconnected({ phase: 'race' }, {})
  stats.resumed()
  stats.expired()
  stats.finished()
  stats.closed(room)
})

test('a failed category rolls back the complete grid without breaking subsequent counts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-multiplayer-batch-'))
  t.after(() => removeTempAfterTests(dir))
  const file = join(dir, 'players.sqlite')
  const store = openStats(file, { log() {} })
  t.after(() => store.close())
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  const stats = createMultiplayerStats(store)
  const room = { sockets: [{}, {}], state: { aiField: false } }
  stats.created(room)
  db.exec(`CREATE TRIGGER fail_size BEFORE INSERT ON stats_slots
    WHEN NEW.metric = 'multi.humans.2'
    BEGIN SELECT RAISE(ABORT, 'write failed'); END`)
  stats.started(room)
  const read = () =>
    db
      .prepare('SELECT metric FROM stats_slots ORDER BY metric')
      .all()
      .map((row) => row.metric)
  assert.deepEqual(read(), ['multi.created'])
  db.exec('DROP TRIGGER fail_size')
  stats.started(room)
  assert.deepEqual(read(), ['multi.created', 'multi.human-only', 'multi.humans.2', 'multi.rematch'])
})

test(
  'the real seat timer expires once and ignores resumed and replaced sockets',
  { timeout: 30000 },
  async (t) => {
    const { connect, file } = await multiplayerServer(t, { cleanup: removeTempAfterTests })
    const host = await connect()
    host.send('create', { reconnect: true })
    const { code, returnKey } = await host.next('lobby')
    host.send('start')
    await host.next('race')
    await host.close(true)
    const back = await connect()
    back.send('resume', { code, returnKey })
    await back.next('race')
    const replacement = await connect()
    replacement.send('resume', { code, returnKey })
    await replacement.next('race')
    await replacement.close(true)

    const db = new DatabaseSync(file, { readOnly: true })
    t.after(() => db.close())
    const rows = db.prepare(
      "SELECT metric, sum(total) AS n FROM stats_slots WHERE metric LIKE 'multi.%' GROUP BY metric",
    )
    const counts = () => Object.fromEntries(rows.all().map((r) => [r.metric, r.n]))
    // Both 15-second timers use the same return key, but only the second
    // reservation should still be there.
    for (let tries = 0; tries < 180 && !counts()['multi.expired']; tries++) await delay(100)
    assert.deepEqual(counts(), {
      'multi.created': 1,
      'multi.started': 1,
      'multi.humans.1': 1,
      'multi.ai': 1,
      'multi.wait.under1': 1,
      'multi.drop': 2,
      'multi.resume': 2,
      'multi.expired': 1,
    })
    const late = await connect()
    late.send('resume', { code, returnKey })
    assert.match((await late.next('error')).message, /unavailable/)
    assert.equal(counts()['multi.resume'], 2)
  },
)

test(
  'a full grid restores the host after a position change without a new join or start',
  { timeout: 15000 },
  async (t) => {
    const { connect, file } = await multiplayerServer(t, { cleanup: removeTempAfterTests })
    const host = await connect()
    host.send('create', { driver: 3, reconnect: true })
    const { code, returnKey, you } = await host.next('lobby')
    const guests = []
    for (const driver of [0, 17, 18, 19, 20, 21, 1]) {
      const guest = await connect()
      guest.send('join', { code, driver, via: 'code' })
      await guest.next('lobby')
      guests.push(guest)
    }
    const [observer, jumper] = guests
    host.send('start')
    await jumper.next('race')
    for (const clutch of [true, false]) jumper.send('input', { gas: 1, clutch })
    // The jumping car can pass the observer. Hostship still follows the
    // original seats regardless of the positions shown on the timing board.
    await observer.next('race', ({ cars }) => cars[2].s > cars[1].s)
    await host.close(true)
    const away = await observer.next('race', (m) => m.cars[0].bot)
    assert.equal(away.host, away.cars[1].id)
    const back = await connect()
    back.send('resume', { code, returnKey })
    const restored = await observer.next('race', (m) => !m.cars[0].bot)
    assert.equal(restored.host, you)
    assert.equal(restored.cars[0].id, you)
    assert.equal(restored.cars[0].driver, 3)
    assert.equal(restored.cars.length, 8)
    assert.equal((await back.next('race')).host, you)
    const db = new DatabaseSync(file, { readOnly: true })
    t.after(() => db.close())
    const rows = db
      .prepare("SELECT metric, sum(total) AS n FROM stats_slots WHERE metric LIKE 'multi.%' GROUP BY metric")
      .all()
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.metric, r.n])), {
      'multi.created': 1,
      'multi.started': 1,
      'multi.wait.under1': 1,
      'multi.humans.5plus': 1,
      'multi.human-only': 1,
      'multi.join.code': 7,
      'multi.drop': 1,
      'multi.resume': 1,
    })
  },
)

test('dashboard totals span older days, exclude foreign metrics and keep their own start across restarts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-multiplayer-store-'))
  t.after(() => removeTempAfterTests(dir))
  const file = join(dir, 'players.sqlite')
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  db.exec(
    "CREATE TABLE stats_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO stats_notes VALUES ('since', '2020-05-01T10:00:00Z')",
  )
  const view = panel('multiplayer')
  assert.equal(view.order, 250)
  const before = Date.now()
  const stats = openStats(file)
  const now = Date.now()
  const data = await view.data({ stats, file, now })
  assert.ok(data.since >= before && data.since <= now)
  assert.deepEqual(data.totals, {})
  const earlier = now - 40 * 86400000
  stats.bump('multi.created', 10, earlier - SLOT)
  stats.bump('multi.created', 3, earlier)
  stats.bump('multi.drop', 4, now - SLOT)
  stats.bump('multi.created', 2, now)
  stats.bump('multi.unexpected', 7, now)
  stats.bump('races.online-finish', 11, now)
  const first = await view.data({ stats, file, now })
  assert.deepEqual(first.totals, { 'multi.created': 2 })
  assert.deepEqual(first.series['multi.drop'], [])
  // Move coverage back to include the first historical slot, but no earlier.
  db.prepare("UPDATE stats_notes SET value = ? WHERE key = 'multiplayer-since'").run(
    new Date(earlier).toISOString(),
  )
  stats.close()
  const reopened = openStats(file)
  t.after(() => reopened.close())
  const result = view.data({ stats: reopened, file, now })
  assert.equal(view.data({ stats: reopened, file, now }), result, 'concurrent readers share one snapshot')
  const later = await result
  assert.equal(later.since, earlier)
  assert.deepEqual(later.totals, { 'multi.created': 5, 'multi.drop': 4 })
  assert.deepEqual(Object.keys(later.series), metrics)
  assert.deepEqual(later.series['multi.created'], [[Math.floor(now / SLOT) * SLOT, 2]])
  assert.equal(await view.data({ stats: reopened, file: join(dir, 'missing'), now }), null)
  db.exec("DELETE FROM stats_notes WHERE key = 'multiplayer-since'")
  assert.equal(await view.data({ stats: reopened, file, now }), null)
  assert.equal(await view.data({ stats: { enabled: false }, file, now }), null)
})

test('actual join failures keep their error messages and no client data reaches the counters', async (t) => {
  const { connect, file } = await multiplayerServer(t, { cleanup: removeTempAfterTests })
  const host = await connect()
  host.send('create', { via: 'invite' })
  const { code } = await host.next('lobby')
  const visitor = await connect()
  for (const bad of [null, ['00000'], 'bad', '00000']) {
    visitor.send('join', { code: bad, via: 'code' })
    assert.match((await visitor.next('error')).message, /not found/)
  }
  for (const via of ['code', 'invite', undefined, ['invite'], null, 'other', 'multi.created']) {
    const guest = await connect()
    guest.send('join', { code, via })
    await guest.next('lobby')
  }
  visitor.send('join', { code })
  assert.match((await visitor.next('error')).message, /full/)
  host.send('start')
  await host.next('race')
  visitor.send('join', { code })
  assert.match((await visitor.next('error')).message, /started/)
  const db = new DatabaseSync(file, { readOnly: true })
  t.after(() => db.close())
  const rows = db
    .prepare("SELECT metric, sum(total) AS n FROM stats_slots WHERE metric LIKE 'multi.%' GROUP BY metric")
    .all()
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.metric, r.n])), {
    'multi.created': 1,
    'multi.started': 1,
    'multi.wait.under1': 1,
    'multi.humans.5plus': 1,
    'multi.human-only': 1,
    'multi.join.invite': 1,
    'multi.join.code': 1,
    'multi.join.unknown': 5,
    'multi.fail.missing': 1,
    'multi.fail.other': 3,
    'multi.fail.full': 1,
    'multi.fail.started': 1,
  })
})
