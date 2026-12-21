import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'

const PASSWORD = 'pit wall password 2026'

function harness(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ...extra }
  delete env.RAILWAY_ENVIRONMENT_ID
  if (!extra.ADMIN_PASSWORD) delete env.ADMIN_PASSWORD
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
    dir,
    env,
    stop,
    async start(...args) {
      child = spawn(process.execPath, ['server.js', ...args], { env, stdio: ['ignore', 'pipe', 'inherit'] })
      let output = ''
      let address
      const signal = AbortSignal.timeout(10000)
      while (!address) {
        const [data] = await once(child.stdout, 'data', { signal })
        output += data.toString()
        address = /listening on (\d+)/.exec(output)?.[1]
      }
      return '127.0.0.1:' + address
    },
    cli(script, ...args) {
      const run = spawnSync(process.execPath, [`server/${script}.js`, ...args], { env, encoding: 'utf8' })
      assert.equal(run.status, 0, run.stderr)
      return run.stdout
    },
  }
}

// Everything except the per-response date and connection bookkeeping.
async function signature(response) {
  const skip = new Set(['date', 'keep-alive', 'connection'])
  return {
    status: response.status,
    body: await response.text(),
    headers: [...response.headers].filter(([name]) => !skip.has(name)),
  }
}

test('without ADMIN_PASSWORD every admin path answers like a page that does not exist', async (t) => {
  const h = harness(t)
  const addr = await h.start()
  const get = (path, init) => fetch('http://' + addr + path, { redirect: 'manual', ...init })
  const missing = await signature(await get('/no-such-page'))
  assert.equal(missing.status, 404)
  const form = {
    method: 'POST',
    body: 'password=x',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }
  for (const [path, init] of [
    ['/admin'],
    ['/admin/'],
    ['/admin/login', form],
    ['/admin/logout', { method: 'POST' }],
    ['/admin/api/panels/totals'],
    ['/admin/api/panels/trends'],
    ['/admin/api/panels/live'],
    ['/admin/static/admin.css'],
    ['/admin/static/app.js'],
    ['/admin/static/fonts/barlow-500.woff2'],
    ['/admin/anything/else'],
  ])
    assert.deepEqual(await signature(await get(path, init)), missing, path)
})

test(
  'without ADMIN_PASSWORD the development server also answers 404 for admin paths',
  { timeout: 20000 },
  async (t) => {
    const h = harness(t)
    const addr = await h.start('--dev')
    const get = (path) => fetch('http://' + addr + path, { headers: { Accept: 'text/html' } })
    assert.equal((await get('/no-such-page')).status, 200, 'Vite answers other unknown pages with the game')
    for (const path of ['/admin', '/admin/', '/admin/api/panels/totals', '/admin/static/admin.css']) {
      const response = await get(path)
      assert.equal(response.status, 404, path)
      assert.equal(await response.text(), 'Not found', path)
    }
  },
)

test('a trend table from another version never stops the game server', { timeout: 10000 }, async (t) => {
  const h = harness(t)
  const db = new DatabaseSync(join(h.dir, 'players.sqlite'))
  db.exec('CREATE TABLE stats_slots (x)')
  db.close()
  const addr = await h.start()
  assert.equal(await (await fetch('http://' + addr + '/health')).text(), 'ok')
  assert.equal(
    (await fetch('http://' + addr + '/api/raced', { method: 'POST', headers: { 'X-Race': 'solo' } })).status,
    204,
  )
  assert.match(h.cli('race-count'), /^Races: 1$/m)
})

// The exact statements the current production code runs, kept literally so a
// later refactor cannot make this test build the database the new way.
function productionDatabase(dir, players) {
  const db = new DatabaseSync(join(dir, 'players.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
  db.exec('CREATE TABLE IF NOT EXISTS players (digest BLOB PRIMARY KEY) WITHOUT ROWID')
  const insert = db.prepare('INSERT INTO players VALUES (?) ON CONFLICT DO NOTHING')
  for (const id of players) insert.run(createHash('sha256').update(id).digest())
  db.exec(`CREATE TABLE IF NOT EXISTS races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`)
  db.prepare("INSERT INTO race_notes VALUES ('since', ?) ON CONFLICT DO NOTHING").run(
    '2026-12-15T09:30:00.000Z',
  )
  const upsert = db.prepare('INSERT INTO races VALUES (?, 1) ON CONFLICT DO UPDATE SET total = total + 1')
  for (const [kind, count] of Object.entries({
    solo: 120,
    'solo-finish': 40,
    practice: 15,
    online: 30,
    'online-finish': 12,
  }))
    for (let i = 0; i < count; i++) upsert.run(kind)
  db.exec('PRAGMA busy_timeout=2000')
  db.prepare("INSERT INTO race_notes VALUES ('baseline', ?) ON CONFLICT DO NOTHING").run('998')
  db.close()
}

function snapshot(dir) {
  const db = new DatabaseSync(join(dir, 'players.sqlite'), { readOnly: true })
  const rows = {
    players: db.prepare('SELECT hex(digest) AS digest FROM players ORDER BY digest').all(),
    races: db.prepare('SELECT kind, total FROM races ORDER BY kind').all(),
    notes: db.prepare('SELECT key, value FROM race_notes ORDER BY key').all(),
  }
  db.close()
  return JSON.parse(JSON.stringify(rows))
}

async function startOnlineRace(addr) {
  const ws = new WebSocket('ws://' + addr + '/race')
  const queue = []
  ws.on('message', (raw) => queue.push(JSON.parse(raw)))
  await once(ws, 'open', { signal: AbortSignal.timeout(1500) })
  const next = async (type) => {
    for (;;) {
      if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(1500) })
      if (queue.shift().type === type) return
    }
  }
  ws.send(JSON.stringify({ type: 'create' }))
  await next('lobby')
  ws.send(JSON.stringify({ type: 'start' }))
  await next('race')
  ws.terminate()
}

