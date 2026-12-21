// The browser side of the leaderboard, with storage and the network faked.
// It must never loop on failures and only ever send a driver's own laps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lapReporter, lapTracker } from '../../src/net/leaderboard.js'
import { weekStart } from '../../src/net/leaderboard-week.js'
import { rankPanel } from '../../src/ui/leaderboard-panel.js'
import { raceView } from '../../src/net/prediction.js'
import { LENGTH } from '../../src/circuit/track.js'
import { DT, play, race } from '../../src/race/race.js'
import { LINEUP_SECONDS, ROLL_SECONDS } from '../../src/race/qualifying.js'
import { entry } from '../../src/race/roster.js'

function storage({ blocked = false } = {}) {
  const map = new Map([['rgp1-name', 'Driver']])
  const guard = () => {
    if (blocked) throw new DOMException('Storage disabled', 'SecurityError')
  }
  globalThis.localStorage = {
    getItem: (key) => (guard(), map.has(key) ? map.get(key) : null),
    setItem: (key, value) => (guard(), map.set(key, String(value))),
    removeItem: (key) => (guard(), map.delete(key)),
  }
  return map
}
function network(reply) {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const call = { url, init, body: init.body && JSON.parse(init.body) }
    calls.push(call)
    const { status, json } = await reply(call, calls.length)
    return { status, json: async () => json }
  }
  return calls
}
const settle = () => new Promise((done) => setTimeout(done, 5))
const accepted = (body) => ({
  status: 200,
  json: {
    board: body.board,
    best: body.ms,
    improved: true,
    rank: 3,
    week: { best: body.ms, improved: true, rank: 1 },
  },
})
const tags = { manual: true, input: 'touch' }

test('only new valid human laps and one clean qualifying time are reported per session', () => {
  const tracker = lapTracker()
  const state = { phase: 'race' }
  const car = { best: 119, validLap: { number: 1, time: 119 } }
  tracker.bind(car)
  assert.equal(tracker.take(state, car), undefined, 'set before the driver took the seat')
  assert.equal(tracker.take(state, { best: 0 }), undefined)
  car.validLap = { number: 2, time: 119 }
  assert.equal(tracker.take(state, { ...car, bot: true }), undefined, 'a computer substitute')
  assert.equal(tracker.take(state, car), 119, 'an equal lap is still a new finish')
  assert.equal(tracker.take(state, structuredClone(car)), undefined, 'repeated snapshot')
  assert.equal(tracker.take(null, car), undefined)
  const qualifying = { phase: 'qualifying' }
  const lap = { finish: 130, last: 118.25 }
  assert.equal(tracker.take(qualifying, { ...lap, invalid: true }), undefined)
  assert.equal(tracker.take(qualifying, { last: 60 }), undefined, 'still on the lap')
  assert.equal(tracker.take(qualifying, lap), 118.25)
  const grid = { qualifying: { time: 118.25, invalid: false } }
  tracker.bind(grid)
  assert.equal(tracker.take({ phase: 'lineup' }, grid), undefined, 'already seen before lineup')
  assert.equal(lapTracker().take({ phase: 'lineup' }, grid), 118.25, 'first seen at lineup')
  assert.equal(lapTracker().take(state, { qualifying: { time: 118, invalid: true } }), undefined)
})

// Run the real timing-line step. The test clock controls the elapsed time
// between crossings so we can also cross a UTC week without waiting for it.
function cross(state, seconds) {
  const car = state.cars[0]
  state.tick = Math.round((car.split + seconds) / DT)
  Object.assign(car, { s: car.lap * LENGTH - 0.0001, v: 40, d: 0 })
  play(state, {})
  assert.equal(Math.round(car.last * 1000), seconds * 1000)
}

function onLap(laps) {
  const state = race([entry('you', { manual: true }), entry('guest', { driver: 2 })], laps)
  Object.assign(state.cars[0], { lap: 1, start: 'away' })
  return state
}

test('a clean human finish first seen on resume is offered once, even on the final packet', async () => {
  const state = onLap(1)
  const before = raceView(state)
  cross(state, 119)
  assert.ok(state.cars[0].finish && !state.done)
  const crossing = raceView(state)
  // Let the remaining driver's finish window expire.
  state.tick += 75 / DT
  play(state, {})
  assert.ok(state.done)
  const final = raceView(state)

  for (const first of [crossing, final]) {
    const map = storage()
    const calls = network(({ body }) => accepted(body))
    const reports = lapReporter()
    const tracker = lapTracker()
    tracker.bind(before.cars[0])
    map.set('rgp1-name', 'Returning Driver')
    // As in receivePacket, bind the replacement view before reading the lap.
    const resumed = raceView(first, before)
    const me = resumed.cars[0]
    tracker.bind(me)
    const lap = tracker.take(resumed, me)
    assert.equal(lap, me.validLap.time, 'the rebind must not consume the crossing')
    reports.offer(resumed.difficulty, lap, { manual: me.manual, input: 'touch' })
    assert.equal(tracker.take(first, first.cars[0]), undefined, 'repeated snapshot')
    tracker.bind(final.cars[0])
    assert.equal(tracker.take(final, final.cars[0]), undefined, 'already seen before rebind')
    await settle()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.ms, 119000)
    assert.equal(calls[0].body.nickname, 'Returning Driver')
  }
})

