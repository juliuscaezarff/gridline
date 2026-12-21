// Exercise the production settings and the actual WebGL drawing buffer.
// The 3D scale must never change the HUD's CSS geometry or the race state.
import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const base = process.env.URL || 'http://localhost:5173'
const shot = (page, name) =>
  page.screenshot({ path: 'test-results/performance-mode/' + name + '.jpg', quality: 92 })

async function check(touch, blocked) {
  const viewport = touch ? { width: 320, height: 568 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: touch ? 2 : 1,
  })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  if (blocked)
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Blocked', 'SecurityError')
        },
      })
    })
  const control = (a) => page.locator('[data-a="' + a + '"]').first()
  const select = async (a) => (touch ? control(a).tap() : control(a).press('Enter'))
  const toggle = page.getByRole('button', { name: 'Performance mode', exact: true })
  const line = page.getByRole('button', { name: 'Racing line', exact: true })
  async function size(w, h) {
    await page.waitForFunction(
      ([w, h]) => {
        const canvas = document.querySelector('#world')
        return (
          canvas.width === w &&
          canvas.height === h &&
          canvas.clientWidth === innerWidth &&
          canvas.clientHeight === innerHeight
        )
      },
      [w, h],
    )
  }
  async function pause() {
    if (touch) await select('pause')
    else await page.keyboard.press('Escape')
    await select('cockpit')
    await toggle.waitFor()
    // A key press can open settings between two 30 Hz HUD updates.
    // Let the final pre-pause tick reach the timer before comparing it.
    const settled = await page.evaluate(() => performance.now() + 34)
    await page.waitForFunction((time) => document.timeline.currentTime >= time, settled)
  }
  async function switchMode(enabled, w, h) {
    assert.equal(await toggle.getAttribute('aria-pressed'), String(!enabled))
    const hud = () =>
      page.evaluate(() =>
        ['#board', '#speed', '#mirror', '#timer'].map((selector) => {
          const el = document.querySelector(selector)
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height, el.textContent]
        }),
      )
    const before = await hud()
    if (touch) await toggle.tap()
    else await toggle.press('Enter')
    await size(w, h)
    assert.equal(await toggle.getAttribute('aria-pressed'), String(enabled))
    assert.deepEqual(await hud(), before)
    if (!touch) assert.ok(await toggle.evaluate((el) => el === document.activeElement))
    assert.ok(
      await toggle.evaluate((el) => {
        const panel = el.closest('.cockpit-panel')
        const r = el.getBoundingClientRect()
        return (
          panel.scrollWidth <= panel.clientWidth &&
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        )
      }),
    )
    if (!blocked)
      assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-performance')), enabled ? '1' : '0')
  }
  try {
    await returningDriver(page)
    await page.goto(base)
    const full = touch ? [640, 1136] : [1920, 1080]
    const fast = touch ? [480, 852] : [1280, 720]
    await select('single')
    await select('practice')
    await page.locator('#speed').waitFor()
    await size(...full)
    if (touch) await page.locator('#mirror').waitFor()
    await pause()
    assert.equal(await line.getAttribute('aria-pressed'), 'true')
    await select('racing-line')
    assert.equal(await line.getAttribute('aria-pressed'), 'false')
    if (!touch) assert.ok(await line.evaluate((el) => el === document.activeElement))
    await switchMode(true, ...fast)
    await shot(page, touch ? 'portrait-settings' : 'desktop-settings')
    if (touch) {
      const panel = page.locator('.cockpit-panel')
      const mirror = panel.locator('[data-a="mirror"]')
      assert.ok(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight))
      assert.equal(await mirror.getAttribute('aria-pressed'), 'true')
      await page.setViewportSize({ width: 740, height: 360 })
      await size(1110, 540)
      assert.ok(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight))
      await page.setViewportSize({ width: 568, height: 320 })
      await size(852, 480)
      await page.locator('#mirror').waitFor({ state: 'hidden' })
      assert.equal(await mirror.getAttribute('aria-pressed'), 'false')
      // A real swipe must reach the lower controls on a short screen.
      const cdp = await page.context().newCDPSession(page)
      const { x, y, width, height } = await panel.boundingBox()
      const swipe = (type, dy) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: dy ? [{ x: x + width / 2, y: y + height * dy }] : [],
        })
      await swipe('touchStart', 0.9)
      for (const dy of [0.7, 0.5, 0.3, 0.1]) await swipe('touchMove', dy)
      await swipe('touchEnd')
      await cdp.detach()
      await page.waitForFunction(() => {
        const panel = document.querySelector('.cockpit-panel')
        return panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1
      })
      assert.ok(await toggle.evaluate((el) => el.checkVisibility()))
      await switchMode(false, 1136, 640)
      await switchMode(true, 852, 480)
      await shot(page, 'landscape-settings')
      await page.setViewportSize(viewport)
      await size(...fast)
      await page.locator('#mirror').waitFor()
      assert.equal(await mirror.getAttribute('aria-pressed'), 'true')
      assert.ok(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight))
    }
    await select('resume')
    const cdp = touch && (await page.context().newCDPSession(page))
    if (touch) {
      const gas = await page.locator('[data-key="gas"]').boundingBox()
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }],
      })
    } else await page.keyboard.down('w')
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 42)
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await cdp.detach()
      assert.equal(await page.locator('[data-key].pressed').count(), 0)
    } else await page.keyboard.up('w')
    await shot(page, touch ? 'portrait-drive' : 'desktop-drive')
    await select('pause')
    await select('exit')
    await page.locator('.home').waitFor()
    await size(...full)
    await page.reload()
    await page.locator('.home').waitFor()
    // A cold home screen shows the static cover. Single player loads the
    // circuit, which then renders at full size before any driving.
    await select('single')
    await size(...full)
    await select('qualifying-one')
    await select('pit-drill')
    await page.locator('#routecue').filter({ hasText: /65 m/ }).waitFor()
    await size(...(blocked ? full : fast))
    await pause()
    assert.equal(await line.getAttribute('aria-pressed'), String(blocked))
    if (!blocked) await select('racing-line')
    assert.equal(await toggle.getAttribute('aria-pressed'), String(!blocked))
    if (blocked) await switchMode(true, ...fast)
    await switchMode(false, ...full)
    await switchMode(true, ...fast)
    await select('pause-menu')
    await control('restart').waitFor()
    await select('exit')
    await select('single')
    assert.equal(await control('qualifying-one').getAttribute('aria-pressed'), 'true')
    await select('go')
    await page
      .locator('#board')
      .filter({ hasText: /Auto drive/ })
      .waitFor()
    await size(...fast)
    await pause()
    const count = await page.locator('.flying-countdown b').textContent()
    await switchMode(false, ...full)
    await select('pause-menu')
    assert.equal(await page.getByRole('button', { name: /skip|restart/i }).count(), 0)
    assert.equal(await page.locator('.flying-countdown b').textContent(), count)
    await select('resume')
    await page
      .locator('#signal')
      .filter({ hasText: /Take over at GO/ })
      .waitFor()
    assert.equal(await page.locator('#speed').textContent(), '216')
    assert.equal(await page.locator('#timer').textContent(), '0:00.000')
    if (!blocked) {
      await page.evaluate(() => {
        localStorage.setItem('rgp1-performance', 'invalid')
        localStorage.setItem('rgp1-racing-line', 'invalid')
      })
      await page.reload()
      await select('single')
      await select('practice')
      await page.locator('#speed').waitFor()
      await pause()
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
      assert.equal(await line.getAttribute('aria-pressed'), 'true')
      await size(...full)
    }
    console.log(
      touch ? 'Touch' : 'Keyboard',
      blocked ? 'blocked storage' : 'persistence and invalid storage',
      full,
      '→',
      fast,
      '→',
      full,
      'HUD, mirrors, pit and qualifying passed',
    )
  } finally {
    await page.close()
  }
}
try {
  await check(false, false)
  await check(true, true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
