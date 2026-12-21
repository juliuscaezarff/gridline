// A real Beginner lap in Chrome, ranked under a nickname and shown on the
// results screen, the in-game Leaderboard and the public page in a fresh
// browser context. Then a server without a data directory: the board says it
// is unavailable, never retries in a loop, and practice still runs.
// Run `npm run build` first. The script starts its own server with a
// temporary PLAYER_DATA_DIR. Screenshots go to test-results/leaderboard/.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { stickTurn } from '../support/beginner-driver.js'
import { NAME_KEY } from '../../src/net/driver-name.js'
import { lapTime } from '../../src/ui/leaderboard-view.js'

const shots = 'test-results/leaderboard/'
mkdirSync(shots, { recursive: true })
const desktop = { width: 1280, height: 800 }
const phone = { width: 390, height: 844 }
const nickname = 'Oracle Racer'
const data = mkdtempSync(join(tmpdir(), 'rgp-leaderboard-browser-'))
const servers = []
async function serve(dir) {
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, RAILWAY_VOLUME_MOUNT_PATH: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  servers.push(server)
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  return 'http://127.0.0.1:' + /listening on (\d+)/.exec(line)[1]
}
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-gpu',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
})
let guest
const errors = []
const watch = (page) => {
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(45000)
  return page
}
// Only the browser Gamepad API is emulated, as in tests/browser/gamepad.mjs.
const controller = () => {
  const pad = {
    id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
    index: 0,
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
  }
  const buttons = { cross: 0, R2: 7 }
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  window.controllerInput = (values) => {
    for (const [key, value] of Object.entries(values)) {
      if (key === 'x') pad.axes[0] = value
      else pad.buttons[buttons[key]] = { value, pressed: value > 0.5 }
    }
  }
}

