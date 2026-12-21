import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket } from 'ws'
import { createRecent, peakKeeper, roomCounts, trackLive, RECENT, SAMPLE } from '../../server/live.js'
import { createPresence, WINDOW, MAX_AGE } from '../../server/live-presence.js'
import { openStats, SLOT } from '../../server/stats.js'
import { entry, grid } from '../../src/race/roster.js'
import { race } from '../../src/race/race.js'

const PASSWORD = 'live now admin password'
const OPEN = 1
const CLOSING = 2
const quiet = () => {}

// Rooms shaped and changed exactly as server/index.js does, for the stages a
// test cannot reach quickly over the wire (a classified finish, a rematch).
const socket = (player, readyState = OPEN) => ({ player, readyState })
function newRoom() {
  return { code: 'ABCDE', sockets: [], away: new Map(), laps: 1, fill: true, controls: {}, state: null }
}
const zero = {
  connected: 0,
  drivers: 0,
  rooms: { lobby: 0, racing: 0, results: 0 },
  people: { lobby: 0, racing: 0, results: 0 },
  held: 0,
}
const counts = (rooms, at = 1000) => roomCounts(rooms, rooms.clients, at)
function server() {
  const rooms = new Map()
  rooms.clients = new Set()
  return rooms
}

test('room counts follow a room from create to rematch and leave', () => {
  const rooms = server()
  const at = 1000
  assert.deepEqual(counts(rooms), zero)

  // create
  const room = newRoom()
  const host = socket(entry('host-id', { driver: 1 }))
  rooms.set(room.code, room)
  room.sockets.push(host)
  rooms.clients.add(host)
  assert.deepEqual(counts(rooms), {
    ...zero,
    connected: 1,
    rooms: { lobby: 1, racing: 0, results: 0 },
    people: { lobby: 1, racing: 0, results: 0 },
  })

  // join
  const guest = socket(entry('guest-id', { driver: 1 }, [host.player]))
  room.sockets.push(guest)
  rooms.clients.add(guest)
  assert.deepEqual(counts(rooms).people, { lobby: 2, racing: 0, results: 0 })

  // A second room waits in its lobby throughout.
  const other = { ...newRoom(), code: 'FGHJK' }
  const waiting = socket(entry('waiting-id', {}))
  other.sockets.push(waiting)
  rooms.set(other.code, other)
  rooms.clients.add(waiting)

  // start: the real grid and race state, with computer drivers filling the grid
  room.state = race(
    grid(
      room.sockets.map((s) => s.player),
      true,
    ),
    1,
    {},
  )
  assert.ok(room.state.cars.length > 2, 'computer drivers do not count as humans')
  assert.deepEqual(counts(rooms), {
    connected: 3,
    drivers: 2,
    rooms: { lobby: 1, racing: 1, results: 0 },
    people: { lobby: 1, racing: 2, results: 0 },
    held: 0,
  })
  // A driver can finish while another is still racing. Both stay in the room.
  room.state.cars[0].finish = 120
  assert.equal(counts(rooms).drivers, 1)
  assert.equal(counts(rooms).people.racing, 2)
  room.state.cars[0].finish = 0

  // leave with a reconnect seat reserved: the guest dropped mid-race
  room.sockets = room.sockets.filter((w) => w !== guest)
  rooms.clients.delete(guest)
  room.away.set('return-key', { player: guest.player, until: at + 15000 })
  assert.deepEqual(counts(rooms, at), {
    connected: 2,
    drivers: 1,
    rooms: { lobby: 1, racing: 1, results: 0 },
    people: { lobby: 1, racing: 1, results: 0 },
    held: 1,
  })
  assert.equal(counts(rooms, at + 15000).held, 0, 'an expired seat is no longer held')

  // reconnect: the seat is reclaimed
  const back = socket(guest.player)
  room.away.delete('return-key')
  room.sockets.push(back)
  rooms.clients.add(back)
  assert.equal(counts(rooms).people.racing, 2)
  assert.equal(counts(rooms).drivers, 2)
  assert.equal(counts(rooms).held, 0)

  // A closing socket stays in the room until its close event; it no longer counts.
  back.readyState = CLOSING
  assert.equal(counts(rooms).people.racing, 1)
  assert.equal(counts(rooms).connected, 2)
  back.readyState = OPEN

  // finish: the server classified the race; players read the results
  room.state.done = true
  assert.deepEqual(counts(rooms), {
    connected: 3,
    drivers: 0,
    rooms: { lobby: 1, racing: 0, results: 1 },
    people: { lobby: 1, racing: 0, results: 2 },
    held: 0,
  })

  // rematch: the host's 'again' returns everyone to the lobby
  room.state = null
  room.away.clear()
  assert.deepEqual(counts(rooms).rooms, { lobby: 2, racing: 0, results: 0 })
  assert.deepEqual(counts(rooms).people, { lobby: 3, racing: 0, results: 0 })

  // leave: everyone goes and the rooms close
  for (const r of [room, other]) {
    for (const w of r.sockets) rooms.clients.delete(w)
    r.sockets = []
    rooms.delete(r.code)
  }
  assert.deepEqual(counts(rooms), zero)
})

