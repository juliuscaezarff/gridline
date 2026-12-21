import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import {
  fixture,
  seed,
  now as clock,
  midnight as launchDay,
  since,
  trends,
} from '../support/traffic-history.js'
import { activityFor, historyFor } from '../../server/admin/traffic/archive.js'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isBot, reduce, routeOf, visitorKey, PROBES } from '../../server/admin/traffic/classify.js'
import { dayOf, percentile, startOf, summarize } from '../../server/admin/traffic/aggregate.js'
import { createTraffic } from '../../server/admin/traffic/index.js'
import { openHistory } from '../../server/admin/traffic/history.js'
import { createClient, RAILWAY_API } from '../../server/admin/traffic/railway.js'
import { dailyRows } from '../../server/admin/public/panels/traffic.js'
import { validZone } from '../../server/admin/zone.js'
import {
  address,
  assertPrivate,
  browser,
  dataFor,
  deployment,
  east,
  environment,
  ids,
  row,
  sample,
  token,
  west,
} from '../support/railway-traffic.js'

const day = 86400000
const midnight = Date.parse('2026-12-16T00:00:00+05:30')
const at = midnight + 3600000
const zone = 'Asia/Kolkata'
const view = { timeZone: zone }
const key = visitorKey()
function setup(options = {}) {
  const f = {
    now: at,
    calls: [],
    output: [],
    deployments: [deployment('d', at - 9 * day)],
    logs: { d: sample(midnight) },
  }
  f.service = createTraffic({
    now: () => f.now,
    token,
    env: environment,
    log: (...args) => f.output.push(args.join(' ')),
    async fetch(url, init) {
      assert.equal(url, RAILWAY_API)
      const { query, variables } = JSON.parse(init.body)
      const op = /query Traffic(\w+)/.exec(query)[1]
      f.calls.push({
        op,
        variables,
        project: init.headers['Project-Access-Token'] === token,
        bearer: init.headers.Authorization === 'Bearer ' + token,
      })
      const custom = await f.respond?.(op, variables, init)
      return custom ?? Response.json({ data: dataFor(query, variables, f.deployments, f.logs) })
    },
    ...options,
  })
  f.snapshot = () => f.service.snapshot(view)
  return f
}

test('only successful public page GETs from browsers count, including in-app browsers', () => {
  for (const ua of [
    browser,
    browser + ' TwitterAndroid/1',
    browser + ' Cubot',
    'Mozilla/5.0 Gecko/1 Firefox/2',
  ])
    assert.equal(isBot(ua), false)
  for (const ua of [
    '',
    'curl',
    'node',
    browser + ' HeadlessChrome',
    browser + ' Googlebot',
    browser + ' Railway-Healthcheck',
    browser + ' Preview',
  ])
    assert.equal(isBot(ua), true)
  for (const fields of [
    { path: '/admin' },
    { path: '/health' },
    { method: 'HEAD' },
    { method: 'POST' },
    { httpStatus: 500 },
    { path: '/robots.txt' },
  ])
    assert.equal(reduce(row(1, at, fields), key).visit, false)
  assert.equal(routeOf('/index.html?room=x'), '/')
  for (const path of ['/leaderboard', '/leaderboard.html?board=hard']) {
    assert.equal(routeOf(path), '/leaderboard')
    assert.ok(reduce(row(1, at, { path }), key).visit)
  }
  for (const path of ['/api/leaderboard', '/api/leaderboard/laps', '/api/here', '/api/visit']) {
    assert.equal(routeOf(path), path)
    assert.equal(reduce(row(1, at, { path }), key).visit, false)
  }
  assert.equal(routeOf('/admin/api/panels/totals'), '/admin')
  assert.equal(routeOf('/mark.svg?x'), '/mark.svg')
  assert.equal(routeOf('/assets/index-ABCDEFGH.js', new Set(['/assets/index.js'])), '/assets/index.js')
  for (const path of ['/something', '/private.html', '/assets/unknown-12345678.js', '/assets/not-real.jpg'])
    assert.equal(routeOf(path), PROBES)
  const item = reduce(row(1, at), key)
  assertPrivate(assert, JSON.stringify(item))
  assert.notEqual(item.visitor, visitorKey()(address(1)))
  assert.equal(reduce(row(1, at, { srcIp: '' }), key).visitor, null)
})

