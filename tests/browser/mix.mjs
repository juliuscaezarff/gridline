// Run the built game in Chrome. Only the last range check adds synthetic history.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { returningDriver } from '../support/returning-driver.mjs'
import { slotOf } from '../../server/stats.js'

const shots = 'test-results/mix'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-mix-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: 'local gameplay oracle' }
delete env.RAILWAY_ENVIRONMENT_ID
delete env.RAILWAY_LOGS_TOKEN
const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
const desktop = { viewport: { width: 1280, height: 900 } }
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
const button = (page, action) => page.locator(`#sheet button[data-a="${action}"]`).first()
const errors = []
const reports = []
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--disable-renderer-backgrounding'],
  })
  const open = async (options) => {
    const page = await browser.newPage({ ...options, timezoneId: 'Asia/Kolkata', locale: 'en-IN' })
    page.setDefaultTimeout(20000)
    page.on('pageerror', (e) => errors.push(e.message))
    return page
  }
  async function driver(options, name, path = '') {
    const page = await open({
      ...options,
      storageState: {
        cookies: [],
        origins: [{ origin: base, localStorage: [{ name: 'rgp1-name', value: name }] }],
      },
    })
    page.on('request', (request) => {
      if (request.url().endsWith('/api/raced')) reports.push(request.headers()['x-race'])
    })
    await returningDriver(page)
    await page.goto(base + path)
    return page
  }

  const solo = await driver(desktop, 'Solo Rider')
  for (const action of ['single', 'difficulty-beginner', 'garage', 'transmission-manual', 'save'])
    await button(solo, action).press('Enter')
  const [start] = await Promise.all([solo.waitForResponse('**/api/raced'), button(solo, 'go').press('Enter')])
  assert.equal(start.status(), 204)
  assert.equal(await start.request().headerValue('referer'), null)
  await solo.locator('#gearbox').filter({ hasText: 'MAN' }).waitFor()
  await solo
    .locator('#assist')
    .filter({ hasText: /Brake \+ steer assist/ })
    .waitFor()
  await solo.close()

  const practice = await driver(phone, 'Practice Rider')
  await button(practice, 'single').tap()
  const [session] = await Promise.all([
    practice.waitForResponse('**/api/raced'),
    button(practice, 'practice').tap(),
  ])
  assert.equal(session.status(), 204)
  assert.equal(await session.request().headerValue('referer'), null)
  await practice.locator('#gearbox').filter({ hasText: 'AUTO' }).waitFor()
  await practice.close()

  const host = await driver(desktop, 'First Racer')
  for (const action of ['multi', 'create']) await button(host, action).click()
  const code = await host.locator('.invite b').innerText()
  const guest = await driver(phone, 'Second Racer', '/?room=' + code)
  await button(guest, 'join').tap()
  await guest.locator('.invite').waitFor()
  // Only fields echoed by the server belong in the save confirmation.
  // A successful rename and gearbox change must return the guest to the room.
  await button(guest, 'garage').tap()
  await button(guest, 'transmission-manual').tap()
  await guest.locator('[data-a="transmission-manual"][aria-pressed="true"]').waitFor()
  await guest.fill('#driver-name', 'Guest Pilot')
  await button(guest, 'save').tap()
  await guest.locator('.invite').waitFor()
  const guestName = host.locator('.roster [role=listitem]').nth(1).locator('span')
  await guestName.filter({ hasText: 'Guest Pilot' }).waitFor()
  const savedName = () => guest.evaluate(() => localStorage.getItem('rgp1-name'))
  assert.equal(await savedName(), 'Guest Pilot')

  // The host owns the previous car. Reject the whole next save, including
  // the switch from touch to keys. The verified mix below must still say touch.
  await button(guest, 'garage').tap()
  await guest.fill('#driver-name', 'Rejected Draft')
  for (const action of ['driver-prev', 'transmission-auto', 'save'])
    await button(guest, action).press('Enter')
  await guest.locator('#toast').filter({ hasText: 'already on the grid' }).waitFor()
  assert.equal(await savedName(), 'Guest Pilot')
  assert.equal(await guestName.textContent(), 'Guest Pilot')
  assert.equal(await guest.inputValue('#driver-name'), 'Rejected Draft')
  await guest.locator('header [data-a="back"]').tap()
  await guest.locator('.invite').waitFor()
  for (const action of ['difficulty-hard', 'laps-3', 'qualifying-one']) {
    await button(host, action).click()
    await host.locator(`[data-a="${action}"][aria-pressed="true"]`).waitFor()
  }
  await guest.locator('.qualifying-choice').filter({ hasText: 'One flying lap' }).waitFor()
  await button(host, 'start').click()
  await Promise.all([host, guest].map((page) => page.locator('.flying-countdown').waitFor()))
  await guest.close()
  await host.close()
  assert.deepEqual(reports, ['solo', 'practice'])
  const report = execFileSync('npm', ['run', '--silent', 'race-count'], { env, encoding: 'utf8' })
  assert.match(report, /^Races: 2$/m)
  assert.match(report, /counted: 1 solo, 1 multiplayer/)
  assert.match(report, /^Practice sessions since then: 1$/m)

  const expected = {
    solo: {
      'difficulty.beginner': 1,
      'laps.1': 1,
      'qualifying.off': 1,
      'gearbox.manual': 1,
      'input.keyboard': 1,
      'device.desktop': 1,
    },
    practice: { 'difficulty.intermediate': 1, 'gearbox.automatic': 1, 'input.touch': 1, 'device.mobile': 1 },
    online: {
      'difficulty.hard': 1,
      'laps.3': 1,
      'qualifying.on': 1,
      'gearbox.manual': 1,
      'gearbox.automatic': 1,
      'input.keyboard': 1,
      'input.touch': 1,
      'device.desktop': 1,
      'device.mobile': 1,
    },
  }
  const panel = (page) => page.locator('#panel-mix[data-state="ready"]')
  async function check(page, mode, range) {
    const view = panel(page)
    for (const value of [mode, range]) await view.locator(`button[data-value="${value}"]`).click()
    const summary = view.locator('.mix-summary')
    assert.equal(await summary.getAttribute('data-mode'), mode)
    assert.equal(await summary.getAttribute('data-starts'), '1')
    assert.equal(await view.locator('.mix-card').count(), mode === 'practice' ? 4 : 6)
    const rows = await view
      .locator('.share')
      .evaluateAll((rows) =>
        rows.map((row) => [
          row.dataset.metric,
          Number(row.querySelector('b').textContent),
          row.querySelector('.share-pct').textContent,
        ]),
      )
    assert.ok(
      await view
        .locator('.share-value')
        .evaluateAll((items) =>
          items.every(
            (item) =>
              item.querySelector('.share-pct').getBoundingClientRect().left -
                item.querySelector('b').getBoundingClientRect().right >=
              8,
          ),
        ),
      'counts stay visually separated from the percentages',
    )
    const actual = {}
    for (const [metric, n, percent] of rows) {
      const [, m, dimension, value] = metric.split('.')
      assert.equal(m, mode)
      const two = mode === 'online' && ['gearbox', 'input', 'device'].includes(dimension)
      assert.equal(percent, n * (two ? 50 : 100) + '%', metric)
      if (n) actual[dimension + '.' + value] = n
    }
    assert.deepEqual(actual, expected[mode], mode + ', range ' + range)
    const daily = view.locator('[data-dimension="gearbox"] details')
    await daily.locator('summary').click()
    assert.deepEqual(
      await daily.locator('tbody tr:first-child td').allTextContents(),
      mode === 'online' ? ['50%', '50%', '2'] : mode === 'solo' ? ['100%', '0%', '1'] : ['0%', '100%', '1'],
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await daily.locator('summary').click()
  }

  const admin = await open(desktop)
  const api = base + '/admin/api/panels/mix'
  assert.equal((await admin.request.get(api)).status(), 401)
  await admin.goto(base + '/admin')
  await admin.fill('#password', env.ADMIN_PASSWORD)
  await admin.click('button[type=submit]')
  const view = panel(admin)
  await view.waitFor()
  assert.match(await view.locator('[data-since]').innerText(), /since .*UTC/i)
  const result = await admin.request.get(api)
  assert.equal(result.status(), 200)
  const mix = (await result.json()).data
  assert.ok(Date.parse(mix.since) <= mix.now)
  assert.deepEqual(
    mix.totals,
    Object.fromEntries(
      Object.entries(expected).flatMap(([mode, counts]) =>
        Object.entries(counts).map(([key, count]) => [`mix.${mode}.${key}`, count]),
      ),
    ),
  )
  for (const privateValue of [
    code,
    'Solo Rider',
    'Practice Rider',
    'First Racer',
    'Second Racer',
    'Guest Pilot',
    'Rejected Draft',
    '127.0.0.1',
  ])
    assert.ok(!JSON.stringify(mix).includes(privateValue))
  for (const range of [7, 30, 0]) for (const mode of Object.keys(expected)) await check(admin, mode, range)
  const storageState = await admin.context().storageState()
  for (const [size, options] of [
    ['desktop', desktop],
    ['phone', phone],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      const page = await open({ ...options, colorScheme, storageState })
      await page.goto(base + '/admin')
      await panel(page).waitFor()
      await page.evaluate(() => document.fonts.ready)
      for (const mode of ['solo', 'online', 'practice']) {
        await check(page, mode, 30)
        // A tall element screenshot scrolls the sticky toolbar over the rows.
        // Clip the full page at its normal scroll origin, keeping the viewport width.
        await page.evaluate(() => window.scrollTo(0, 0))
        const { y, height } = await panel(page).boundingBox()
        await page.screenshot({
          path: `${shots}/${mode}-${size}-${colorScheme}.png`,
          fullPage: true,
          clip: { x: 0, y: y - 8, width: options.viewport.width, height: height + 16 },
        })
      }
      await page.close()
    }
  }

  // Distinguish all three ranges and verify that days are local to the browser.
  const db = new DatabaseSync(join(dir, 'players.sqlite'))
  const ago = (days) => Date.now() - days * 86400000
  try {
    db.prepare("UPDATE stats_notes SET value = ? WHERE key = 'mix-since'").run(
      new Date(ago(42)).toISOString(),
    )
    const insert = db.prepare('INSERT INTO stats_slots VALUES (?, ?, ?)')
    for (const [days, n] of [
      [10, 2],
      [40, 4],
    ]) {
      insert.run(slotOf(ago(days)), 'mix.solo.difficulty.hard', n)
    }
    insert.run(slotOf(ago(10)), 'mix.solo.difficulty.beginner', 1)
    insert.run(slotOf(ago(10)), 'mix.solo.difficulty.unlisted', 100)
  } finally {
    db.close()
  }
  await admin.reload()
  await view.waitFor()
  for (const [range, total] of [
    [7, 1],
    [30, 4],
    [0, 8],
  ]) {
    await view.locator(`button[data-value="${range}"]`).click()
    assert.equal(await view.locator('.mix-summary').getAttribute('data-starts'), String(total))
    const rows = view.locator('[data-dimension=difficulty] tbody tr')
    assert.equal(await rows.count(), range || 30)
    if (range !== 7)
      assert.deepEqual(await rows.nth(10).locator('td').allTextContents(), ['33%', '0%', '67%', '3'])
  }
  assert.ok(!JSON.stringify(await (await admin.request.get(api)).json()).includes('unlisted'))
  assert.deepEqual(errors, [])
  console.log(
    'Gameplay mix passed in Chrome. Real solo, practice and two-driver qualifying starts, daily shares, ranges and CLI totals. Screenshots in ' +
      shots,
  )
} catch (error) {
  for (const page of browser?.contexts().flatMap((context) => context.pages()) ?? []) {
    console.error(
      'Last visible game screen',
      await page.locator('#sheet h1').allInnerTexts(),
      await page.locator('#toast').allInnerTexts(),
    )
  }
  console.error('Page errors', errors)
  throw error
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