test('a race whose humans all dropped counts only its held seats', () => {
  const rooms = server()
  const room = newRoom()
  const a = entry('a', { driver: 0 })
  const b = entry('b', { driver: 1 }, [a])
  room.state = race(grid([a, b], false), 1, {})
  room.away.set('ka', { player: a, until: 5000 })
  room.away.set('kb', { player: b, until: 5000 })
  rooms.set(room.code, room)
  assert.deepEqual(counts(rooms, 1000), { ...zero, held: 2 })
})

test('recent starts keep fifteen minutes of solo and online starts only', () => {
  const clock = { t: 0 }
  const recent = createRecent({ now: () => clock.t })
  recent.note('solo')
  recent.note('online')
  for (const other of ['solo-finish', 'practice', 'online-finish', undefined]) recent.note(other)
  clock.t = 5 * 60000
  recent.note('solo')
  assert.deepEqual(recent.counts(), { solo: 2, online: 1 })
  clock.t = RECENT - 1
  assert.deepEqual(recent.counts(), { solo: 2, online: 1 })
  clock.t = RECENT
  assert.deepEqual(recent.counts(), { solo: 1, online: 0 }, 'starts older than 15 minutes drop')
  clock.t = RECENT + 5 * 60000
  assert.deepEqual(recent.counts(), { solo: 0, online: 0 })
  for (let i = 0; i < 20001; i++) recent.note('solo')
  assert.deepEqual(recent.counts(), { solo: 20001, online: 0 }, 'all starts in a busy second count')
  clock.t += RECENT
  recent.note('online')
  assert.deepEqual(recent.counts(), { solo: 0, online: 1 }, 'reusing a slot discards its old counts')
})

test('a peak is written only when it beats the half hour, and failures retry', () => {
  const clock = { t: Date.parse('2026-12-16T18:00Z') }
  const writes = []
  let ok = true
  const keep = peakKeeper({
    now: () => clock.t,
    write: (metric, value, at) => (writes.push([metric, value, at]), ok),
  })
  assert.equal(keep('peak.connections', 0), false, 'zero is never written')
  assert.equal(keep('peak.connections', 3), true)
  assert.equal(keep('peak.connections', 3), false)
  assert.equal(keep('peak.connections', 2), false)
  assert.equal(keep('peak.site', 2), true, 'each metric has its own high')
  clock.t += 60000
  assert.equal(keep('peak.connections', 4), true)
  clock.t += SLOT
  assert.equal(keep('peak.connections', 1), true, 'a new half hour starts a new high')
  ok = false
  assert.equal(keep('peak.connections', 2), false)
  assert.equal(keep('peak.connections', 2), false)
  ok = true
  assert.equal(keep('peak.connections', 0), true, 'retry the high even after everyone leaves')
  assert.deepEqual(
    writes.map(([m, v]) => `${m}=${v}`),
    [
      'peak.connections=3',
      'peak.site=2',
      'peak.connections=4',
      'peak.connections=1',
      'peak.connections=2',
      'peak.connections=2',
      'peak.connections=2',
    ],
  )
  const broken = peakKeeper({
    write() {
      throw Error('disk')
    },
  })
  assert.equal(broken('peak.connections', 5), false, 'a throwing write never reaches the caller')
})