test('nearest ranks, separate errors, unique addresses, local days and websocket exclusions', () => {
  assert.equal(percentile([], 95), null)
  assert.equal(
    percentile(
      Array.from({ length: 20 }, (_, i) => i + 1),
      95,
    ),
    19,
  )
  const s = summarize(
    sample(midnight).map((r) => reduce(r, key)),
    { ...view, now: at, completeFrom: at - 7 * day },
  )
  assert.deepEqual(
    s.days.slice(-2).map((d) => [d.day, d.visits, d.visitors, d.complete]),
    [
      ['2026-12-15', 2, 2, true],
      ['2026-12-16', 3, 2, false],
    ],
  )
  assert.deepEqual(s.today.regions, [
    { region: east, requests: 8, visits: 2 },
    { region: west, requests: 2, visits: 1 },
  ])
  assert.deepEqual(s.today.paths[0], { route: '/', requests: 4 })
  for (const [span, expected] of [
    [s.today, [10, 3, 2, 1, 2, 1, 1, 50, 90]],
    [s.week, [12, 5, 3, 1, 2, 1, 1, 60, 120]],
  ])
    assert.deepEqual(
      [
        span.requests,
        span.visits,
        span.visitors,
        span.serverErrors,
        span.clientErrors,
        span.appClientErrors,
        span.probes,
        span.p50,
        span.p95,
      ],
      expected,
    )
  assertPrivate(assert, JSON.stringify(s))
  assert.equal(validZone('../bad'), null)
  const nepal = dayOf('Asia/Kathmandu')
  assert.equal(startOf('2026-12-16', nepal), midnight - 15 * 60000)
  const ny = dayOf('America/New_York')
  assert.equal(startOf('2026-03-09', ny) - startOf('2026-03-08', ny), 23 * 3600000)
})

test('one refresh across concurrent viewers, pages, duplicate anchors, cache hits and timezones', async () => {
  const f = setup({ limits: { page: 4 } })
  const [a, b] = await Promise.all([f.snapshot(), f.snapshot()])
  assert.equal(a.status, 'ok')
  assert.equal(a.week.requests, 12)
  assert.deepEqual(b, a)
  assert.equal(f.calls[0].op, 'ProjectToken')
  assert.ok(f.calls.every((c) => c.project && !c.bearer))
  assert.deepEqual(f.calls[1].variables.input, ids)
  assert.ok(f.calls.filter((c) => c.op === 'HttpLogs').length > 2)
  assert.ok(f.calls[3].variables.anchorDate.endsWith('123456Z'))
  const n = f.calls.length
  f.now += 299999
  assert.equal((await f.service.snapshot({ timeZone: 'UTC' })).today.requests, 13 - 1)
  assert.equal((await f.snapshot()).week.requests, 12)
  assert.equal(f.calls.length, n)
  f.now += 1
  f.logs.d.push(row(14, f.now - 1))
  assert.equal((await f.snapshot()).week.requests, 13)
  assert.equal(f.calls.length, n + 2)
})

test('project detection falls back to Bearer only on rejection and respects environment scope', async () => {
  const f = setup()
  f.respond = (op) =>
    op === 'ProjectToken' ? Response.json({ errors: [{ message: 'Unauthorized ' + token }] }) : null
  assert.equal((await f.snapshot()).status, 'ok')
  assert.ok(f.calls.slice(1).every((c) => c.bearer && !c.project))
  const bad = setup()
  bad.respond = () => Response.json({ data: { projectToken: { projectId: 'other', environmentId: 'prod' } } })
  assert.equal((await bad.snapshot()).error.code, 'wrong-environment')
  assert.equal(bad.calls.length, 1)
  const missing = setup({ token: undefined })
  assert.equal((await missing.snapshot()).status, 'setup')
  assert.equal(missing.calls.length, 0)
})

