// A signed-in, local dashboard across a year boundary. The admin handler,
// stores and panels are real. Only the clock, past counts and room are fixtures.
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'admin-coverage-'))
const password = randomUUID()
const zone = 'Asia/Kolkata'
const shots = 'test-results/admin-coverage'
mkdirSync(shots, { recursive: true })
const now = Date.parse('2026-01-05T16:47:00+05:30')
const day = 86400000
const first = now - 9 * day - 4 * 3600000
const mixStart = first + day
process.env.PLAYER_DATA_DIR = dir
delete process.env.ADMIN_PASSWORD
delete process.env.RAILWAY_LOGS_TOKEN
// Seed any counters that initialise on import in the same calendar as the test.
const systemTime = Date.now
Date.now = () => first
const { openStats, dataFile } = await import('../../server/stats.js')
const { createAdmin } = await import('../../server/admin/index.js')
const { trackLive } = await import('../../server/live.js')
await import('../../server/race-count.js')
await import('../../server/player-count.js')
Date.now = systemTime
openStats(dataFile).close()
const db = new DatabaseSync(dataFile)
const start = db.prepare('UPDATE stats_notes SET value=? WHERE key=?')
start.run(new Date(first).toISOString(), 'since')
start.run(new Date(mixStart).toISOString(), 'mix-since')
start.run(new Date(mixStart).toISOString(), 'multiplayer-since')
db.prepare("UPDATE race_notes SET value=? WHERE key='since'").run(new Date(first - day).toISOString())
const stats = openStats(dataFile)
let players = 0,
  solo = 0,
  online = 0,
  practice = 0,
  finished = 0
for (const [i, n] of [18, 42, 38, 0, 24, 57, 33, 27, 19, 14].entries()) {
  if (!n) continue
  const at = now - (9 - i) * day
  const bump = (key, value) => value && stats.bump(key, value, at)
  const o = Math.floor(n / 4)
  bump('races.solo', n)
  solo += n
  bump('races.online', o)
  online += o
  bump('races.practice', o + 2)
  practice += o + 2
  bump('races.solo-finish', 2 * o)
  finished += 2 * o
  bump('players', n * 2)
  players += n * 2
  if (at < mixStart) continue
  for (const [dimension, values] of Object.entries({
    difficulty: { beginner: n - 2 * o, intermediate: o, hard: o },
    laps: { 1: n - o, 3: o },
    qualifying: { on: o, off: n - o },
    gearbox: { manual: n - 2 * o, automatic: 2 * o },
    input: { keyboard: n - o, controller: o - 1, touch: 1 },
    device: { desktop: n - o, mobile: o },
  })) {
    for (const [key, value] of Object.entries(values)) bump('mix.solo.' + dimension + '.' + key, value)
  }
}
db.prepare(
  'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<?) INSERT INTO players SELECT randomblob(32) FROM n',
).run(players + 710)
for (const [kind, value] of Object.entries({ solo, online, practice, 'solo-finish': finished }))
  db.prepare('INSERT INTO races VALUES (?,?)').run(kind, value)