test('the stored peak survives a restart and never goes down', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-live-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'players.sqlite')
  const at = Date.parse('2026-12-16T18:10Z')
  let store = openStats(file, { log: quiet })
  peakKeeper({ write: store.peak, now: () => at })('peak.connections', 5)
  store.close()
  // A new process starts with no memory of the high.
  store = openStats(file, { log: quiet })
  const keep = peakKeeper({ write: store.peak, now: () => at + 60000 })
  assert.equal(keep('peak.connections', 2), true)
  assert.deepEqual(store.series(['peak.connections'], at - SLOT, at + SLOT), {
    'peak.connections': [[Date.parse('2026-12-16T18:00Z'), 5]],
  })
  store.close()
})

test('presence forgets a tab after the window and keeps only totals', () => {
  const clock = { t: 0 }
  const presence = createPresence({ now: () => clock.t, cap: 3 })
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(32))
  assert.equal(presence.beat(a, 'solo'), 'new')
  clock.t = 10000
  assert.equal(presence.beat(b, 'online'), 'new')
  assert.equal(presence.beat(a, 'solo'), 'known')
  assert.deepEqual(presence.counts(), { total: 2, solo: 1, online: 1 })
  // b was last seen at 10 s and a at 10 s too; c arrives at 50 s.
  clock.t = 50000
  presence.beat(c, 'solo')
  clock.t = 10000 + WINDOW - 1
  assert.equal(presence.size, 3)
  clock.t = 10000 + WINDOW
  assert.deepEqual(presence.counts(), { total: 1, solo: 1, online: 0 }, 'a and b expired')
  assert.ok(MAX_AGE + SAMPLE <= 120000, 'even a continuously renewed value is purged within two minutes')
  // The cap refuses a new tab, never a known one.
  presence.beat(a, 'solo')
  presence.beat(b, 'solo')
  assert.equal(presence.beat(d, 'solo'), 'full')
  assert.equal(presence.beat(c, 'online'), 'known')
  presence.gone(c)
  assert.deepEqual(presence.counts(), { total: 2, solo: 2, online: 0 })
  // Nothing exposes the tab values: only counts and a size.
  assert.ok(!JSON.stringify({ ...presence, counts: presence.counts() }).includes('a'.repeat(32)))
  clock.t += WINDOW
  presence.purge()
  assert.equal(presence.size, 0)
})

test('continuous beats cannot extend the lifetime of a tab value', () => {
  let now = 0
  const presence = createPresence({ now: () => now })
  presence.beat('a', 'solo')
  now = 50000
  assert.equal(presence.beat('a', 'solo'), 'known')
  presence.beat('b', 'online')
  now = MAX_AGE - 1
  assert.equal(presence.beat('a', 'solo'), 'known')
  assert.equal(presence.size, 2)
  now++
  assert.deepEqual(presence.counts(), { total: 1, solo: 0, online: 1 })
})

