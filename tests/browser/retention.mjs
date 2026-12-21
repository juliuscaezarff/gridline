// Feed a known IST history through the real routes. The clock lives only in
// this child process. There is no way for a client to backdate a report.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { browser as userAgent } from '../support/railway-traffic.js'

const password = 'retention test password'
const shots = 'test-results/retention'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-retention-browser-'))
const [legacy, a, b, c, d, e, f] = Array.from({ length: 7 }, () => randomUUID())
const db = new DatabaseSync(join(dir, 'players.sqlite'))
db.exec('CREATE TABLE players (digest BLOB PRIMARY KEY) WITHOUT ROWID')
db.prepare('INSERT INTO players VALUES (?)').run(createHash('sha256').update(legacy).digest())
db.close()

const script = `
  let day = 0
  Date.now = () => Date.parse('2026-01-30T19:00Z') + day * 86400000
  process.on('message', n => { day = n; process.send(n) })
  await import('./server.js')
`
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: password }
delete env.RAILWAY_ENVIRONMENT_ID
delete env.RAILWAY_LOGS_TOKEN
const server = spawn(process.execPath, ['--input-type=module', '-e', script], {
  env,
  stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
})
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  const addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  const base = 'http://' + addr
  const post = async (path, headers = {}, status = 204) => {
    const response = await fetch(base + '/api/' + path, { method: 'POST', headers })
    assert.equal(response.status, status, path)
    assert.equal(await response.text(), '')
  }
  async function drive(day, visits, ids, races) {
    server.send(day)
    const [set] = await once(server, 'message', { signal: AbortSignal.timeout(3000) })
    assert.equal(set, day)
    for (let i = 0; i < visits; i++) await post('visit', { 'User-Agent': userAgent })
    for (const id of ids) await post('played', { 'X-Player-Id': id })
    for (const kind of races) await post('raced', { 'X-Race': kind })
  }
  await drive(0, 10, [legacy, a, b, c, d, a, legacy], ['solo', 'solo', 'solo-finish', 'practice'])
  await drive(1, 6, [a, a, b, e], ['solo'])
  await drive(5, 4, [a, c, e, e], ['solo', 'solo', 'solo-finish'])
  await drive(6, 1, [legacy], [])
  await drive(8, 7, [legacy, d, e, f, f], ['solo', 'solo', 'practice', 'solo-finish', 'solo-finish'])
  assert.equal((await fetch(base + '/api/visit')).status, 405)
  await post('visit', { 'Sec-Fetch-Site': 'cross-site' }, 403)
  await post('visit', { 'User-Agent': userAgent + ' ExampleBot/1.0' })
  await post('visit', { 'User-Agent': 'curl/8.0' })

  const ws = new WebSocket('ws://' + addr + '/race')
  await once(ws, 'open', { signal: AbortSignal.timeout(5000) })
  for (const [type, expected] of [
    ['create', 'lobby'],
    ['start', 'race'],
  ]) {
    ws.send(JSON.stringify({ type }))
    const [raw] = await once(ws, 'message', { signal: AbortSignal.timeout(5000) })
    assert.equal(JSON.parse(raw).type, expected)
  }
  ws.terminate()

  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  // Use the traffic tests' browser UA, since the visit handler skips headless crawlers.
  const game = await browser.newPage({ userAgent })
  await game.context().addCookies([{ name: 'check', value: 'omit', url: base }])
  const [visit] = await Promise.all([game.waitForResponse('**/api/visit'), game.goto(base + '/?room=ABCDE')])
  assert.equal(visit.status(), 204)
  for (const name of ['x-player-id', 'referer', 'cookie'])
    assert.equal(await visit.request().headerValue(name), null)
  assert.equal(visit.request().postData(), null)
  await game.close()

  for (const width of [390, 1280]) {
    for (const colorScheme of ['light', 'dark']) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        isMobile: width === 390,
        hasTouch: width === 390,
        locale: 'en-GB',
        timezoneId: 'America/New_York',
        colorScheme,
      })
      page.setDefaultTimeout(12000)
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      assert.equal((await page.goto(base + '/admin')).status(), 401)
      await page.fill('#password', password)
      await page.click('button[type=submit]')
      const panel = page.locator('[data-panel="retention"][data-state="ready"]')
      await panel.locator('.hit').first().waitFor()
      assert.match(await panel.textContent(), /since 2026-01-31/)
      assert.match(await panel.textContent(), /Earlier driving history is unavailable/)
      assert.match(
        await panel.locator('.play-funnel').textContent(),
        /since 2026-01-31 IST. Earlier visits and conversions are unavailable/,
      )
      assert.equal(await panel.locator('.play-funnel option').count(), 9)
      assert.deepEqual(await panel.locator('.tile .value').allTextContents(), ['4', '6', '40%', '50%'])
      assert.match(await panel.locator('[data-stat=dau]').textContent(), /1 new · 3 returning/)
      assert.match(await panel.locator('[data-stat=d1]').textContent(), /2 of 5/)
      assert.match(await panel.locator('[data-stat=d7]').textContent(), /2 of 4/)
      assert.equal(await panel.locator('.hit').count(), 14)
      assert.equal(await panel.locator('.hit').first().getAttribute('data-total'), 'untracked')
      const cells = (selector) => panel.locator(selector + ' td').allTextContents()
      for (const [day, n, r] of [
        ['2026-01-31', 4, 1],
        ['2026-02-01', 1, 2],
        ['2026-02-05', 0, 3],
        ['2026-02-08', 1, 3],
      ]) {
        assert.deepEqual(await cells(`[data-day="${day}"]`), [String(n), String(r), String(n + r)])
        assert.equal(await panel.locator(`.hit[data-day="${day}"]`).getAttribute('data-total'), String(n + r))
      }
      assert.equal(await panel.locator('[data-cohort]').count(), 3)
      assert.deepEqual(await panel.locator('.cohort-age').allTextContents(), ['Today · Day 0', 'Day 7'])
      assert.deepEqual(await cells('[data-cohort="2026-01-31"]'), ['4', '50% (2)', '50% (2)'])
      assert.deepEqual(await cells('[data-cohort="2026-02-01"]'), ['1', '0% (0)', 'Pending'])
      assert.deepEqual(await cells('[data-cohort="2026-02-08"]'), ['1', 'Pending', 'Pending'])
      const funnel = () => cells('.play-funnel')
      assert.deepEqual(await funnel(), ['8', '—', '4', '50%', '3', '75%', '2', '66.7%'])
      const select = panel.locator('select')
      await select.selectOption('2026-01-31')
      assert.deepEqual(await funnel(), ['10', '—', '5', '50%', '2', '40%', '1', '50%'])
      await select.selectOption('2026-02-05')
      assert.deepEqual(await funnel(), ['4', '—', '3', '75%', '2', '66.7%', '1', '50%'])
      await select.selectOption('2026-02-08')
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(errors, [])
      const { y, height } = await panel.boundingBox()
      await page.screenshot({
        path: `${shots}/${width}-${colorScheme}.png`,
        fullPage: true,
        clip: { x: 0, y: Math.floor(y) - 8, width, height: Math.ceil(height) + 16 },
      })
      // On the last page, also simulate an unreadable launch baseline.
      if (width === 1280 && colorScheme === 'dark') {
        const store = new DatabaseSync(join(dir, 'players.sqlite'))
        store.exec(`UPDATE retention_days SET prior_starts = NULL, prior_finishes = NULL
          WHERE day = (SELECT min(day) FROM retention_days)`)
        store.close()
        await page.reload()
        await select.selectOption('2026-01-31')
        assert.deepEqual(await funnel(), ['10', '—', '5', '50%', '—', '—', '—', '—'])
        const warning = panel.getByText('Race counts are unavailable for this day.')
        assert.ok(await warning.isVisible())
        await select.selectOption('2026-02-08')
        assert.ok(!(await warning.isVisible()))
        assert.deepEqual(await funnel(), ['8', '—', '4', '50%', '3', '75%', '2', '66.7%'])
      }
      await page.close()
    }
  }
  console.log(
    'Retention passed. DAU 4 (1 new, 3 returning), WAU 6, D1 40%, D7 50%, funnel 8 → 4 → 3 → 2. Screenshots in ' +
      shots,
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
