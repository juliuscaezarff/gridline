// The Live now oracle. Real WebSocket rooms (one in lobby, one racing with
// two drivers) and a real game tab driving solo, then the signed-in panel in
// Chrome must show exactly those counts. After everyone leaves, the next
// automatic refresh drops to zero while today's peak keeps the high.
// Run `npm run build` first: the game tab needs dist/. Screenshots go to
// test-results/admin-live/ at 390 px and desktop, in light and dark.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'
import { returningDriver } from '../support/returning-driver.mjs'
import { NAME_KEY } from '../../src/net/driver-name.js'

const PASSWORD = 'live oracle admin password'
const ZONE = process.env.TZ_ID || 'Asia/Kolkata'
const shots = 'test-results/admin-live'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-live-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: PASSWORD }
delete env.RAILWAY_ENVIRONMENT_ID
delete env.RAILWAY_LOGS_TOKEN
const dayKey = (ms) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms)
const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
const sockets = []
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  const base = 'http://' + addr
  const startedDay = dayKey(Date.now())

  async function client() {
    const ws = new WebSocket('ws://' + addr + '/race')
    sockets.push(ws)
    const queue = []
    ws.on('message', (raw) => queue.push(JSON.parse(raw)))
    await once(ws, 'open', { signal: AbortSignal.timeout(3000) })
    return {
      send: (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields })),
      async next(type) {
        for (;;) {
          if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(3000) })
          const m = queue.shift()
          if (m.type === type) return m
        }
      },
      async leave() {
        const closed = once(ws, 'close')
        ws.close(1000)
        await closed
      },
    }
  }
  // Room A waits in its lobby. Room B races with two human drivers.
  const lobbyHost = await client()
  lobbyHost.send('create')
  const roomA = await lobbyHost.next('lobby')
  const raceHost = await client()
  raceHost.send('create', { name: 'Maple Falcon' })
  const roomB = await raceHost.next('lobby')
  assert.equal(roomB.players[0].name, 'Maple Falcon')
  const guest = await client()
  guest.send('join', { code: roomB.code })
  const joined = await guest.next('lobby')
  raceHost.send('start')
  await raceHost.next('race')
  await guest.next('race')
  const secrets = [roomA.code, roomB.code, roomA.you, roomB.you, joined.you, 'Maple Falcon', '127.0.0.1']

  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const options = (viewport, colorScheme, mobile) => ({
    viewport,
    colorScheme,
    timezoneId: ZONE,
    locale: 'en-IN',
    ...(mobile && { deviceScaleFactor: 3, isMobile: true, hasTouch: true }),
  })
  const phone = { width: 390, height: 844 }
  const desktop = { width: 1280, height: 900 }

  // A real game tab drives solo. Its presence beat is the only way the server sees it.
  const gameContext = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const game = await gameContext.newPage()
  game.setDefaultTimeout(15000)
  await game.addInitScript((key) => localStorage.setItem(key, 'Solo Turtle'), NAME_KEY)
  await returningDriver(game)
  await game.goto(base)
  await game.locator('[data-a="single"]').first().click()
  await game.locator('[data-a="go"]').first().waitFor()
  const [beat] = await Promise.all([
    game.waitForRequest((r) => r.url().endsWith('/api/here') && r.headers()['x-here'] === 'solo'),
    game.locator('[data-a="go"]').first().click(),
  ])
  const tab = beat.headers()['x-tab']
  assert.match(tab, /^[0-9a-f]{32}$/)
  const beatHeaders = await beat.allHeaders()
  assert.equal(beatHeaders.cookie, undefined, 'no cookie')
  assert.equal(beatHeaders.referer, undefined, 'no referrer')
  assert.equal(beat.postData(), null, 'no body')
  assert.equal((await beat.response()).status(), 204)
  const stored = await game.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]),
  )
  assert.ok(stored.includes('Solo Turtle'), 'this browser already has a driver name')
  assert.ok(!JSON.stringify(beatHeaders).includes('Solo Turtle'))
  secrets.push('Solo Turtle')
  assert.ok(!stored.includes(tab), 'the tab value is never stored')
  secrets.push(tab)

  // Without a session the live data stays out of reach.
  const guestContext = await browser.newContext(options(phone, 'light', true))
  const page = await guestContext.newPage()
  page.setDefaultTimeout(15000)
  assert.equal((await page.goto(base + '/admin/api/panels/live')).status(), 401)
  await page.goto(base + '/admin')
  await page.fill('#password', PASSWORD)
  await Promise.all([page.waitForURL('**/admin'), page.click('button[type=submit]')])

  const live = (p) => p.locator('[data-panel="live"]')
  const ready = async (p) => live(p).locator('[data-stat="site"] .value').waitFor()
  const stat = async (p, id) =>
    Number(await live(p).locator(`[data-stat="${id}"] .value`).getAttribute('data-value'))
  const count = async (p, id) =>
    Number(await live(p).locator(`[data-count="${id}"]`).getAttribute('data-value'))
  async function read(p) {
    return {
      site: await stat(p, 'site'),
      solo: await count(p, 'site-solo'),
      connected: await stat(p, 'connected'),
      rooms: await stat(p, 'rooms'),
      lobby: await count(p, 'lobby'),
      racing: await count(p, 'rooms-racing'),
      races: await stat(p, 'racing'),
      drivers: await count(p, 'drivers'),
      started: await stat(p, 'started'),
      recent: await count(p, 'recent'),
      peak: await stat(p, 'peak'),
      sitePeak: await count(p, 'site-peak'),
    }
  }
  await ready(page)
  // The live panel leads the page.
  assert.equal(await page.locator('[data-panel]').first().getAttribute('data-panel'), 'live')
  assert.equal(await live(page).getAttribute('data-refresh'), '10')
  const busy = {
    site: 1,
    solo: 1,
    connected: 3,
    rooms: 2,
    lobby: 1,
    racing: 1,
    races: 1,
    drivers: 2,
    started: 2,
    recent: 2,
    peak: 3,
    sitePeak: 1,
  }
  assert.deepEqual(await read(page), busy)
  assert.equal(dayKey(Date.now()), startedDay, `local midnight in ${ZONE} passed during the test; run again`)

  // Totals only.
  const json = await page.evaluate(async () => (await fetch('/admin/api/panels/live')).text())
  for (const secret of secrets) assert.ok(!json.includes(secret), `the panel data holds ${secret}`)
  assert.ok(!(await page.content()).includes(roomB.code))

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 0, `phone layout scrolls sideways by ${overflow}px`)
  await live(page).screenshot({ path: `${shots}/live-phone-light.png` })
  await page.screenshot({ path: `${shots}/dashboard-phone-light.png`, fullPage: true })
  const state = await guestContext.storageState()
  for (const [name, viewport, scheme, mobile] of [
    ['phone-dark', phone, 'dark', true],
    ['desktop-light', desktop, 'light', false],
    ['desktop-dark', desktop, 'dark', false],
  ]) {
    const context = await browser.newContext({ ...options(viewport, scheme, mobile), storageState: state })
    const p = await context.newPage()
    p.setDefaultTimeout(15000)
    await p.goto(base + '/admin')
    await ready(p)
    assert.deepEqual(await read(p), busy, name)
    const sideways = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(sideways <= 0, `${name} scrolls sideways by ${sideways}px`)
    await live(p).screenshot({ path: `${shots}/live-${name}.png` })
    await p.screenshot({ path: `${shots}/dashboard-${name}.png`, fullPage: true })
    await context.close()
  }

  // Everyone leaves: the sockets close and the game tab goes away. Its pagehide
  // beat says gone, so the tab drops well before the 90-second window ends.
  // (Playwright does not report keepalive requests sent during unload, so the
  // panel below is the evidence.)
  await game.goto('about:blank')
  for (const c of [guest, raceHost, lobbyHost]) await c.leave()
  // No click: the panel refreshes itself within ten seconds.
  const before = await live(page).locator('[data-updated]').textContent()
  await page.waitForFunction(
    () => document.querySelector('[data-panel="live"] [data-stat="connected"] .value')?.dataset.value === '0',
    null,
    { timeout: 15000 },
  )
  const quiet = await read(page)
  assert.deepEqual(quiet, {
    ...busy,
    site: 0,
    solo: 0,
    connected: 0,
    rooms: 0,
    lobby: 0,
    racing: 0,
    races: 0,
    drivers: 0,
  })
  assert.equal(quiet.peak, 3, 'today’s peak keeps the high')
  assert.equal(dayKey(Date.now()), startedDay, `local midnight in ${ZONE} passed during the test; run again`)
  await live(page).screenshot({ path: `${shots}/live-phone-light-after.png` })
  console.log(
    `Live oracle passed in ${ZONE}: 2 rooms (1 lobby, 1 racing, 2 drivers), 3 connected, 1 solo tab; then 0 with peak 3 (stamp ${before.trim()} → refreshed). Screenshots in ${shots}/`,
  )
} finally {
  for (const ws of sockets) ws.terminate()
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