test('the live hooks never throw and the sampler purges presence on time', async (t) => {
  let panel
  const clock = { t: Date.parse('2026-12-16T18:00Z') }
  const kept = []
  let purges = 0
  const presence = createPresence({ now: () => clock.t })
  const spy = { ...presence, purge: () => (purges++, presence.purge()) }
  Object.defineProperty(spy, 'size', { get: () => presence.size })
  const clients = new Set([{ readyState: OPEN }, { readyState: OPEN }, { readyState: CLOSING }])
  const live = trackLive({
    wss: { clients },
    rooms: new Map(),
    now: () => clock.t,
    keep: (metric, value) => kept.push(`${metric}=${value}`),
    register: (p) => (panel = p),
    sample: 5,
    presence: spy,
  })
  t.after(live.stop)
  assert.deepEqual([panel.id, panel.order, panel.refresh, panel.title], ['live', 50, 10, 'Live now'])
  live.connected()
  assert.deepEqual(kept, ['peak.connections=2'], 'open sockets only')
  // The full suite runs files in parallel, so allow for slow timers.
  for (const deadline = Date.now() + 3000; purges < 2 && Date.now() < deadline;) await sleep(10)
  assert.ok(purges >= 2, 'the timer purges expired tabs without any request')
  assert.ok(kept.includes('peak.site=0'))

  // A solo report counts as a start only when the counter accepted it.
  const report = (status, kind) => live.reported({ headers: { 'x-race': kind } }, { statusCode: status })
  report(204, 'solo')
  report(503, 'solo')
  report(204, 'practice')
  report(400, 'solo')
  live.started('online')
  const stats = {
    since: clock.t - 1000,
    series: (metrics) => Object.fromEntries(metrics.map((m) => [m, []])),
  }
  const data = panel.data({ stats, now: clock.t })
  assert.deepEqual(data.recent, { solo: 1, online: 1 })
  assert.deepEqual(Object.keys(data).sort(), [
    'connected',
    'drivers',
    'held',
    'now',
    'people',
    'recent',
    'recentMinutes',
    'rooms',
    'series',
    'since',
    'site',
    'started',
    'window',
  ])
  assert.deepEqual(Object.keys(data.series), ['races.solo', 'races.online', 'peak.connections', 'peak.site'])
  assert.equal(panel.data({ stats: { since: null, series: () => null }, now: clock.t }).series, null)

  const broken = trackLive({
    wss: {
      get clients() {
        throw Error('boom')
      },
    },
    rooms: new Map(),
    register() {},
    sample: 60000,
  })
  t.after(broken.stop)
  assert.doesNotThrow(() => broken.connected())
  assert.doesNotThrow(() => broken.reported(null, null))
})

// ---- The real server, its sockets and the signed-in admin API ----

function harness(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-live-server-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: PASSWORD }
  delete env.RAILWAY_ENVIRONMENT_ID
  delete env.RAILWAY_LOGS_TOKEN
  let child, addr, cookie
  const sockets = []
  async function stop() {
    for (const ws of sockets) ws.terminate()
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const h = {
    dir,
    stop,
    get addr() {
      return addr
    },
    async start() {
      child = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
      const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
      addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
      const login = await fetch(`http://${addr}/admin/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'password=' + encodeURIComponent(PASSWORD),
      })
      assert.equal(login.status, 303)
      cookie = login.headers.get('set-cookie').split(';')[0]
    },
    raw: [],
    async live() {
      const response = await fetch(`http://${addr}/admin/api/panels/live`, { headers: { Cookie: cookie } })
      assert.equal(response.status, 200)
      const text = await response.text()
      h.raw.push(text)
      return JSON.parse(text).data
    },
    // Polls until `check` passes: a socket's close reaches the server shortly after the client's.
    async until(check, label) {
      const deadline = Date.now() + 4000
      for (;;) {
        const data = await h.live()
        try {
          check(data)
          return data
        } catch (error) {
          if (Date.now() > deadline) throw Object.assign(error, { message: `${label}: ${error.message}` })
        }
        await sleep(40)
      }
    },
    async client() {
      const ws = new WebSocket(`ws://${addr}/race`)
      sockets.push(ws)
      const queue = []
      ws.on('message', (raw) => queue.push(JSON.parse(raw)))
      await once(ws, 'open', { signal: AbortSignal.timeout(2000) })
      return {
        send: (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields })),
        async next(type) {
          for (;;) {
            if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(2000) })
            const m = queue.shift()
            if (m.type === type) return m
          }
        },
        async leave(drop = false) {
          const closed = once(ws, 'close')
          if (drop) ws.terminate()
          else ws.close(1000)
          await closed
        },
      }
    },
    async here(headers, init = {}) {
      return fetch(`http://${addr}/api/here`, { method: 'POST', headers, ...init })
    },
  }
  return h
}