test('failures after partial work keep the last successful counts, including across a local midnight', async () => {
  const f = setup({ limits: { page: 4 } })
  const good = await f.snapshot()
  f.now += day
  f.logs.d.push(...Array.from({ length: 6 }, (_, i) => row(20 + i, f.now - 10 + i)))
  let pages = 0
  f.respond = (op) =>
    op === 'HttpLogs' && ++pages === 2
      ? Response.json({ errors: [{ message: token + ' ' + browser }] })
      : null
  const bad = await f.snapshot()
  assert.equal(bad.status, 'error')
  assert.equal(bad.lastGood, good.lastGood)
  assert.deepEqual(bad.week, good.week)
  assert.equal(bad.days.at(-2).day, good.today.day)
  for (const previous of good.days.slice(1)) {
    const { partial, complete, ...counts } = previous
    const { partial: stale, complete: saved, ...retained } = bad.days.find((d) => d.day === counts.day)
    assert.deepEqual(retained, counts)
  }
  assert.equal(bad.today.requests, 0)
  assert.equal(bad.today.partial, true)
  assertPrivate(assert, JSON.stringify([bad, f.output]))
  f.now += 60001
  f.respond = null
  assert.equal((await f.snapshot()).today.requests, 6)
})

test('timeouts, refusals, throttling and failed bodies expose fixed messages and back off', async () => {
  const f = setup({ limits: { timeout: 50 } })
  const saved = await f.snapshot()
  for (const [code, fail] of [
    ['timeout', async (_op, _v, { signal }) => wait(500, null, { signal })],
    ['unauthorized', () => new Response(token, { status: 403 })],
    ['rate-limited', () => new Response(token, { status: 429, headers: { 'Retry-After': '120' } })],
    [
      'unavailable',
      () => {
        throw Error(token)
      },
    ],
    ['unavailable', () => new Response(token, { status: 503 })],
  ]) {
    f.respond = fail
    f.now += 300001
    const s = await f.snapshot()
    assert.equal(s.error.code, code)
    assert.equal(s.lastGood, saved.lastGood)
    assert.equal(s.status, 'error')
    const n = f.calls.length
    f.now += code === 'rate-limited' ? 119000 : 30000
    await f.snapshot()
    assert.equal(f.calls.length, n)
    assertPrivate(assert, JSON.stringify([s, f.output]))
  }
  const client = createClient({ token, ids, maxBytes: 2, fetch: async () => new Response(token) })
  await assert.rejects(client.httpLogs('id', {}), (e) => {
    assertPrivate(assert, e.stack)
    return e.code === 'bad-response'
  })
})

test('bounded refresh resumes older deployments without saving partial dates', async () => {
  const saved = []
  const f = setup({
    history: { save: (_, days) => saved.push(...days), load: () => [] },
    limits: { callsPerRefresh: 4 },
  })
  f.deployments = [deployment('d', midnight), deployment('old', midnight - 10 * day, midnight)]
  f.logs.old = f.logs.d.splice(0, 3)
  const first = await f.snapshot()
  assert.equal(first.partial, true)
  assert.equal(first.week.requests, 10)
  assert.equal(saved.length, 0)
  f.now += 31000
  const second = await f.snapshot()
  assert.equal(second.partial, false)
  assert.equal(second.week.requests, 12)
  assert.equal(saved.at(-1).visits, 2)
})

test('a hard row cap is visible and never turns an unfinished day into history', async () => {
  const f = setup({ limits: { maxRows: 4 } })
  const s = await f.snapshot()
  assert.ok(s.partial && s.truncated)
  assert.equal(s.week.requests, 4)
  assert.ok(!s.days.some((d) => d.complete))
})

test('saved daily counts survive a restart and a gap beyond log retention without any client fields', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'traffic-history-'))
  t.after(() => removeTempAfterTests(dir))
  const file = join(dir, 'players.sqlite')
  let clock = at
  const open = () => openHistory(file, { now: () => clock })
  let history = open()
  const f = setup({ history })
  const zoneId = (await f.snapshot()).zone
  assert.equal(history.load(zoneId, '2026-12-10', '2026-12-16').length, 6)
  assert.equal(await f.service.catchUp(), false)
  clock = f.now = at + day
  assert.equal(await f.service.catchUp(), true)
  history.close()
  assertPrivate(assert, readFileSync(file).toString())
  history = open()
  t.after(() => history.close())
  const again = setup({ history })
  again.now = clock = at + 10 * day
  again.respond = () => new Response(token, { status: 403 })
  const bad = await again.snapshot()
  assert.equal(bad.lastGood, at + day)
  again.respond = null
  again.now += 60001
  const s = await again.snapshot()
  const d = s.history.find((d) => d.day === '2026-12-16')
  assert.deepEqual(
    [d.visits, d.visitors, d.requests, d.serverErrors, d.clientErrors, d.p95],
    [3, 2, 10, 1, 2, 90],
  )
  assertPrivate(assert, JSON.stringify([s, bad]))
})