try {
  const base = await serve(data)
  const context = await browser.newContext({ viewport: desktop })
  await context.addInitScript(controller)
  const page = watch(await context.newPage())
  // Skip the briefing, but leave the driver name unset to exercise the real prompt.
  await page.addInitScript(() => {
    sessionStorage.setItem('rgp1-briefing-v1', 'seen')
    localStorage.setItem('rgp1-performance', '1')
  })
  const click = (action) => page.locator(`[data-a="${action}"]`).first().click()
  const pad = (values) =>
    page.evaluate(async (values) => {
      window.controllerInput(values)
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    }, values)
  async function reached(start, timeout = 1500) {
    const end = Date.now() + timeout
    do {
      if (race?.cars.find((c) => c.id === race.host)?.start === start) return true
      await page.waitForTimeout(50)
    } while (Date.now() < end)
    return false
  }

  // Steer from the server's snapshots, like a driver watching the road.
  let race,
    startLane,
    lastReport = 0,
    stick = 0
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      let message
      try {
        message = JSON.parse(payload)
      } catch {
        return
      }
      if (message.type !== 'race') return
      race = message
      const car = message.cars.find((c) => c.id === message.host)
      startLane ??= car.d
      if (car.s > 500 && guest?.readyState === WebSocket.OPEN) guest.close(1000)
      if (message.tick >= lastReport + 600) {
        lastReport = message.tick
        console.log('Driving', {
          t: message.tick / 60,
          s: Math.round(car.s),
          v: Math.round(car.v * 3.6),
          off: car.off,
          hits: car.hits,
          invalid: car.invalid,
        })
      }
      // Accelerate straight out of the grid box, then ease toward the
      // middle. A sharp turn at launch is hard to unwind on slow frames.
      const lane = startLane * Math.max(0, Math.min(1, (180 - car.s) / 150))
      const x = message.tick > 0 && car.start === 'away' ? stickTurn(car, lane) : 0
      if (x !== stick) {
        stick = x
        page.evaluate((x) => window.controllerInput({ x }), x).catch(() => {})
      }
    }),
  )

  page.on('response', (response) => {
    if (response.url().endsWith('/api/leaderboard/laps')) console.log('Lap response', response.status())
  })
  await page.goto(base)
  // A player who sets a name in Garage may never see the Play prompt.
  await click('garage')
  const disclosure = page.locator('#name-visibility')
  await disclosure.waitFor({ state: 'visible' })
  assert.match(await disclosure.innerText(), /public on the leaderboard/i)
  assert.equal(await page.locator('#driver-name').getAttribute('aria-describedby'), 'name-visibility')
  await click('back')
  await click('multi')
  await page.locator('.name-prompt input').fill(nickname)
  await page.locator('.name-prompt [value="save"]').click()
  await click('create')
  await page.locator('.room').waitFor()
  // Keep the launch clear of AI traffic. A second local seat waits on
  // the grid and leaves once the driver is well clear of the start.
  await click('fill')
  await page.locator('[data-a="fill"]').filter({ hasText: 'Off' }).waitFor()
  const code = await page.locator('.invite b').textContent()
  guest = new WebSocket(base.replace('http', 'ws') + '/race')
  await once(guest, 'open', { signal: AbortSignal.timeout(5000) })
  guest.send(JSON.stringify({ type: 'join', code, name: 'Pace Car' }))
  await click('difficulty-beginner')
  await page.locator('[data-a="difficulty-beginner"][aria-pressed="true"]').waitFor()
  await page.locator('[data-a="start"]:enabled').waitFor()
  // Keep the 3D drive light on shared runners. Capture results at full resolution.
  await page.setViewportSize({ width: 640, height: 400 })
  await click('start')
  await page
    .locator('#signal')
    .filter({ hasText: /Hold Cross/ })
    .waitFor()
  // Ensure the server actually sees the clutch after the menu release guard.
  // A dropped clutch packet must fail at launch, not after a five-minute wait.
  for (let attempt = 0; attempt < 3; attempt++) {
    await pad({ cross: 0, R2: 0 })
    await pad({ cross: 1, R2: 0.72 })
    if (await reached('clutch', 750)) break
  }
  assert.ok(await reached('clutch'), 'server saw the clutch held')
  await page.locator('#signal b').filter({ hasText: 'GO' }).waitFor()
  await pad({ cross: 0, R2: 1 })
  assert.ok(await reached('away', 4000), 'server saw the driver leave the grid')
  console.log('Left the grid')
  async function finishLap() {
    const end = Date.now() + 185000
    let station = -Infinity
    while (!race.done) {
      const car = race.cars.find((c) => c.id === race.host)
      if (car.finish) break
      assert.ok(!car.invalid && !car.wrecked, 'a valid lap is still possible')
      assert.ok(car.s > station + 2, 'the driver is still moving')
      assert.ok(Date.now() < end, 'lap did not finish within 185s')
      station = car.s
      for (let i = 0; i < 32 && !race.done; i++) await page.waitForTimeout(250)
    }
    await page.locator('.results').waitFor({ timeout: 15000 })
  }
  await finishLap().catch((error) => {
    const car = race?.cars.find((c) => c.id === race.host)
    console.log(
      'No results',
      car && { s: car.s, d: car.d, v: car.v, off: car.off, lap: car.lap, hits: car.hits },
    )
    throw error
  })
  await pad({ R2: 0, x: 0 })
  await page.setViewportSize(desktop)
  const human = race.cars.find((c) => c.id === race.host)
  assert.equal(race.difficulty, 'beginner')
  assert.ok(race.done && human.finish && human.best && !human.invalid, 'a real, valid lap')
  const time = lapTime(Math.round(human.best * 1000))
  console.log('Lap', time, { best: human.best, hits: human.hits })

  // A saved driver name ranks the lap without a second prompt.
  const rank = page.locator('#board-rank')
  assert.equal(await page.locator('.name-prompt').count(), 0)
  console.log('Result status', await rank.textContent())
  await rank.filter({ hasText: /P1\s+on\s+Beginner/ }).waitFor()
  const ranked = (await rank.textContent()).replace(/\s+/g, ' ')
  assert.match(
    ranked,
    new RegExp(`New personal best ${time.replace('.', '\\.')} · P1 on Beginner · P1 this week`),
  )
  await page.screenshot({ path: shots + 'results-desktop.png' })
  await page.setViewportSize(phone)
  await page.screenshot({ path: shots + 'results-390.png' })
  await page.setViewportSize(desktop)
  console.log('Results screen:', ranked.trim())

  // The in-game screen opens on the board just driven.
  await click('exit')
  await click('leaderboard')
  await page.locator('[data-a="lb-beginner"][aria-pressed="true"]').waitFor()
  const own = page.locator('#board-rows tr.you')
  await own.waitFor()
  const ownText = (await own.textContent()).replace(/\s+/g, ' ')
  assert.match(ownText, new RegExp(`^ ?1 ${nickname}YouAutomatic · Controller ${time.replace('.', '\\.')}`))
  assert.equal(await page.locator('#board-rows tbody tr').count(), 1)
  await page.screenshot({ path: shots + 'board-desktop.png' })
  await page.setViewportSize(phone)
  await page.screenshot({ path: shots + 'board-390.png' })
  await page.setViewportSize(desktop)
  await click('lb-week')
  await own.waitFor()
  assert.equal(await own.locator('.lb-time').textContent(), time)
  await click('lb-all')
  await own.waitFor()
  await click('lb-intermediate')
  await page.locator('#board-rows').filter({ hasText: 'No ranked laps yet' }).waitFor()
  await context.close()

  // A second, fresh browser: no token, no game bundle, the same row.
  for (const [viewport, label] of [
    [desktop, 'desktop'],
    [phone, '390'],
  ]) {
    const fresh = await browser.newContext({
      viewport,
      isMobile: viewport === phone,
      hasTouch: viewport === phone,
    })
    const publicPage = watch(await fresh.newPage())
    const paths = []
    publicPage.on('request', (request) => paths.push(new URL(request.url()).pathname))
    await publicPage.goto(base + '/leaderboard?board=beginner')
    const rows = publicPage.locator('.lb-table tbody tr')
    assert.equal(await rows.count(), 1)
    const text = (await rows.first().textContent()).replace(/\s+/g, ' ')
    assert.match(text, new RegExp(`1 ${nickname}Automatic · Controller ${time.replace('.', '\\.')}`))
    assert.equal(await publicPage.locator('tr.you').count(), 0)
    assert.equal(await publicPage.title(), 'Sepang Lap Leaderboard | Gridline')
    assert.ok(!paths.some((path) => /\/assets\/(index|scene|webgl|geometry)-/.test(path)), paths.join(' '))
    assert.equal(await publicPage.evaluate(() => document.documentElement.scrollWidth), viewport.width)
    for (const scheme of ['light', 'dark']) {
      await publicPage.emulateMedia({ colorScheme: scheme })
      await publicPage.screenshot({ path: `${shots}public-${label}-${scheme}.png`, fullPage: true })
    }
    await fresh.close()
  }
  console.log('Real lap ranked on the results screen, the in-game board and the public page')

  // No data directory: an unavailable board, one request, a running practice.
  const offline = await serve(join(data, 'missing'))
  const lonely = watch(await browser.newPage({ viewport: desktop }))
  await lonely.addInitScript((key) => {
    sessionStorage.setItem('rgp1-briefing-v1', 'seen')
    localStorage.setItem(key, 'Offline Driver')
  }, NAME_KEY)
  let reads = 0
  lonely.on('request', (request) => request.url().includes('/api/leaderboard') && reads++)
  await lonely.goto(offline)
  await lonely.locator('[data-a="leaderboard"]').click()
  await lonely.locator('#board-rows').filter({ hasText: 'unavailable right now' }).waitFor()
  await lonely.waitForTimeout(3000)
  assert.equal(reads, 1, 'one read, no retry loop')
  await lonely.screenshot({ path: shots + 'unavailable-desktop.png' })
  await lonely.locator('[data-a="back"]').click()
  await lonely.locator('[data-a="single"]').click()
  await lonely.locator('[data-a="practice"]').click()
  await lonely.locator('#hud').waitFor()
  await lonely.keyboard.down('KeyW')
  await lonely.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 40)
  const clock = () => lonely.locator('#timer').textContent()
  const before = await clock()
  await lonely.waitForTimeout(1500)
  assert.notEqual(await clock(), before, 'the practice clock runs')
  await lonely.keyboard.up('KeyW')
  assert.equal(reads, 1)
  console.log('Missing data directory: board unavailable, one request, practice runs')
  assert.deepEqual(errors, [])
} finally {
  guest?.close()
  await browser.close()
  for (const server of servers) server.kill()
  rmSync(data, { recursive: true, force: true })
}