const shape = (d) => ({
  connected: d.connected,
  drivers: d.drivers,
  rooms: d.rooms,
  people: d.people,
  held: d.held,
})
const peakToday = (d, metric) => Math.max(0, ...(d.series?.[metric] ?? []).map(([, v]) => v))

test(
  'the live panel follows real rooms: create, join, start, drop, reconnect and leave',
  { timeout: 20000 },
  async (t) => {
    const h = harness(t)
    await h.start()
    assert.deepEqual(shape(await h.live()), zero)

    const host = await h.client()
    const name = 'Harbor Finch'
    host.send('create', { reconnect: true, name })
    const { code, you, returnKey, players } = await host.next('lobby')
    assert.equal(players[0].name, name)
    await h.until(
      (d) =>
        assert.deepEqual(shape(d), {
          connected: 1,
          drivers: 0,
          rooms: { lobby: 1, racing: 0, results: 0 },
          people: { lobby: 1, racing: 0, results: 0 },
          held: 0,
        }),
      'create',
    )

    const guest = await h.client()
    guest.send('join', { code, reconnect: true })
    const joined = await guest.next('lobby')
    await host.next('lobby')
    await h.until((d) => assert.deepEqual(d.people, { lobby: 2, racing: 0, results: 0 }), 'join')

    const waiting = await h.client()
    waiting.send('create')
    const other = await waiting.next('lobby')

    host.send('start')
    await host.next('race')
    await h.until(
      (d) =>
        assert.deepEqual(shape(d), {
          connected: 3,
          drivers: 2,
          rooms: { lobby: 1, racing: 1, results: 0 },
          people: { lobby: 1, racing: 2, results: 0 },
          held: 0,
        }),
      'start',
    )

    // A dropped connection keeps the seat for a reconnect.
    await guest.leave(true)
    await h.until(
      (d) => assert.deepEqual([d.connected, d.people.racing, d.rooms.racing, d.held], [2, 1, 1, 1]),
      'drop',
    )
    const back = await h.client()
    back.send('resume', { code, returnKey: joined.returnKey })
    await back.next('race')
    await h.until((d) => assert.deepEqual([d.connected, d.people.racing, d.held], [3, 2, 0]), 'reconnect')

    // Leaving on purpose gives the seat up.
    await back.leave()
    await h.until((d) => assert.deepEqual([d.connected, d.people.racing, d.held], [2, 1, 0]), 'leave')
    await host.leave()
    await waiting.leave()
    const end = await h.until((d) => assert.deepEqual(shape(d), zero), 'everyone left')
    assert.equal(peakToday(end, 'peak.connections'), 3, 'the peak keeps the high')
    assert.equal(end.recent.online, 1, 'one online start')

    // Totals only: nothing names a room, a player or a reconnect ticket.
    for (const text of h.raw)
      for (const secret of [
        code,
        other.code,
        you,
        returnKey,
        joined.you,
        joined.returnKey,
        name,
        '127.0.0.1',
      ])
        assert.ok(!text.includes(secret), `the panel leaked ${secret}`)
  },
)