test('a different seat and a new round with the same seat both ignore pre-existing laps', () => {
  const state = onLap(3)
  const car = state.cars[0]
  const tracker = lapTracker()
  tracker.bind(state.cars[1])
  cross(state, 119)
  for (const session of [tracker, lapTracker()]) {
    session.bind(car)
    assert.equal(session.take(state, car), undefined)
  }
  cross(state, 118)
  assert.equal(tracker.take(state, car), car.validLap.time, 'ordinary connected lap')
  cross(state, 120)
  tracker.bind(car)
  assert.equal(tracker.take(state, car), car.validLap.time, 'a later lap first seen on resume')

  const rematch = onLap(1)
  const fresh = lapTracker()
  fresh.bind(rematch.cars[0])
  cross(rematch, 120)
  assert.equal(fresh.take(rematch, rematch.cars[0]), rematch.cars[0].validLap.time)
})

test('invalid and substitute finishes on resume cannot replay a previous human lap', () => {
  const state = onLap(3)
  const car = state.cars[0]
  const tracker = lapTracker()
  tracker.bind(car)
  cross(state, 119)
  assert.equal(tracker.take(state, car), car.validLap.time)
  car.invalid = true
  cross(state, 118)
  tracker.bind(car)
  assert.equal(tracker.take(state, car), undefined)
  car.bot = true
  cross(state, 117)
  assert.ok(car.finish)
  car.bot = false
  tracker.bind(car)
  assert.equal(tracker.take(state, car), undefined)
})

test('a qualifying lap first seen on the rebuilt grid counts once and leaves race lap one eligible', () => {
  const state = race([entry('you')], 1, { qualifying: true })
  const tracker = lapTracker()
  tracker.bind(state.cars[0])
  for (let tick = 0; tick < ROLL_SECONDS / DT; tick++) play(state, {})
  cross(state, 118)
  assert.equal(state.phase, 'lineup')
  const car = state.cars[0]
  tracker.bind(car)
  assert.equal(tracker.take(state, car), 118)
  for (let tick = 0; tick < LINEUP_SECONDS / DT; tick++) play(state, {})
  assert.equal(state.phase, 'race')
  tracker.bind(car)
  assert.equal(tracker.take(state, car), undefined)
  Object.assign(car, { lap: 1, start: 'away' })
  cross(state, 120)
  tracker.bind(car)
  assert.equal(tracker.take(state, car), car.validLap.time)
  assert.equal(tracker.take(state, car), undefined)
})

test('an uninterrupted practice session ranks a slower valid Monday lap after a faster Sunday lap', async () => {
  storage()
  let now = Date.UTC(2026, 11, 20, 23, 59)
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter(undefined, () => now)
  const tracker = lapTracker()
  const state = race([entry('you', {})], Infinity)
  const car = state.cars[0]
  car.lap = 1
  tracker.bind(car)
  cross(state, 118)
  reports.offer(state.difficulty, tracker.take(state, car), tags)
  await settle()
  now += 120000
  assert.equal(tracker.take(state, car), undefined, 'Sunday is not replayed')
  car.invalid = true
  cross(state, 117)
  assert.equal(tracker.take(state, car), undefined, 'invalid lap after the week changed')
  cross(state, 119)
  reports.offer(state.difficulty, tracker.take(state, car), tags)
  await settle()
  assert.equal(Math.round(car.best * 1000), 118000)
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [118000, 119000],
  )
})

test('a substitute’s faster lap does not suppress the returning driver’s finish', async () => {
  storage()
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  const tracker = lapTracker()
  const state = race([entry('you', {}), entry('guest', { driver: 2 })], 2)
  const car = state.cars[0]
  Object.assign(car, { bot: true, lap: 1, start: 'away' })
  cross(state, 114)
  assert.equal(car.validLap, undefined)
  car.bot = false
  tracker.bind(car)
  assert.equal(tracker.take(state, car), undefined)
  cross(state, 120)
  assert.ok(car.finish)
  assert.equal(Math.round(car.best * 1000), 114000)
  reports.offer(state.difficulty, tracker.take(state, structuredClone(car)), tags)
  await settle()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [120000],
  )
})

