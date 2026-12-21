// Seed totals from before daily tracking and add today's counts via the real routes. Check that
// /admin shows the same totals as the CLIs, that today's bar holds today's
// races, and that nothing is visible without signing in. Screenshots go to
// test-results/admin/ at phone and desktop widths in light and dark.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket } from 'ws'

const PASSWORD = 'oracle admin password'
const ZONE = process.env.TZ_ID || 'Asia/Kolkata'
const shots = 'test-results/admin'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: PASSWORD }
delete env.RAILWAY_ENVIRONMENT_ID
delete env.RAILWAY_LOGS_TOKEN
const cli = (script, ...args) =>
  execFileSync(process.execPath, [`server/${script}.js`, ...args], { env, encoding: 'utf8' })
const dayKey = (ms) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms)
// Yesterday's counters have no trend slots. Use a relative cutoff to exercise local dates.
const since = new Date(Date.now() - 86400000).toISOString()
const db = new DatabaseSync(join(dir, 'players.sqlite'))
db.exec(`CREATE TABLE players (digest BLOB PRIMARY KEY) WITHOUT ROWID;
  CREATE TABLE races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  WITH RECURSIVE profiles(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM profiles WHERE n < 831)
    INSERT INTO players SELECT randomblob(32) FROM profiles;
  INSERT INTO races VALUES ('solo', 59), ('online', 3), ('solo-finish', 2), ('online-finish', 5), ('practice', 14)`)