test('deployment lookup goes past a pre-window skipped build to the previous serving deployment', async () => {
  const f = setup()
  f.deployments = [
    deployment('d', midnight),
    ...Array.from({ length: 49 }, (_, i) => ({
      ...deployment('never' + i, midnight - (i === 48 ? 8 * day : i + 1)),
      status: 'SKIPPED',
    })),
    deployment('old', midnight - 10 * day, midnight),
  ]
  f.logs = { d: [row(1, midnight + 1)], old: [row(2, midnight - 1)] }
  const s = await f.snapshot()
  assert.equal(f.calls.filter((c) => c.op === 'Deployments').length, 2)
  assert.equal(s.week.requests, 2)
  assert.equal(s.days.at(-2).requests, 1)
  assert.equal(s.partial, false)
})

test('resuming a capped backfill preserves nanoseconds within a millisecond', async () => {
  const f = setup({ limits: { page: 2, callsPerRefresh: 4 } })
  f.logs.d = [1, 2, 3].map((n) =>
    row(n, midnight - 10, { timestamp: '2026-12-15T18:29:59.99000000' + n + 'Z' }),
  )
  const a = await f.snapshot()
  assert.equal(a.partial, true)
  assert.equal(a.days.at(-2).complete, false)
  f.now += 31000
  const b = await f.snapshot()
  assert.ok(f.calls.some((c) => c.variables.anchorDate === f.logs.d[1].timestamp))
  assert.equal(b.partial, false)
  assert.equal(b.days.at(-2).requests, 3)
  assert.equal(b.days.at(-2).complete, true)
})

test('an idle fifth timezone gets a fair turn even when four newer zones exist', async (t) => {
  const history = openHistory(':memory:')
  t.after(() => history.close())
  const zones = ['UTC', 'Europe/London', 'Asia/Tokyo', 'Asia/Singapore', 'Australia/Sydney']
  for (const [i, zone] of zones.entries()) history.save(zone, [{ day: '2026-12-01' }], at - day + i)
  const f = setup({ history })
  assert.ok(await f.service.catchUp())
  assert.equal(history.lastSaved('UTC'), at)
  f.now += 1800000
  assert.ok(await f.service.catchUp())
  for (const zone of zones) assert.ok(history.lastSaved(zone) >= at)
  assert.equal(await f.service.catchUp(), false)
})

test('complete saved days survive a partial live week, including nonempty partial dates', async (t) => {
  const history = openHistory(':memory:')
  t.after(() => history.close())
  const good = await setup({ history }).snapshot()
  for (const maxRows of [4, 11]) {
    const partial = await setup({ history, limits: { maxRows } }).snapshot()
    const yesterday = partial.days.at(-2)
    assert.equal(yesterday.partial, true)
    assert.equal(dailyRows(partial).get(yesterday.day).requests, 2)
    assert.equal(partial.history.find((d) => d.day === yesterday.day)?.requests, good.days.at(-2).requests)
  }
})

test('missing durations are skipped, ordinary HTTP errors on the race path are measured', () => {
  const rows = [
    { totalDuration: null },
    { totalDuration: 100 },
    { totalDuration: 400, path: '/race', httpStatus: 404 },
    { totalDuration: 10000, path: '/race', httpStatus: 101 },
    { totalDuration: 20000, path: '/race', httpStatus: 0 },
  ]
  const { today } = summarize(
    rows.map((fields, i) => reduce(row(i, at, fields), key)),
    { ...view, now: at, completeFrom: at - 7 * day },
  )
  assert.deepEqual([today.timed, today.p50, today.p95], [2, 100, 400])
})