test('a late rank is saved but never displayed in a subsequent race', async () => {
  storage()
  const gate = Promise.withResolvers()
  const calls = network(async ({ body }) => {
    await gate.promise
    return accepted(body)
  })
  const changes = []
  const reports = lapReporter((board) => changes.push(board))
  reports.offer('hard', 118, tags)
  assert.equal(reports.outcome('hard').state, 'sending')
  reports.begin()
  assert.equal(reports.outcome('hard'), null)
  gate.resolve()
  await settle()
  assert.equal(reports.outcome('hard'), null)
  assert.deepEqual(changes, ['hard'])
  await reports.retry()
  lapReporter().offer('hard', 119, tags)
  assert.equal(calls.length, 1, 'successful storage update survives the session change')
})

test('a faster lap queued in the next race still gets its own rank', async () => {
  storage()
  const gate = Promise.withResolvers()
  const calls = network(async ({ body }) => {
    await gate.promise
    return accepted(body)
  })
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  reports.begin()
  reports.offer('hard', 117, tags)
  gate.resolve()
  await settle()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [118000, 117000],
  )
  assert.equal(reports.outcome('hard').ms, 117000)
  assert.equal(reports.outcome('hard').state, 'ranked')
})

test('two open tabs preserve the fastest pending lap per board for the next visit', async () => {
  const map = storage()
  map.delete('rgp1-name')
  const calls = network(({ body }) => accepted(body))
  const first = lapReporter()
  const second = lapReporter()
  first.offer('hard', 118, tags)
  second.offer('intermediate', 121, tags)
  second.offer('hard', 119, tags)
  assert.equal(calls.length, 0)
  map.set('rgp1-name', 'Returned')
  await lapReporter().retry()
  await first.retry()
  await second.retry()
  assert.deepEqual(calls.map(({ body }) => [body.board, body.ms]).sort(), [
    ['hard', 118000],
    ['intermediate', 121000],
  ])
})

test('a late response from one tab cannot clear a faster lap waiting in another', async () => {
  const map = storage()
  const gate = Promise.withResolvers()
  const calls = network(async ({ body }) => {
    await gate.promise
    return accepted(body)
  })
  const first = lapReporter()
  const second = lapReporter()
  first.offer('hard', 118, tags)
  map.delete('rgp1-name')
  second.offer('hard', 117, tags)
  gate.resolve()
  await settle()
  assert.equal(calls.length, 1)
  map.set('rgp1-name', 'Returned')
  await lapReporter().retry()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [118000, 117000],
  )
})

test('the per-board cache carries over bests and waiting laps from the first release', async () => {
  const map = storage()
  const calls = network(({ body }) => accepted(body))
  const week = weekStart(Date.now())
  map.set('rgp1-board-weekly', JSON.stringify({ hard: { week, ms: 118000 } }))
  map.set(
    'rgp1-board-pending',
    JSON.stringify({
      intermediate: { week, ms: 121000, input: 'touch', gearbox: 'manual' },
      beginner: { week: week - 604800000, ms: 129000, input: 'touch', gearbox: 'manual' },
    }),
  )
  const reports = lapReporter()
  reports.offer('hard', 119, tags)
  await reports.retry()
  await lapReporter().retry()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [121000],
  )
})

test('a new best is sent once, in whole milliseconds, with a private token', async () => {
  const map = storage()
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118.23456, tags)
  // Every frame offers the same lap again while the request is in flight.
  for (let i = 0; i < 50; i++) reports.offer('hard', 118.23456, tags)
  await settle()
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url, '/api/leaderboard/laps')
  assert.deepEqual(call.body, {
    board: 'hard',
    circuitId: 'sepang',
    ms: 118235,
    gearbox: 'manual',
    input: 'touch',
    invalid: false,
    nickname: 'Driver',
  })
  assert.match(call.init.headers['X-Leaderboard-Token'], /^[0-9a-f]{32}$/)
  assert.equal(call.init.headers['X-Leaderboard-Token'], map.get('rgp1-leaderboard-token'))
  assert.equal(call.init.credentials, 'omit')
  assert.equal(call.init.referrerPolicy, 'no-referrer')
  assert.equal(reports.outcome('hard').state, 'ranked')
  // Slower or equal laps are never sent. A faster one is.
  reports.offer('hard', 118.5, tags)
  reports.offer('hard', 118.235, tags)
  await settle()
  assert.equal(calls.length, 1)
  reports.offer('hard', 117.9, tags)
  reports.offer('beginner', 125, tags)
  await settle()
  assert.deepEqual(
    calls.slice(1).map((c) => [c.body.board, c.body.ms]),
    [
      ['hard', 117900],
      ['beginner', 125000],
    ],
  )
  // A new tab remembers the best and sends nothing for the same lap.
  const again = lapReporter()
  again.offer('hard', 117.9, tags)
  await settle()
  assert.equal(calls.length, 3)
})

