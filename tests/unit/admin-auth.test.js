import { removeTempAfterTests } from '../support/temp-cleanup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createAdmin } from '../../server/admin/index.js'
import { clientAddress, lifetime, limits } from '../../server/admin/auth.js'
import { openStats } from '../../server/stats.js'

const PASSWORD = 'correct horse battery staple'
// Distinctive totals: none of these may appear in a response without a session.
const SECRET_TOTALS = ['4242', '1717', '9393', '8585']

function database(t, baseline) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-auth-'))
  t.after(() => removeTempAfterTests(dir))
  const file = join(dir, 'players.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE players (digest BLOB PRIMARY KEY) WITHOUT ROWID;
    CREATE TABLE races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    INSERT INTO races VALUES ('solo', 4242), ('online', 1717), ('practice', 9393);
    INSERT INTO race_notes VALUES ('since', '2026-12-15T09:30:00.000Z')`)
  if (baseline !== undefined) db.prepare("INSERT INTO race_notes VALUES ('baseline', ?)").run(baseline)
  db.close()
  return file
}

async function harness(t, { password = PASSWORD, file, clock, trustProxy } = {}) {
  const time = clock ?? { now: Date.now() }
  const store = file ? openStats(file, { log() {} }) : undefined
  const admin = createAdmin({
    password,
    now: () => time.now,
    file,
    stats: store ?? { enabled: false, since: null, series: () => null },
    trustProxy,
  })
  const server = createServer(async (req, res) => {
    if (!(await admin(req, res, new URL(req.url, 'http://localhost')))) {
      res.writeHead(404)
      res.end('Not found')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
    admin.close()
    store?.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const request = (path, { method = 'GET', cookie, headers = {}, body } = {}) =>
    fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { ...(cookie && { Cookie: `rgp_admin=${cookie}` }), ...headers },
      body,
    })
  const login = (password, headers = {}) =>
    request('/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Sec-Fetch-Site': 'same-origin',
        ...headers,
      },
      body: new URLSearchParams({ username: 'admin', password }),
    })
  async function signIn(headers) {
    const response = await login(password, headers)
    assert.equal(response.status, 303)
    return /^rgp_admin=([^;]+)/.exec(response.headers.get('set-cookie'))[1]
  }
  return { time, request, login, signIn }
}

function assertAdminHeaders(response, label) {
  assert.equal(response.headers.get('cache-control'), 'no-store', label)
  assert.equal(response.headers.get('x-robots-tag'), 'noindex', label)
}

test('signing in sets a scoped, HttpOnly, SameSite=Strict cookie that opens the panels', async (t) => {
  const h = await harness(t, { file: database(t) })
  const response = await h.login(PASSWORD)
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/admin')
  assertAdminHeaders(response, 'login')
  const flags = response.headers.get('set-cookie').split('; ')
  assert.match(flags[0], /^rgp_admin=v1\.\d+\.[\w-]{22}\.[\w-]{43}$/)
  assert.deepEqual(flags.slice(1), [
    'Path=/admin',
    `Max-Age=${lifetime / 1000}`,
    'HttpOnly',
    'SameSite=Strict',
  ])

  // Railway terminates TLS and forwards the scheme.
  const behindTls = await h.login(PASSWORD, { 'X-Forwarded-Proto': 'https' })
  assert.match(behindTls.headers.get('set-cookie'), /; HttpOnly; SameSite=Strict; Secure$/)

  const cookie = flags[0].slice('rgp_admin='.length)
  const page = await h.request('/admin', { cookie })
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /data-panel="totals"/)
  assert.match(html, /data-panel="trends"/)
  assert.ok(
    html.indexOf('data-panel="totals"') < html.indexOf('data-panel="trends"'),
    'panels follow their order',
  )
  for (const value of SECRET_TOTALS) assert.ok(!html.includes(value), 'the page shell carries no data')
  const totals = await h.request('/admin/api/panels/totals', { cookie })
  assert.equal(totals.status, 200)
  assertAdminHeaders(totals, 'api')
  const { data } = await totals.json()
  assert.equal(data.players, 0)
  assert.equal(data.races.total, 4242 + 1717)
  assert.equal(data.races.drivingReports, null)
  assert.equal(data.races.practice, 9393)
  assert.equal((await h.request('/admin/static/app.js', { cookie })).status, 200)
})

test('the totals API distinguishes a saved zero from missing earlier reports', async (t) => {
  const h = await harness(t, { file: database(t, '0') })
  const cookie = await h.signIn()
  const response = await h.request('/admin/api/panels/totals', { cookie })
  const { data } = await response.json()
  assert.equal(data.races.drivingReports, 0)
  assert.equal(data.races.total, 4242 + 1717)
})

test('without a session nothing reaches the data, and every admin response is no-store and noindex', async (t) => {
  const h = await harness(t, { file: database(t, '8585') })
  const checks = [
    ['/admin', 401, /name="password"/],
    ['/admin/api/panels/totals', 401, /Sign in again/],
    ['/admin/api/panels/trends', 401, /Sign in again/],
    ['/admin/api/panels/live', 401, /Sign in again/],
    ['/admin/static/panels/live.js', 401],
    ['/admin/static/app.js', 401],
    ['/admin/static/kit.js', 401],
    ['/admin/static/panels/totals.js', 401],
    ['/admin/static/admin.css', 200],
    ['/admin/static/fonts/barlow-500.woff2', 200],
    ['/admin/missing', 404],
    ['/admin/static/../registry.js', 404],
    ['/admin/static/%2e%2e/registry.js', 404],
    ['/admin/static/panels/../../auth.js', 404],
    ['/admin/static/fonts/%2F..%2F..%2F..%2Fpackage.json', 404],
    ['/admin/api/panels/totals?x=1', 401],
  ]
  for (const [path, status, body] of checks) {
    const response = await h.request(path)
    assert.equal(response.status, status, path)
    assertAdminHeaders(response, path)
    const text = await response.text()
    if (body) assert.match(text, body, path)
    for (const value of SECRET_TOTALS) assert.ok(!text.includes(value), `${path} leaked ${value}`)
  }
  for (const [path, init, status] of [
    ['/admin/', {}, 308],
    ['/admin/login', {}, 303],
    ['/admin', { method: 'DELETE' }, 405],
    ['/admin/logout', {}, 405],
    ['/admin/api/panels/totals', { method: 'POST' }, 405],
  ]) {
    const response = await h.request(path, init)
    assert.equal(response.status, status, path)
    assertAdminHeaders(response, path)
  }
  const page = await h.request('/admin')
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'none'/)
  assert.equal(page.headers.get('set-cookie'), null, 'no cookie without a login')
})

test('a wrong password is refused and repeated attempts get 429 before any compare', async (t) => {
  const clock = { now: Date.now() }
  const h = await harness(t, { clock, trustProxy: true })
  const from = (address) => ({ 'X-Real-IP': address })
  for (let i = 0; i < limits.perAddress; i++) {
    const response = await h.login('wrong password', from('203.0.113.7'))
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.match(await response.text(), /Wrong password/)
  }
  const blocked = await h.login(PASSWORD, from('203.0.113.7'))
  assert.equal(blocked.status, 429, 'even the right password waits')
  assert.equal(blocked.headers.get('set-cookie'), null)
  assertAdminHeaders(blocked, '429')
  assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  assert.match(await blocked.text(), /Too many attempts/)
  // Another address is unaffected, and a success clears its own count.
  assert.equal((await h.login(PASSWORD, from('198.51.100.4'))).status, 303)
  clock.now += limits.window
  assert.equal((await h.login(PASSWORD, from('203.0.113.7'))).status, 303, 'the window expires')

  // Spread across many addresses, failures still hit a ceiling for everyone.
  for (let i = 0; i < limits.everyone; i++) await h.login('wrong', from(`10.0.${i >> 8}.${i & 255}`))
  assert.equal((await h.login(PASSWORD, from('192.0.2.1'))).status, 429)
  clock.now += limits.window
  assert.equal((await h.login(PASSWORD, from('192.0.2.1'))).status, 303)
})

test('off Railway, forwarded headers cannot pick a fresh rate-limit bucket', async (t) => {
  const h = await harness(t)
  for (let i = 0; i < limits.perAddress; i++)
    await h.login('wrong', { 'X-Real-IP': `198.51.100.${i}`, 'X-Forwarded-For': `198.51.100.${i}` })
  assert.equal((await h.login(PASSWORD, { 'X-Real-IP': '192.0.2.200' })).status, 429)
  const req = (headers) => ({ headers, socket: { remoteAddress: '127.0.0.9' } })
  assert.equal(clientAddress(req({ 'x-real-ip': '1.2.3.4' }), false), '127.0.0.9')
  assert.equal(clientAddress(req({ 'x-real-ip': ' 1.2.3.4 ' }), true), '1.2.3.4')
  assert.equal(clientAddress(req({ 'x-forwarded-for': 'spoofed, 5.6.7.8' }), true), '5.6.7.8')
  assert.equal(clientAddress(req({}), true), '127.0.0.9')
})

test('tampered, expired and old-password cookies get 401', async (t) => {
  const file = database(t)
  const clock = { now: Date.now() }
  const h = await harness(t, { file, clock })
  const cookie = await h.signIn()
  assert.equal((await h.request('/admin/api/panels/totals', { cookie })).status, 200)
  const [version, expiry, id, mac] = cookie.split('.')
  const flip = (text) => text.slice(0, -2) + (text.at(-2) === 'A' ? 'B' : 'A') + text.at(-1)
  const forged = [
    [version, expiry, id, flip(mac)],
    [version, String(Number(expiry) + 86400), id, mac],
    [version, expiry, flip(id), mac],
    ['v2', expiry, id, mac],
  ].map((parts) => parts.join('.'))
  for (const bad of [...forged, '', 'admin', cookie + 'x', `${cookie}; rgp_admin=${cookie}`.slice(0, 10)]) {
    const response = await h.request('/admin/api/panels/totals', { cookie: bad })
    assert.equal(response.status, 401, bad)
    const text = await response.text()
    for (const value of SECRET_TOTALS) assert.ok(!text.includes(value))
  }
  // A stale cookie on the page shows the sign-in form and is cleared.
  const stale = await h.request('/admin', { cookie: forged[0] })
  assert.equal(stale.status, 401)
  assert.match(
    stale.headers.get('set-cookie'),
    /^rgp_admin=; Path=\/admin; Max-Age=0; HttpOnly; SameSite=Strict$/,
  )

  clock.now += lifetime - 1000
  assert.equal((await h.request('/admin/api/panels/totals', { cookie })).status, 200, 'valid until expiry')
  clock.now += 1000
  assert.equal((await h.request('/admin/api/panels/totals', { cookie })).status, 401, 'expired')
  assert.equal((await h.request('/admin', { cookie })).status, 401)

  // The signing key comes from the password: a new password ends every session.
  const fresh = await h.signIn()
  const changed = await harness(t, { file, clock, password: 'a different long password' })
  assert.equal((await changed.request('/admin/api/panels/totals', { cookie: fresh })).status, 401)
  assert.equal((await changed.request('/admin', { cookie: fresh })).status, 401)
  const same = await harness(t, { file, clock })
  assert.equal(
    (await same.request('/admin/api/panels/totals', { cookie: fresh })).status,
    200,
    'restarts keep sessions',
  )
})

test('logout ends the session, even for a replayed copy of the cookie', async (t) => {
  const h = await harness(t, { file: database(t) })
  const cookie = await h.signIn()
  const other = await h.signIn()
  const crossSite = await h.request('/admin/logout', {
    method: 'POST',
    cookie,
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  })
  assert.equal(crossSite.status, 403)
  assert.equal((await h.request('/admin/api/panels/totals', { cookie })).status, 200)
  const response = await h.request('/admin/logout', {
    method: 'POST',
    cookie,
    headers: { 'Sec-Fetch-Site': 'same-origin' },
  })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/admin')
  assertAdminHeaders(response, 'logout')
  assert.match(
    response.headers.get('set-cookie'),
    /^rgp_admin=; Path=\/admin; Max-Age=0; HttpOnly; SameSite=Strict$/,
  )
  assert.equal((await h.request('/admin/api/panels/totals', { cookie })).status, 401)
  assert.equal((await h.request('/admin', { cookie })).status, 401)
  assert.equal((await h.request('/admin/static/app.js', { cookie })).status, 401)
  assert.equal(
    (await h.request('/admin/api/panels/totals', { cookie: other })).status,
    200,
    'other sessions stay',
  )
})

test('login refuses cross-site posts and oversized bodies', async (t) => {
  const h = await harness(t)
  assert.equal((await h.login(PASSWORD, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await h.login(PASSWORD, { 'Sec-Fetch-Site': 'same-site' })).status, 403)
  const large = await h.request('/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'password=' + 'x'.repeat(5000),
  })
  assert.equal(large.status, 413)
  assert.equal(large.headers.get('set-cookie'), null)
})

test('panels report a missing volume instead of failing', async (t) => {
  for (const file of [undefined, join(tmpdir(), 'rgp-admin-missing', 'nowhere', 'players.sqlite')]) {
    const h = await harness(t, { file })
    const cookie = await h.signIn()
    const totals = await h.request('/admin/api/panels/totals', { cookie })
    assert.equal(totals.status, 200)
    assert.deepEqual((await totals.json()).data, { players: null, races: null, dailySince: null })
    const trends = await (await h.request('/admin/api/panels/trends', { cookie })).json()
    assert.equal(trends.data.series, null)
    assert.equal((await h.request('/admin/api/panels/nope', { cookie })).status, 404)
  }
})