test('a concurrent 429 wins over an earlier 503 and preserves the longest retry delay', async () => {
  const f = setup()
  f.deployments = ['d', 'b', 'c'].map((id) => deployment(id, midnight))
  f.respond = async (op, { deploymentId }) => {
    if (op !== 'HttpLogs') return
    if (deploymentId === 'd') return new Response(null, { status: 503 })
    await wait(deploymentId === 'b' ? 1 : 5)
    return new Response(null, {
      status: 429,
      headers: { 'Retry-After': deploymentId === 'b' ? '120' : '300' },
    })
  }
  const failed = await f.snapshot()
  assert.equal(failed.error.code, 'rate-limited')
  assert.equal(failed.error.retryAt, at + 300000)
  const before = f.calls.length
  f.now += 299999
  await f.snapshot()
  assert.equal(f.calls.length, before)
})

test('cached rows move to yesterday at local midnight without a second upstream call', async () => {
  const f = setup()
  f.now = midnight - 60000
  f.logs.d = [row(1, f.now - 1000)]
  const before = await f.snapshot()
  assert.equal(before.today.visits, 1)
  const n = f.calls.length
  f.now = midnight + 60000
  const after = await f.snapshot()
  assert.equal(after.today.day, '2026-12-16')
  assert.equal(after.today.visits, 0)
  assert.equal(after.days.at(-2).visits, 1)
  assert.equal(after.days.at(-2).complete, false)
  assert.equal(after.lastGood, before.lastGood)
  assert.equal(f.calls.length, n)
})

function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'traffic-archive-'))
  const file = join(dir, 'players.sqlite')
  seed(file)
  const history = openHistory(file, { log: () => {} })
  const db = new DatabaseSync(file)
  t.after(() => {
    history.close()
    db.close()
    removeTempAfterTests(dir)
  })
  return { dir, file, history, db }
}

const expected = [
  { day: '2026-04-01', reports: 2, partial: true },
  { day: '2026-04-02', reports: 0, partial: false },
  { day: '2026-04-03', reports: 1, partial: false },
  { day: '2026-04-04', reports: 3, partial: true },
]

test('cold timer resumes under budget, splits both cutoffs, and a new calendar survives expiry', async (t) => {
  const { dir, file, history, db } = database(t)
  const original = () =>
    ['race_notes', 'stats_notes', 'races'].map((table) => db.prepare('SELECT * FROM ' + table).all())
  const before = original()
  const f = setup({
    history,
    projectOnly: true,
    limits: { page: 4, callsPerRefresh: 4, partialTtl: 0, callsPerSecond: 100 },
  })
  Object.assign(f, fixture(), { now: clock })
  f.service.startTimer()
  try {
    for (let i = 0; !history.lastRead() && i < 100; i++) {
      await wait(5)
    }
    assert.ok(history.lastRead())
  } finally {
    f.service.stopTimer()
  }
  const canonical = validZone(zone)
  assert.deepEqual(history.zones(), [canonical])
  const activity = activityFor(history, canonical)
  assert.deepEqual(activity, {
    since,
    trends,
    earlier: expected,
    gap: [{ day: '2026-04-04', pages: 1, sessions: 2, partial: false }],
  })
  const days = historyFor(history, canonical, f.now, 10)
  assert.deepEqual(
    days.map((d) => [d.day, d.requests, d.visits, d.partial]),
    [
      ['2026-04-01', 3, 1, true],
      ['2026-04-02', 0, 0, false],
      ['2026-04-03', 6, 1, false],
      ['2026-04-04', 11, 1, true],
    ],
  )
  assert.deepEqual([days.at(-1).visitors, days.at(-1).p95], [1, 200])
  const n = f.calls.length
  assert.ok(n > 4)
  assert.deepEqual((await f.snapshot()).activity, activity)
  assert.equal(f.calls.length, n)
  f.now += 300001
  await f.snapshot()
  assert.deepEqual(activityFor(history, canonical), activity)
  const next = openHistory(file)
  t.after(() => next.close())
  const again = setup({ history: next })
  again.now = clock + 10 * day
  again.deployments = [deployment('d', again.now - day)]
  again.logs.d = []
  assert.ok(await again.service.catchUp())
  const expired = await again.snapshot()
  assert.deepEqual(expired.activity, activity)
  assert.deepEqual(expired.history, days)
  const utc = await again.service.snapshot({ timeZone: 'UTC' })
  assert.deepEqual(
    utc.activity.earlier.map((d) => d.reports),
    [2, 0, 0, 4],
  )
  assert.equal(
    utc.history.reduce((n, d) => n + d.requests, 0),
    20,
  )
  assert.ok(utc.history.every((d) => d.visitors === null && d.p95 === null))
  const report = execFileSync(process.execPath, ['server/admin/traffic/verify.js'], {
    env: { PLAYER_DATA_DIR: dir },
    encoding: 'utf8',
  })
  const check = JSON.parse(report)
  assert.deepEqual([check.baseline, check.dated, check.difference], [7, 6, -1])
  assert.deepEqual(check.earlier, expected)
  assert.deepEqual(original(), before)
  assertPrivate(assert, JSON.stringify([expired, utc, f.output, report]))
  for (const name of [file, file + '-wal']) assertPrivate(assert, readFileSync(name))
})