test('a refused name is never resubmitted in a loop or cleared from Garage', async () => {
  const map = storage()
  const calls = network(() => ({ status: 422, json: { error: 'nickname' } }))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  await settle()
  assert.equal(calls.length, 1)
  assert.equal(map.get('rgp1-name'), 'Driver')
  assert.equal(reports.outcome('hard').state, 'needs-name')
})

test('a fresh UTC week accepts a slower best, never replaying a pending lap from Sunday', async () => {
  storage()
  let now = Date.UTC(2026, 11, 20, 23, 59, 59, 999)
  const calls = network(({ body }) => (body.board === 'hard' ? accepted(body) : { status: 503 }))
  const reports = lapReporter(undefined, () => now)
  reports.offer('hard', 118, tags)
  reports.offer('beginner', 124, tags)
  await settle()
  reports.offer('hard', 119, tags)
  assert.equal(calls.length, 2)
  now++
  await reports.retry()
  assert.equal(calls.length, 2)
  reports.offer('hard', 119, tags)
  reports.offer('beginner', 125, tags)
  await settle()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [118000, 124000, 119000, 125000],
  )
})

test('a refused lap is never sent again', async () => {
  storage()
  const calls = network(() => ({ status: 422, json: { error: 'too-fast' } }))
  const reports = lapReporter()
  reports.offer('intermediate', 90, tags)
  await settle()
  for (let i = 0; i < 100; i++) reports.offer('intermediate', 90, tags)
  reports.retry()
  await settle()
  assert.equal(calls.length, 1)
  assert.deepEqual(reports.outcome('intermediate'), { state: 'rejected', ms: 90000, error: 'too-fast' })
})

test('an unavailable server never causes a retry loop', async () => {
  storage()
  let up = false
  const calls = network(({ body }) => {
    if (!up) throw new TypeError('Failed to fetch')
    return accepted(body)
  })
  const changes = []
  const reports = lapReporter((board) => changes.push(board))
  reports.offer('beginner', 124.5, tags)
  await settle()
  assert.equal(reports.outcome('beginner').state, 'offline')
  for (let i = 0; i < 100; i++) reports.offer('beginner', 124.5, tags)
  await new Promise((done) => setTimeout(done, 50))
  assert.equal(calls.length, 1, 'no timer or per-frame retries')
  // A 503 is the same. Only an explicit retry sends the waiting lap again.
  up = true
  reports.retry()
  await settle()
  assert.equal(calls.length, 2)
  assert.equal(reports.outcome('beginner').state, 'ranked')
  assert.ok(changes.length <= 4, 'one sending and one result per attempt')
  // The waiting lap survived in storage between the two attempts.
  reports.retry()
  await settle()
  assert.equal(calls.length, 2, 'nothing left to send')
})

test('with storage blocked nothing is sent and no identity is minted', async () => {
  storage({ blocked: true })
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  for (let i = 0; i < 20; i++) reports.offer('hard', 118, tags)
  await settle()
  assert.equal(calls.length, 0)
  assert.equal(reports.outcome('hard').state, 'storage')
})

test('an unnamed lap stays local until the shared prompt saves a name, then Garage changes travel with laps', async () => {
  const map = storage()
  map.delete('rgp1-name')
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  assert.equal(reports.outcome('hard').state, 'needs-name')
  assert.equal(calls.length, 0)
  map.set('rgp1-name', 'Alonso')
  await reports.retry()
  assert.equal(reports.outcome('hard').state, 'ranked')
  assert.equal(calls[0].body.nickname, 'Alonso')
  reports.begin()
  assert.equal(reports.outcome('hard'), null)
  map.set('rgp1-name', 'New Name')
  reports.offer('hard', 117, tags)
  await settle()
  assert.equal(calls[1].body.nickname, 'New Name')
  assert.equal(calls.length, 2)
})

