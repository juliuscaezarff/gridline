// Chrome oracle for the signed-in traffic panel. No real token, data or network.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as wait } from 'node:timers/promises'
import { fixture, seed, now as clock } from '../support/traffic-history.js'
import { chromium } from 'playwright'
import {
  assertPrivate,
  dataFor,
  deployment,
  east,
  environment,
  sample,
  token,
  west,
} from '../support/railway-traffic.js'

const zone = 'Asia/Kolkata'
const day = 86400000
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(Date.now())
const midnight = Date.parse(today + 'T00:00:00+05:30')
const shots = 'test-results/traffic'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'traffic-admin-'))
const archiveDir = mkdtempSync(join(tmpdir(), 'traffic-restart-'))
const file = join(archiveDir, 'players.sqlite')
seed(file)
let source
const path = '/admin/api/panels/traffic'
const password = 'local test traffic password'
const deployments = [deployment('current', midnight), deployment('prior', midnight - 10 * day, midnight)]
const rows = sample(midnight)
const logs = { current: rows.slice(3), prior: rows.slice(0, 3) }
let calls = 0
let deny = false
const errors = []
const fake = createServer(async (req, res) => {
  try {
    calls++
    assert.equal(req.url, '/graphql/v2')
    assert.equal(req.headers['project-access-token'], token)
    assert.equal(req.headers.authorization, undefined)
    let input = ''
    for await (const chunk of req) input += chunk
    const { query, variables } = JSON.parse(input)
    res.setHeader('Content-Type', 'application/json')
    if (deny) return res.end(JSON.stringify({ errors: [{ message: 'Unauthorized ' + token }] }))
    if (query.includes('TrafficHttpLogs')) {
      for (const field of Object.keys(rows[0])) assert.ok(query.includes(field))
    }
    res.end(JSON.stringify({ data: dataFor(query, variables, source.deployments, source.logs) }))
  } catch (e) {
    errors.push(e)
    res.writeHead(500).end()
  }
})
fake.listen(0, '127.0.0.1')
await once(fake, 'listening')
let browser
async function check(mode) {
  deny = mode === 'error'
  const historical = mode === 'archive' || mode === 'expired'
  const status = historical ? 'ok' : mode
  const when = mode === 'expired' ? clock + 10 * day : clock
  source = historical ? fixture() : { deployments, logs }
  if (mode === 'expired') source = { deployments: [deployment('new', when - day)], logs: { new: [] } }
  const before = calls
  const env = {
    ...process.env,
    ...environment,
    PORT: '0',
    PLAYER_DATA_DIR: historical ? archiveDir : dir,
    TRAFFIC_TEST_NOW: historical ? String(when) : '',
    ADMIN_PASSWORD: password,
    RAILWAY_PROJECT_NAME: 'redline-gp',
    RAILWAY_ENVIRONMENT_NAME: 'production',
    RAILWAY_SERVICE_NAME: 'redline',
    FAKE_RAILWAY_PORT: String(fake.address().port),
    RAILWAY_LOGS_TOKEN: mode === 'setup' ? '' : token,
  }
  const child = spawn(process.execPath, ['--import', './tests/support/traffic-loopback.mjs', 'server.js'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let captured = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (captured += chunk))
  try {
    const [ready] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(ready)[1]
    if (historical) {
      // Wait for a durable aggregate before sending even the first guest request.
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        let saved
        for (let i = 0; i < 200 && saved !== when; i++) {
          await wait(50)
          if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='traffic_sync'").get())
            saved = db.prepare('SELECT completed FROM traffic_sync').get()?.completed
        }
        assert.equal(saved, when)
        assert.equal(db.prepare('SELECT sum(earlier) AS n FROM traffic_slots').get().n, 6)
        assert.equal(db.prepare("SELECT value FROM race_notes WHERE key='baseline'").get().value, '7')
        assert.equal(db.prepare('SELECT sum(total) AS n FROM races').get().n, 9)
      } finally {
        db.close()
      }
    }
    const beforeGuest = calls
    const guest = await fetch(base + path)
    assert.equal(guest.status, 401)
    assertPrivate(assert, await guest.text())
    assert.equal((await fetch(base + '/health')).status, 200)
    if (mode !== 'ok') assert.equal(calls, beforeGuest)
    let storageState
    for (const [name, width, height, colorScheme] of [
      ['phone', 390, 844, 'light'],
      ['desktop', 1280, 900, 'dark'],
      ['phone', 390, 844, 'dark'],
      ['desktop', 1280, 900, 'light'],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme,
        timezoneId: zone,
        locale: 'en-US',
        isMobile: name === 'phone',
        hasTouch: name === 'phone',
        storageState,
      })
      const page = await context.newPage()
      page.setDefaultTimeout(12000)
      page.on('pageerror', (e) => errors.push(e))
      page.on('console', (e) => {
        captured += e.text()
      })
      page.on('request', (r) => {
        if (!r.url().startsWith(base)) errors.push(Error('Unexpected browser request'))
      })
      const response = page.waitForResponse((r) => r.url().startsWith(base + path + '?'))
      await page.goto(base + '/admin')
      if (!storageState) {
        await page.fill('#password', password)
        await page.getByRole('button', { name: 'Sign in' }).click()
      }
      const api = await response
      assert.equal(api.status(), 200)
      assert.equal(api.headers()['cache-control'], 'no-store')
      const raw = await api.text()
      assertPrivate(assert, raw)
      const { data } = JSON.parse(raw)
      assert.equal(data.status, status)
      assert.match(data.zone, /^Asia\/(Calcutta|Kolkata)$/)
      const panel = page.locator('#panel-traffic')
      await panel.locator('[data-traffic-state="' + status + '"]').waitFor()
      await page.locator('#panel-totals[data-state=ready]').waitFor()
      await page.locator('#panel-trends[data-state=ready]').waitFor()
      storageState = await context.storageState()
      if (mode === 'setup') {
        for (const term of [
          'Connect Railway logs',
          'Settings → Tokens',
          'project token',
          'RAILWAY_LOGS_TOKEN',
        ])
          assert.ok((await panel.innerText()).includes(term))
      } else if (historical) {
        const card = panel.locator('[data-chart=earlier]')
        assert.deepEqual(await card.locator('[data-reports]').allTextContents(), ['2', '0', '1', '3'])
        assert.equal(await card.locator('.chart-sum b').innerText(), '6')
        assert.equal(await card.locator('small').count(), 2)
        assert.equal(await card.locator('time').first().getAttribute('datetime'), '2026-04-01')
        await card.locator('summary').click()
        assert.deepEqual(await card.locator('td').allTextContents(), ['1', '2'])
        const dayRows = panel.locator('.traffic-days')
        for (const [date, requests] of [
          ['01', 3],
          ['02', 0],
          ['03', 6],
          ['04', 11],
        ]) {
          const tr = dayRows.locator('[data-day="2026-04-' + date + '"]')
          assert.equal(await tr.locator('[data-field=requests]').innerText(), String(requests))
          assert.equal(await tr.locator('[data-field=visits]').innerText(), date === '02' ? '0' : '1')
        }
        const missing = mode === 'archive' ? '2026-03-31' : '2026-04-05'
        assert.equal(await dayRows.locator(`[data-day="${missing}"] td`).innerText(), 'Not tracked')
        await page.evaluate(() => document.fonts.ready)
        await card.screenshot({ path: shots + '/' + mode + '-history-' + name + '-' + colorScheme + '.png' })
      } else if (mode === 'error') {
        assert.equal(data.error.code, 'unauthorized')
        assert.ok(data.lastGood > 0)
        assert.match(await panel.getByRole('alert').innerText(), /Last successful read/)
        assert.equal((await fetch(base + '/health')).status, 200)
      } else {
        await panel.locator('svg .hit').last().waitFor()
        assert.equal(data.partial, false)
        const tiles = () => panel.locator('.tile .value').allTextContents()
        const list = (id) =>
          panel
            .locator('[data-list="' + id + '"] .bar-row')
            .evaluateAll((nodes) =>
              Object.fromEntries(nodes.map((n) => [n.dataset.key, Number(n.dataset.count)])),
            )
        const expected = {
          '/': 6,
          '/how-to-play.html': 1,
          '/health': 1,
          '/mark.svg': 1,
          '/api/played': 1,
          '/race': 1,
          probes: 1,
        }
        assert.deepEqual(await tiles(), ['5', '3', '12', '1', '8.3%', '16.7%', '60 ms', '120 ms'])
        assert.deepEqual(await list('regions'), { [east]: 8, [west]: 4 })
        assert.deepEqual(await list('paths'), expected)
        assert.deepEqual(
          await panel.locator('.traffic-days tbody tr').first().locator('td').allTextContents(),
          ['3', '2', '10', '10%', '20%', '50', '90'],
        )
        assert.equal(await panel.locator('.traffic-days tbody tr').first().getAttribute('data-day'), today)
      }
      await page.evaluate(() => document.fonts.ready)
      assertPrivate(assert, await page.content())
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'sideways overflow',
      )
      await page.evaluate(() => window.scrollTo(0, 0))
      const clip = await panel.boundingBox()
      await page.screenshot({
        path: shots + '/' + mode + '-' + name + '-' + colorScheme + '.png',
        clip,
        fullPage: true,
      })
      if (mode === 'ok') {
        const choose = (label) => panel.getByRole('button', { name: label, exact: true }).click()
        await choose('Today')
        assert.deepEqual(await panel.locator('.tile .value').allTextContents(), [
          '3',
          '2',
          '10',
          '1',
          '10%',
          '20%',
          '50 ms',
          '90 ms',
        ])
        assert.deepEqual(
          await panel
            .locator('.traffic-list .bar-row')
            .evaluateAll((nodes) =>
              Object.fromEntries(nodes.map((n) => [n.dataset.key, Number(n.dataset.count)])),
            ),
          {
            [east]: 8,
            [west]: 2,
            '/': 4,
            '/how-to-play.html': 1,
            '/health': 1,
            '/mark.svg': 1,
            '/api/played': 1,
            '/race': 1,
            probes: 1,
          },
        )
        await choose('By day')
        assert.deepEqual(await panel.locator('.tile .value').allTextContents(), [
          '2',
          '2',
          '2',
          '0',
          '0%',
          '0%',
          '110 ms',
          '120 ms',
        ])
        await choose('90 days')
        assert.equal(await panel.locator('.traffic-days tbody tr').count(), 90)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await context.close()
    }
    assert.equal(calls - before, { setup: 0, ok: 4, error: 1, archive: 4, expired: 3 }[mode])
    assert.deepEqual(errors, [])
    console.log('Traffic ' + mode + ' passed at 390 and 1280 px, light and dark')
  } finally {
    if (child.exitCode === null) {
      child.kill()
      await once(child, 'exit')
    }
    assertPrivate(assert, captured)
  }
}
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  for (const mode of ['setup', 'ok', 'error', 'archive', 'expired']) await check(mode)
} finally {
  await browser?.close()
  fake.close()
  rmSync(archiveDir, { recursive: true, force: true })
  rmSync(dir, { recursive: true, force: true })
}
