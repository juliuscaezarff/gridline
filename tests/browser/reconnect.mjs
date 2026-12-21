// Exercise the built game. Only this test page can drop the connection.
import { namedDriver, returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { TURNS } from '../../src/circuit/track.js'
import { keyTurn } from '../support/beginner-driver.js'

const base = process.env.URL || 'http://localhost:5173'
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
try {
  const deviceScaleFactor = Number(process.env.GAME_TEST_DPR || 1)
  const page = await browser.newPage({ viewport: { width: 1152, height: 648 }, deviceScaleFactor })
  page.setDefaultTimeout(22000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('rgp1-performance', '1')
    const Native = WebSocket
    window.taps = []
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args)
        if (new URL(this.url).pathname !== '/race') return
        const tap = { socket: this }
        window.taps.push(tap)
        this.addEventListener('message', (e) => {
          const m = JSON.parse(e.data)
          if (m.type === 'race') {
            tap.car = m.cars[0]
            tap.difficulty = m.difficulty
          }
        })
      }
    }
  })
  await returningDriver(page)
  await page.goto(base)
  const click = (action) =>
    page
      .locator('[data-a="' + action + '"]')
      .first()
      .click()
  const drop = async (level, manual) => {
    const { n, car } = await page.evaluate(() => {
      const conn = window.taps.at(-1)
      conn.socket.close(4001)
      return { n: window.taps.length, car: conn.car }
    })
    const snapshot = await page.waitForFunction((n) => {
      const { car, difficulty } = window.taps.at(-1)
      return window.taps.length > n && car && { car, difficulty }
    }, n)
    await page.getByText('Reconnected · Controls live', { exact: true }).waitFor()
    const { car: recovered, difficulty } = await snapshot.jsonValue()
    assert.equal(difficulty, level)
    assert.equal(recovered.id, car.id)
    assert.equal(recovered.driver, car.driver)
    assert.equal(car.name, 'Apex Pilot')
    assert.equal(recovered.name, car.name)
    assert.equal(recovered.bot, false)
    assert.equal(car.manual, manual)
    assert.equal(recovered.manual, manual)
    assert.equal(await page.locator('#gearbox').textContent(), manual ? 'MAN' : 'AUTO')
    assert.equal(recovered.penalty, car.penalty)
    assert.equal(recovered.lap, car.lap)
    return recovered
  }
  // On Hard, accelerate through the gears without steering into Turn 1.
  await click('garage')
  await click('transmission-manual')
  await click('save')
  await click('multi')
  await click('create')
  await click('difficulty-hard')
  await page.locator('[data-a="difficulty-hard"][aria-pressed="true"]').waitFor()
  await click('start')
  await page.locator('#speed').waitFor()
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await page
    .locator('#signal')
    .filter({ hasText: /Release at lights-out/i })
    .waitFor()
  const onGrid = await drop('hard', true)
  assert.equal(onGrid.v, 0)
  assert.equal(onGrid.start, 'grid')
  assert.equal(onGrid.penalty, 0)
  await page.keyboard.up('Shift')
  await page.keyboard.up('w')
  await page.keyboard.down('w')
  await page
    .locator('#signal')
    .filter({ hasText: /Keep gas down.*Hold Shift/ })
    .waitFor()
  await page.keyboard.press('Shift')
  await page.locator('.penalty').waitFor()
  await page.waitForFunction(() => window.taps.at(-1).car?.v > 2)
  await page.keyboard.up('w')
  const away = await drop('hard', true)
  assert.ok(away.s > -5 && away.penalty === 5 && away.start === 'away')
  await page.keyboard.down('w')
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 100)
  for (const [speed, gear] of [
    [100, 2],
    [140, 3],
    [175, 4],
  ]) {
    await page.waitForFunction((kmh) => window.taps.at(-1).car?.v * 3.6 > kmh, speed)
    await page.keyboard.press('e')
    await page.waitForFunction((to) => window.taps.at(-1).car?.gear === to, gear)
  }
  await page.waitForFunction(() => window.taps.at(-1).car?.wrecked)
  await page.keyboard.up('w')
  // A wreck still slides after impact. A replacement socket can also be
  // waiting for its first snapshot. Capture the actual stopped wreck.
  const stopped = await page.waitForFunction(() => {
    const car = window.taps.at(-1).car
    return car?.wrecked && car.v === 0 && car
  })
  const before = await stopped.jsonValue()
  const after = await drop('hard', true)
  assert.ok(before.damage.some((x) => x > 0))
  assert.deepEqual(after.damage, before.damage)
  assert.equal(after.s, before.s)
  assert.ok(after.wrecked)
  await page.keyboard.press('r')
  await page.waitForFunction(() => window.taps.at(-1).car?.repair > 0)
  await page.keyboard.press('Escape')
  await click('exit')
  await page.locator('[data-a="single"]').waitFor()
  const count = await page.evaluate(() => window.taps.length)
  await page.waitForTimeout(2050)
  assert.equal(await page.evaluate(() => window.taps.length), count)
  assert.deepEqual(errors, [])
  console.log(
    'Grid and crash reconnects kept the same seat, damage, distance and jump penalty. Repair and exit passed.',
  )

  // With no AI, both human drivers should still get assistance, including
  // the returning host. Check the guest's server snapshots, not a predicted pose.
  // Keep both views live without saturating the software renderer.
  const viewport = { width: 640, height: 360 }
  await page.setViewportSize(viewport)
  await click('garage')
  await click('transmission-auto')
  await click('save')
  await click('multi')
  await click('create')
  await click('fill')
  await page.getByText('AI field · Off').waitFor()
  await click('difficulty-beginner')
  await page.locator('[data-a="difficulty-beginner"][aria-pressed="true"]').waitFor()
  const code = await page.locator('.invite b').textContent()
  const guest = await browser.newPage({ viewport, deviceScaleFactor })
  guest.on('pageerror', (e) => errors.push(e.message))
  await guest.addInitScript(() => localStorage.setItem('rgp1-performance', '1'))
  await namedDriver(guest, 'Rocket')
  await guest.goto(base + '/?room=' + code)
  const connected = guest.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname === '/race')
  await guest.locator('[data-a="join"]').click()
  const socket = await connected
  await page.locator('.roster > div:nth-child(2)').waitFor()
  await click('start')
  await page.locator('#speed').waitFor()
  await drop('beginner', false)
  await page.locator('#signal b').waitFor()
  const [right, left] = TURNS
  const drivers = [{ page }, { page: guest }]
  let lastFrame
  const braking = new Set(),
    turningRight = new Set(),
    turningLeft = new Set()
  const throughTurns = socket.waitForEvent('framereceived', {
    timeout: 45000,
    predicate({ payload }) {
      const state = JSON.parse(payload)
      if (state.type !== 'race') return false
      lastFrame = state
      assert.equal(state.difficulty, 'beginner')
      assert.equal(state.aiField, false)
      assert.equal(state.cars.length, 2)
      for (const c of state.cars) {
        // Beginner drivers steer themselves. Tap, hold and release as the wheel turns.
        const key = c.start === 'away' ? ({ 1: 'KeyD', '-1': 'KeyA' }[keyTurn(c)] ?? null) : null
        const driver = drivers[c.i]
        if (driver.key !== key) {
          const { keyboard } = driver.page
          if (driver.key) keyboard.up(driver.key).catch(() => {})
          if (key) keyboard.down(key).catch(() => {})
          driver.key = key
        }
        assert.ok(
          !c.bot && !c.penalty && !c.hits && !c.invalid,
          `Unclean run for P${c.i + 1} at ${c.s} m, offset ${c.d}, hits ${c.hits}, invalid ${c.invalid}, key ${drivers[c.i].key}`,
        )
        if (c.s < right.s && c.autoBrake && c.brake > 0.1) braking.add(c.id)
        if (c.s > right.s && c.s < right.end && c.steer > 0.01) turningRight.add(c.id)
        if (c.s > left.s && c.s < left.end && c.steer < -0.01) turningLeft.add(c.id)
      }
      return state.cars.every((c) => c.s > left.end)
    },
  })
  // Steer from the first moving frame, including while the second driver
  // waits for a gap. A standing start needs one clutch tap after GO.
  const launch = async () => {
    await page.keyboard.down('w')
    await page.keyboard.press('Shift')
    await page.waitForFunction(() => window.taps.at(-1).car?.s > 15)
    await guest.keyboard.down('w')
    await guest.keyboard.press('Shift')
  }
  await Promise.all([throughTurns, launch()]).catch((error) => {
    console.error(
      'Last server frame',
      lastFrame?.tick,
      lastFrame?.cars.map(({ s, d, v, steer, i }) => ({ s, d, v, steer, key: drivers[i].key })),
    )
    throw error
  })
  assert.equal(braking.size, 2)
  assert.equal(turningRight.size, 2)
  assert.equal(turningLeft.size, 2)
  assert.deepEqual(errors, [])
  console.log(
    'Both Beginner drivers braked automatically and the steering assist helped their turns through Turns 1 and 2.',
  )
} finally {
  await browser.close()
}
