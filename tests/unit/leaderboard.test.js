import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { request } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'
import { FLOOR_MS } from '../../server/leaderboard-rules.js'
import { WRITES_PER_MINUTE } from '../../server/leaderboard.js'

function harness(t, { dataDir = true, railway = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-leaderboard-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
  delete env.RAILWAY_VOLUME_MOUNT_PATH
  if (railway) env.RAILWAY_ENVIRONMENT_ID = 'local-test'
  else delete env.RAILWAY_ENVIRONMENT_ID
  if (dataDir === 'missing') env.PLAYER_DATA_DIR = join(dir, 'missing')
  if (dataDir === false) delete env.PLAYER_DATA_DIR
  let child
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    removeTempAfterTests(dir)
  })
  return {
    file: join(dir, 'players.sqlite'),
    async start() {
      child = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
      const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
      return 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
    },
    cli(...args) {
      const run = spawnSync(process.execPath, ['server/leaderboard.js', ...args], { env, encoding: 'utf8' })
      return { ok: run.status === 0, out: run.stdout, err: run.stderr }
    },
  }
}

let clients = 0
// Each simulated browser has its own token and, by default, its own address.
function browser(base, { ip = '203.0.113.' + ++clients, nickname = 'Driver' } = {}) {
  const token = Array.from({ length: 32 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')
  const post = (path, body, headers = {}) =>
    fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin',
        'X-Leaderboard-Token': token,
        'X-Real-IP': ip,
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  return {
    token,
    lap: (fields = {}, headers) =>
      post(
        '/api/leaderboard/laps',
        {
          board: 'hard',
          ms: 118000,
          invalid: false,
          gearbox: 'manual',
          input: 'keyboard',
          nickname,
          ...fields,
        },
        headers,
      ),
    post,
    board: (board = 'hard', period = 'all', own = true) =>
      fetch(`${base}/api/leaderboard?board=${board}&period=${period}`, {
        headers: own ? { 'X-Leaderboard-Token': token } : {},
      }),
  }
}
const body = async (response) => ({ status: response.status, json: await response.json() })

test('leaderboard reads and writes validate the circuit ID', async (t) => {
  const h = harness(t)
  const base = await h.start()
  const me = browser(base)
  assert.equal((await me.lap({ circuitId: 'unknown' })).status, 422)
  assert.equal((await fetch(base + '/api/leaderboard?board=hard&circuit=unknown')).status, 400)
  assert.equal((await me.lap({ circuitId: 'sepang' })).status, 200)
  const view = await body(await fetch(base + '/api/leaderboard?board=hard&circuit=sepang'))
  assert.equal(view.json.circuitId, 'sepang')
  assert.equal(view.json.total, 1)
})

test('laps outside the rules are rejected', async (t) => {
  const base = await harness(t, { railway: true }).start()
  const me = browser(base)
  const reject = async (response, status, error) => {
    const result = await body(response)
    assert.equal(result.status, status, JSON.stringify(result.json))
    if (error) assert.equal(result.json.error, error)
  }
  await reject(await me.lap({ ms: FLOOR_MS.hard - 1 }), 422, 'too-fast')
  await reject(await me.lap({ board: 'beginner', ms: FLOOR_MS.beginner - 1 }), 422, 'too-fast')
  await reject(await me.lap({ invalid: true }), 422, 'invalid-lap')
  await reject(await me.lap({ invalid: undefined }), 422, 'invalid-lap')
  await reject(await me.lap({ board: 'expert' }), 422, 'board')
  await reject(await me.lap({ ms: 118000.5 }), 422, 'time')
  await reject(await me.lap({ gearbox: 'paddles' }), 422, 'tags')
  // Requests a page on another site could make.
  await reject(await me.lap({}, { 'Sec-Fetch-Site': 'cross-site' }), 403)
  await reject(await me.lap({}, { 'Sec-Fetch-Site': 'same-site' }), 403)
  await reject(await me.lap({}, { 'Sec-Fetch-Site': '', Origin: 'https://evil.example' }), 403)
  await reject(await me.lap({ nickname: 'Hijack' }, { 'Sec-Fetch-Site': 'cross-site' }), 403)
  await reject(await me.lap({}, { 'Content-Type': 'text/plain' }), 415)
  await reject(await me.lap({}, { 'X-Leaderboard-Token': 'short' }), 400)
  await reject(await me.post('/api/leaderboard/laps', '{"board":'), 400)
  await reject(
    await me.post('/api/leaderboard/laps', JSON.stringify({ board: 'hard', pad: 'x'.repeat(1100) })),
    413,
  )
  assert.equal((await fetch(base + '/api/leaderboard/laps')).status, 405)
  // A chunked upload without a length is cut off at the limit too.
  const status = await new Promise((done, fail) => {
    const req = request(base + '/api/leaderboard/laps', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Transfer-Encoding': 'chunked',
        'X-Leaderboard-Token': me.token,
        'X-Real-IP': '198.51.100.250',
      },
    })
    req.on('response', (res) => {
      res.resume()
      done(res.statusCode)
    })
    req.on('error', fail)
    req.write('{"board":"hard","pad":"')
    for (let i = 0; i < 8; i++) req.write('y'.repeat(512))
    req.end('"}')
  })
  assert.equal(status, 413)
  // Nothing was stored by any of the refused requests.
  assert.equal((await body(await me.board())).json.total, 0)
  // A valid lap is accepted.
  const ok = await body(await me.lap())
  assert.equal(ok.status, 200)
  assert.deepEqual(
    { best: ok.json.best, improved: ok.json.improved, rank: ok.json.rank },
    { best: 118000, improved: true, rank: 1 },
  )
})