test('today’s peak survives a server restart while the live counts reset', { timeout: 20000 }, async (t) => {
  const h = harness(t)
  await h.start()
  for (let i = 0; i < 3; i++) await h.client()
  let d = await h.until((x) => assert.equal(x.connected, 3), 'three connected')
  assert.equal(peakToday(d, 'peak.connections'), 3)
  await h.stop()
  await h.start()
  d = await h.live()
  assert.equal(d.connected, 0)
  assert.equal(peakToday(d, 'peak.connections'), 3, 'the stored peak survived')
  await h.client()
  d = await h.until((x) => assert.equal(x.connected, 1), 'one connected')
  assert.equal(peakToday(d, 'peak.connections'), 3, 'a lower count never replaces it')
})

test('presence beats: private, same-site, tiny and forgotten', { timeout: 20000 }, async (t) => {
  const h = harness(t)
  await h.start()
  const solo = 'f00d'.repeat(8)
  const online = '0123456789abcdef'.repeat(2)
  const ok = { 'Sec-Fetch-Site': 'same-origin' }
  let response = await h.here({ ...ok, 'X-Tab': solo, 'X-Here': 'solo' })
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await h.here({ 'X-Tab': online, 'X-Here': 'online' })).status, 204, 'no fetch metadata')
  assert.equal((await h.here({ ...ok, 'X-Tab': solo, 'X-Here': 'solo' })).status, 204, 'a repeat beat')
  let d = await h.live()
  assert.deepEqual(d.site, { total: 2, solo: 1, online: 1 })
  assert.equal(peakToday(d, 'peak.site'), 2)

  const refused = [
    [{ Origin: 'https://other.invalid', 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, {}, 403],
    [{ 'Sec-Fetch-Site': 'cross-site', 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, {}, 403],
    [{ 'Sec-Fetch-Site': 'same-site', 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, {}, 403],
    [{ 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, { body: 'x' }, 413],
    [{ 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, { body: 'x'.repeat(200000) }, 413],
    [{ 'X-Tab': 'c'.repeat(33), 'X-Here': 'solo' }, {}, 400],
    [{ 'X-Tab': 'c'.repeat(4096), 'X-Here': 'solo' }, {}, 400],
    [{ 'X-Tab': 'C'.repeat(32), 'X-Here': 'solo' }, {}, 400],
    [{ 'X-Here': 'solo' }, {}, 400],
    [{ 'X-Tab': 'c'.repeat(32), 'X-Here': 'menu' }, {}, 400],
    [{ 'X-Tab': 'c'.repeat(32) }, {}, 400],
    [{ 'X-Tab': 'c'.repeat(32), 'X-Here': 'solo' }, { method: 'GET' }, 405],
  ]
  for (const [headers, init, status] of refused)
    assert.equal(
      (await h.here(headers, init)).status,
      status,
      JSON.stringify([headers, status]).slice(0, 120),
    )
  assert.deepEqual((await h.live()).site, { total: 2, solo: 1, online: 1 }, 'refused beats count for nothing')

  assert.equal((await h.here({ ...ok, 'X-Tab': online, 'X-Here': 'gone' })).status, 204)
  d = await h.live()
  assert.deepEqual(d.site, { total: 1, solo: 1, online: 0 })
  assert.equal(peakToday(d, 'peak.site'), 2, 'the peak keeps the high')

  // Nothing about a tab reaches the panel or the disk: only totals and peak rows.
  for (const text of h.raw) assert.ok(!text.includes(solo) && !text.includes(online))
  await h.stop()
  for (const name of readdirSync(h.dir)) {
    const bytes = readFileSync(join(h.dir, name)).toString('latin1')
    assert.ok(!bytes.includes(solo) && !bytes.includes(online), `${name} holds a tab value`)
  }
  const db = new DatabaseSync(join(h.dir, 'players.sqlite'), { readOnly: true })
  const metrics = db
    .prepare('SELECT DISTINCT metric FROM stats_slots ORDER BY metric')
    .all()
    .map((r) => r.metric)
  db.close()
  assert.deepEqual(metrics, ['peak.site'])
})