test('a retry waits for a publishable name and picks up a later rename from another tab', async () => {
  const map = storage()
  const calls = network(({ body }, n) => (n === 1 ? { status: 503 } : accepted(body)))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  await settle()
  assert.equal(reports.outcome('hard').state, 'offline')
  // The shared name module may return null until a new name is confirmed.
  // Never reuse the name from the failed request.
  map.delete('rgp1-name')
  await reports.retry()
  assert.equal(reports.outcome('hard').state, 'needs-name')
  assert.equal(calls.length, 1)
  map.set('rgp1-name', 'Renamed Driver')
  await reports.retry()
  assert.equal(reports.outcome('hard').state, 'ranked')
  assert.deepEqual(
    calls.map(({ body }) => [body.nickname, body.ms]),
    [
      ['Driver', 118000],
      ['Renamed Driver', 118000],
    ],
  )
})

test('reading a board never creates a token and fails quietly', async () => {
  const map = storage()
  let status = 503
  const calls = network(() => ({
    status,
    json: status === 200 ? { entries: [], total: 0, nickname: null } : {},
  }))
  const reports = lapReporter()
  assert.equal(await reports.board('hard', 'all'), null)
  assert.equal(map.has('rgp1-leaderboard-token'), false)
  assert.equal(calls[0].init.headers['X-Leaderboard-Token'], undefined)
  status = 200
  assert.deepEqual(await reports.board('hard', 'week'), { entries: [], total: 0, nickname: null })
  globalThis.fetch = async () => {
    throw new TypeError('offline')
  }
  assert.equal(await reports.board('hard', 'all'), null)
})

test('a slower rematch explains the weekly best without resubmitting', async () => {
  storage()
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('beginner', 128, tags)
  await settle()
  reports.begin()
  reports.offer('beginner', 129, tags)
  assert.deepEqual(reports.outcome('beginner'), { state: 'unchanged', ms: 128000 })
  assert.match(rankPanel(reports.outcome('beginner'), 'beginner'), /Beginner best this week.*2:08\.000/)
  assert.equal(calls.length, 1)
  reports.offer('beginner', 127, tags)
  await settle()
  reports.offer('beginner', 129, tags)
  assert.equal(reports.outcome('beginner').state, 'ranked', 'keep the result of this race')
  assert.equal(calls.length, 2)
})

test('an earlier pending best still offers a way to rank it after a slower lap', async () => {
  const map = storage()
  map.delete('rgp1-name')
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('beginner', 128, tags)
  reports.begin()
  reports.offer('beginner', 129, tags)
  assert.deepEqual(reports.outcome('beginner'), { state: 'needs-name', ms: 128000 })
  map.set('rgp1-name', 'Test Driver')
  const fresh = lapReporter()
  fresh.offer('beginner', 128, tags)
  assert.deepEqual(fresh.outcome('beginner'), { state: 'pending', ms: 128000 })
  assert.match(rankPanel(fresh.outcome('beginner'), 'beginner'), /2:08\.000.*board-retry/)
  assert.equal(calls.length, 0)
  await fresh.retry()
  assert.deepEqual(
    calls.map(({ body }) => [body.nickname, body.ms]),
    [['Test Driver', 128000]],
  )
  assert.equal(fresh.outcome('beginner').state, 'ranked')
})

test('only results without a qualifying or race marker need valid-lap guidance', () => {
  const panel = (car) => rankPanel(null, 'hard', car)
  assert.equal(panel(), '', 'pause is not a classification')
  assert.equal(panel({ validLap: { number: 2, time: 118 } }), '')
  assert.equal(panel({ qualifying: { time: 120, invalid: false } }), '')
  const substitute = { best: 118, last: 118, resultBot: true }
  assert.match(panel(substitute), /No valid lap.*Hard.*track limits.*Recover/)
  assert.doesNotMatch(panel(substitute), /1:58|board-retry/)
})

test('retry removes a stale action after Monday expiry or submission in another tab', async () => {
  for (const expired of [true, false]) {
    const map = storage()
    let now = Date.UTC(2026, 11, 20, 23, 59, 59, 999)
    const calls = network(({ body }) => accepted(body))
    const changes = []
    const reports = lapReporter(
      (board) => changes.push(board),
      () => now,
    )
    map.delete('rgp1-name')
    reports.offer('beginner', 128, tags)
    map.set('rgp1-name', 'Test Driver')
    reports.begin()
    reports.offer('beginner', 129, tags)
    assert.equal(reports.outcome('beginner').state, 'pending')
    if (expired) now++
    else await lapReporter(undefined, () => now).retry()
    changes.length = 0
    await reports.retry()
    assert.deepEqual(changes, ['beginner'], 'refresh the panel that showed Try again')
    assert.equal(calls.length, expired ? 0 : 1)
    const panel = rankPanel(reports.outcome('beginner'), 'beginner')
    assert.match(panel, /no pending lap/i)
    assert.doesNotMatch(panel, /board-retry/)
  }
})