test('nicknames are checked, filtered and changeable', async (t) => {
  const base = await harness(t).start()
  const me = browser(base)
  for (const nickname of [
    undefined,
    null,
    'x',
    'A much too long nickname',
    '<img src=x>',
    'Max\u202eRTL',
    42,
    'Fuck Off',
    'nazi',
  ]) {
    const result = await body(await me.lap({ nickname }))
    assert.deepEqual(result, { status: 422, json: { error: 'nickname' } }, String(nickname))
  }
  assert.equal((await body(await me.board())).json.total, 0)
  assert.equal((await me.lap({ nickname: '  Ｓｅｎｎａ  ' })).status, 200)
  const named = await body(await me.board('hard', 'all', false))
  assert.deepEqual(
    named.json.entries.map((e) => Object.keys(e).sort()),
    [['date', 'gearbox', 'input', 'ms', 'nickname', 'rank']],
    'public rows carry no handle, digest or token',
  )
  assert.equal(named.json.entries[0].nickname, 'Senna')
  assert.equal(named.json.you, null, 'no token, no personal row')
  assert.equal((await me.lap({ nickname: 'Prost' })).status, 200)
  assert.equal((await body(await me.board())).json.entries[0].nickname, 'Prost')
})

test('the name travels with each lap and a bad one is refused', async (t) => {
  const base = await harness(t).start()
  const me = browser(base)
  const named = await body(await me.lap({ ms: 117000, nickname: '  Hakkinen  ' }))
  assert.equal(named.status, 200)
  assert.equal((await body(await me.board())).json.you.nickname, 'Hakkinen')
  await me.lap({ ms: 126000, board: 'beginner', nickname: 'Hakkinen' })
  const refused = await body(await me.lap({ ms: 116000, nickname: 'nazi' }))
  assert.deepEqual(refused, { status: 422, json: { error: 'nickname' } })
  assert.equal((await body(await me.board())).json.you.ms, 117000, 'a refused name stores nothing')
  // A later lap with a new name renames every board, even when it is slower.
  const renamed = await body(await me.lap({ ms: 119000, nickname: 'Mika' }))
  assert.equal(renamed.json.improved, false)
  for (const board of ['hard', 'beginner'])
    assert.deepEqual(
      (await body(await me.board(board, 'all', false))).json.entries.map((e) => e.nickname),
      ['Mika'],
      board,
    )
})