db.prepare("INSERT INTO race_notes VALUES ('since', ?)").run(since)
db.close()
const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  const base = 'http://' + addr

  // Real routes only: browser reports, an online room start, and the CLI baseline.
  const startedDay = dayKey(Date.now())
  const repeat = randomUUID()
  for (const id of [repeat, randomUUID(), repeat]) {
    const r = await fetch(base + '/api/played', {
      method: 'POST',
      headers: { 'X-Player-Id': id, 'Sec-Fetch-Site': 'same-origin' },
    })
    assert.equal(r.status, 204)
  }
  for (const kind of ['solo', 'solo', 'solo', 'solo-finish', 'practice', 'practice']) {
    const r = await fetch(base + '/api/raced', { method: 'POST', headers: { 'X-Race': kind } })
    assert.equal(r.status, 204)
  }
  for (let room = 0; room < 2; room++) {
    const ws = new WebSocket('ws://' + addr + '/race')
    const queue = []
    ws.on('message', (raw) => queue.push(JSON.parse(raw)))
    await once(ws, 'open', { signal: AbortSignal.timeout(2000) })
    const next = async (type) => {
      for (;;) {
        if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(2000) })
        if (queue.shift().type === type) return
      }
    }
    ws.send(JSON.stringify({ type: 'create' }))
    await next('lobby')
    ws.send(JSON.stringify({ type: 'start' }))
    await next('race')
    ws.terminate()
  }
  cli('race-count', '--baseline', '998')
  const recordedDay = dayKey(Date.now())
  assert.equal(recordedDay, startedDay, `local midnight in ${ZONE} passed while recording; run again`)

  // The CLIs are the oracle.
  const players = Number(cli('player-count'))
  const report = cli('race-count')
  const read = (pattern) => pattern.exec(report).slice(1)
  const [races] = read(/^Races: (\d+)$/m).map(Number)
  const [sinceUtc, reports] = read(/^Driving reports before (\S+ \S+ UTC): (\d+) \(HTTP logs/m)
  assert.equal(sinceUtc, since.slice(0, 19).replace('T', ' ') + ' UTC')
  const [solo, online] = read(/\(counted: (\d+) solo, (\d+) multiplayer\)/).map(Number)
  const [finished, soloFinish, onlineFinish] = read(
    /^Finished since then: (\d+) \((\d+) solo, (\d+) multiplayer\)$/m,
  ).map(Number)
  const [practice] = read(/^Practice sessions since then: (\d+)$/m).map(Number)
  assert.deepEqual(
    [players, races, solo, online, finished, soloFinish, onlineFinish, practice, Number(reports)],
    [833, 67, 62, 5, 8, 3, 5, 16, 998],
    report,
  )
  assert.equal(races, solo + online)
  assert.doesNotMatch(report, /1,?065|estimated/i)

  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const options = (viewport, colorScheme, mobile) => ({
    viewport,
    colorScheme,
    timezoneId: ZONE,
    locale: 'en-IN',
    ...(mobile && { deviceScaleFactor: 3, isMobile: true, hasTouch: true }),
  })
  const phone = { width: 390, height: 844 }
  const desktop = { width: 1280, height: 900 }

  // Without a session: the sign-in form and nothing else.
  const guest = await browser.newContext(options(phone, 'light', true))
  const page = await guest.newPage()
  page.setDefaultTimeout(10000)
  const first = await page.goto(base + '/admin')
  assert.equal(first.status(), 401)
  assert.equal(first.headers()['cache-control'], 'no-store')
  assert.equal(first.headers()['x-robots-tag'], 'noindex')
  const loginHtml = await page.content()
  for (const value of [String(races), reports, sinceUtc.slice(0, 16), 'data-panel'])
    assert.ok(!loginHtml.includes(value), `sign-in page shows ${value}`)
  const unauthenticated = await page.evaluate(async () =>
    Promise.all(
      ['/admin/api/panels/totals', '/admin/api/panels/trends', '/admin/static/app.js'].map(async (path) => {
        const r = await fetch(path)
        return [path, r.status, await r.text()]
      }),
    ),
  )
  for (const [path, status, body] of unauthenticated) {
    assert.equal(status, 401, path)
    assert.ok(!body.includes(String(races)), path)
    assert.ok(!body.includes(reports), path)
  }
  await page.screenshot({ path: `${shots}/login-phone-light.png` })
  await page.fill('#password', 'not the password')
  await Promise.all([page.waitForURL('**/admin/login'), page.click('button[type=submit]')])
  assert.equal(await page.locator('.error').textContent(), 'Wrong password.')

  // Signing in shows the CLI totals.
  await page.fill('#password', PASSWORD)
  await Promise.all([page.waitForURL('**/admin'), page.click('button[type=submit]')])
  const ready = async (p) => {
    await p.locator('[data-panel="totals"][data-state="ready"]').waitFor()
    await p.locator('[data-panel="trends"][data-state="ready"]').waitFor()
    await p.locator('[data-chart="races"] svg .hit').first().waitFor()
  }
  await ready(page)
  // Compare both dates with the stored cutoffs, independent of the chart's selected range.
  const [localDate, daily] = await page.evaluate(async (iso) => {
    const { data } = await (await fetch('/admin/api/panels/trends')).json()
    const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    return [clock.format(Date.parse(iso)), clock.format(data.since)]
  }, since)
  assert.notEqual(daily, localDate)
  const checkFit = async (panel, name) => {
    const clipped = await panel.evaluate((section) =>
      [...section.querySelectorAll('*')]
        .filter(
          (el) =>
            el.clientWidth && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1),
        )
        .map((el) => el.className),
    )
    assert.deepEqual(clipped, [], name)
  }
  const checkTotals = async (p, name) => {
    const panel = p.locator('#panel-totals')
    await p.evaluate(() => document.fonts.ready)
    const value = async (stat) =>
      Number(await panel.locator(`[data-stat="${stat}"] .value`).getAttribute('data-value'))
    assert.equal(await value('players'), players)
    assert.equal(await value('races'), races)
    assert.equal(await value('finishes'), finished)
    assert.equal(await value('practice'), practice)
    assert.equal(await panel.locator('.tile').count(), 4)
    assert.match(await panel.locator('[data-stat="players"]').textContent(), /tracked browser profiles/)
    for (const [stat, counts] of [
      ['races', [solo, online]],
      ['finishes', [soloFinish, onlineFinish]],
    ]) {
      assert.deepEqual(await panel.locator(`[data-stat="${stat}"] .split span`).allTextContents(), [
        `${counts[0]} solo`,
        `${counts[1]} multiplayer`,
      ])
    }
    const coverage = panel.locator('.coverage')
    assert.equal(await coverage.getAttribute('data-since'), since)
    assert.equal(await coverage.locator('time').getAttribute('title'), sinceUtc)
    assert.equal(await coverage.locator('time').textContent(), localDate)
    assert.match(await coverage.innerText(), /Race starts, finishes and practice since/)
    assert.equal(await coverage.locator('b').textContent(), daily)
    // Check hidden copy and title attributes too. A dynamic timestamp can contain any three digits.
    const html = (await panel.innerHTML()).replaceAll(since, '')
    assert.doesNotMatch(html, /998|1,?065|estimat|baseline|HTTP logs|driving reports|api\/played/i)
    await checkFit(panel, name)
    await panel.screenshot({ path: `${shots}/totals-${name}.png`, scale: 'css' })
  }
  await checkTotals(page, 'phone-light')
  await page.reload()
  await ready(page)
  assert.equal(cli('race-count'), report)
  assert.equal(await page.locator('#panel-totals [data-stat="races"] .value').textContent(), String(races))
  assert.equal(await page.locator('#panel-totals .tile').count(), 4)

  // Today's bar holds today's races; the other charts agree.
  const today = async (chart) => {
    const hits = page.locator(`[data-chart="${chart}"] svg .hit`)
    const last = hits.last()
    assert.equal(
      await last.getAttribute('data-day'),
      recordedDay,
      `${chart}: the last bar is today in ${ZONE}`,
    )
    return Number(await last.getAttribute('data-total'))
  }
  assert.equal(await today('races'), 5)
  assert.equal(await today('players'), 2)
  assert.equal(await today('finishes'), 1)
  assert.equal(await today('practice'), 2)
  assert.equal(await page.locator('[data-chart="races"] svg .hit').count(), 14)
  assert.ok(
    (await page.locator('[data-chart="races"] svg .hit').first().getAttribute('data-total')) === 'untracked',
    'days before tracking are marked, never zero',
  )
  const racesLabel = await page.locator('[data-chart="races"] svg .hit').last().getAttribute('aria-label')
  assert.match(racesLabel, /: 5 \(3 solo, 2 multiplayer\)$/)
  // A tap on a phone keeps the day's tooltip open; a tap elsewhere closes it.
  const tip = page.locator('[data-chart="races"] .tip')
  await page.locator('[data-chart="races"] svg .hit').last().tap()
  await page.waitForTimeout(300)
  assert.ok(await tip.isVisible(), 'a tap shows the day tooltip')
  assert.match(await tip.textContent(), /Solo\s*3.*Multiplayer\s*2.*Total\s*5/)
  await page.locator('[data-panel="totals"] h2').tap()
  await page.waitForTimeout(300)
  assert.ok(!(await tip.isVisible()), 'a tap elsewhere hides it')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 0, `phone layout scrolls sideways by ${overflow}px`)
  await page.screenshot({ path: `${shots}/dashboard-phone-light.png`, fullPage: true })

  // The same session at other sizes and in dark mode.
  const state = await guest.storageState()
  for (const [name, viewport, scheme, mobile] of [
    ['phone-dark', phone, 'dark', true],
    ['desktop-light', desktop, 'light', false],
    ['desktop-dark', desktop, 'dark', false],
  ]) {
    const context = await browser.newContext({ ...options(viewport, scheme, mobile), storageState: state })
    const p = await context.newPage()
    p.setDefaultTimeout(10000)
    await p.goto(base + '/admin')
    await ready(p)
    await checkTotals(p, name)
    const sideways = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(sideways <= 0, `${name} scrolls sideways by ${sideways}px`)
    if (!mobile) {
      await p.locator('[data-chart="races"] svg .hit').last().focus()
      assert.ok(await p.locator('[data-chart="races"] .tip').isVisible(), 'focus shows the day tooltip')
    }
    await p.screenshot({ path: `${shots}/dashboard-${name}.png`, fullPage: true })
    if (name === 'desktop-light') {
      await p.click('.choice button[data-value="30"]')
      await p.locator('[data-chart="races"] svg .hit').nth(29).waitFor()
      assert.equal(await p.locator('[data-chart="races"] svg .hit').count(), 30)
      await p.screenshot({ path: `${shots}/dashboard-desktop-light-30.png`, fullPage: true })
    }
    await context.close()
  }

  // Six digits with Indian grouping exceed half a phone row at the normal headline size.
  await page.route('**/admin/api/panels/totals*', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    json.data.players = 888888
    await route.fulfill({ response, json })
  })
  await page.reload()
  await ready(page)
  await page.evaluate(() => document.fonts.ready)
  const large = page.locator('#panel-totals [data-stat="players"] .value')
  assert.equal(await large.textContent(), '8,88,888')
  assert.ok(await large.evaluate((el) => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1))
  await checkFit(page.locator('#panel-totals'), 'phone with six-digit counts')
  await page.unroute('**/admin/api/panels/totals*')

  // Signing out ends the session for this cookie everywhere.
  await Promise.all([page.waitForURL('**/admin'), page.click('form[action="/admin/logout"] button')])
  assert.equal(await page.locator('#password').count(), 1)
  assert.equal(await page.evaluate(async () => (await fetch('/admin/api/panels/totals')).status), 401)
  const replay = await browser.newContext({ ...options(phone, 'light', true), storageState: state })
  const again = await (await replay.newPage()).goto(base + '/admin/api/panels/totals')
  assert.equal(again.status(), 401, 'a copy of the signed-out cookie is refused')
  console.log(
    `Admin oracle passed in ${ZONE}: ${players} players, ${races} races (${solo} solo + ${online} multiplayer), today 5. Earlier reports excluded. Screenshots in ${shots}/`,
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