test('old unsupported zeros stay hidden and stored observations win over shorter or empty reads', async (t) => {
  const { history, db } = database(t)
  const canonical = validZone(zone)
  history.save(
    canonical,
    [{ day: '2026-03-31' }, { day: '2026-04-03', requests: 30, visits: 20, visitors: 10 }],
    clock - 5000,
  )
  const read = async (overrides = {}) => {
    const f = setup({ history })
    Object.assign(f, fixture(), { now: clock }, overrides)
    await f.service.catchUp()
    return f.snapshot()
  }
  const first = await read()
  assert.equal(dailyRows(first).has('2026-03-31'), false)
  assert.equal(dailyRows(first).get('2026-04-03').requests, 30)
  assert.equal(history.load(canonical, '2026-03-31', '2026-03-31').length, 1)
  for (const next of [
    await read({ logs: { prior: [], current: [] } }),
    await read({ respond: () => new Response(null, { status: 503 }) }),
  ]) {
    assert.deepEqual(next.activity, first.activity)
    assert.equal(dailyRows(next).get('2026-04-03').visits, 20)
  }
  db.exec("UPDATE race_notes SET value='invalid' WHERE key='since'")
  assert.equal((await read()).activity, null)
})

test('archive writes roll back atomically, retry, and never leak a rejected project token', async (t) => {
  const { history, db } = database(t)
  const f = setup({ history, projectOnly: true })
  Object.assign(f, fixture(), { now: clock })
  f.respond = () => new Response(token, { status: 403 })
  assert.equal(await f.service.catchUp(), false)
  assert.equal(f.calls.length, 1)
  assert.ok(f.calls[0].project && !f.calls[0].bearer)
  assertPrivate(assert, f.output)
  f.now += 60001
  f.respond = null
  db.exec(
    "CREATE TRIGGER broken BEFORE INSERT ON traffic_slots WHEN NEW.earlier > 0 BEGIN SELECT raise(ABORT,'fail'); END",
  )
  assert.equal((await f.snapshot()).unsaved, true)
  assert.equal(history.lastRead(), null)
  assert.deepEqual(history.slots(0, clock), [])
  db.exec('DROP TRIGGER broken')
  f.now += 30001
  assert.ok(await f.service.catchUp())
  assert.deepEqual((await f.snapshot()).activity.earlier, expected)
})

test('a partial scan preserves positive activity without manufacturing a zero', async (t) => {
  const { history } = database(t)
  const f = setup({ history, limits: { callsPerRefresh: 4 } })
  Object.assign(f, fixture(), { now: clock })
  const first = await f.snapshot()
  assert.equal(first.partial, true)
  assert.equal(history.lastRead(), null)
  assert.ok(first.activity.earlier.every((d) => d.partial && d.reports !== 0))
  f.now += 30001
  assert.ok(await f.service.catchUp())
  assert.deepEqual((await f.snapshot()).activity.earlier, expected)
})