test('repeated submissions are rate-limited per client address', async (t) => {
  const base = await harness(t, { railway: true }).start()
  const busy = browser(base, { ip: '192.0.2.10' })
  const statuses = []
  for (let i = 0; i <= WRITES_PER_MINUTE; i++) statuses.push((await busy.lap({ ms: 130000 - i })).status)
  assert.deepEqual(statuses.slice(0, WRITES_PER_MINUTE), Array(WRITES_PER_MINUTE).fill(200))
  const limited = await busy.lap({ ms: 110000 })
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '60')
  assert.equal((await busy.lap({ nickname: 'Spammer' })).status, 429, 'every write counts')
  // A second browser at the same address shares the limit; another address does not.
  assert.equal((await browser(base, { ip: '192.0.2.10' }).lap()).status, 429)
  assert.equal((await browser(base, { ip: '192.0.2.11' }).lap()).status, 200)
  // Reads are never limited.
  assert.equal((await busy.board()).status, 200)
  const mine = await body(await busy.board())
  assert.equal(mine.json.you.ms, 130000 - WRITES_PER_MINUTE + 1, 'the limited laps were not stored')
})

test('a direct connection shares one limit regardless of forwarded address headers', async (t) => {
  const base = await harness(t).start()
  for (let i = 0; i < WRITES_PER_MINUTE; i++) assert.equal((await browser(base).lap()).status, 200)
  assert.equal((await browser(base).lap()).status, 429)
})

test('a locked volume leaves the game healthy and a later request can recover', async (t) => {
  const h = harness(t)
  const base = await h.start()
  const me = browser(base)
  const lock = new DatabaseSync(h.file)
  t.after(() => lock.close())
  lock.exec('BEGIN IMMEDIATE')
  assert.equal((await me.lap()).status, 503)
  assert.equal(await (await fetch(base + '/health')).text(), 'ok')
  lock.exec('ROLLBACK')
  await new Promise((done) => setTimeout(done, 1050))
  assert.equal((await me.lap()).status, 200)
  lock.exec('BEGIN IMMEDIATE')
  assert.equal((await me.lap({ ms: 116000 })).status, 503)
  lock.exec('ROLLBACK')
  assert.equal((await body(await me.board())).json.you.ms, 118000)
  assert.equal((await me.lap({ ms: 116000 })).status, 200)
})

test('a slower lap never replaces a faster one and browsers cannot overwrite each other', async (t) => {
  const base = await harness(t).start()
  const a = browser(base, { nickname: 'Alpha' })
  const b = browser(base, { nickname: 'Bravo' })
  assert.equal((await body(await a.lap({ ms: 115000 }))).json.improved, true)
  const slower = await body(await a.lap({ ms: 117000 }))
  assert.deepEqual([slower.json.improved, slower.json.best], [false, 115000])
  await b.lap({ ms: 116000 })
  await b.lap({ ms: 119000 })
  const view = await body(await a.board())
  assert.deepEqual(
    view.json.entries.map((e) => [e.rank, e.nickname, e.ms]),
    [
      [1, 'Alpha', 115000],
      [2, 'Bravo', 116000],
    ],
  )
  assert.equal(view.json.you.nickname, 'Alpha')
  assert.match(view.json.week, /^\d{4}-\d{2}-\d{2}$/)
  const week = await body(await b.board('hard', 'week'))
  assert.equal(week.json.you.rank, 2)
  assert.equal((await fetch(base + '/api/leaderboard?board=expert')).status, 400)
  assert.equal((await fetch(base + '/api/leaderboard?board=hard&period=month')).status, 400)
})