test(
  'a production database keeps every value, and half-hour trends survive restarts',
  { timeout: 20000 },
  async (t) => {
    const h = harness(t, { ADMIN_PASSWORD: PASSWORD })
    const ids = Array.from({ length: 813 }, () => randomUUID())
    productionDatabase(h.dir, ids)
    const before = snapshot(h.dir)
    const report = [
      'Races: 150',
      '  150 since 2026-12-15 09:30:00 UTC (counted: 120 solo, 30 multiplayer)',
      'Finished since then: 52 (40 solo, 12 multiplayer)',
      'Practice sessions since then: 15',
      'Earlier race starts, finishes and practice counts are unknown.',
      'Driving reports before 2026-12-15 09:30:00 UTC: 998 (HTTP logs, POST /api/played 204)',
      'A page could report once when driving began, including practice. The saved count has no start date.',
      'Repeat races could be missed. Several drivers could report the same multiplayer race.',
      '',
    ].join('\n')
    assert.equal(h.cli('race-count'), report, 'the report separates driving reports from recorded starts')
    assert.equal(h.cli('player-count'), '813\n')

    let addr = await h.start()
    assert.deepEqual(snapshot(h.dir), before, 'starting the new server changes nothing')
    const base = () => 'http://' + addr
    const login = await fetch(base() + '/admin/login', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
      body: 'password=' + encodeURIComponent(PASSWORD),
    })
    assert.equal(login.status, 303)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const panel = async (id) => {
      const response = await fetch(base() + '/admin/api/panels/' + id, { headers: { Cookie: cookie } })
      return { status: response.status, data: response.ok ? (await response.json()).data : null }
    }
    const totals = (await panel('totals')).data
    assert.equal(totals.players, 813)
    assert.deepEqual(totals.races, {
      since: '2026-12-15T09:30:00.000Z',
      drivingReports: 998,
      estimate: null,
      total: 150,
      solo: 120,
      online: 30,
      soloFinish: 40,
      onlineFinish: 12,
      practice: 15,
    })
    assert.deepEqual((await panel('totals')).data, totals)
    assert.equal(h.cli('race-count'), report)
    assert.deepEqual(snapshot(h.dir), before, 'reading the CLI and dashboard preserves every row')

    const played = (id) =>
      fetch(base() + '/api/played', {
        method: 'POST',
        headers: { 'X-Player-Id': id, 'Sec-Fetch-Site': 'same-origin' },
      })
    const raced = (kind) => fetch(base() + '/api/raced', { method: 'POST', headers: { 'X-Race': kind } })
    assert.equal((await played(ids[0])).status, 204, 'a returning browser')
    assert.equal((await played(randomUUID())).status, 204, 'a new browser')
    for (const kind of ['solo', 'solo', 'practice', 'solo-finish'])
      assert.equal((await raced(kind)).status, 204)
    await startOnlineRace(addr)

    const slotTotals = (series) =>
      Object.fromEntries(
        Object.entries(series).map(([m, rows]) => [m, rows.reduce((sum, [, n]) => sum + n, 0)]),
      )
    let trends = (await panel('trends')).data
    assert.equal(totals.dailySince, trends.since)
    assert.ok(trends.since <= Date.now() && trends.since > Date.now() - 20000)
    for (const rows of Object.values(trends.series))
      for (const [start] of rows) assert.equal(start % 1800000, 0, 'slots start on the half hour')
    assert.deepEqual(slotTotals(trends.series), {
      players: 1,
      'races.solo': 2,
      'races.online': 1,
      'races.solo-finish': 1,
      'races.online-finish': 0,
      'races.practice': 1,
    })

    await h.stop()
    addr = await h.start()
    assert.equal((await panel('totals')).status, 200, 'sessions survive a restart')
    await raced('solo')
    const since = trends.since
    trends = (await panel('trends')).data
    assert.equal(trends.since, since, 'tracking keeps its first start')
    assert.equal(slotTotals(trends.series)['races.solo'], 3, 'counts add up across restarts')

    // Every original row is intact; only the expected totals moved.
    const after = snapshot(h.dir)
    assert.deepEqual(after.notes, before.notes)
    const digests = new Set(after.players.map((r) => r.digest))
    assert.ok(before.players.every((r) => digests.has(r.digest)))
    assert.equal(after.players.length, 814)
    assert.deepEqual(Object.fromEntries(after.races.map((r) => [r.kind, r.total])), {
      online: 31,
      'online-finish': 12,
      practice: 16,
      solo: 123,
      'solo-finish': 41,
    })
    const cliReport = h.cli('race-count')
    assert.match(cliReport, /^Races: 154$/m)
    assert.match(cliReport, /^Driving reports before 2026-12-15 09:30:00 UTC: 998 /m)
    assert.equal(h.cli('player-count'), '814\n')
    const live = (await panel('totals')).data
    assert.equal(live.players, 814)
    assert.equal(live.races.total, 154)
    assert.equal(live.races.drivingReports, 998)
    assert.equal(live.dailySince, trends.since)

    await h.stop()
    h.env.ADMIN_PASSWORD = 'a brand new admin password'
    addr = await h.start()
    assert.equal((await panel('totals')).status, 401, 'a new password ends old sessions')
  },
)