test('a week larger than the row cap continues in smaller windows on the same budget', async (t) => {
  const { history } = database(t)
  const f = setup({ history, limits: { maxRows: 6, callsPerRefresh: 4, callsPerSecond: 100 } })
  f.now = clock
  f.deployments = [deployment('d', clock - 8 * day)]
  f.logs.d = Array.from({ length: 10 }, (_, i) =>
    row(30 + i, clock - ((10 - i) * day) / 2, {
      method: 'POST',
      path: '/api/played',
      httpStatus: 204,
    }),
  )
  const first = await f.snapshot()
  assert.equal(first.truncated, true)
  const sum = () => history.slots(clock - 7 * day, clock).reduce((n, s) => n + s.earlier, 0)
  assert.ok(sum() < 10)
  for (let i = 0; i < 20 && sum() < 10; i++) {
    f.now += 30001
    const n = f.calls.length
    await f.service.catchUp()
    assert.ok(f.calls.length - n <= 4)
  }
  assert.equal(sum(), 10)
})

test('conflicting duplicate report evidence fails closed without replacing the archive', async (t) => {
  const { history } = database(t)
  const f = setup({ history })
  Object.assign(f, fixture(), { now: clock })
  const first = await f.snapshot()
  const retry = setup({ history })
  Object.assign(retry, fixture(), { now: clock })
  retry.logs.current[0] = { ...retry.logs.current[0], method: 'GET' }
  const result = await retry.snapshot()
  assert.equal(result.error.code, 'bad-response')
  assert.deepEqual(result.activity, first.activity)
})

test('a failed deployment in a gap cannot establish a full day of zero activity', async (t) => {
  const { history } = database(t)
  const f = setup({ history })
  Object.assign(f, fixture(), { now: clock })
  const second = launchDay - 2 * day
  const third = second + day
  f.deployments = [
    f.deployments[0],
    deployment('third', third, launchDay),
    { ...deployment('failed', second, third), status: 'FAILED' },
    deployment('prior', second - day - 1000, second),
  ]
  f.logs.third = f.logs.prior.splice(3)
  f.logs.failed = []
  const result = await f.snapshot()
  assert.ok(f.calls.some((c) => c.variables.deploymentId === 'failed'))
  assert.equal(dailyRows(result).has('2026-04-02'), false)
  assert.deepEqual(result.activity.earlier[1], { day: '2026-04-02', reports: null, partial: true })
  assert.equal(
    historyFor(history, zone, clock, 7).some((d) => d.day === '2026-04-02'),
    false,
  )
})

test('restoring missing cutoffs after expiry never fabricates report coverage', async (t) => {
  for (const table of ['stats_notes', 'race_notes']) {
    const { history, db } = database(t)
    const f = setup({ history })
    Object.assign(f, fixture(), { now: clock })
    db.exec('DELETE FROM ' + table + " WHERE key='since'")
    await f.service.catchUp()
    const value = new Date(table === 'stats_notes' ? trends : since).toISOString()
    db.prepare('INSERT INTO ' + table + " VALUES ('since',?)").run(value)
    const restored = activityFor(history, zone)
    assert.deepEqual(restored.gap, [])
    assert.deepEqual(restored.earlier, table === 'stats_notes' ? expected : [])
    // A new scan while logs are still available can establish both metrics.
    f.now += 300001
    const reread = await f.snapshot()
    assert.deepEqual(reread.activity.earlier, expected)
    assert.deepEqual(
      reread.activity.gap.map((d) => [d.pages, d.sessions]),
      [[1, 2]],
    )
  }
})

test('duplicates with conflicting visit or timing evidence are refused in either order', async () => {
  for (const first of ['current', 'prior']) {
    for (const change of [{ method: 'HEAD' }, { totalDuration: 100 }]) {
      const f = setup()
      Object.assign(f, fixture(), { now: clock })
      const visit = row(100, launchDay - 1, { totalDuration: 10 })
      f.logs.current[0] = visit
      f.logs.prior[f.logs.prior.length - 1] = { ...visit, ...change }
      f.respond = async (op, { deploymentId }) => {
        if (op === 'HttpLogs' && deploymentId !== first) await wait(5)
      }
      const result = await f.snapshot()
      assert.equal(result.error.code, 'bad-response')
      assert.equal(result.week, undefined)
    }
  }
})