test('the CLI lists, hides and unhides entries on the same data directory', async (t) => {
  const h = harness(t)
  assert.equal(h.cli('--list').ok, false, 'no database before the server starts')
  const base = await h.start()
  const nice = browser(base, { nickname: 'Nice Driver' })
  const rude = browser(base, { nickname: 'Rude Driver' })
  await nice.lap({ ms: 116500 })
  await rude.lap({ ms: 112250, board: 'hard' })
  await rude.lap({ ms: 125000, board: 'beginner' })
  const listed = h.cli('--list')
  assert.ok(listed.ok, listed.err)
  assert.match(listed.out, /^ENTRY +CIRCUIT +BOARD +LAP +NICKNAME/m)
  assert.match(listed.out, /^3 entries$/m)
  const line = listed.out.split('\n').find((l) => / hard /.test(l) && l.includes('Rude Driver'))
  assert.match(line, /1:52\.250 +Rude Driver +manual +keyboard .* shown$/)
  const [id] = line.split(' ')
  assert.match(h.cli('--list', '--board', 'beginner').out, /^1 entry$/m)
  const page = async () => (await fetch(base + '/leaderboard?board=hard')).text()
  assert.match(await page(), /Rude Driver/)
  const hidden = h.cli('--hide', id)
  assert.ok(hidden.ok, hidden.err)
  assert.equal(hidden.out.trim(), 'Hidden ' + id)
  // Gone from the API, the page and the weekly view, at once.
  for (const period of ['all', 'week']) {
    const view = await body(await nice.board('hard', period))
    assert.deepEqual(
      view.json.entries.map((e) => e.nickname),
      ['Nice Driver'],
      period,
    )
  }
  const html = await page()
  assert.doesNotMatch(html, /Rude Driver/)
  assert.match(html, /Nice Driver/)
  assert.equal((await body(await rude.board('hard'))).json.you, null)
  // Only that entry: the same browser's Beginner lap is still shown.
  assert.match(await (await fetch(base + '/leaderboard?board=beginner')).text(), /Rude Driver/)
  assert.match(h.cli('--list', '--hidden').out, new RegExp(`^${id} .* hidden$`, 'm'))
  // A later improvement does not bring it back.
  await rude.lap({ ms: 111000 })
  assert.doesNotMatch(await page(), /Rude Driver/)
  assert.equal(h.cli('--hide', 'zzzzzzzz').ok, false)
  assert.equal(h.cli('--hide', 'bad id').ok, false)
  assert.equal(h.cli('--unhide', id).out.trim(), 'Shown ' + id)
  assert.match(await page(), /Rude Driver/)
  assert.equal(h.cli('--nonsense').ok, false)
})

test('the public page is server-rendered, escaped and works without JavaScript', async (t) => {
  const base = await harness(t).start()
  const me = browser(base, { nickname: "O'Neil" })
  await me.lap({ ms: 117345, board: 'intermediate', gearbox: 'automatic', input: 'touch' })
  const response = await fetch(base + '/leaderboard')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /text\/html/)
  assert.equal(response.headers.get('cache-control'), 'no-cache')
  const html = await response.text()
  assert.match(html, /<link rel="canonical" href="https:\/\/f1\.ameeet\.dev\/leaderboard"/)
  assert.match(html, /property="og:title"/)
  assert.match(html, /O&#39;Neil/)
  assert.match(html, /1:57\.345/)
  assert.match(html, /Automatic · Touch/)
  assert.match(html, /O&#39;Neil leads Intermediate in 1:57\.345\./)
  assert.match(html, /aria-current="page">Intermediate</)
  assert.match(html, /aria-current="page">All time</)
  const week = await (await fetch(base + '/leaderboard?board=hard&period=week')).text()
  assert.match(week, /aria-current="page">Hard</)
  assert.match(week, /aria-current="page">This week</)
  assert.match(week, /No ranked laps this week/)
  assert.equal((await fetch(base + '/leaderboard?board=<script>')).status, 200)
  assert.doesNotMatch(await (await fetch(base + '/leaderboard?board=<script>')).text(), /<script>/)
})

for (const dataDir of ['missing', false])
  test(`with ${dataDir ? 'a missing' : 'no'} data directory the board is unavailable and races run`, async (t) => {
    const base = await harness(t, { dataDir }).start()
    const me = browser(base)
    assert.deepEqual(await body(await me.board()), { status: 503, json: { error: 'unavailable' } })
    assert.equal((await me.lap()).status, 503)
    const page = await fetch(base + '/leaderboard')
    assert.equal(page.status, 503)
    assert.match(await page.text(), /leaderboard is unavailable right now/)
    const ws = new WebSocket(base.replace('http', 'ws') + '/race')
    t.after(() => ws.terminate())
    const messages = []
    ws.on('message', (raw) => messages.push(JSON.parse(raw)))
    await once(ws, 'open')
    ws.send(JSON.stringify({ type: 'create' }))
    while (!messages.some((m) => m.type === 'lobby')) await once(ws, 'message')
    ws.send(JSON.stringify({ type: 'start' }))
    while (!messages.some((m) => m.type === 'race')) await once(ws, 'message')
    assert.ok(messages.find((m) => m.type === 'race').cars.length > 1)
    assert.equal(await (await fetch(base + '/health')).text(), 'ok')
  })