stats.peak('peak.connections', 12, now - 3600000)
stats.peak('peak.site', 34, now - 7200000)
const clients = [1, 2, 3].map((id) => ({ readyState: 1, player: { id } }))
const room = { sockets: clients, away: new Map(), state: { cars: clients.map((c) => c.player) } }
const live = trackLive({
  wss: { clients },
  rooms: [room],
  now: () => now,
  keep: () => {},
  presence: { purge() {}, counts: () => ({ solo: 4, online: 3, total: 7 }) },
})
live.started('solo')
const admin = createAdmin({ password, now: () => now, file: dataFile, stats })
const server = createServer(async (req, res) => {
  if (!(await admin(req, res, new URL(req.url, 'http://localhost')))) res.writeHead(404).end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/admin'
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  for (const width of [1280, 390]) {
    const mobile = width === 390
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 900 },
      timezoneId: zone,
      locale: 'en-IN',
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    await page.clock.install({ time: now })
    assert.equal((await page.goto(url)).status(), 401)
    await page.fill('#password', password)
    await page.click('[type=submit]')
    const trend = page.locator('#panel-trends')
    const mix = page.locator('#panel-mix')
    const race = trend.locator('[data-chart=races]')
    const hits = race.locator('.hit')
    const tip = race.locator('.tip')
    const ready = async () => {
      await page.locator('.panel-body[aria-busy=true]').first().waitFor({ state: 'detached' })
      await hits.last().waitFor()
      await mix.locator('.mix-card').first().waitFor()
      await page.evaluate(() => document.fonts.ready)
    }
    const fits = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      assert.ok(overflow <= 0, `${width} overflow by ${overflow}px`)
      assert.equal(await page.locator('.panel[data-state=error]').count(), 0)
    }
    await ready()
    await fits()
    assert.equal(await hits.count(), 14)
    assert.equal(await race.locator('.chart-sum b').innerText(), String(solo + online))
    assert.match(await trend.locator('.period').innerText(), /27 Dec 2025 12:47.*5 Jan 2026 16:47/)
    assert.equal(await hits.nth(3).getAttribute('data-total'), 'untracked')
    assert.match(
      await hits.nth(4).getAttribute('aria-label'),
      /Partial.*12:47.*22 \(18 solo, 4 multiplayer\)/,
    )
    assert.equal(await hits.nth(7).getAttribute('data-total'), '0')
    assert.equal(await race.locator('.partial-day').count(), 2)
    assert.equal(await race.locator('.zero').count(), 1)
    assert.match(await mix.locator('[data-since]').innerText(), /Tracked since 28 Dec 2025 12:47 UTC\+05:30/)
    for (const panel of [trend, mix, page.locator('#panel-live')])
      assert.doesNotMatch(await panel.innerText(), /\bonline\b/i)
    const capture = async (label) => page.screenshot({ path: `${shots}/${width}-${label}.png` })
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      await page.screenshot({ path: `${shots}/${width}-${colorScheme}.png`, fullPage: true })
    }

    await page.locator('.sections summary').click()
    await page.locator('.sections a[href="#panel-trends"]').click()
    await page.waitForURL(url + '#panel-trends')
    const anchored = () =>
      page.waitForFunction(() => {
        const y = document.querySelector('#panel-trends').getBoundingClientRect().top
        return y >= document.querySelector('.top').getBoundingClientRect().bottom && y < 120
      })
    await anchored()
    await page.reload()
    await ready()
    await anchored()
    await trend.getByRole('button', { name: '30 days' }).click()
    await hits.nth(29).waitFor()
    assert.equal(await hits.count(), 30)
    assert.doesNotMatch(await race.innerText(), /in 30 days/)
    if (mobile) {
      await hits.nth(20).tap()
    } else {
      const range = trend.getByRole('button', { name: '30 days' })
      await range.focus()
      await hits.nth(20).hover()
      await tip.waitFor()
      await page.keyboard.press('Escape')
      await tip.waitFor({ state: 'hidden' })
      assert.ok(await range.evaluate((button) => button === document.activeElement))
      await page.mouse.move(0, 0)
      await hits.last().focus()
      await page.keyboard.press('Home')
      assert.match(await tip.innerText(), /Not tracked/)
      await page.keyboard.press('End')
      for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft')
    }
    await tip.waitFor()
    assert.match(await tip.innerText(), /Partial.*12:47/)
    await fits()
    await capture(mobile ? 'touch' : 'keyboard')
    if (mobile) {
      await trend.locator('h2').tap()
      await tip.waitFor({ state: 'hidden' })
      await hits.nth(23).tap()
    } else {
      await page.keyboard.press('Escape')
      await tip.waitFor({ state: 'hidden' })
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    }
    assert.match(await tip.innerText(), /Total\s*0/)
    await race.locator('summary').click()
    const rows = race.locator('tbody tr')
    assert.match(await rows.nth(9).innerText(), /Partial.*12:47/)
    assert.match(await rows.nth(10).innerText(), /Not tracked/)
    assert.deepEqual(await rows.nth(6).locator('td').allTextContents(), ['0', '0', '0'])
    await hits.nth(20).focus()
    const refresh = page.waitForResponse((r) => r.url().includes('/panels/trends?'))
    await page.clock.fastForward(300000)
    await refresh
    await ready()
    await race.locator('.hit[data-day="2025-12-27"]:focus').waitFor()
    assert.equal(await hits.count(), 30)
    assert.equal(await race.locator('details[open]').count(), 1)
    assert.match(await tip.innerText(), /Partial.*12:47/)
    await rows.nth(9).scrollIntoViewIfNeeded()
    await capture('days')
    await mix.getByRole('button', { name: '7 days' }).click()
    assert.match(await mix.locator('.mix-summary').innerText(), /30 Dec 2025/)
    await mix.getByRole('button', { name: 'Multiplayer' }).click()
    assert.match(await mix.locator('.mix-summary').innerText(), /Multiplayer/)
    if (mobile) {
      // An older observation arrives before the optional tracking note. The
      // first data tables must not displace a focused, open definition.
      await mix.getByRole('button', { name: '30 days' }).click()
      const definition = mix.locator('.definitions summary')
      await definition.click()
      await definition.focus()
      assert.equal(await mix.locator('.mix-card').count(), 0)
      for (const key of [
        'difficulty.hard',
        'laps.3',
        'qualifying.on',
        'gearbox.manual',
        'input.touch',
        'device.mobile',
      ])
        assert.ok(stats.bump('mix.online.' + key, 1, first - 2 * day))
      const update = page.waitForResponse((r) => r.url().includes('/panels/mix?'))
      await page.clock.fastForward(300000)
      await update
      await ready()
      await mix.locator('.definitions[open] summary:focus').waitFor()
      assert.equal(await mix.locator('.mix-summary').getAttribute('data-starts'), '1')
      assert.match(await mix.locator('.mix-summary').innerText(), /Earlier coverage unknown/)
      const daily = mix.locator('[data-dimension=difficulty] tbody')
      const earlier = daily.locator('tr[data-day="2025-12-25"]')
      assert.match(await earlier.textContent(), /Coverage unknown/)
      assert.equal(await earlier.locator('td').last().textContent(), '1')
      assert.equal(await daily.locator('tr[data-day="2025-12-26"]').count(), 0)
      await definition.click()
    }
    await mix.getByRole('button', { name: 'Solo' }).click()
    await mix.getByRole('button', { name: 'All time' }).click()
    assert.match(await mix.locator('.mix-summary').innerText(), /Tracked since 28 Dec 2025/)
    await mix.locator('summary').first().click()
    await page.setViewportSize({ width: 320, height: 780 })
    await fits()
    const dateCell = mix.locator('.mix-days[open] tbody th').first()
    assert.ok(
      await dateCell.evaluate(
        (cell) => cell.clientHeight < 4 * parseFloat(getComputedStyle(cell).lineHeight),
      ),
      'date and partial window remain legible on a narrow phone',
    )
    await mix.scrollIntoViewIfNeeded()
    await capture('320')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.evaluate(() => (document.documentElement.style.zoom = '2'))
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await fits()
    await capture('zoom')
    // Exercise the same shared chart with a mid-range gap. Trends themselves
    // have no per-day outage signal, so never infer one from missing events.
    await page.evaluate(async () => {
      document.documentElement.style.zoom = ''
      const { columns, tiles } = await import('/admin/static/kit.js')
      const days = [false, true, false, true, true].map((tracked, i) => ({
        key: '2026-01-0' + (i + 1),
        tracked,
        partial: i === 4,
        values: { starts: i === 1 ? 0 : i },
      }))
      document.querySelector('#panel-trends .panel-body').replaceChildren(
        tiles(
          [12345678, 1234567, 123456, 12345].map((value) => ({
            id: 'number',
            label: 'Race starts',
            value,
          })),
        ),
        columns({ label: 'Starts', series: [{ key: 'starts', label: 'Starts', tone: 'solo' }], days }),
      )
    })
    await page.setViewportSize({ width: 320, height: 780 })
    await trend.locator('.hit').first().waitFor()
    await trend.evaluate((el) => el.scrollIntoView())
    await trend.locator('.hit').nth(2).focus()
    assert.equal(await trend.locator('.untracked').count(), 2)
    assert.equal(await trend.locator('.zero').count(), 1)
    assert.match(await trend.locator('.tip').innerText(), /Not tracked/)
    await fits()
    assert.ok(
      await trend
        .locator('.tile .value')
        .evaluateAll((values) =>
          values.every((el) => el.offsetHeight < 1.5 * parseFloat(getComputedStyle(el).fontSize)),
        ),
      'large counts stay on one line',
    )
    await capture('gap')
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('Admin coverage passed. Screenshots in ' + shots)
} finally {
  await browser?.close()
  server.close()
  live.stop()
  db.close()
  stats.close()
  rmSync(dir, { recursive: true, force: true })
}
